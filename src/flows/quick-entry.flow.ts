import {
  DEFAULT_PAYMENT_METHOD,
  type CategoryName,
  type PaymentMethodName,
} from '../config/categories.js';
import { resolveBillingPeriod } from '../domain/billing-period.js';
import {
  formatExpenseConfirmationMessage,
  parseCopAmount,
  type ExpenseRecord,
} from '../domain/expense.js';
import type { DriveService } from '../services/drive.service.js';
import type { GeminiService } from '../services/gemini.service.js';
import type { BotSession, SheetsService } from '../services/sheets.service.js';
import type {
  DownloadedMedia,
  WhatsAppService,
} from '../services/whatsapp.service.js';

export interface QuickEntryDeps {
  readonly sheets: SheetsService;
  readonly drive: DriveService;
  readonly whatsapp: WhatsAppService;
  readonly gemini: GeminiService;
  readonly now: Date;
}

export async function sendExpenseCardWithActions(params: {
  to: string;
  expense: ExpenseRecord;
  sheets: SheetsService;
  whatsapp: WhatsAppService;
  heading?: string;
}): Promise<void> {
  const snapshot = await params.sheets.getPeriodBudgetSnapshot(
    params.expense.period,
  );
  const body = formatExpenseConfirmationMessage(
    params.expense,
    snapshot,
    params.heading,
  );

  await params.whatsapp.sendButtons(params.to, body, [
    { id: `edit:${params.expense.id}`, title: '✏️ Editar' },
    { id: `pm:${params.expense.id}`, title: '💳 Medio Pago' },
    { id: `del:${params.expense.id}`, title: '🗑️ Eliminar' },
  ]);
}

export async function finalizeAndSaveExpense(params: {
  to: string;
  now: Date;
  sheets: SheetsService;
  drive: DriveService;
  whatsapp: WhatsAppService;
  category: CategoryName;
  amount: number;
  paymentMethod?: PaymentMethodName;
  description?: string;
  periodOverride?: string;
  downloadedPhoto?: DownloadedMedia;
  mediaIdToDownload?: string;
}): Promise<ExpenseRecord> {
  const forcedPeriod = await params.sheets.getForcedPeriod();
  const period =
    params.periodOverride ??
    resolveBillingPeriod({ now: params.now, forcedPeriod });

  let created = await params.sheets.appendExpense({
    now: params.now,
    period,
    category: params.category,
    amount: params.amount,
    paymentMethod: params.paymentMethod ?? DEFAULT_PAYMENT_METHOD,
    description: params.description ?? '',
  });

  const media =
    params.downloadedPhoto ??
    (params.mediaIdToDownload
      ? await params.whatsapp.downloadMedia(params.mediaIdToDownload)
      : undefined);

  if (media) {
    const uploaded = await params.drive.uploadReceipt({
      period,
      expenseId: created.id,
      category: created.category,
      buffer: media.buffer,
      mimeType: media.mimeType,
    });

    const withPhoto = await params.sheets.updateExpense(created.id, {
      photoUrl: uploaded.webViewLink,
      driveFileId: uploaded.fileId,
    });
    if (withPhoto) {
      created = withPhoto;
    }
  }

  await params.sheets.clearSession();
  await sendExpenseCardWithActions({
    to: params.to,
    expense: created,
    sheets: params.sheets,
    whatsapp: params.whatsapp,
  });

  return created;
}

export async function handleQuickTextEntry(
  deps: QuickEntryDeps,
  to: string,
  text: string,
): Promise<void> {
  const extracted = await deps.gemini.extractExpense({ text });

  if (!extracted.amount) {
    await deps.sheets.saveSession({
      step: 'awaiting_missing_amount',
      updatedAtIso: deps.now.toISOString(),
      draft: {
        category: extracted.category,
        paymentMethod: extracted.paymentMethod,
        description: extracted.description,
      },
    });

    await deps.whatsapp.sendButtons(
      to,
      `📝 Detecté *${extracted.category}*${extracted.description ? ` _(${extracted.description})_` : ''}.\n\n¿Cuál fue el valor en pesos? _(Ej: 22k o 22000)_`,
      [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
    );
    return;
  }

  await finalizeAndSaveExpense({
    to,
    now: deps.now,
    sheets: deps.sheets,
    drive: deps.drive,
    whatsapp: deps.whatsapp,
    category: extracted.category,
    amount: extracted.amount,
    paymentMethod: extracted.paymentMethod,
    description: extracted.description,
  });
}

export async function handleQuickImageEntry(
  deps: QuickEntryDeps,
  to: string,
  mediaId: string,
  caption: string,
): Promise<void> {
  const media = await deps.whatsapp.downloadMedia(mediaId);
  const extracted = await deps.gemini.extractExpense({
    text: caption,
    image: media,
  });

  if (!extracted.amount) {
    await deps.sheets.saveSession({
      step: 'awaiting_missing_amount',
      updatedAtIso: deps.now.toISOString(),
      draft: {
        category: extracted.category,
        paymentMethod: extracted.paymentMethod,
        description: extracted.description,
        mediaId,
        mimeType: media.mimeType,
      },
    });

    await deps.whatsapp.sendButtons(
      to,
      `📷 Recibí la foto para *${extracted.category}*${extracted.description ? ` _(${extracted.description})_` : ''}, pero no alcancé a leer el total.\n\nEscribe el monto en pesos _(Ej: 18.5k o 18500)_:`,
      [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
    );
    return;
  }

  await finalizeAndSaveExpense({
    to,
    now: deps.now,
    sheets: deps.sheets,
    drive: deps.drive,
    whatsapp: deps.whatsapp,
    category: extracted.category,
    amount: extracted.amount,
    paymentMethod: extracted.paymentMethod,
    description: extracted.description,
    downloadedPhoto: media,
  });
}

export async function handleMissingAmountReply(
  deps: QuickEntryDeps,
  to: string,
  session: BotSession,
  text: string,
): Promise<void> {
  const amount = parseCopAmount(text);
  if (!amount) {
    await deps.whatsapp.sendButtons(
      to,
      '⚠️ No reconocí ese monto. Escribe solo el valor en pesos _(ej. 22k, 22.000 o 22000)_:',
      [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
    );
    return;
  }

  const draft = session.draft ?? {};
  await finalizeAndSaveExpense({
    to,
    now: deps.now,
    sheets: deps.sheets,
    drive: deps.drive,
    whatsapp: deps.whatsapp,
    category: draft.category ?? 'Otros / Imprevistos',
    amount,
    paymentMethod: draft.paymentMethod ?? DEFAULT_PAYMENT_METHOD,
    description: draft.description ?? '',
    mediaIdToDownload: draft.mediaId,
  });
}

import {
  VARIABLE_CATEGORIES,
  buildCardPaymentMethod,
  findCardIssuer,
  findCategoryByIdOrName,
  type CardKind,
  type PaymentMethodName,
} from '../config/categories.js';
import {
  formatPeriodLabel,
  isValidPeriod,
  resolveBillingPeriod,
} from '../domain/billing-period.js';
import {
  evaluateBudgetAlert,
  formatCop,
  parseCopAmount,
} from '../domain/expense.js';
import type { DriveService } from '../services/drive.service.js';
import type { BotSession, SheetsService } from '../services/sheets.service.js';
import type {
  IncomingWhatsAppEvent,
  WhatsAppService,
} from '../services/whatsapp.service.js';
import { sendExpenseCardWithActions } from './quick-entry.flow.js';

export interface EditDeleteDeps {
  readonly sheets: SheetsService;
  readonly drive: DriveService;
  readonly whatsapp: WhatsAppService;
  readonly now: Date;
}

export async function handlePaymentSwitchPrompt(
  deps: EditDeleteDeps,
  to: string,
  expenseId: string,
): Promise<void> {
  const expense = await deps.sheets.getExpenseById(expenseId);
  if (!expense || expense.status === 'ELIMINADO') {
    await deps.whatsapp.sendText(
      to,
      `⚠️ El gasto *${expenseId}* no existe o ya fue eliminado.`,
    );
    return;
  }

  await deps.whatsapp.sendButtons(
    to,
    `💳 Cambiar medio de pago para *${expense.id}* (${formatCop(expense.amount)} - ${expense.category}):\n1️⃣ Efectivo\n2️⃣ Tarjeta _(Nu, Glim, Bogotá, RappiCard, Lemon)_`,
    [
      { id: `pm_root:${expense.id}:cash`, title: '1️⃣ Efectivo' },
      { id: `pm_root:${expense.id}:card`, title: '2️⃣ Tarjeta' },
      { id: 'flow:cancel', title: '✖️ Cancelar' },
    ],
  );
}

export async function handlePaymentSwitchRootChoice(
  deps: EditDeleteDeps,
  to: string,
  expenseId: string,
  choice: string,
): Promise<void> {
  const expense = await deps.sheets.getExpenseById(expenseId);
  if (!expense || expense.status === 'ELIMINADO') {
    await deps.whatsapp.sendText(
      to,
      `⚠️ El gasto *${expenseId}* no existe o ya fue eliminado.`,
    );
    return;
  }

  if (choice === 'cash') {
    await applyPaymentMethodUpdate(deps, to, expense.id, 'Efectivo');
    return;
  }

  if (choice === 'card') {
    await deps.whatsapp.sendCardIssuerPickerList(
      to,
      `🏦 Selecciona la entidad de la tarjeta para *${expense.id}*:`,
      `pm_issuer:${expense.id}:`,
    );
  }
}

export async function handlePaymentSwitchIssuerChoice(
  deps: EditDeleteDeps,
  to: string,
  expenseId: string,
  issuerId: string,
): Promise<void> {
  const issuer = findCardIssuer(issuerId);
  if (!issuer) return;

  await deps.whatsapp.sendButtons(
    to,
    `💳 Tarjeta *${issuer.name}* para *${expenseId}*\n¿Fue compra a *Crédito* o *Débito*?`,
    [
      { id: `pm_kind:${expenseId}:${issuer.id}:credit`, title: '💳 Crédito' },
      { id: `pm_kind:${expenseId}:${issuer.id}:debit`, title: '💵 Débito' },
      { id: 'flow:cancel', title: '✖️ Cancelar' },
    ],
  );
}

export async function handlePaymentSwitchKindChoice(
  deps: EditDeleteDeps,
  to: string,
  expenseId: string,
  issuerId: string,
  kindCode: string,
): Promise<void> {
  const issuer = findCardIssuer(issuerId);
  const kind: CardKind | null =
    kindCode === 'credit' ? 'Crédito' : kindCode === 'debit' ? 'Débito' : null;
  if (!issuer || !kind) return;

  await applyPaymentMethodUpdate(
    deps,
    to,
    expenseId,
    buildCardPaymentMethod(issuer.name, kind),
  );
}

async function applyPaymentMethodUpdate(
  deps: EditDeleteDeps,
  to: string,
  expenseId: string,
  paymentMethod: PaymentMethodName,
): Promise<void> {
  const updated = await deps.sheets.updateExpense(expenseId, {
    paymentMethod,
  });
  await deps.sheets.clearSession();

  if (!updated) {
    await deps.whatsapp.sendText(to, `⚠️ No se encontró el gasto *${expenseId}*.`);
    return;
  }

  await sendExpenseCardWithActions({
    to,
    expense: updated,
    sheets: deps.sheets,
    whatsapp: deps.whatsapp,
    heading: '💳 *Medio de pago actualizado*',
  });
}

export async function handleDeleteExpense(
  deps: EditDeleteDeps,
  to: string,
  expenseId: string,
): Promise<void> {
  const existing = await deps.sheets.getExpenseById(expenseId);
  if (!existing || existing.status === 'ELIMINADO') {
    await deps.whatsapp.sendText(
      to,
      `ℹ️ El gasto *${expenseId}* ya estaba eliminado.`,
    );
    return;
  }

  if (existing.driveFileId) {
    await deps.drive.deleteReceipt(existing.driveFileId);
  }

  await deps.sheets.softDeleteExpense(expenseId);
  await deps.sheets.clearSession();

  const snapshot = await deps.sheets.getPeriodBudgetSnapshot(existing.period);

  await deps.whatsapp.sendText(
    to,
    [
      `🗑️ *Gasto eliminado* (${existing.id})`,
      `• Se descontaron *${formatCop(existing.amount)}* de *${existing.category}*${existing.driveFileId ? ' y se eliminó su foto en Drive' : ''}.`,
      `• *Saldo Libre disponible (${formatPeriodLabel(existing.period)}):* ${formatCop(snapshot.pocketRemaining)}`,
    ].join('\n'),
  );
}

export async function handleStartEditMenu(
  deps: EditDeleteDeps,
  to: string,
  expenseId: string,
): Promise<void> {
  const existing = await deps.sheets.getExpenseById(expenseId);
  if (!existing || existing.status === 'ELIMINADO') {
    await deps.whatsapp.sendText(
      to,
      `⚠️ El gasto *${expenseId}* no existe o fue eliminado.`,
    );
    return;
  }

  await deps.whatsapp.sendList({
    to,
    bodyText: `✏️ *Editar ${existing.id}*\nActual: ${formatCop(existing.amount)} · ${existing.category} · ${existing.paymentMethod}\n¿Qué campo deseas corregir?`,
    buttonLabel: 'Elegir campo',
    sections: [
      {
        title: 'Campos editables',
        rows: [
          {
            id: `ef:amount:${existing.id}`,
            title: '💰 Monto',
            description: `Actual: ${formatCop(existing.amount)}`,
          },
          {
            id: `ef:category:${existing.id}`,
            title: '🏷️ Categoría',
            description: `Actual: ${existing.category}`,
          },
          {
            id: `ef:payment:${existing.id}`,
            title: '💳 Medio de pago',
            description: `Actual: ${existing.paymentMethod}`,
          },
          {
            id: `ef:description:${existing.id}`,
            title: '📝 Descripción o Foto',
            description: existing.description || 'Agregar detalle o nueva foto',
          },
          {
            id: `ef:period:${existing.id}`,
            title: '📅 Periodo (Mes)',
            description: `Actual: ${existing.period} (${formatPeriodLabel(existing.period)})`,
          },
        ],
      },
    ],
  });
}

export async function handleEditFieldSelection(
  deps: EditDeleteDeps,
  to: string,
  field: 'amount' | 'category' | 'payment' | 'description' | 'period',
  expenseId: string,
): Promise<void> {
  const existing = await deps.sheets.getExpenseById(expenseId);
  if (!existing || existing.status === 'ELIMINADO') {
    await deps.whatsapp.sendText(to, `⚠️ El gasto *${expenseId}* no está activo.`);
    return;
  }

  if (field === 'payment') {
    await handlePaymentSwitchPrompt(deps, to, existing.id);
    return;
  }

  if (field === 'category') {
    await deps.whatsapp.sendCategoryPickerList(
      to,
      `🏷️ Selecciona la nueva categoría para *${existing.id}*:`,
      `edit_cat:${existing.id}:`,
    );
    return;
  }

  await deps.sheets.saveSession({
    step: 'editing_enter_value',
    updatedAtIso: deps.now.toISOString(),
    draft: {
      editingExpenseId: existing.id,
      editingField: field,
    },
  });

  const promptByField: Record<'amount' | 'description' | 'period', string> = {
    amount: `💰 Escribe el nuevo monto en pesos para *${existing.id}* _(ej. 25k o 25000)_:`,
    description: `📝 Escribe la nueva descripción (o envía una nueva foto con comentario) para *${existing.id}*:`,
    period: `📅 Escribe el nuevo periodo en formato *YYYY-MM* para *${existing.id}* _(ej. 2026-12)_:`,
  };

  await deps.whatsapp.sendButtons(to, promptByField[field], [
    { id: 'flow:cancel', title: '✖️ Cancelar' },
  ]);
}

export async function handleEditCategoryApply(
  deps: EditDeleteDeps,
  to: string,
  expenseId: string,
  categoryId: string,
): Promise<void> {
  const cat = findCategoryByIdOrName(categoryId);
  if (!cat) return;

  const updated = await deps.sheets.updateExpense(expenseId, {
    category: cat.name,
  });
  await deps.sheets.clearSession();

  if (!updated) {
    await deps.whatsapp.sendText(to, `⚠️ No se encontró el gasto *${expenseId}*.`);
    return;
  }

  await sendExpenseCardWithActions({
    to,
    expense: updated,
    sheets: deps.sheets,
    whatsapp: deps.whatsapp,
    heading: '✏️ *Categoría actualizada*',
  });
}

export async function handleEditSessionValueInput(
  deps: EditDeleteDeps,
  session: BotSession,
  event: IncomingWhatsAppEvent,
): Promise<boolean> {
  const expenseId = session.draft?.editingExpenseId;
  const field = session.draft?.editingField;
  if (!expenseId || !field) return false;

  const existing = await deps.sheets.getExpenseById(expenseId);
  if (!existing || existing.status === 'ELIMINADO') {
    await deps.sheets.clearSession();
    await deps.whatsapp.sendText(
      event.from,
      `⚠️ El gasto *${expenseId}* ya no existe.`,
    );
    return true;
  }

  if (field === 'amount' && event.kind === 'text') {
    const amount = parseCopAmount(event.text);
    if (!amount) {
      await deps.whatsapp.sendButtons(
        event.from,
        '⚠️ Monto inválido. Escribe un valor en pesos _(ej. 25k o 25000)_:',
        [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
      );
      return true;
    }

    const updated = await deps.sheets.updateExpense(expenseId, { amount });
    await deps.sheets.clearSession();
    if (updated) {
      await sendExpenseCardWithActions({
        to: event.from,
        expense: updated,
        sheets: deps.sheets,
        whatsapp: deps.whatsapp,
        heading: '✏️ *Monto actualizado*',
      });
    }
    return true;
  }

  if (field === 'description') {
    if (event.kind === 'text') {
      const updated = await deps.sheets.updateExpense(expenseId, {
        description: event.text,
      });
      await deps.sheets.clearSession();
      if (updated) {
        await sendExpenseCardWithActions({
          to: event.from,
          expense: updated,
          sheets: deps.sheets,
          whatsapp: deps.whatsapp,
          heading: '✏️ *Descripción actualizada*',
        });
      }
      return true;
    }

    if (event.kind === 'image') {
      if (existing.driveFileId) {
        await deps.drive.deleteReceipt(existing.driveFileId);
      }
      const media = await deps.whatsapp.downloadMedia(event.mediaId);
      const uploaded = await deps.drive.uploadReceipt({
        period: existing.period,
        expenseId: existing.id,
        category: existing.category,
        buffer: media.buffer,
        mimeType: media.mimeType,
      });
      const updated = await deps.sheets.updateExpense(expenseId, {
        photoUrl: uploaded.webViewLink,
        driveFileId: uploaded.fileId,
        ...(event.caption ? { description: event.caption } : {}),
      });
      await deps.sheets.clearSession();
      if (updated) {
        await sendExpenseCardWithActions({
          to: event.from,
          expense: updated,
          sheets: deps.sheets,
          whatsapp: deps.whatsapp,
          heading: '📷 *Foto / detalle actualizado*',
        });
      }
      return true;
    }
  }

  if (field === 'period' && event.kind === 'text') {
    const trimmed = event.text.trim();
    if (!isValidPeriod(trimmed)) {
      await deps.whatsapp.sendButtons(
        event.from,
        '⚠️ Usa el formato *YYYY-MM* _(ej. 2026-12 o 2027-01)_:',
        [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
      );
      return true;
    }

    const updated = await deps.sheets.updateExpense(expenseId, {
      period: trimmed,
    });
    await deps.sheets.clearSession();
    if (updated) {
      await sendExpenseCardWithActions({
        to: event.from,
        expense: updated,
        sheets: deps.sheets,
        whatsapp: deps.whatsapp,
        heading: '📅 *Periodo actualizado*',
      });
    }
    return true;
  }

  return false;
}

export async function handleListRecentExpenses(
  deps: EditDeleteDeps,
  to: string,
): Promise<void> {
  const forcedPeriod = await deps.sheets.getForcedPeriod();
  const period = resolveBillingPeriod({ now: deps.now, forcedPeriod });
  const recent = await deps.sheets.listRecentActiveExpenses(period, 8);

  if (recent.length === 0) {
    await deps.whatsapp.sendText(
      to,
      `📭 Aún no tienes gastos activos registrados en *${formatPeriodLabel(period)}*.`,
    );
    return;
  }

  await deps.whatsapp.sendList({
    to,
    bodyText: `📋 *Últimos gastos de ${formatPeriodLabel(period)}*\nSelecciona uno para verlo, editarlo o eliminarlo:`,
    buttonLabel: 'Ver gastos',
    sections: [
      {
        title: formatPeriodLabel(period),
        rows: recent.map((exp) => ({
          id: `pick_exp:${exp.id}`,
          title: `${formatCop(exp.amount)} · ${exp.category}`,
          description: `${exp.realDate} · ${exp.paymentMethod} · ${exp.description || 'Sin detalle'}`,
        })),
      },
    ],
  });
}

export async function handlePickExpenseFromList(
  deps: EditDeleteDeps,
  to: string,
  expenseId: string,
): Promise<void> {
  const expense = await deps.sheets.getExpenseById(expenseId);
  if (!expense || expense.status === 'ELIMINADO') {
    await deps.whatsapp.sendText(
      to,
      `⚠️ El gasto *${expenseId}* ya no está activo.`,
    );
    return;
  }

  await sendExpenseCardWithActions({
    to,
    expense,
    sheets: deps.sheets,
    whatsapp: deps.whatsapp,
    heading: '📌 *Detalle de gasto*',
  });
}

export async function handlePeriodSummary(
  deps: EditDeleteDeps,
  to: string,
): Promise<void> {
  const forcedPeriod = await deps.sheets.getForcedPeriod();
  const period = resolveBillingPeriod({ now: deps.now, forcedPeriod });
  const snap = await deps.sheets.getPeriodBudgetSnapshot(period);
  const pocketAlert = evaluateBudgetAlert({
    spent: snap.pocketSpentDebit,
    limit: snap.pocketLimit,
  });

  const badge =
    pocketAlert.level === 'OK'
      ? '🟢'
      : pocketAlert.level === 'WARN_80'
        ? '🟡'
        : '🔴';

  const varLines = VARIABLE_CATEGORIES.map((cat) => {
    const spent = snap.categorySpentDebit[cat.name] ?? 0;
    const limit = snap.variableLimits[cat.name] ?? 0;
    return `• ${cat.shortTitle}: ${formatCop(spent)} / ${formatCop(limit)}`;
  });

  const lines: string[] = [
    `📊 *Resumen ${formatPeriodLabel(period)}*`,
    '',
    `${badge} *Saldo Libre disponible:*`,
    `• 🐜 Gasto Hormiga (Efectivo/Débito): ${formatCop(snap.antSpentDebit)}`,
    `• 🚨 Emergencias (Efectivo/Débito): ${formatCop(snap.emergencySpentDebit)}`,
    `• Disponible hoy: *${formatCop(snap.pocketRemaining)}* de ${formatCop(snap.pocketLimit)}`,
    '',
    '*Presupuesto Variable (Efectivo + Débito):*',
    ...varLines,
  ];

  const creditEntries = Object.entries(snap.creditSpentByMethod).filter(
    ([, val]) => (val ?? 0) > 0,
  );
  if (creditEntries.length > 0) {
    lines.push('');
    lines.push('*Compras acumuladas Tarjetas de Crédito:*');
    for (const [method, val] of creditEntries) {
      lines.push(`• 💳 ${method}: ${formatCop(val ?? 0)}`);
    }
  }

  await deps.whatsapp.sendButtons(to, lines.join('\n'), [
    { id: 'cmd:nuevo', title: '➕ Nuevo gasto' },
    { id: 'cmd:libre', title: '⚙️ Saldo libre' },
    { id: 'cmd:ultimos', title: '📋 Últimos' },
  ]);
}

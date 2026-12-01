import {
  buildCardPaymentMethod,
  findCardIssuer,
  findCategoryByIdOrName,
  findPaymentMethod,
  type CardKind,
} from '../config/categories.js';
import {
  computeNaturalBillingPeriod,
  computeNextPeriod,
  formatPeriodLabel,
  isValidPeriod,
  resolveBillingPeriod,
} from '../domain/billing-period.js';
import { formatCop, parseCopAmount } from '../domain/expense.js';
import type { DriveService } from '../services/drive.service.js';
import { extractExpenseDeterministically } from '../services/gemini.service.js';
import type { BotSession, SheetsService } from '../services/sheets.service.js';
import type {
  IncomingWhatsAppEvent,
  WhatsAppService,
} from '../services/whatsapp.service.js';
import { finalizeAndSaveExpense } from './quick-entry.flow.js';

export interface GuidedFlowDeps {
  readonly sheets: SheetsService;
  readonly drive: DriveService;
  readonly whatsapp: WhatsAppService;
  readonly now: Date;
}

export async function sendMainHelpMenu(
  deps: GuidedFlowDeps,
  to: string,
): Promise<void> {
  const forcedPeriod = await deps.sheets.getForcedPeriod();
  const activePeriod = resolveBillingPeriod({
    now: deps.now,
    forcedPeriod,
  });
  const snap = await deps.sheets.getPeriodBudgetSnapshot(activePeriod);

  const text = [
    `👋 *Control Personal de Gastos*`,
    `📅 *Periodo activo:* ${formatPeriodLabel(activePeriod)}${forcedPeriod ? ' _(adelantado manual)_' : ''}`,
    `💰 *Saldo Libre disponible:* *${formatCop(snap.pocketRemaining)}*`,
    '',
    '• *Modo rápido:* escribe ej. _"22k almuerzo rappi credito"_ o envía foto del recibo.',
    '• *Modo guiado:* toca *Nuevo gasto* o escribe *nuevo*.',
    '• *Ajustar saldo libre real:* toca *Saldo libre* o escribe *libre 450k*.',
    '• *Otros comandos:* *ultimos*, *resumen*, *iniciar mes*, *corte auto*.',
  ].join('\n');

  await deps.whatsapp.sendButtons(to, text, [
    { id: 'cmd:nuevo', title: '➕ Nuevo gasto' },
    { id: 'cmd:libre', title: '⚙️ Saldo libre' },
    { id: 'cmd:resumen', title: '📊 Resumen' },
  ]);
}

export async function startGuidedEntry(
  deps: GuidedFlowDeps,
  to: string,
): Promise<void> {
  await deps.sheets.saveSession({
    step: 'guided_category',
    updatedAtIso: deps.now.toISOString(),
    draft: {},
  });

  await deps.whatsapp.sendCategoryPickerList(
    to,
    '📋 *Nuevo gasto paso a paso*\nSelecciona la categoría _(o escribe "cancelar" para salir)_:',
    'guided_cat:',
  );
}

async function promptGuidedPaymentRoot(
  deps: GuidedFlowDeps,
  to: string,
  category: string,
  amount: number,
): Promise<void> {
  await deps.whatsapp.sendButtons(
    to,
    `💳 *${category}* por *${formatCop(amount)}*\n¿Cómo pagaste?\n1️⃣ Efectivo\n2️⃣ Tarjeta _(Nu, Glim, Bogotá, RappiCard, Lemon)_`,
    [
      { id: 'guided_pm_root:cash', title: '1️⃣ Efectivo' },
      { id: 'guided_pm_root:card', title: '2️⃣ Tarjeta' },
      { id: 'flow:cancel', title: '✖️ Cancelar' },
    ],
  );
}

export async function handleGuidedSessionEvent(
  deps: GuidedFlowDeps,
  session: BotSession,
  event: IncomingWhatsAppEvent,
): Promise<boolean> {
  const draft = session.draft ?? {};

  if (session.step === 'guided_category') {
    let rawChoice = '';
    if (
      event.kind === 'list_reply' &&
      event.rowId.startsWith('guided_cat:')
    ) {
      rawChoice = event.rowId.slice('guided_cat:'.length);
    } else if (event.kind === 'text') {
      rawChoice = event.text;
    }

    const cat = findCategoryByIdOrName(rawChoice);
    if (!cat) {
      // Si el usuario escribió ej. "Compra de monitor de 500 mil" o envió foto antes de elegir categoría,
      // guardamos monto + descripción + foto en el borrador para no perderlos ni pedirlos dos veces!
      if (event.kind === 'text' || event.kind === 'image') {
        const rawText = event.kind === 'text' ? event.text : event.caption;
        const extracted = extractExpenseDeterministically(rawText);
        const parsedAmount = parseCopAmount(rawText) ?? extracted.amount;
        const nextDraft = {
          ...draft,
          ...(parsedAmount ? { amount: parsedAmount } : {}),
          ...(rawText.trim()
            ? {
                description:
                  extracted.description !== extracted.category
                    ? extracted.description
                    : rawText.trim(),
              }
            : {}),
          ...(event.kind === 'image'
            ? { mediaId: event.mediaId, mimeType: event.mimeType }
            : {}),
        };

        await deps.sheets.saveSession({
          step: 'guided_category',
          updatedAtIso: deps.now.toISOString(),
          draft: nextDraft,
        });

        const capturedSummary = [
          nextDraft.description ? `*${nextDraft.description}*` : '',
          nextDraft.amount ? `por *${formatCop(nextDraft.amount)}*` : '',
        ]
          .filter(Boolean)
          .join(' ');

        await deps.whatsapp.sendCategoryPickerList(
          event.from,
          capturedSummary
            ? `📝 Guardé ${capturedSummary}.\nAhora toca *Elegir categoría* abajo para clasificarlo:`
            : '⚠️ Toca el botón *Elegir categoría* abajo para seleccionar una opción:',
          'guided_cat:',
        );
        return true;
      }

      await deps.whatsapp.sendCategoryPickerList(
        event.from,
        '⚠️ Elige una categoría válida del menú desplegable:',
        'guided_cat:',
      );
      return true;
    }

    const updatedDraft = { ...draft, category: cat.name };

    // Si ya había enviado monto (y foto) antes de elegir la categoría, avanzamos sin repetir preguntas!
    if (updatedDraft.amount) {
      if (updatedDraft.mediaId) {
        await deps.sheets.saveSession({
          step: 'guided_payment_root',
          updatedAtIso: deps.now.toISOString(),
          draft: updatedDraft,
        });
        await promptGuidedPaymentRoot(
          deps,
          event.from,
          cat.name,
          updatedDraft.amount,
        );
        return true;
      }

      await deps.sheets.saveSession({
        step: 'guided_details',
        updatedAtIso: deps.now.toISOString(),
        draft: updatedDraft,
      });
      await deps.whatsapp.sendButtons(
        event.from,
        `📷 *${cat.name}* · *${formatCop(updatedDraft.amount)}*${updatedDraft.description ? `\n📝 Detalle: _${updatedDraft.description}_` : ''}\n\nSi quieres adjunta la *foto del recibo*, o toca *Continuar* para elegir medio de pago:`,
        [
          { id: 'guided:skip_details', title: '⏭️ Continuar' },
          { id: 'flow:cancel', title: '✖️ Cancelar' },
        ],
      );
      return true;
    }

    await deps.sheets.saveSession({
      step: 'guided_amount',
      updatedAtIso: deps.now.toISOString(),
      draft: updatedDraft,
    });

    await deps.whatsapp.sendButtons(
      event.from,
      `💰 Categoría: *${cat.name}*\nEscribe el valor total en pesos _(ej. 22k o 22000, o envía la foto con el valor)_:`,
      [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
    );
    return true;
  }

  if (session.step === 'guided_amount') {
    // Si envía una foto con el precio en el comentario (ej. "Audífonos 980 mil"), toma monto + foto + detalle de una vez
    if (event.kind === 'image' && event.caption) {
      const extracted = extractExpenseDeterministically(event.caption);
      const parsedDirect = parseCopAmount(event.caption) ?? extracted.amount;
      if (parsedDirect) {
        const nextDraft = {
          ...draft,
          amount: parsedDirect,
          mediaId: event.mediaId,
          mimeType: event.mimeType,
          description:
            extracted.description !== extracted.category
              ? extracted.description
              : event.caption,
        };
        await deps.sheets.saveSession({
          step: 'guided_payment_root',
          updatedAtIso: deps.now.toISOString(),
          draft: nextDraft,
        });
        await promptGuidedPaymentRoot(
          deps,
          event.from,
          nextDraft.category ?? 'Otros / Imprevistos',
          parsedDirect,
        );
        return true;
      }
    }

    if (event.kind !== 'text') {
      await deps.whatsapp.sendButtons(
        event.from,
        '⚠️ Escribe el valor numérico del gasto en pesos _(ej. 22k o 22000)_:',
        [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
      );
      return true;
    }

    const amount =
      parseCopAmount(event.text) ??
      extractExpenseDeterministically(event.text).amount;
    if (!amount) {
      await deps.whatsapp.sendButtons(
        event.from,
        '⚠️ Monto no válido. Escribe un número positivo _(ej. 18.5k o 18500)_:',
        [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
      );
      return true;
    }

    await deps.sheets.saveSession({
      step: 'guided_details',
      updatedAtIso: deps.now.toISOString(),
      draft: { ...draft, amount },
    });

    await deps.whatsapp.sendButtons(
      event.from,
      `📷 Monto: *${formatCop(amount)}*\nEnvía una *descripción*, una *foto del recibo* (con o sin comentario) o toca *Sin detalle*:`,
      [
        { id: 'guided:skip_details', title: '⏭️ Sin detalle' },
        { id: 'flow:cancel', title: '✖️ Cancelar' },
      ],
    );
    return true;
  }

  if (session.step === 'guided_details') {
    let nextDraft = { ...draft };

    if (
      event.kind === 'button_reply' &&
      event.buttonId === 'guided:skip_details'
    ) {
      nextDraft = { ...draft, description: draft.description ?? '' };
    } else if (event.kind === 'image') {
      nextDraft = {
        ...draft,
        mediaId: event.mediaId,
        mimeType: event.mimeType,
        description: event.caption || draft.description || '',
      };
    } else if (event.kind === 'text') {
      nextDraft = {
        ...draft,
        description: event.text,
      };
    } else {
      return false;
    }

    await deps.sheets.saveSession({
      step: 'guided_payment_root',
      updatedAtIso: deps.now.toISOString(),
      draft: nextDraft,
    });

    await promptGuidedPaymentRoot(
      deps,
      event.from,
      nextDraft.category ?? 'Otros / Imprevistos',
      nextDraft.amount ?? 0,
    );
    return true;
  }

  if (session.step === 'guided_payment_root') {
    const isCash =
      (event.kind === 'button_reply' &&
        event.buttonId === 'guided_pm_root:cash') ||
      (event.kind === 'text' && /^(1|efectivo|cash)$/i.test(event.text.trim()));

    const isCard =
      (event.kind === 'button_reply' &&
        event.buttonId === 'guided_pm_root:card') ||
      (event.kind === 'text' && /^(2|tarjeta|card)$/i.test(event.text.trim()));

    if (isCash) {
      await finalizeAndSaveExpense({
        to: event.from,
        now: deps.now,
        sheets: deps.sheets,
        drive: deps.drive,
        whatsapp: deps.whatsapp,
        category: draft.category ?? 'Otros / Imprevistos',
        amount: draft.amount ?? 0,
        paymentMethod: 'Efectivo',
        description: draft.description ?? '',
        mediaIdToDownload: draft.mediaId,
      });
      return true;
    }

    if (isCard) {
      await deps.sheets.saveSession({
        step: 'guided_payment_issuer',
        updatedAtIso: deps.now.toISOString(),
        draft,
      });
      await deps.whatsapp.sendCardIssuerPickerList(
        event.from,
        '🏦 Selecciona con cuál tarjeta pagaste:',
        'guided_issuer:',
      );
      return true;
    }

    // Si escribió directo ej. "rappi credito" o "nu debito"
    if (event.kind === 'text') {
      const directPm = findPaymentMethod(event.text);
      if (directPm) {
        await finalizeAndSaveExpense({
          to: event.from,
          now: deps.now,
          sheets: deps.sheets,
          drive: deps.drive,
          whatsapp: deps.whatsapp,
          category: draft.category ?? 'Otros / Imprevistos',
          amount: draft.amount ?? 0,
          paymentMethod: directPm,
          description: draft.description ?? '',
          mediaIdToDownload: draft.mediaId,
        });
        return true;
      }
    }

    await promptGuidedPaymentRoot(
      deps,
      event.from,
      draft.category ?? 'Otros / Imprevistos',
      draft.amount ?? 0,
    );
    return true;
  }

  if (session.step === 'guided_payment_issuer') {
    let rawIssuer = '';
    if (
      event.kind === 'list_reply' &&
      event.rowId.startsWith('guided_issuer:')
    ) {
      rawIssuer = event.rowId.slice('guided_issuer:'.length);
    } else if (event.kind === 'text') {
      rawIssuer = event.text;
    }

    const issuer = findCardIssuer(rawIssuer);
    if (!issuer) {
      await deps.whatsapp.sendCardIssuerPickerList(
        event.from,
        '⚠️ Selecciona una de las 5 entidades de la lista:',
        'guided_issuer:',
      );
      return true;
    }

    await deps.sheets.saveSession({
      step: 'guided_payment_kind',
      updatedAtIso: deps.now.toISOString(),
      draft: { ...draft, selectedIssuerId: issuer.id },
    });

    await deps.whatsapp.sendButtons(
      event.from,
      `💳 Tarjeta *${issuer.name}*\n¿Fue compra a *Crédito* o *Débito*?`,
      [
        { id: `guided_kind:${issuer.id}:credit`, title: '💳 Crédito' },
        { id: `guided_kind:${issuer.id}:debit`, title: '💵 Débito' },
        { id: 'flow:cancel', title: '✖️ Cancelar' },
      ],
    );
    return true;
  }

  if (session.step === 'guided_payment_kind') {
    let kind: CardKind | null = null;
    let issuerId = draft.selectedIssuerId ?? 'nu';

    if (
      event.kind === 'button_reply' &&
      event.buttonId.startsWith('guided_kind:')
    ) {
      const [, btnIssuer = issuerId, btnKind = ''] = event.buttonId.split(':');
      const foundIssuer = findCardIssuer(btnIssuer);
      if (foundIssuer) issuerId = foundIssuer.id;
      if (btnKind === 'credit') kind = 'Crédito';
      if (btnKind === 'debit') kind = 'Débito';
    } else if (event.kind === 'text') {
      if (/^(credito|crédito|tc|1)$/i.test(event.text.trim())) kind = 'Crédito';
      if (/^(debito|débito|2)$/i.test(event.text.trim())) kind = 'Débito';
    }

    const issuer = findCardIssuer(issuerId);
    if (!kind || !issuer) {
      await deps.whatsapp.sendButtons(
        event.from,
        '⚠️ Elige si fue *Crédito* o *Débito*:',
        [
          { id: `guided_kind:${issuerId}:credit`, title: '💳 Crédito' },
          { id: `guided_kind:${issuerId}:debit`, title: '💵 Débito' },
        ],
      );
      return true;
    }

    await finalizeAndSaveExpense({
      to: event.from,
      now: deps.now,
      sheets: deps.sheets,
      drive: deps.drive,
      whatsapp: deps.whatsapp,
      category: draft.category ?? 'Otros / Imprevistos',
      amount: draft.amount ?? 0,
      paymentMethod: buildCardPaymentMethod(issuer.name, kind),
      description: draft.description ?? '',
      mediaIdToDownload: draft.mediaId,
    });
    return true;
  }

  return false;
}

export async function startConfigureFreePocket(
  deps: GuidedFlowDeps,
  to: string,
  inlineAmountText?: string,
): Promise<void> {
  const forcedPeriod = await deps.sheets.getForcedPeriod();
  const activePeriod = resolveBillingPeriod({
    now: deps.now,
    forcedPeriod,
  });

  if (inlineAmountText) {
    const parsed = parseCopAmount(inlineAmountText, { allowZero: true });
    if (parsed !== null) {
      const updatedSnap = await deps.sheets.setRealFreePocketRemaining(
        activePeriod,
        parsed,
      );
      await deps.sheets.clearSession();
      await deps.whatsapp.sendButtons(
        to,
        [
          `✅ *Saldo Libre real actualizado (${formatPeriodLabel(activePeriod)})*`,
          `• *Disponible real desde hoy:* *${formatCop(updatedSnap.pocketRemaining)}*`,
          `• *Gastado acumulado este mes:* ${formatCop(updatedSnap.pocketSpentDebit)}`,
          `• *Tope base en Excel:* ${formatCop(updatedSnap.pocketLimit)}`,
          '',
          '_A partir de ahora cada gasto en efectivo o débito se descontará de este valor real._',
        ].join('\n'),
        [
          { id: 'cmd:nuevo', title: '➕ Nuevo gasto' },
          { id: 'cmd:resumen', title: '📊 Resumen' },
        ],
      );
      return;
    }
  }

  const snap = await deps.sheets.getPeriodBudgetSnapshot(activePeriod);
  await deps.sheets.saveSession({
    step: 'configuring_free_pocket',
    updatedAtIso: deps.now.toISOString(),
    draft: {},
  });

  await deps.whatsapp.sendButtons(
    to,
    [
      `⚙️ *Configurar Saldo Libre Real (${formatPeriodLabel(activePeriod)})*`,
      `Actualmente en el bot figuran *${formatCop(snap.pocketRemaining)}* libres.`,
      '',
      'Escribe cuánto dinero tienes **realmente libre** en este momento _(ej. 450k, 450000 o 0)_:',
    ].join('\n'),
    [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
  );
}

export async function handleConfigureFreePocketInput(
  deps: GuidedFlowDeps,
  to: string,
  text: string,
): Promise<void> {
  const amount = parseCopAmount(text, { allowZero: true });
  if (amount === null) {
    await deps.whatsapp.sendButtons(
      to,
      '⚠️ Valor no válido. Escribe cuánto dinero tienes libre en pesos _(ej. 450k o 450000)_:',
      [{ id: 'flow:cancel', title: '✖️ Cancelar' }],
    );
    return;
  }

  await startConfigureFreePocket(deps, to, String(amount));
}

export async function promptEarlyMonthCutoff(
  deps: GuidedFlowDeps,
  to: string,
): Promise<void> {
  const natural = computeNaturalBillingPeriod(deps.now);
  const next = computeNextPeriod(natural);
  const currentForced = await deps.sheets.getForcedPeriod();

  const statusLine = currentForced
    ? `Actualmente tienes activo el adelanto manual hacia *${formatPeriodLabel(currentForced)}*.`
    : `Por fecha calendario hoy estarías en *${formatPeriodLabel(natural)}*.`;

  await deps.whatsapp.sendButtons(
    to,
    `🗓️ *Ajuste de Corte de Nómina*\n${statusLine}\n\n¿Te adelantaron el pago y quieres que los nuevos gastos entren ya a *${formatPeriodLabel(next)}*?`,
    [
      { id: `period_force:${next}`, title: `✅ Iniciar ${next}` },
      { id: 'period_force:auto', title: '🔄 Usar automático' },
      { id: 'flow:cancel', title: '✖️ Cancelar' },
    ],
  );
}

export async function applyPeriodOverrideChoice(
  deps: GuidedFlowDeps,
  to: string,
  target: string,
): Promise<void> {
  await deps.sheets.clearSession();

  if (target === 'auto') {
    await deps.sheets.setForcedPeriod(null);
    const natural = computeNaturalBillingPeriod(deps.now);
    await deps.whatsapp.sendText(
      to,
      `🔄 Corte restablecido a modo automático (día 28). Periodo actual: *${formatPeriodLabel(natural)}*.`,
    );
    return;
  }

  if (isValidPeriod(target)) {
    await deps.sheets.setForcedPeriod(target);
    await deps.whatsapp.sendText(
      to,
      `✅ ¡Listo! Iniciaste *${formatPeriodLabel(target)}* (${target}). Todos los gastos que registres desde ahora se cargarán a ese mes.`,
    );
  }
}

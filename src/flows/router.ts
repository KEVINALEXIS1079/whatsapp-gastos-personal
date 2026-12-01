import {
  handleDeleteExpense,
  handleEditCategoryApply,
  handleEditFieldSelection,
  handleEditSessionValueInput,
  handleListRecentExpenses,
  handlePaymentSwitchIssuerChoice,
  handlePaymentSwitchKindChoice,
  handlePaymentSwitchPrompt,
  handlePaymentSwitchRootChoice,
  handlePeriodSummary,
  handlePickExpenseFromList,
  handleStartEditMenu,
} from './edit-delete.flow.js';
import {
  applyPeriodOverrideChoice,
  handleConfigureFreePocketInput,
  handleGuidedSessionEvent,
  promptEarlyMonthCutoff,
  sendMainHelpMenu,
  startConfigureFreePocket,
  startGuidedEntry,
} from './guided-entry.flow.js';
import {
  handleMissingAmountReply,
  handleQuickImageEntry,
  handleQuickTextEntry,
} from './quick-entry.flow.js';
import type { DriveService } from '../services/drive.service.js';
import type { GeminiService } from '../services/gemini.service.js';
import type { SheetsService } from '../services/sheets.service.js';
import type {
  IncomingWhatsAppEvent,
  WhatsAppService,
} from '../services/whatsapp.service.js';

export interface RouterDependencies {
  readonly sheets: SheetsService;
  readonly drive: DriveService;
  readonly whatsapp: WhatsAppService;
  readonly gemini: GeminiService;
  readonly nowProvider?: () => Date;
}

export class MessageRouter {
  constructor(private readonly deps: RouterDependencies) {}

  private now(): Date {
    return this.deps.nowProvider ? this.deps.nowProvider() : new Date();
  }

  async handleEvent(event: IncomingWhatsAppEvent): Promise<void> {
    const now = this.now();
    const session = await this.deps.sheets.getSession(now);
    const baseDeps = {
      sheets: this.deps.sheets,
      drive: this.deps.drive,
      whatsapp: this.deps.whatsapp,
      now,
    };

    // 1. Global Cancel
    if (
      (event.kind === 'button_reply' && event.buttonId === 'flow:cancel') ||
      (event.kind === 'text' &&
        /^(cancelar|salir)$/i.test(event.text.trim()))
    ) {
      await this.deps.sheets.clearSession();
      await this.deps.whatsapp.sendText(
        event.from,
        '✅ Operación cancelada. Puedes enviarme un gasto directo (ej. *"22k almuerzo afuera"*), escribir *nuevo* o ajustar tu disponible con *libre*.',
      );
      return;
    }

    // 2. Interactive Button Callbacks
    if (event.kind === 'button_reply') {
      const id = event.buttonId;

      if (id === 'cmd:nuevo') {
        await startGuidedEntry(baseDeps, event.from);
        return;
      }
      if (id === 'cmd:libre') {
        await startConfigureFreePocket(baseDeps, event.from);
        return;
      }
      if (id === 'cmd:ultimos') {
        await handleListRecentExpenses(baseDeps, event.from);
        return;
      }
      if (id === 'cmd:resumen') {
        await handlePeriodSummary(baseDeps, event.from);
        return;
      }
      if (id.startsWith('period_force:')) {
        await applyPeriodOverrideChoice(
          baseDeps,
          event.from,
          id.slice('period_force:'.length),
        );
        return;
      }
      if (id.startsWith('edit:')) {
        await handleStartEditMenu(baseDeps, event.from, id.slice('edit:'.length));
        return;
      }
      if (id.startsWith('del:')) {
        await handleDeleteExpense(baseDeps, event.from, id.slice('del:'.length));
        return;
      }
      if (id.startsWith('pm:')) {
        await handlePaymentSwitchPrompt(
          baseDeps,
          event.from,
          id.slice('pm:'.length),
        );
        return;
      }
      if (id.startsWith('pm_root:')) {
        const [, expenseId = '', choice = ''] = id.split(':');
        await handlePaymentSwitchRootChoice(
          baseDeps,
          event.from,
          expenseId,
          choice,
        );
        return;
      }
      if (id.startsWith('pm_kind:')) {
        const [, expenseId = '', issuerId = '', kindCode = ''] = id.split(':');
        await handlePaymentSwitchKindChoice(
          baseDeps,
          event.from,
          expenseId,
          issuerId,
          kindCode,
        );
        return;
      }
    }

    // 3. Interactive List Callbacks
    if (event.kind === 'list_reply') {
      const rowId = event.rowId;

      if (rowId.startsWith('pick_exp:')) {
        await handlePickExpenseFromList(
          baseDeps,
          event.from,
          rowId.slice('pick_exp:'.length),
        );
        return;
      }

      if (rowId.startsWith('pm_issuer:')) {
        const [, expenseId = '', issuerId = ''] = rowId.split(':');
        await handlePaymentSwitchIssuerChoice(
          baseDeps,
          event.from,
          expenseId,
          issuerId,
        );
        return;
      }

      if (rowId.startsWith('ef:')) {
        const [, field = '', expenseId = ''] = rowId.split(':');
        if (
          field === 'amount' ||
          field === 'category' ||
          field === 'payment' ||
          field === 'description' ||
          field === 'period'
        ) {
          await handleEditFieldSelection(baseDeps, event.from, field, expenseId);
          return;
        }
      }

      if (rowId.startsWith('edit_cat:')) {
        const [, expenseId = '', categoryId = ''] = rowId.split(':');
        await handleEditCategoryApply(
          baseDeps,
          event.from,
          expenseId,
          categoryId,
        );
        return;
      }
    }

    // 4. Text Commands
    if (event.kind === 'text') {
      const rawTrimmed = event.text.trim();
      const normalizedCmd = rawTrimmed
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();

      if (/^(corte\s+auto|mes\s+auto)$/.test(normalizedCmd)) {
        await applyPeriodOverrideChoice(baseDeps, event.from, 'auto');
        return;
      }
      if (/^(iniciar\s+mes|adelantar\s+mes|corte)$/.test(normalizedCmd)) {
        await promptEarlyMonthCutoff(baseDeps, event.from);
        return;
      }
      if (/^(nuevo|gasto|registrar)$/.test(normalizedCmd)) {
        await startGuidedEntry(baseDeps, event.from);
        return;
      }

      const libreMatch =
        /^(?:libre|disponible|configurar|configurar\s+libre)(?:\s+(.+))?$/.exec(
          normalizedCmd,
        );
      if (libreMatch) {
        await startConfigureFreePocket(
          baseDeps,
          event.from,
          libreMatch[1]?.trim(),
        );
        return;
      }

      if (/^(ultimos|ultimo|historial)$/.test(normalizedCmd)) {
        await handleListRecentExpenses(baseDeps, event.from);
        return;
      }
      if (/^(resumen|saldo|bolsillo|estado)$/.test(normalizedCmd)) {
        await handlePeriodSummary(baseDeps, event.from);
        return;
      }
      if (/^(hola|menu|ayuda|help)$/.test(normalizedCmd)) {
        await sendMainHelpMenu(baseDeps, event.from);
        return;
      }
    }

    // 5. Active Multi-Step Sessions
    if (
      session.step === 'configuring_free_pocket' &&
      event.kind === 'text'
    ) {
      await handleConfigureFreePocketInput(baseDeps, event.from, event.text);
      return;
    }

    if (session.step === 'editing_enter_value') {
      const handled = await handleEditSessionValueInput(
        baseDeps,
        session,
        event,
      );
      if (handled) return;
    }

    if (session.step.startsWith('guided_')) {
      const handled = await handleGuidedSessionEvent(baseDeps, session, event);
      if (handled) return;
    }

    if (session.step === 'awaiting_missing_amount' && event.kind === 'text') {
      await handleMissingAmountReply(
        {
          ...baseDeps,
          gemini: this.deps.gemini,
        },
        event.from,
        session,
        event.text,
      );
      return;
    }

    // 6. Default Hybrid Quick Entry (Image or Free Text)
    if (event.kind === 'image') {
      await handleQuickImageEntry(
        {
          ...baseDeps,
          gemini: this.deps.gemini,
        },
        event.from,
        event.mediaId,
        event.caption,
      );
      return;
    }

    if (event.kind === 'text') {
      await handleQuickTextEntry(
        {
          ...baseDeps,
          gemini: this.deps.gemini,
        },
        event.from,
        event.text,
      );
    }
  }
}

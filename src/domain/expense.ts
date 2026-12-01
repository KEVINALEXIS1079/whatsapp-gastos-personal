import type {
  CategoryName,
  CategoryType,
  PaymentMethodName,
} from '../config/categories.js';
import { isCreditCardPayment } from '../config/categories.js';
import { formatPeriodLabel } from './billing-period.js';

export type ExpenseStatus = 'ACTIVO' | 'ELIMINADO';

export interface ExpenseRecord {
  readonly id: string;
  readonly timestampIso: string;
  readonly realDate: string;
  readonly period: string;
  readonly type: CategoryType;
  readonly category: CategoryName;
  readonly amount: number;
  readonly paymentMethod: PaymentMethodName;
  readonly description: string;
  readonly photoUrl: string;
  readonly driveFileId: string;
  readonly status: ExpenseStatus;
}

export type AlertLevel = 'OK' | 'WARN_80' | 'EXCEEDED_100';

export interface AlertEvaluation {
  readonly level: AlertLevel;
  readonly percentage: number;
  readonly remaining: number;
}

export interface PeriodBudgetSnapshot {
  readonly period: string;
  readonly pocketLimit: number;
  readonly pocketSpentDebit: number;
  readonly pocketRemaining: number;
  readonly antSpentDebit: number;
  readonly emergencySpentDebit: number;
  readonly variableSpentDebit: number;
  readonly variableLimits: Readonly<Partial<Record<CategoryName, number>>>;
  readonly categorySpentDebit: Readonly<Partial<Record<CategoryName, number>>>;
  readonly creditSpentByMethod: Readonly<
    Partial<Record<PaymentMethodName, number>>
  >;
  readonly totalCreditSpent: number;
}

/**
 * Convierte montos escritos en formatos cotidianos de Colombia a enteros COP.
 * Ejemplos válidos: "22000", "$22.000", "22k", "22.5k", "22,5k", "22 mil", "980 mil", "$ 1.254.000"
 */
export function parseCopAmount(
  raw: string | number,
  options?: { allowZero?: boolean },
): number | null {
  const allowZero = options?.allowZero ?? false;

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    if (allowZero ? raw < 0 : raw <= 0) return null;
    return Math.round(raw);
  }

  const cleaned = raw
    .toLowerCase()
    .replace(/\bcop\b/g, '')
    .replace(/\bpesos\b/g, '')
    .replace(/\$/g, '')
    .trim();

  if (!cleaned || cleaned.startsWith('-')) return null;

  if (allowZero && /^0+$/.test(cleaned)) {
    return 0;
  }

  // Caso multiplicador "k" o "mil": ej. "22k", "22.5k", "980 mil"
  const shorthandMatch = /^(\d+(?:[.,]\d+)?)\s*(k|mil)\b/i.exec(cleaned);
  if (shorthandMatch?.[1]) {
    const base = Number(shorthandMatch[1].replace(',', '.'));
    if (!Number.isFinite(base) || base <= 0) return null;
    return Math.round(base * 1000);
  }

  // Caso numérico con separadores de miles ("22.000" o "1,254,000" o "22000")
  if (!/^\d[\d.,\s]*$/.test(cleaned)) {
    return null;
  }

  const digitsOnly = cleaned.replace(/[.,\s]/g, '');
  if (!/^\d+$/.test(digitsOnly)) return null;

  const value = Number(digitsOnly);
  if (!Number.isSafeInteger(value)) return null;
  if (allowZero ? value < 0 : value <= 0) return null;
  return value;
}

export function formatCop(amount: number): string {
  const rounded = Math.round(amount);
  const absFormatted = Math.abs(rounded)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return rounded < 0 ? `-$${absFormatted}` : `$${absFormatted}`;
}

export function generateExpenseId(
  period: string,
  sequenceNumber: number,
): string {
  const compactPeriod = period.replace('-', '');
  const seq = String(Math.max(1, sequenceNumber)).padStart(4, '0');
  return `G-${compactPeriod}-${seq}`;
}

export function evaluateBudgetAlert(input: {
  readonly spent: number;
  readonly limit: number;
}): AlertEvaluation {
  const { spent, limit } = input;
  const remaining = limit - spent;

  if (limit <= 0) {
    return {
      level: spent > 0 ? 'EXCEEDED_100' : 'OK',
      percentage: spent > 0 ? 100 : 0,
      remaining,
    };
  }

  const percentage = Math.round((spent / limit) * 100);
  if (spent > limit) {
    return { level: 'EXCEEDED_100', percentage, remaining };
  }
  if (percentage >= 80) {
    return { level: 'WARN_80', percentage, remaining };
  }
  return { level: 'OK', percentage, remaining };
}

function alertBadge(level: AlertLevel): string {
  switch (level) {
    case 'OK':
      return '🟢';
    case 'WARN_80':
      return '🟡';
    case 'EXCEEDED_100':
      return '🔴';
  }
}

export function formatExpenseConfirmationMessage(
  expense: ExpenseRecord,
  snapshot: PeriodBudgetSnapshot,
  heading: string = '✅ *Gasto registrado*',
): string {
  const typeIcon =
    expense.type === 'EMERGENCIA'
      ? '🚨 Emergencia'
      : expense.type === 'HORMIGA'
        ? '🐜 Hormiga'
        : '📋 Variable';

  const lines: string[] = [
    `${heading} (${expense.id})`,
    `• *Tipo:* ${typeIcon}`,
    `• *Categoría:* ${expense.category}`,
    `• *Monto:* ${formatCop(expense.amount)}`,
    `• *Medio:* ${expense.paymentMethod}`,
    `• *Periodo:* ${formatPeriodLabel(expense.period)}`,
  ];

  if (expense.description) {
    lines.push(`• *Detalle:* ${expense.description}`);
  }
  if (expense.photoUrl) {
    lines.push(`• *Recibo:* 📎 Guardado en Drive`);
  }

  lines.push('');

  if (isCreditCardPayment(expense.paymentMethod)) {
    const cardTotal =
      snapshot.creditSpentByMethod[expense.paymentMethod] ?? expense.amount;
    lines.push(
      `💳 *Acumulado ${expense.paymentMethod}:* ${formatCop(cardTotal)} _(crédito: no descuenta tu saldo libre hoy)_`,
    );
  } else if (expense.type === 'VARIABLE') {
    const catLimit = snapshot.variableLimits[expense.category] ?? 0;
    const catSpent = snapshot.categorySpentDebit[expense.category] ?? 0;
    const catAlert = evaluateBudgetAlert({ spent: catSpent, limit: catLimit });
    lines.push(
      `${alertBadge(catAlert.level)} *${expense.category}:* ${formatCop(catSpent)} / ${formatCop(catLimit)} (${catAlert.percentage}%)`,
    );
  }

  const pocketAlert = evaluateBudgetAlert({
    spent: snapshot.pocketSpentDebit,
    limit: snapshot.pocketLimit,
  });

  lines.push(
    `${alertBadge(pocketAlert.level)} *Saldo Libre disponible:* te quedan *${formatCop(pocketAlert.remaining)}* de ${formatCop(snapshot.pocketLimit)}`,
  );

  if (pocketAlert.level === 'WARN_80') {
    lines.push(
      `⚠️ _Ojo: ya consumiste el ${pocketAlert.percentage}% de tu Saldo Libre del mes._`,
    );
  } else if (pocketAlert.level === 'EXCEEDED_100') {
    lines.push(
      `🚨 _Alerta: superaste tu Saldo Libre por ${formatCop(Math.abs(pocketAlert.remaining))}._`,
    );
  }

  return lines.join('\n');
}

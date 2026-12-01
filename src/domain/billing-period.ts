export const COLOMBIA_TIMEZONE = 'America/Bogota';
export const DEFAULT_CUTOFF_DAY = 28;

const SPANISH_MONTHS: readonly string[] = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export interface ColombiaDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly isoDate: string;
  readonly bogotaIsoTimestamp: string;
}

export interface BillingPeriodInput {
  readonly now: Date;
  readonly cutoffDay?: number;
  readonly forcedPeriod?: string | null;
}

export function isValidPeriod(period: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period);
}

export function getColombiaDateParts(date: Date): ColombiaDateParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: COLOMBIA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '00';

  const yearStr = read('year');
  const monthStr = read('month');
  const dayStr = read('day');
  const hourStr = read('hour');
  const minuteStr = read('minute');
  const secondStr = read('second');

  const isoDate = `${yearStr}-${monthStr}-${dayStr}`;
  // Colombia is permanently UTC-05:00 (no DST)
  const bogotaIsoTimestamp = `${isoDate}T${hourStr}:${minuteStr}:${secondStr}-05:00`;

  return {
    year: Number(yearStr),
    month: Number(monthStr),
    day: Number(dayStr),
    isoDate,
    bogotaIsoTimestamp,
  };
}

export function computeNaturalBillingPeriod(
  now: Date,
  cutoffDay: number = DEFAULT_CUTOFF_DAY,
): string {
  const { year, month, day } = getColombiaDateParts(now);

  if (day < cutoffDay) {
    return `${year}-${String(month).padStart(2, '0')}`;
  }

  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

/**
 * Calcula el periodo contable (YYYY-MM) en zona horaria America/Bogota.
 * Si hay un `forcedPeriod` futuro (por adelanto de nómina en fin de semana), lo usa;
 * si el periodo natural ya alcanzó o superó `forcedPeriod`, usa el natural automáticamente.
 */
export function resolveBillingPeriod({
  now,
  cutoffDay = DEFAULT_CUTOFF_DAY,
  forcedPeriod = null,
}: BillingPeriodInput): string {
  const natural = computeNaturalBillingPeriod(now, cutoffDay);

  if (forcedPeriod && isValidPeriod(forcedPeriod) && forcedPeriod > natural) {
    return forcedPeriod;
  }

  return natural;
}

export function computeNextPeriod(period: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  if (!match) {
    throw new Error(`Formato de periodo inválido: ${period}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}

export function formatPeriodLabel(period: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  if (!match) return period;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const monthName = SPANISH_MONTHS[monthIndex] ?? period;
  return `${monthName} ${year}`;
}

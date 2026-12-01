import { google, type sheets_v4 } from 'googleapis';
import {
  ALL_CATEGORIES,
  ALL_PAYMENT_METHODS,
  ANT_CATEGORIES,
  CREDIT_PAYMENT_METHODS,
  DEFAULT_PAYMENT_METHOD,
  EMERGENCY_CATEGORIES,
  VARIABLE_CATEGORIES,
  findCategoryByIdOrName,
  findPaymentMethod,
  isCreditCardPayment,
  type CardIssuerId,
  type CategoryName,
  type CategoryType,
  type PaymentMethodName,
} from '../config/categories.js';
import {
  createGoogleAuthClient,
  type GoogleAuthCredentials,
} from '../config/google-auth.js';
import { getColombiaDateParts } from '../domain/billing-period.js';
import {
  generateExpenseId,
  type ExpenseRecord,
  type ExpenseStatus,
  type PeriodBudgetSnapshot,
} from '../domain/expense.js';
import { sanitizeSpreadsheetText } from '../security/hardening.js';

export const MOVIMIENTOS_SHEET = 'Movimientos';
export const DASHBOARD_SHEET = '📊 Dashboard';
export const PRESUPUESTO_2026_SHEET = 'Presupuesto 2026';
export const PRESUPUESTO_2027_SHEET = 'Presupuesto 2027';
export const CONFIG_BOT_SHEET = '_ConfigBot';

export type CellValue = string | number;
export type WriteInputMode = 'RAW' | 'USER_ENTERED';

export interface SheetsGateway {
  listSheetTitles(): Promise<string[]>;
  createSheet(title: string, hidden?: boolean): Promise<void>;
  readRange(sheetTitle: string, a1Range: string): Promise<string[][]>;
  writeRange(
    sheetTitle: string,
    startCell: string,
    values: CellValue[][],
    inputMode?: WriteInputMode,
  ): Promise<void>;
  appendRow(
    sheetTitle: string,
    values: CellValue[],
    inputMode?: WriteInputMode,
  ): Promise<void>;
}

export class GoogleSheetsGateway implements SheetsGateway {
  private readonly sheets;
  private readonly spreadsheetId: string;

  constructor(
    params:
      | {
          credentials: GoogleAuthCredentials;
          spreadsheetId: string;
        }
      | {
          clientEmail: string;
          privateKey: string;
          spreadsheetId: string;
        },
  ) {
    const creds: GoogleAuthCredentials =
      'credentials' in params
        ? params.credentials
        : {
            kind: 'service_account',
            clientEmail: params.clientEmail,
            privateKey: params.privateKey,
          };
    const auth = createGoogleAuthClient(creds, [
      'https://www.googleapis.com/auth/spreadsheets',
    ]);
    this.sheets = google.sheets({ version: 'v4', auth });
    this.spreadsheetId = params.spreadsheetId;
  }

  getSheetsClient(): sheets_v4.Sheets {
    return this.sheets;
  }

  getSpreadsheetId(): string {
    return this.spreadsheetId;
  }

  async listSheetTitles(): Promise<string[]> {
    const res = await this.sheets.spreadsheets.get({
      spreadsheetId: this.spreadsheetId,
      fields: 'sheets.properties.title',
    });
    return (
      res.data.sheets
        ?.map((s) => s.properties?.title)
        .filter((t): t is string => Boolean(t)) ?? []
    );
  }

  async createSheet(title: string, hidden: boolean = false): Promise<void> {
    await this.sheets.spreadsheets.batchUpdate({
      spreadsheetId: this.spreadsheetId,
      requestBody: {
        requests: [
          {
            addSheet: {
              properties: {
                title,
                hidden,
              },
            },
          },
        ],
      },
    });
  }

  async readRange(sheetTitle: string, a1Range: string): Promise<string[][]> {
    const res = await this.sheets.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `'${sheetTitle}'!${a1Range}`,
      valueRenderOption: 'UNFORMATTED_VALUE',
    });
    const rows = res.data.values ?? [];
    return rows.map((row) => row.map((cell) => String(cell ?? '')));
  }

  async writeRange(
    sheetTitle: string,
    startCell: string,
    values: CellValue[][],
    inputMode: WriteInputMode = 'RAW',
  ): Promise<void> {
    await this.sheets.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range: `'${sheetTitle}'!${startCell}`,
      valueInputOption: inputMode,
      requestBody: { values },
    });
  }

  async appendRow(
    sheetTitle: string,
    values: CellValue[],
    inputMode: WriteInputMode = 'RAW',
  ): Promise<void> {
    await this.sheets.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `'${sheetTitle}'!A:L`,
      valueInputOption: inputMode,
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [values] },
    });
  }
}

function columnLettersToIndex(letters: string): number {
  let idx = 0;
  for (const ch of letters.toUpperCase()) {
    idx = idx * 26 + (ch.charCodeAt(0) - 64);
  }
  return idx - 1;
}

function parseCellCoord(cell: string): { col: number; row: number } {
  const match = /^([A-Z]+)(\d+)?$/i.exec(cell.trim());
  if (!match?.[1]) {
    return { col: 0, row: 0 };
  }
  const col = columnLettersToIndex(match[1]);
  const row = match[2] ? Number(match[2]) - 1 : 0;
  return { col, row };
}

function maybeCoerceUserEnteredValue(
  val: CellValue,
  simulate: boolean,
): string {
  const str = String(val ?? '');
  if (!simulate) return str;
  if (str.startsWith("'")) return str.slice(1);
  if (/^\d{4}-\d{2}$/.test(str)) {
    const [y = 2026, m = 1] = str.split('-').map(Number);
    const utcMs = Date.UTC(y, m - 1, 1);
    const epochMs = Date.UTC(1899, 11, 30);
    return String(Math.round((utcMs - epochMs) / 86400000));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y = 2026, m = 1, d = 1] = str.split('-').map(Number);
    const utcMs = Date.UTC(y, m - 1, d);
    const epochMs = Date.UTC(1899, 11, 30);
    return String(Math.round((utcMs - epochMs) / 86400000));
  }
  return str;
}

export class InMemorySheetsGateway implements SheetsGateway {
  private readonly store = new Map<string, string[][]>();
  private readonly simulateCoercion: boolean;

  constructor(opts?: { simulateUserEnteredDateCoercion?: boolean }) {
    this.simulateCoercion = opts?.simulateUserEnteredDateCoercion ?? false;
  }

  hasSheet(title: string): boolean {
    return this.store.has(title);
  }

  async listSheetTitles(): Promise<string[]> {
    return Array.from(this.store.keys());
  }

  async createSheet(title: string, _hidden?: boolean): Promise<void> {
    if (!this.store.has(title)) {
      this.store.set(title, []);
    }
  }

  async readRange(sheetTitle: string, a1Range: string): Promise<string[][]> {
    const grid = this.store.get(sheetTitle) ?? [];
    const [startStr = 'A1', endStr] = a1Range.split(':');
    const start = parseCellCoord(startStr);
    if (!endStr) {
      const row = grid[start.row] ?? [];
      return [[row[start.col] ?? '']];
    }

    const hasExplicitEndRow = /\d+$/.test(endStr);
    const end = parseCellCoord(endStr);
    const maxRow = hasExplicitEndRow ? end.row : grid.length - 1;
    const result: string[][] = [];

    for (let r = start.row; r <= maxRow; r++) {
      const sourceRow = grid[r];
      if (!sourceRow) {
        if (hasExplicitEndRow) result.push([]);
        continue;
      }
      result.push(sourceRow.slice(start.col, end.col + 1).map((c) => c ?? ''));
    }
    return result;
  }

  async writeRange(
    sheetTitle: string,
    startCell: string,
    values: CellValue[][],
    inputMode: WriteInputMode = 'RAW',
  ): Promise<void> {
    if (!this.store.has(sheetTitle)) {
      this.store.set(sheetTitle, []);
    }
    const grid = this.store.get(sheetTitle)!;
    const start = parseCellCoord(startCell);
    const shouldCoerce = this.simulateCoercion && inputMode === 'USER_ENTERED';

    for (let r = 0; r < values.length; r++) {
      const targetRowIdx = start.row + r;
      while (grid.length <= targetRowIdx) {
        grid.push([]);
      }
      const targetRow = grid[targetRowIdx]!;
      const sourceRow = values[r] ?? [];
      for (let c = 0; c < sourceRow.length; c++) {
        const targetColIdx = start.col + c;
        while (targetRow.length <= targetColIdx) {
          targetRow.push('');
        }
        targetRow[targetColIdx] = maybeCoerceUserEnteredValue(
          sourceRow[c] ?? '',
          shouldCoerce,
        );
      }
    }
  }

  async appendRow(
    sheetTitle: string,
    values: CellValue[],
    inputMode: WriteInputMode = 'RAW',
  ): Promise<void> {
    if (!this.store.has(sheetTitle)) {
      this.store.set(sheetTitle, []);
    }
    const grid = this.store.get(sheetTitle)!;
    const shouldCoerce = this.simulateCoercion && inputMode === 'USER_ENTERED';
    grid.push(
      values.map((v) => maybeCoerceUserEnteredValue(v, shouldCoerce)),
    );
  }
}

export interface SessionDraft {
  category?: CategoryName;
  amount?: number;
  paymentMethod?: PaymentMethodName;
  selectedIssuerId?: CardIssuerId;
  description?: string;
  mediaId?: string;
  mimeType?: string;
  periodOverride?: string;
  editingExpenseId?: string;
  editingField?: 'amount' | 'category' | 'description' | 'period';
  candidateNextPeriod?: string;
}

export type SessionStep =
  | 'idle'
  | 'guided_category'
  | 'guided_amount'
  | 'guided_details'
  | 'guided_payment_root'
  | 'guided_payment_issuer'
  | 'guided_payment_kind'
  | 'awaiting_missing_amount'
  | 'editing_select_field'
  | 'editing_enter_value'
  | 'editing_payment_issuer'
  | 'editing_payment_kind'
  | 'configuring_free_pocket'
  | 'confirm_period_override';

export interface BotSession {
  readonly step: SessionStep;
  readonly updatedAtIso: string;
  readonly draft?: SessionDraft;
}

export interface CreateExpenseInput {
  readonly now?: Date;
  readonly period: string;
  readonly category: CategoryName;
  readonly amount: number;
  readonly paymentMethod?: PaymentMethodName;
  readonly description?: string;
  readonly photoUrl?: string;
  readonly driveFileId?: string;
}

export interface UpdateExpensePatch {
  readonly period?: string;
  readonly category?: CategoryName;
  readonly amount?: number;
  readonly paymentMethod?: PaymentMethodName;
  readonly description?: string;
  readonly photoUrl?: string;
  readonly driveFileId?: string;
}

const DEFAULT_VARIABLE_2026: Readonly<Record<CategoryName, number>> = {
  Aseo: 100000,
  'Alimentación / Mercado': 400000,
  Peluquería: 80000,
  'Almuerzo Jueves': 150000,
  'Gasolina Moto': 80000,
  'Comida fuera / Cafés': 0,
  'Transporte extra': 0,
  'Antojos / Salidas': 0,
  'Otros / Imprevistos': 0,
  'Emergencia / Salud': 0,
};

const DEFAULT_VARIABLE_2027: Readonly<Record<CategoryName, number>> = {
  Aseo: 100000,
  'Alimentación / Mercado': 400000,
  Peluquería: 80000,
  'Almuerzo Jueves': 100000,
  'Gasolina Moto': 80000,
  'Comida fuera / Cafés': 0,
  'Transporte extra': 0,
  'Antojos / Salidas': 0,
  'Otros / Imprevistos': 0,
  'Emergencia / Salud': 0,
};

const DEFAULT_POCKET_BY_PERIOD: Readonly<Record<string, number>> = {
  '2026-09': 500000,
  '2026-10': 500000,
  '2026-11': 500000,
  '2026-12': 500000,
};

const DEFAULT_POCKET_2027 = 500000;

function indexToColLetter(index: number): string {
  let n = index + 1;
  let str = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    str = String.fromCharCode(65 + rem) + str;
    n = Math.floor((n - 1) / 26);
  }
  return str;
}

/**
 * "<>*Crédito" suma Efectivo + todas las tarjetas Débito (Nu Débito, Glim Débito, etc.)
 * excluyendo únicamente las compras a Crédito.
 */
function sumifsDebitOrCashCategoryFormula(
  period: string,
  category: string,
): string {
  return `=SUMIFS('${MOVIMIENTOS_SHEET}'!$G:$G, '${MOVIMIENTOS_SHEET}'!$D:$D, "${period}", '${MOVIMIENTOS_SHEET}'!$F:$F, "${category}", '${MOVIMIENTOS_SHEET}'!$H:$H, "<>*Crédito", '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`;
}

function sumifsDebitOrCashTypeFormula(
  period: string,
  type: CategoryType,
): string {
  return `=SUMIFS('${MOVIMIENTOS_SHEET}'!$G:$G, '${MOVIMIENTOS_SHEET}'!$D:$D, "${period}", '${MOVIMIENTOS_SHEET}'!$E:$E, "${type}", '${MOVIMIENTOS_SHEET}'!$H:$H, "<>*Crédito", '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`;
}

function sumifsPaymentFormula(period: string, paymentMethod: string): string {
  return `=SUMIFS('${MOVIMIENTOS_SHEET}'!$G:$G, '${MOVIMIENTOS_SHEET}'!$D:$D, "${period}", '${MOVIMIENTOS_SHEET}'!$H:$H, "${paymentMethod}", '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`;
}

function dashboardPeriodFilterExpr(): string {
  return 'IF($B$2="TODOS","*",$B$2)';
}

export function buildDashboardGrid(defaultPeriod: string = 'TODOS'): CellValue[][] {
  const periodCellValue = /^\d{4}-\d{2}$/.test(defaultPeriod)
    ? `'${defaultPeriod}`
    : 'TODOS';
  const periodFilter = dashboardPeriodFilterExpr();

  const rows: CellValue[][] = [
    [
      '📊 DASHBOARD FINANCIERO - CONTROL DE GASTOS WHATSAPP',
      '',
      '',
      '',
      '',
      '',
    ],
    [
      'Periodo a consultar:',
      periodCellValue,
      '👈 Selecciona un periodo (ej. 2026-11) o TODOS para ver el acumulado histórico',
      '',
      '',
      '',
    ],
    ['', '', '', '', '', ''],
    [
      '1. RESUMEN POR TIPO DE GASTO (HORMIGA VS. EMERGENCIA VS. VARIABLE)',
      '',
      '',
      '',
      '',
      '',
    ],
    [
      'Tipo de Gasto',
      'Efectivo + Débito',
      'Tarjeta Crédito',
      'Total General',
      '# Movimientos',
      '% del Total',
    ],
  ];

  const typesOrder: readonly CategoryType[] = [
    'HORMIGA',
    'EMERGENCIA',
    'VARIABLE',
  ];

  for (const t of typesOrder) {
    const r = rows.length + 1; // Filas 6, 7 y 8 (1-based)
    rows.push([
      t,
      `=SUMIFS('${MOVIMIENTOS_SHEET}'!$G:$G, '${MOVIMIENTOS_SHEET}'!$D:$D, ${periodFilter}, '${MOVIMIENTOS_SHEET}'!$E:$E, "${t}", '${MOVIMIENTOS_SHEET}'!$H:$H, "<>*Crédito", '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`,
      `=SUMIFS('${MOVIMIENTOS_SHEET}'!$G:$G, '${MOVIMIENTOS_SHEET}'!$D:$D, ${periodFilter}, '${MOVIMIENTOS_SHEET}'!$E:$E, "${t}", '${MOVIMIENTOS_SHEET}'!$H:$H, "*Crédito", '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`,
      `=B${r}+C${r}`,
      `=COUNTIFS('${MOVIMIENTOS_SHEET}'!$D:$D, ${periodFilter}, '${MOVIMIENTOS_SHEET}'!$E:$E, "${t}", '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`,
      `=IF($D$9>0, D${r}/$D$9, 0)`,
    ]);
  }

  // Fila 9: Total por Tipo
  rows.push([
    'TOTAL PERÍODO',
    '=SUM(B6:B8)',
    '=SUM(C6:C8)',
    '=SUM(D6:D8)',
    '=SUM(E6:E8)',
    '=IF(D9>0, 1, 0)',
  ]);

  // Fila 10 vacía, Fila 11 título, Fila 12 cabeceras Categorías
  rows.push(['', '', '', '', '', '']);
  rows.push(['2. TOTALES POR CATEGORÍA', '', '', '', '', '']);
  rows.push([
    'Categoría',
    'Tipo',
    'Efectivo + Débito',
    'Tarjeta Crédito',
    'Total Categoría',
    '% del Total',
  ]);

  const catStartRow = rows.length + 1; // Fila 13
  const catTotalRow = catStartRow + ALL_CATEGORIES.length; // Fila 23

  for (const cat of ALL_CATEGORIES) {
    const r = rows.length + 1;
    rows.push([
      cat.name,
      cat.type,
      `=SUMIFS('${MOVIMIENTOS_SHEET}'!$G:$G, '${MOVIMIENTOS_SHEET}'!$D:$D, ${periodFilter}, '${MOVIMIENTOS_SHEET}'!$F:$F, $A${r}, '${MOVIMIENTOS_SHEET}'!$H:$H, "<>*Crédito", '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`,
      `=SUMIFS('${MOVIMIENTOS_SHEET}'!$G:$G, '${MOVIMIENTOS_SHEET}'!$D:$D, ${periodFilter}, '${MOVIMIENTOS_SHEET}'!$F:$F, $A${r}, '${MOVIMIENTOS_SHEET}'!$H:$H, "*Crédito", '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`,
      `=C${r}+D${r}`,
      `=IF($E$${catTotalRow}>0, E${r}/$E$${catTotalRow}, 0)`,
    ]);
  }

  const catEndRow = catTotalRow - 1; // Fila 22
  rows.push([
    'TOTAL CATEGORÍAS',
    '',
    `=SUM(C${catStartRow}:C${catEndRow})`,
    `=SUM(D${catStartRow}:D${catEndRow})`,
    `=SUM(E${catStartRow}:E${catEndRow})`,
    `=IF(E${catTotalRow}>0, 1, 0)`,
  ]);

  // Fila 24 vacía, Fila 25 título, Fila 26 cabeceras Medios de Pago
  rows.push(['', '', '', '', '', '']);
  rows.push([
    '3. TOTALES POR MEDIO DE PAGO (EFECTIVO Y TARJETAS)',
    '',
    '',
    '',
    '',
    '',
  ]);
  rows.push([
    'Medio de Pago',
    'Modalidad',
    'Total Gastado',
    '# Usos',
    '% del Total',
    '',
  ]);

  const pmStartRow = rows.length + 1; // Fila 27
  const pmTotalRow = pmStartRow + ALL_PAYMENT_METHODS.length; // Fila 38

  for (const pm of ALL_PAYMENT_METHODS) {
    const r = rows.length + 1;
    const modality =
      pm === 'Efectivo'
        ? 'Efectivo'
        : isCreditCardPayment(pm)
          ? 'Crédito'
          : 'Débito';
    rows.push([
      pm,
      modality,
      `=SUMIFS('${MOVIMIENTOS_SHEET}'!$G:$G, '${MOVIMIENTOS_SHEET}'!$D:$D, ${periodFilter}, '${MOVIMIENTOS_SHEET}'!$H:$H, $A${r}, '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`,
      `=COUNTIFS('${MOVIMIENTOS_SHEET}'!$D:$D, ${periodFilter}, '${MOVIMIENTOS_SHEET}'!$H:$H, $A${r}, '${MOVIMIENTOS_SHEET}'!$L:$L, "ACTIVO")`,
      `=IF($C$${pmTotalRow}>0, C${r}/$C$${pmTotalRow}, 0)`,
      '',
    ]);
  }

  const pmEndRow = pmTotalRow - 1; // Fila 37
  rows.push([
    'TOTAL MEDIOS DE PAGO',
    '',
    `=SUM(C${pmStartRow}:C${pmEndRow})`,
    `=SUM(D${pmStartRow}:D${pmEndRow})`,
    `=IF(C${pmTotalRow}>0, 1, 0)`,
    '',
  ]);

  return rows;
}

export function buildBudget2026Grid(): CellValue[][] {
  const periods = ['2026-09', '2026-10', '2026-11', '2026-12'] as const;
  const rows: CellValue[][] = [
    ['Año 2026 - Presupuesto Base vs Ejecución Real WhatsApp', '', '', '', ''],
    ['Periodo Código', ...periods.map((p) => `'${p}`)],
    ['Concepto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'],
    ['INGRESOS (PLANTILLA EDITABLE EN TU GOOGLE SHEET)', '', '', '', ''],
    ['Ingreso Neto Mensual', 2500000, 2500000, 2500000, 2500000],
    ['', '', '', '', ''],
    ['GASTOS VARIABLES / ESTILO DE VIDA (TOPE PRESUPUESTADO)', '', '', '', ''],
    ['Aseo', 100000, 100000, 100000, 100000],
    ['Alimentación / Mercado', 400000, 400000, 400000, 400000],
    ['Ahorro Programado', 300000, 300000, 300000, 300000],
    ['Provisión Anual', 70000, 70000, 70000, 70000],
    ['Peluquería', 80000, 80000, 80000, 80000],
    ['Almuerzo Jueves', 150000, 150000, 150000, 150000],
    ['GASTOS FIJOS', '', '', '', ''],
    ['Energía', 150000, 150000, 150000, 150000],
    ['Agua', 50000, 50000, 50000, 50000],
    ['Internet Hogar', 80000, 80000, 80000, 80000],
    ['Plan Celular', 50000, 50000, 50000, 50000],
    ['Gasolina Moto', 80000, 80000, 80000, 80000],
    ['SUSCRIPCIONES Y COMPROMISOS', '', '', '', ''],
    ['Herramientas IA / Productividad', 50000, 50000, 50000, 50000],
    ['Almacenamiento Nube', 40000, 40000, 40000, 40000],
    ['Entretenimiento / Streaming', 30000, 30000, 30000, 30000],
    ['Música / Video', 20000, 20000, 20000, 20000],
    ['Cuota Tarjeta Principal', 150000, 150000, 150000, 150000],
    ['Cuota Tarjeta Secundaria', 50000, 50000, 50000, 50000],
    ['Fondo Reserva / Hogar', 100000, 100000, 100000, 100000],
    ['Cuota Equipamiento', 50000, 50000, 50000, 50000],
    ['TOTAL GASTOS PLANIFICADOS', 2000000, 2000000, 2000000, 2000000],
    ['BOLSILLO LIBRE INICIAL (DISPONIBLE MENSUAL)', 500000, 500000, 500000, 500000],
    ['', '', '', '', ''],
    ['CONTROL EN VIVO WHATSAPP (GASTADO REAL EFECTIVO + DÉBITO)', '', '', '', ''],
  ];

  for (const cat of VARIABLE_CATEGORIES) {
    rows.push([
      `Real: ${cat.name}`,
      ...periods.map((p) => sumifsDebitOrCashCategoryFormula(p, cat.name)),
    ]);
  }
  rows.push([
    'TOTAL GASTOS VARIABLES (EFECTIVO + DÉBITO)',
    ...periods.map((p) => sumifsDebitOrCashTypeFormula(p, 'VARIABLE')),
  ]);

  rows.push(['', '', '', '', '']);
  rows.push(['DETALLE GASTOS HORMIGA (CONTRA SALDO LIBRE)', '', '', '', '']);
  for (const cat of ANT_CATEGORIES) {
    rows.push([
      `Hormiga: ${cat.name}`,
      ...periods.map((p) => sumifsDebitOrCashCategoryFormula(p, cat.name)),
    ]);
  }

  const totalAntRowNumber = rows.length + 1;
  rows.push([
    'TOTAL GASTOS HORMIGA (EFECTIVO + DÉBITO)',
    ...periods.map((p) => sumifsDebitOrCashTypeFormula(p, 'HORMIGA')),
  ]);

  rows.push(['', '', '', '', '']);
  rows.push(['DETALLE EMERGENCIAS / SALUD (CONTRA SALDO LIBRE)', '', '', '', '']);
  for (const cat of EMERGENCY_CATEGORIES) {
    rows.push([
      `Emergencia: ${cat.name}`,
      ...periods.map((p) => sumifsDebitOrCashCategoryFormula(p, cat.name)),
    ]);
  }

  const totalEmergencyRowNumber = rows.length + 1;
  rows.push([
    'TOTAL EMERGENCIAS (EFECTIVO + DÉBITO)',
    ...periods.map((p) => sumifsDebitOrCashTypeFormula(p, 'EMERGENCIA')),
  ]);

  rows.push([
    'SALDO LIBRE REAL DISPONIBLE',
    ...periods.map((_, idx) => {
      const col = indexToColLetter(idx + 1);
      return `=${col}30-${col}${totalAntRowNumber}-${col}${totalEmergencyRowNumber}`;
    }),
  ]);

  rows.push(['', '', '', '', '']);
  rows.push(['COMPRAS DEL MES CON TARJETA DE CRÉDITO (PRÓXIMA CUOTA)', '', '', '', '']);
  for (const creditMethod of CREDIT_PAYMENT_METHODS) {
    rows.push([
      `Acumulado ${creditMethod}`,
      ...periods.map((p) => sumifsPaymentFormula(p, creditMethod)),
    ]);
  }

  return rows;
}

export function buildBudget2027Grid(): CellValue[][] {
  const periods = [
    '2027-01',
    '2027-02',
    '2027-03',
    '2027-04',
    '2027-05',
    '2027-06',
    '2027-07',
    '2027-08',
    '2027-09',
    '2027-10',
    '2027-11',
    '2027-12',
  ] as const;
  const monthNames = [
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
  const rep = (val: number): number[] => Array.from({ length: 12 }, () => val);

  const rows: CellValue[][] = [
    ['Año 2027 - Presupuesto Base vs Ejecución Real WhatsApp', ...Array(12).fill('')],
    ['Periodo Código', ...periods.map((p) => `'${p}`)],
    ['Concepto', ...monthNames],
    ['INGRESOS (PLANTILLA EDITABLE EN TU GOOGLE SHEET)', ...Array(12).fill('')],
    ['Ingreso Neto Mensual', ...rep(2500000)],
    ['', ...Array(12).fill('')],
    ['GASTOS VARIABLES / ESTILO DE VIDA (TOPE PRESUPUESTADO)', ...Array(12).fill('')],
    ['Aseo', ...rep(100000)],
    ['Alimentación / Mercado', ...rep(400000)],
    ['Ahorro Programado', ...rep(400000)],
    ['Provisión Anual', ...rep(70000)],
    ['Peluquería', ...rep(80000)],
    ['Almuerzo Jueves', ...rep(100000)],
    ['GASTOS FIJOS', ...Array(12).fill('')],
    ['Energía', ...rep(150000)],
    ['Agua', ...rep(50000)],
    ['Internet Hogar', ...rep(80000)],
    ['Plan Celular', ...rep(50000)],
    ['Gasolina Moto', ...rep(80000)],
    ['Actividad Física / Salud', ...rep(100000)],
    ['SUSCRIPCIONES', ...Array(12).fill('')],
    ['Almacenamiento Nube', ...rep(50000)],
    ['Entretenimiento', ...rep(40000)],
    ['Música / Video', ...rep(20000)],
    ['Comunidad / Apps', ...rep(20000)],
    ['Productividad IA', ...rep(210000)],
    ['TOTAL GASTOS PLANIFICADOS', ...rep(2000000)],
    ['BOLSILLO LIBRE INICIAL (DISPONIBLE MENSUAL)', ...rep(500000)],
    ['', ...Array(12).fill('')],
    ['CONTROL EN VIVO WHATSAPP (GASTADO REAL EFECTIVO + DÉBITO)', ...Array(12).fill('')],
  ];

  for (const cat of VARIABLE_CATEGORIES) {
    rows.push([
      `Real: ${cat.name}`,
      ...periods.map((p) => sumifsDebitOrCashCategoryFormula(p, cat.name)),
    ]);
  }
  rows.push([
    'TOTAL GASTOS VARIABLES (EFECTIVO + DÉBITO)',
    ...periods.map((p) => sumifsDebitOrCashTypeFormula(p, 'VARIABLE')),
  ]);

  rows.push(['', ...Array(12).fill('')]);
  rows.push(['DETALLE GASTOS HORMIGA (CONTRA SALDO LIBRE)', ...Array(12).fill('')]);
  for (const cat of ANT_CATEGORIES) {
    rows.push([
      `Hormiga: ${cat.name}`,
      ...periods.map((p) => sumifsDebitOrCashCategoryFormula(p, cat.name)),
    ]);
  }

  const totalAntRowNumber = rows.length + 1;
  rows.push([
    'TOTAL GASTOS HORMIGA (EFECTIVO + DÉBITO)',
    ...periods.map((p) => sumifsDebitOrCashTypeFormula(p, 'HORMIGA')),
  ]);

  rows.push(['', ...Array(12).fill('')]);
  rows.push([
    'DETALLE EMERGENCIAS / SALUD (CONTRA SALDO LIBRE)',
    ...Array(12).fill(''),
  ]);
  for (const cat of EMERGENCY_CATEGORIES) {
    rows.push([
      `Emergencia: ${cat.name}`,
      ...periods.map((p) => sumifsDebitOrCashCategoryFormula(p, cat.name)),
    ]);
  }

  const totalEmergencyRowNumber = rows.length + 1;
  rows.push([
    'TOTAL EMERGENCIAS (EFECTIVO + DÉBITO)',
    ...periods.map((p) => sumifsDebitOrCashTypeFormula(p, 'EMERGENCIA')),
  ]);

  rows.push([
    'SALDO LIBRE REAL DISPONIBLE',
    ...periods.map((_, idx) => {
      const col = indexToColLetter(idx + 1);
      return `=${col}28-${col}${totalAntRowNumber}-${col}${totalEmergencyRowNumber}`;
    }),
  ]);

  rows.push(['', ...Array(12).fill('')]);
  rows.push([
    'COMPRAS DEL MES CON TARJETA DE CRÉDITO (PRÓXIMA CUOTA)',
    ...Array(12).fill(''),
  ]);
  for (const creditMethod of CREDIT_PAYMENT_METHODS) {
    rows.push([
      `Acumulado ${creditMethod}`,
      ...periods.map((p) => sumifsPaymentFormula(p, creditMethod)),
    ]);
  }

  return rows;
}

const MOVIMIENTOS_HEADERS: CellValue[] = [
  'ID',
  'Fecha_Hora_ISO',
  'Fecha_Real',
  'Periodo',
  'Tipo',
  'Categoria',
  'Monto',
  'Medio_Pago',
  'Descripcion',
  'Foto_URL',
  'Drive_File_ID',
  'Estado',
];

const SESSION_TTL_MS = 30 * 60 * 1000;
const MAX_PROCESSED_WAMIDS = 80;

function normalizeExcelSerialToIsoDate(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4,6}$/.test(trimmed)) {
    const serial = Number(trimmed);
    if (serial > 35000 && serial < 75000) {
      const utcMs = Date.UTC(1899, 11, 30) + serial * 86400000;
      return new Date(utcMs).toISOString().slice(0, 10);
    }
  }
  return trimmed;
}

function normalizeExcelSerialToPeriod(raw: string): string {
  const trimmed = raw.trim().replace(/^'/, '');
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(trimmed)) return trimmed;
  const asDate = normalizeExcelSerialToIsoDate(trimmed);
  if (/^\d{4}-\d{2}-\d{2}$/.test(asDate)) {
    return asDate.slice(0, 7);
  }
  return trimmed;
}

export class SheetsService {
  constructor(private readonly gateway: SheetsGateway) {}

  async ensureWorkbookStructure(options?: {
    refreshFormulaSheets?: boolean;
    refreshDashboard?: boolean;
    defaultPeriod?: string;
  }): Promise<void> {
    const refresh = options?.refreshFormulaSheets ?? false;
    const refreshDash = options?.refreshDashboard ?? refresh;
    const defaultPeriod = options?.defaultPeriod ?? 'TODOS';
    const existing = new Set(await this.gateway.listSheetTitles());

    if (!existing.has(MOVIMIENTOS_SHEET)) {
      await this.gateway.createSheet(MOVIMIENTOS_SHEET, false);
      await this.gateway.writeRange(MOVIMIENTOS_SHEET, 'A1', [
        MOVIMIENTOS_HEADERS,
      ]);
    } else {
      const header = await this.gateway.readRange(MOVIMIENTOS_SHEET, 'A1:L1');
      if (!header[0]?.[0]) {
        await this.gateway.writeRange(MOVIMIENTOS_SHEET, 'A1', [
          MOVIMIENTOS_HEADERS,
        ]);
      }
    }

    if (!existing.has(CONFIG_BOT_SHEET)) {
      await this.gateway.createSheet(CONFIG_BOT_SHEET, true);
      const idleSession: BotSession = {
        step: 'idle',
        updatedAtIso: new Date().toISOString(),
      };
      await this.gateway.writeRange(CONFIG_BOT_SHEET, 'A1', [
        ['Clave', 'Valor'],
        ['session', JSON.stringify(idleSession)],
        ['forced_period', ''],
        ['processed_wamids', '[]'],
        ['pocket_overrides', '{}'],
      ]);
    }

    const overrides = await this.getPocketOverrides();

    if (!existing.has(DASHBOARD_SHEET)) {
      await this.gateway.createSheet(DASHBOARD_SHEET, false);
      await this.gateway.writeRange(
        DASHBOARD_SHEET,
        'A1',
        buildDashboardGrid(defaultPeriod),
        'USER_ENTERED',
      );
    } else if (refreshDash) {
      await this.gateway.writeRange(
        DASHBOARD_SHEET,
        'A1',
        buildDashboardGrid(defaultPeriod),
        'USER_ENTERED',
      );
    }

    if (!existing.has(PRESUPUESTO_2026_SHEET) || refresh) {
      if (!existing.has(PRESUPUESTO_2026_SHEET)) {
        await this.gateway.createSheet(PRESUPUESTO_2026_SHEET, false);
      }
      const grid2026 = buildBudget2026Grid();
      const periods2026 = ['2026-09', '2026-10', '2026-11', '2026-12'];
      const pocketRow = grid2026.find((r) =>
        String(r[0] ?? '').startsWith('BOLSILLO LIBRE INICIAL'),
      );
      if (pocketRow) {
        periods2026.forEach((p, idx) => {
          if (overrides[p] !== undefined) {
            pocketRow[idx + 1] = overrides[p]!;
          }
        });
      }
      await this.gateway.writeRange(
        PRESUPUESTO_2026_SHEET,
        'A1',
        grid2026,
        'USER_ENTERED',
      );
    }

    if (!existing.has(PRESUPUESTO_2027_SHEET) || refresh) {
      if (!existing.has(PRESUPUESTO_2027_SHEET)) {
        await this.gateway.createSheet(PRESUPUESTO_2027_SHEET, false);
      }
      const grid2027 = buildBudget2027Grid();
      const periods2027 = [
        '2027-01',
        '2027-02',
        '2027-03',
        '2027-04',
        '2027-05',
        '2027-06',
        '2027-07',
        '2027-08',
        '2027-09',
        '2027-10',
        '2027-11',
        '2027-12',
      ];
      const pocketRow = grid2027.find((r) =>
        String(r[0] ?? '').startsWith('BOLSILLO LIBRE INICIAL'),
      );
      if (pocketRow) {
        periods2027.forEach((p, idx) => {
          if (overrides[p] !== undefined) {
            pocketRow[idx + 1] = overrides[p]!;
          }
        });
      }
      await this.gateway.writeRange(
        PRESUPUESTO_2027_SHEET,
        'A1',
        grid2027,
        'USER_ENTERED',
      );
    }
  }

  /**
   * Normaliza filas históricas en `Movimientos` (p. ej. medios legados o fechas seriales)
   * para que las fórmulas nativas `SUMIFS` del Dashboard y Presupuesto coincidan al 100%.
   */
  async normalizeLegacyRows(): Promise<number> {
    const rawRows = await this.gateway.readRange(MOVIMIENTOS_SHEET, 'A1:L');
    let fixedCount = 0;

    for (let i = 1; i < rawRows.length; i++) {
      const raw = rawRows[i] ?? [];
      const parsed = this.rowToExpense(raw);
      if (!parsed) continue;

      const canonical = this.expenseToRow(parsed).map((c) => String(c));
      const differs = canonical.some((val, colIdx) => val !== String(raw[colIdx] ?? ''));
      if (differs) {
        await this.gateway.writeRange(
          MOVIMIENTOS_SHEET,
          `A${i + 1}`,
          [this.expenseToRow(parsed)],
          'RAW',
        );
        fixedCount++;
      }
    }

    return fixedCount;
  }

  private rowToExpense(row: string[]): ExpenseRecord | null {
    const id = row[0]?.trim();
    if (!id || id === 'ID') return null;

    const categoryDef = findCategoryByIdOrName(row[5] ?? '');
    const categoryName: CategoryName =
      categoryDef?.name ?? 'Otros / Imprevistos';
    const type = categoryDef?.type ?? 'HORMIGA';
    const paymentMethod: PaymentMethodName =
      findPaymentMethod(row[7] ?? '') ?? DEFAULT_PAYMENT_METHOD;
    const status: ExpenseStatus =
      row[11]?.trim() === 'ELIMINADO' ? 'ELIMINADO' : 'ACTIVO';

    return {
      id,
      timestampIso: row[1] ?? '',
      realDate: normalizeExcelSerialToIsoDate(row[2] ?? ''),
      period: normalizeExcelSerialToPeriod(row[3] ?? ''),
      type,
      category: categoryName,
      amount: Number(row[6] ?? 0) || 0,
      paymentMethod,
      description: (row[8] ?? '').replace(/^'(?=[=+\-@|%])/, '').trim(),
      photoUrl: row[9] ?? '',
      driveFileId: row[10] ?? '',
      status,
    };
  }

  private expenseToRow(record: ExpenseRecord): CellValue[] {
    return [
      record.id,
      record.timestampIso,
      record.realDate,
      record.period,
      record.type,
      record.category,
      record.amount,
      record.paymentMethod,
      sanitizeSpreadsheetText(record.description),
      record.photoUrl,
      record.driveFileId,
      record.status,
    ];
  }

  private async readAllRowsWithIndex(): Promise<
    Array<{ rowNumber1Based: number; record: ExpenseRecord }>
  > {
    const rows = await this.gateway.readRange(MOVIMIENTOS_SHEET, 'A1:L');
    const items: Array<{ rowNumber1Based: number; record: ExpenseRecord }> = [];
    for (let i = 1; i < rows.length; i++) {
      const parsed = this.rowToExpense(rows[i] ?? []);
      if (parsed) {
        items.push({ rowNumber1Based: i + 1, record: parsed });
      }
    }
    return items;
  }

  async appendExpense(input: CreateExpenseInput): Promise<ExpenseRecord> {
    const now = input.now ?? new Date();
    const { isoDate, bogotaIsoTimestamp } = getColombiaDateParts(now);
    const all = await this.readAllRowsWithIndex();
    const compactPeriod = input.period.replace('-', '');
    const idPrefix = `G-${compactPeriod}-`;

    let maxSeq = 0;
    for (const item of all) {
      if (item.record.id.startsWith(idPrefix)) {
        const seqPart = Number(item.record.id.slice(idPrefix.length));
        if (Number.isFinite(seqPart) && seqPart > maxSeq) {
          maxSeq = seqPart;
        }
      }
      if (item.record.period === input.period) {
        maxSeq = Math.max(maxSeq, 1);
      }
    }

    const categoryDef = ALL_CATEGORIES.find((c) => c.name === input.category);
    const record: ExpenseRecord = {
      id: generateExpenseId(input.period, maxSeq + 1),
      timestampIso: bogotaIsoTimestamp,
      realDate: isoDate,
      period: input.period,
      type: categoryDef?.type ?? 'HORMIGA',
      category: input.category,
      amount: Math.round(input.amount),
      paymentMethod: input.paymentMethod ?? DEFAULT_PAYMENT_METHOD,
      description: input.description?.trim() ?? '',
      photoUrl: input.photoUrl ?? '',
      driveFileId: input.driveFileId ?? '',
      status: 'ACTIVO',
    };

    await this.gateway.appendRow(
      MOVIMIENTOS_SHEET,
      this.expenseToRow(record),
      'RAW',
    );
    return record;
  }

  async getExpenseById(id: string): Promise<ExpenseRecord | null> {
    const normalized = id.trim().toUpperCase();
    const all = await this.readAllRowsWithIndex();
    return (
      all.find((item) => item.record.id.toUpperCase() === normalized)?.record ??
      null
    );
  }

  async listRecentActiveExpenses(
    period: string,
    limit: number = 8,
  ): Promise<ExpenseRecord[]> {
    const all = await this.readAllRowsWithIndex();
    return all
      .map((i) => i.record)
      .filter((r) => r.status === 'ACTIVO' && r.period === period)
      .reverse()
      .slice(0, limit);
  }

  async updateExpense(
    id: string,
    patch: UpdateExpensePatch,
  ): Promise<ExpenseRecord | null> {
    const normalized = id.trim().toUpperCase();
    const all = await this.readAllRowsWithIndex();
    const found = all.find(
      (item) => item.record.id.toUpperCase() === normalized,
    );
    if (!found) return null;

    const nextCategory = patch.category ?? found.record.category;
    const categoryDef = ALL_CATEGORIES.find((c) => c.name === nextCategory);

    const updated: ExpenseRecord = {
      ...found.record,
      period: patch.period ?? found.record.period,
      category: nextCategory,
      type: categoryDef?.type ?? found.record.type,
      amount:
        patch.amount !== undefined
          ? Math.round(patch.amount)
          : found.record.amount,
      paymentMethod: patch.paymentMethod ?? found.record.paymentMethod,
      description:
        patch.description !== undefined
          ? patch.description.trim()
          : found.record.description,
      photoUrl: patch.photoUrl ?? found.record.photoUrl,
      driveFileId: patch.driveFileId ?? found.record.driveFileId,
    };

    await this.gateway.writeRange(
      MOVIMIENTOS_SHEET,
      `A${found.rowNumber1Based}`,
      [this.expenseToRow(updated)],
      'RAW',
    );
    return updated;
  }

  async softDeleteExpense(id: string): Promise<ExpenseRecord | null> {
    const normalized = id.trim().toUpperCase();
    const all = await this.readAllRowsWithIndex();
    const found = all.find(
      (item) => item.record.id.toUpperCase() === normalized,
    );
    if (!found) return null;

    const deleted: ExpenseRecord = {
      ...found.record,
      status: 'ELIMINADO',
    };

    await this.gateway.writeRange(
      MOVIMIENTOS_SHEET,
      `A${found.rowNumber1Based}`,
      [this.expenseToRow(deleted)],
      'RAW',
    );
    return deleted;
  }

  private async getPocketOverrides(): Promise<Record<string, number>> {
    const rows = await this.gateway.readRange(CONFIG_BOT_SHEET, 'B5:B5');
    const raw = rows[0]?.[0];
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          clean[k] = v;
        }
      }
      return clean;
    } catch {
      return {};
    }
  }

  /**
   * Establece cuánto dinero tiene realmente libre el usuario AHORA MISMO para el periodo.
   * Ajusta el tope inicial = `realRemainingNow + pocketSpentDebit` y actualiza tanto `_ConfigBot`
   * como la celda `BOLSILLO LIBRE INICIAL` en `Presupuesto 2026` / `Presupuesto 2027`.
   */
  async setRealFreePocketRemaining(
    period: string,
    realRemainingNow: number,
  ): Promise<PeriodBudgetSnapshot> {
    const currentSnap = await this.getPeriodBudgetSnapshot(period);
    const newInitialPocket = Math.round(
      realRemainingNow + currentSnap.pocketSpentDebit,
    );

    const overrides = await this.getPocketOverrides();
    overrides[period] = newInitialPocket;
    await this.gateway.writeRange(
      CONFIG_BOT_SHEET,
      'A5',
      [['pocket_overrides', JSON.stringify(overrides)]],
      'RAW',
    );

    // Sincronizar también en la pestaña visual Presupuesto YYYY si existe la columna
    const year = period.slice(0, 4);
    const targetSheet =
      year === '2026'
        ? PRESUPUESTO_2026_SHEET
        : year === '2027'
          ? PRESUPUESTO_2027_SHEET
          : null;

    if (targetSheet) {
      const titles = await this.gateway.listSheetTitles();
      if (titles.includes(targetSheet)) {
        const rows = await this.gateway.readRange(targetSheet, 'A1:M32');
        const periodRow = rows[1] ?? [];
        const colIdx = periodRow.findIndex(
          (cell) => normalizeExcelSerialToPeriod(cell) === period,
        );
        const pocketRowIdx = rows.findIndex((r) =>
          (r[0]?.trim() ?? '').startsWith('BOLSILLO LIBRE INICIAL'),
        );

        if (colIdx > 0 && pocketRowIdx >= 0) {
          const cellRef = `${indexToColLetter(colIdx)}${pocketRowIdx + 1}`;
          await this.gateway.writeRange(
            targetSheet,
            cellRef,
            [[newInitialPocket]],
            'USER_ENTERED',
          );
        }
      }
    }

    return this.getPeriodBudgetSnapshot(period);
  }

  private async resolveLimitsForPeriod(period: string): Promise<{
    pocketLimit: number;
    variableLimits: Record<CategoryName, number>;
  }> {
    const year = period.slice(0, 4);
    const defaultVar =
      year === '2026'
        ? { ...DEFAULT_VARIABLE_2026 }
        : { ...DEFAULT_VARIABLE_2027 };
    let pocketLimit =
      DEFAULT_POCKET_BY_PERIOD[period] ?? DEFAULT_POCKET_2027;

    const targetSheet =
      year === '2026'
        ? PRESUPUESTO_2026_SHEET
        : year === '2027'
          ? PRESUPUESTO_2027_SHEET
          : null;

    if (targetSheet) {
      const titles = await this.gateway.listSheetTitles();
      if (titles.includes(targetSheet)) {
        const rows = await this.gateway.readRange(targetSheet, 'A1:M32');
        const periodRow = rows[1] ?? [];
        const colIdx = periodRow.findIndex(
          (cell) => normalizeExcelSerialToPeriod(cell) === period,
        );

        if (colIdx > 0) {
          for (const row of rows) {
            const concept = row[0]?.trim() ?? '';
            const rawVal = Number(row[colIdx] ?? NaN);
            if (!Number.isFinite(rawVal)) continue;

            if (concept.startsWith('BOLSILLO LIBRE INICIAL')) {
              pocketLimit = rawVal;
            } else {
              const cat = findCategoryByIdOrName(concept);
              if (cat && cat.type === 'VARIABLE') {
                defaultVar[cat.name] = rawVal;
              }
            }
          }
        }
      }
    }

    const overrides = await this.getPocketOverrides();
    if (overrides[period] !== undefined) {
      pocketLimit = overrides[period]!;
    }

    return { pocketLimit, variableLimits: defaultVar };
  }

  async getPeriodBudgetSnapshot(period: string): Promise<PeriodBudgetSnapshot> {
    const { pocketLimit, variableLimits } =
      await this.resolveLimitsForPeriod(period);
    const all = await this.readAllRowsWithIndex();
    const activeInPeriod = all
      .map((i) => i.record)
      .filter((r) => r.status === 'ACTIVO' && r.period === period);

    const categorySpentDebit: Partial<Record<CategoryName, number>> = {};
    const creditSpentByMethod: Partial<Record<PaymentMethodName, number>> = {};
    let antSpentDebit = 0;
    let emergencySpentDebit = 0;
    let variableSpentDebit = 0;
    let totalCreditSpent = 0;

    for (const exp of activeInPeriod) {
      if (isCreditCardPayment(exp.paymentMethod)) {
        creditSpentByMethod[exp.paymentMethod] =
          (creditSpentByMethod[exp.paymentMethod] ?? 0) + exp.amount;
        totalCreditSpent += exp.amount;
        continue;
      }

      categorySpentDebit[exp.category] =
        (categorySpentDebit[exp.category] ?? 0) + exp.amount;

      if (exp.type === 'HORMIGA') {
        antSpentDebit += exp.amount;
      } else if (exp.type === 'EMERGENCIA') {
        emergencySpentDebit += exp.amount;
      } else {
        variableSpentDebit += exp.amount;
      }
    }

    let variableOverrun = 0;
    for (const cat of VARIABLE_CATEGORIES) {
      const spent = categorySpentDebit[cat.name] ?? 0;
      const limit = variableLimits[cat.name] ?? 0;
      if (spent > limit) {
        variableOverrun += spent - limit;
      }
    }

    const pocketSpentDebit =
      antSpentDebit + emergencySpentDebit + variableOverrun;
    const pocketRemaining = pocketLimit - pocketSpentDebit;

    return {
      period,
      pocketLimit,
      pocketSpentDebit,
      pocketRemaining,
      antSpentDebit,
      emergencySpentDebit,
      variableSpentDebit,
      variableLimits,
      categorySpentDebit,
      creditSpentByMethod,
      totalCreditSpent,
    };
  }

  async getSession(now: Date = new Date()): Promise<BotSession> {
    const rows = await this.gateway.readRange(CONFIG_BOT_SHEET, 'B2:B2');
    const raw = rows[0]?.[0];
    if (!raw) {
      return { step: 'idle', updatedAtIso: now.toISOString() };
    }

    try {
      const parsed = JSON.parse(raw) as BotSession;
      const ageMs = now.getTime() - new Date(parsed.updatedAtIso).getTime();
      if (Number.isNaN(ageMs) || ageMs > SESSION_TTL_MS) {
        return { step: 'idle', updatedAtIso: now.toISOString() };
      }
      return parsed;
    } catch {
      return { step: 'idle', updatedAtIso: now.toISOString() };
    }
  }

  async saveSession(session: BotSession): Promise<void> {
    await this.gateway.writeRange(
      CONFIG_BOT_SHEET,
      'B2',
      [[JSON.stringify(session)]],
      'RAW',
    );
  }

  async clearSession(): Promise<void> {
    const idle: BotSession = {
      step: 'idle',
      updatedAtIso: new Date().toISOString(),
    };
    await this.saveSession(idle);
  }

  async getForcedPeriod(): Promise<string | null> {
    const rows = await this.gateway.readRange(CONFIG_BOT_SHEET, 'B3:B3');
    const val = rows[0]?.[0]?.trim();
    return val ? val : null;
  }

  async setForcedPeriod(period: string | null): Promise<void> {
    await this.gateway.writeRange(
      CONFIG_BOT_SHEET,
      'B3',
      [[period ?? '']],
      'RAW',
    );
  }

  async hasProcessedMessage(wamid: string): Promise<boolean> {
    const rows = await this.gateway.readRange(CONFIG_BOT_SHEET, 'B4:B4');
    const raw = rows[0]?.[0];
    if (!raw) return false;
    try {
      const list = JSON.parse(raw) as string[];
      return Array.isArray(list) && list.includes(wamid);
    } catch {
      return false;
    }
  }

  async markMessageProcessed(wamid: string): Promise<void> {
    const rows = await this.gateway.readRange(CONFIG_BOT_SHEET, 'B4:B4');
    const raw = rows[0]?.[0];
    let list: string[] = [];
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          list = parsed.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        list = [];
      }
    }

    if (!list.includes(wamid)) {
      list.push(wamid);
      if (list.length > MAX_PROCESSED_WAMIDS) {
        list = list.slice(list.length - MAX_PROCESSED_WAMIDS);
      }
      await this.gateway.writeRange(
        CONFIG_BOT_SHEET,
        'B4',
        [[JSON.stringify(list)]],
        'RAW',
      );
    }
  }
}

import { describe, expect, it } from 'vitest';
import {
  DASHBOARD_SHEET,
  InMemorySheetsGateway,
  MOVIMIENTOS_SHEET,
  PRESUPUESTO_2026_SHEET,
  SheetsService,
  buildBudget2026Grid,
  buildBudget2027Grid,
  buildDashboardGrid,
} from '../../src/services/sheets.service.js';
import { buildVisualBatchRequests } from '../../src/services/sheets-visuals.js';

describe('SheetsService & Budget Initializer Grids', () => {
  it('initializes workbook tabs idempotently with Movimientos, Presupuesto 2026, Presupuesto 2027 and _ConfigBot', async () => {
    const gateway = new InMemorySheetsGateway();
    const service = new SheetsService(gateway);

    await service.ensureWorkbookStructure();

    expect(gateway.hasSheet('Movimientos')).toBe(true);
    expect(gateway.hasSheet(DASHBOARD_SHEET)).toBe(true);
    expect(gateway.hasSheet('Presupuesto 2026')).toBe(true);
    expect(gateway.hasSheet('Presupuesto 2027')).toBe(true);
    expect(gateway.hasSheet('_ConfigBot')).toBe(true);

    await service.appendExpense({
      now: new Date('2026-11-28T12:30:00-05:00'),
      period: '2026-12',
      category: 'Comida fuera / Cafés',
      amount: 22000,
      paymentMethod: 'Efectivo',
      description: 'Almuerzo corrientazo',
    });

    await service.ensureWorkbookStructure();
    const recent = await service.listRecentActiveExpenses('2026-12', 5);
    expect(recent).toHaveLength(1);
    expect(recent[0]?.amount).toBe(22000);
  });

  it('separates Efectivo/Débito liquidity from Crédito cards and supports real free balance override', async () => {
    const gateway = new InMemorySheetsGateway();
    const service = new SheetsService(gateway);
    await service.ensureWorkbookStructure();

    const e1 = await service.appendExpense({
      now: new Date('2026-11-28T13:00:00-05:00'),
      period: '2026-12',
      category: 'Comida fuera / Cafés',
      amount: 25000,
      paymentMethod: 'Glim Débito',
      description: 'Almuerzo afuera',
    });
    expect(e1.id).toBe('G-202612-0001');

    // Credit card purchase on RappiCard should NOT reduce pocket liquidity
    const e2 = await service.appendExpense({
      now: new Date('2026-11-29T19:00:00-05:00'),
      period: '2026-12',
      category: 'Antojos / Salidas',
      amount: 80000,
      paymentMethod: 'RappiCard Crédito',
      description: 'Cine y comida',
    });
    expect(e2.id).toBe('G-202612-0002');

    const snap1 = await service.getPeriodBudgetSnapshot('2026-12');
    expect(snap1.pocketLimit).toBe(500000);
    expect(snap1.pocketSpentDebit).toBe(25000);
    expect(snap1.pocketRemaining).toBe(500000 - 25000);
    expect(snap1.creditSpentByMethod['RappiCard Crédito']).toBe(80000);

    // User configures real free remaining right now = $450.000
    const snapConfigured = await service.setRealFreePocketRemaining(
      '2026-12',
      450000,
    );
    expect(snapConfigured.pocketRemaining).toBe(450000);
    expect(snapConfigured.pocketLimit).toBe(475000); // 450.000 + 25.000 already spent

    // Next debit expense of $10.000 reduces remaining to $440.000
    await service.appendExpense({
      now: new Date('2026-11-30T09:00:00-05:00'),
      period: '2026-12',
      category: 'Comida fuera / Cafés',
      amount: 10000,
      paymentMethod: 'Efectivo',
      description: 'Café',
    });

    const snapAfter = await service.getPeriodBudgetSnapshot('2026-12');
    expect(snapAfter.pocketRemaining).toBe(440000);
  });

  it('generates wildcard SUMIFS (<>*Crédito) and all 5 credit card rows in Presupuesto grids', () => {
    const grid2026 = buildBudget2026Grid();
    const flat2026 = grid2026.flat().join(' | ');
    expect(flat2026).toContain('<>*Crédito');
    expect(flat2026).toContain('Acumulado RappiCard Crédito');
    expect(flat2026).toContain('Acumulado Glim Crédito');
    expect(flat2026).toContain('Acumulado Lemon Crédito');

    const grid2027 = buildBudget2027Grid();
    const flat2027 = grid2027.flat().join(' | ');
    expect(flat2027).toContain('<>*Crédito');
    expect(flat2027).toContain('Acumulado Banco de Bogotá Crédito');
  });

  it('regression: never coerces YYYY-MM into Excel serial dates (46327) and never collides IDs across multiple expenses with photos', async () => {
    const gateway = new InMemorySheetsGateway({
      simulateUserEnteredDateCoercion: true,
    });
    const service = new SheetsService(gateway);
    await service.ensureWorkbookStructure();

    const exp1 = await service.appendExpense({
      now: new Date('2026-11-27T18:22:10-05:00'),
      period: '2026-11',
      category: 'Comida fuera / Cafés',
      amount: 27000,
      description: 'Compra de almuerzo',
      photoUrl: 'https://drive.google.com/file/d/lunch_photo',
      driveFileId: 'lunch_photo',
    });

    const exp2 = await service.appendExpense({
      now: new Date('2026-11-27T18:29:41-05:00'),
      period: '2026-11',
      category: 'Otros / Imprevistos',
      amount: 980000,
      description: 'Compra de unos audífonos',
    });

    const exp3 = await service.appendExpense({
      now: new Date('2026-11-27T18:32:49-05:00'),
      period: '2026-11',
      category: 'Otros / Imprevistos',
      amount: 980000,
      description: 'Audífonos AirPods 3 pro',
    });

    expect(exp1.id).toBe('G-202611-0001');
    expect(exp2.id).toBe('G-202611-0002');
    expect(exp3.id).toBe('G-202611-0003');

    const exp3WithPhoto = await service.updateExpense(exp3.id, {
      photoUrl: 'https://drive.google.com/file/d/airpods_photo',
      driveFileId: 'airpods_photo',
    });

    expect(exp3WithPhoto?.id).toBe('G-202611-0003');
    expect(exp3WithPhoto?.amount).toBe(980000);
    expect(exp3WithPhoto?.period).toBe('2026-11');
    expect(exp3WithPhoto?.realDate).toBe('2026-11-27');

    const reloadedExp1 = await service.getExpenseById('G-202611-0001');
    expect(reloadedExp1?.photoUrl).toBe(
      'https://drive.google.com/file/d/lunch_photo',
    );

    const snap = await service.getPeriodBudgetSnapshot('2026-11');
    expect(snap.pocketLimit).toBe(500000);
  });

  it('tracks antSpentDebit vs emergencySpentDebit separately and generates Dashboard formulas + charts/colors', async () => {
    const gateway = new InMemorySheetsGateway();
    const service = new SheetsService(gateway);
    await service.ensureWorkbookStructure();

    const antExp = await service.appendExpense({
      now: new Date('2026-11-30T10:00:00-05:00'),
      period: '2026-12',
      category: 'Comida fuera / Cafés',
      amount: 18000,
      paymentMethod: 'Efectivo',
      description: 'Café y pastel',
    });
    expect(antExp.type).toBe('HORMIGA');

    const emgExp = await service.appendExpense({
      now: new Date('2026-11-30T11:00:00-05:00'),
      period: '2026-12',
      category: 'Emergencia / Salud',
      amount: 95000,
      paymentMethod: 'Nu Débito',
      description: 'Medicamentos urgencia',
    });
    expect(emgExp.type).toBe('EMERGENCIA');

    const varExp = await service.appendExpense({
      now: new Date('2026-11-30T12:00:00-05:00'),
      period: '2026-12',
      category: 'Gasolina Moto',
      amount: 30000,
      paymentMethod: 'Efectivo',
      description: 'Tanqueada',
    });
    expect(varExp.type).toBe('VARIABLE');

    const snap = await service.getPeriodBudgetSnapshot('2026-12');
    expect(snap.antSpentDebit).toBe(18000);
    expect(snap.emergencySpentDebit).toBe(95000);
    expect(snap.variableSpentDebit).toBe(30000);
    // Gasolina Moto is within $80k variable cap, so pocketSpentDebit = Hormiga (18k) + Emergencia (95k)
    expect(snap.pocketSpentDebit).toBe(113000);

    const dashGrid = buildDashboardGrid('TODOS');
    const dashFlat = dashGrid.flat().join(' | ');
    expect(dashFlat).toContain('HORMIGA');
    expect(dashFlat).toContain('EMERGENCIA');
    expect(dashFlat).toContain('VARIABLE');
    expect(dashFlat).toContain('COUNTIFS');

    const requests = buildVisualBatchRequests([
      {
        sheetId: 10,
        title: MOVIMIENTOS_SHEET,
        conditionalFormatCount: 2,
        chartIds: [],
      },
      {
        sheetId: 20,
        title: DASHBOARD_SHEET,
        conditionalFormatCount: 1,
        chartIds: [999],
      },
      {
        sheetId: 30,
        title: PRESUPUESTO_2026_SHEET,
        conditionalFormatCount: 0,
        chartIds: [],
      },
    ]);

    const deleteChartReqs = requests.filter((r) => r.deleteEmbeddedObject);
    const addChartReqs = requests.filter((r) => r.addChart);
    const condFormatReqs = requests.filter((r) => r.addConditionalFormatRule);

    expect(deleteChartReqs).toHaveLength(1);
    expect(addChartReqs).toHaveLength(3);
    expect(condFormatReqs.length).toBeGreaterThanOrEqual(11);
  });
});

import { describe, expect, it } from 'vitest';
import {
  ALL_CATEGORIES,
  ALL_PAYMENT_METHODS,
  ANT_CATEGORIES,
  CARD_ISSUERS,
  EMERGENCY_CATEGORIES,
  VARIABLE_CATEGORIES,
  findCardIssuer,
  findCategoryByIdOrName,
  findPaymentMethod,
  isCreditCardPayment,
} from '../../src/config/categories.js';
import {
  computeNextPeriod,
  formatPeriodLabel,
  getColombiaDateParts,
  resolveBillingPeriod,
} from '../../src/domain/billing-period.js';
import {
  evaluateBudgetAlert,
  formatCop,
  generateExpenseId,
  parseCopAmount,
} from '../../src/domain/expense.js';

describe('Categories, Card Issuers & Payment Methods Catalog', () => {
  it('defines 5 variable, 4 ant and 1 emergency category (max 10 WhatsApp list rows) and 5 card issuers', () => {
    expect(VARIABLE_CATEGORIES).toHaveLength(5);
    expect(ANT_CATEGORIES).toHaveLength(4);
    expect(EMERGENCY_CATEGORIES).toHaveLength(1);
    expect(ALL_CATEGORIES).toHaveLength(10);
    expect(CARD_ISSUERS).toHaveLength(5);
    expect(ALL_PAYMENT_METHODS).toHaveLength(11);

    for (const cat of ALL_CATEGORIES) {
      expect(cat.shortTitle.length).toBeLessThanOrEqual(24);
      expect(cat.description.length).toBeLessThanOrEqual(72);
    }
    for (const issuer of CARD_ISSUERS) {
      expect(issuer.shortTitle.length).toBeLessThanOrEqual(24);
    }
  });

  it('finds categories and card issuers by id, exact name or alias', () => {
    expect(findCategoryByIdOrName('cat_comida_fuera')?.name).toBe(
      'Comida fuera / Cafés',
    );
    expect(findCategoryByIdOrName('peluqueria')?.name).toBe('Peluquería');
    expect(findCategoryByIdOrName('emergencia')?.name).toBe(
      'Emergencia / Salud',
    );
    expect(findCategoryByIdOrName('medicamentos')?.type).toBe('EMERGENCIA');
    expect(findCardIssuer('glim')?.name).toBe('Glim');
    expect(findCardIssuer('rappi card')?.name).toBe('RappiCard');
    expect(findCardIssuer('lemon')?.name).toBe('Lemon');
    expect(findCardIssuer('banco de bogota')?.name).toBe('Banco de Bogotá');
  });

  it('distinguishes Efectivo and Débito cards from Crédito cards', () => {
    expect(isCreditCardPayment('Efectivo')).toBe(false);
    expect(isCreditCardPayment('Nu Débito')).toBe(false);
    expect(isCreditCardPayment('Glim Débito')).toBe(false);
    expect(isCreditCardPayment('Lemon Débito')).toBe(false);
    expect(isCreditCardPayment('Nu Crédito')).toBe(true);
    expect(isCreditCardPayment('Banco de Bogotá Crédito')).toBe(true);
    expect(isCreditCardPayment('RappiCard Crédito')).toBe(true);

    expect(findPaymentMethod('rappi credito')).toBe('RappiCard Crédito');
    expect(findPaymentMethod('glim debito')).toBe('Glim Débito');
    expect(findPaymentMethod('lemon credito')).toBe('Lemon Crédito');
    expect(findPaymentMethod('efectivo')).toBe('Efectivo');
  });
});

describe('Billing Period Cutoff (28th inclusive in America/Bogota)', () => {
  it('assigns 2026-11 on Nov 27 at 23:55 Colombia time (even when UTC is already Nov 28)', () => {
    const lateNightNov27Col = new Date('2026-11-28T04:55:00.000Z');
    expect(resolveBillingPeriod({ now: lateNightNov27Col })).toBe('2026-11');
  });

  it('assigns 2026-12 on Nov 28 at 00:01 Colombia time', () => {
    const earlyMorningNov28Col = new Date('2026-11-28T05:01:00.000Z');
    expect(resolveBillingPeriod({ now: earlyMorningNov28Col })).toBe('2026-12');
  });

  it('rolls over year cleanly from Dec 28, 2026 to 2027-01 (Enero 2027)', () => {
    const dec28Col = new Date('2026-12-28T13:00:00-05:00');
    expect(resolveBillingPeriod({ now: dec28Col })).toBe('2027-01');
  });

  it('respects forcedPeriod override when early weekend payday is active', () => {
    const friNov26Col = new Date('2026-11-26T18:00:00-05:00');
    expect(
      resolveBillingPeriod({ now: friNov26Col, forcedPeriod: '2026-12' }),
    ).toBe('2026-12');
  });

  it('ignores expired forcedPeriod once natural period catches up or surpasses it', () => {
    const dec29Col = new Date('2026-12-29T10:00:00-05:00');
    expect(
      resolveBillingPeriod({ now: dec29Col, forcedPeriod: '2026-12' }),
    ).toBe('2027-01');
  });

  it('formats Spanish labels and computes next period across year boundary', () => {
    expect(formatPeriodLabel('2026-12')).toBe('Diciembre 2026');
    expect(computeNextPeriod('2026-11')).toBe('2026-12');
    expect(computeNextPeriod('2026-12')).toBe('2027-01');
    const parts = getColombiaDateParts(new Date('2026-11-28T04:30:00.000Z'));
    expect(parts.isoDate).toBe('2026-11-27');
  });
});

describe('COP Amount Parsing, Formatting & Budget Alerts', () => {
  it('parses Colombian shorthand amounts accurately including 980 mil and allowZero', () => {
    expect(parseCopAmount('22000')).toBe(22000);
    expect(parseCopAmount('$22.000')).toBe(22000);
    expect(parseCopAmount('$ 1.254.000')).toBe(1254000);
    expect(parseCopAmount('22k')).toBe(22000);
    expect(parseCopAmount('22.5k')).toBe(22500);
    expect(parseCopAmount('22,5k')).toBe(22500);
    expect(parseCopAmount('980 mil')).toBe(980000);
    expect(parseCopAmount('0', { allowZero: true })).toBe(0);
    expect(parseCopAmount('0')).toBeNull();
  });

  it('formats COP currency cleanly with dot thousands separator', () => {
    expect(formatCop(22000)).toBe('$22.000');
    expect(formatCop(1254000)).toBe('$1.254.000');
    expect(formatCop(-15000)).toBe('-$15.000');
  });

  it('evaluates OK (<80%), WARN_80 (>=80%..100%), and EXCEEDED_100 (>100%) alerts', () => {
    expect(evaluateBudgetAlert({ spent: 50000, limit: 100000 })).toEqual({
      level: 'OK',
      percentage: 50,
      remaining: 50000,
    });
    expect(evaluateBudgetAlert({ spent: 85000, limit: 100000 })).toEqual({
      level: 'WARN_80',
      percentage: 85,
      remaining: 15000,
    });
    expect(evaluateBudgetAlert({ spent: 115000, limit: 100000 })).toEqual({
      level: 'EXCEEDED_100',
      percentage: 115,
      remaining: -15000,
    });
    expect(generateExpenseId('2026-12', 14)).toBe('G-202612-0014');
  });
});

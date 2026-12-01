export type CategoryType = 'VARIABLE' | 'HORMIGA' | 'EMERGENCIA';

export type CategoryId =
  | 'cat_mercado'
  | 'cat_almuerzo_jueves'
  | 'cat_gasolina'
  | 'cat_aseo'
  | 'cat_peluqueria'
  | 'cat_comida_fuera'
  | 'cat_transporte_extra'
  | 'cat_antojos'
  | 'cat_otros'
  | 'cat_emergencia';

export type CategoryName =
  | 'Alimentación / Mercado'
  | 'Almuerzo Jueves'
  | 'Gasolina Moto'
  | 'Aseo'
  | 'Peluquería'
  | 'Comida fuera / Cafés'
  | 'Transporte extra'
  | 'Antojos / Salidas'
  | 'Otros / Imprevistos'
  | 'Emergencia / Salud';

export interface CategoryDefinition {
  readonly id: CategoryId;
  readonly name: CategoryName;
  readonly type: CategoryType;
  /** Max 24 chars required by Meta WhatsApp Interactive List row title */
  readonly shortTitle: string;
  /** Max 72 chars required by Meta WhatsApp Interactive List row description */
  readonly description: string;
  readonly aliases: readonly string[];
}

export const VARIABLE_CATEGORIES: readonly CategoryDefinition[] = [
  {
    id: 'cat_mercado',
    name: 'Alimentación / Mercado',
    type: 'VARIABLE',
    shortTitle: '🛒 Mercado',
    description: 'Supermercado, D1, Ara, plazas y despensa hogar',
    aliases: ['mercado', 'alimentacion', 'supermercado', 'd1', 'ara', 'exito'],
  },
  {
    id: 'cat_almuerzo_jueves',
    name: 'Almuerzo Jueves',
    type: 'VARIABLE',
    shortTitle: '🍽️ Almuerzo Jueves',
    description: 'Presupuesto fijo de almuerzos de los jueves',
    aliases: ['almuerzo jueves', 'jueves'],
  },
  {
    id: 'cat_gasolina',
    name: 'Gasolina Moto',
    type: 'VARIABLE',
    shortTitle: '⛽ Gasolina Moto',
    description: 'Tanqueada regular de la moto',
    aliases: ['gasolina', 'tanqueada', 'combustible', 'gasolina moto'],
  },
  {
    id: 'cat_aseo',
    name: 'Aseo',
    type: 'VARIABLE',
    shortTitle: '🧼 Aseo',
    description: 'Productos de aseo personal y del hogar',
    aliases: ['aseo', 'limpieza', 'jabon', 'shampoo'],
  },
  {
    id: 'cat_peluqueria',
    name: 'Peluquería',
    type: 'VARIABLE',
    shortTitle: '💈 Peluquería',
    description: 'Corte de cabello y barbería',
    aliases: ['peluqueria', 'barberia', 'corte', 'cabello'],
  },
] as const;

export const ANT_CATEGORIES: readonly CategoryDefinition[] = [
  {
    id: 'cat_comida_fuera',
    name: 'Comida fuera / Cafés',
    type: 'HORMIGA',
    shortTitle: '🍔 Comida fuera / Café',
    description: 'Almuerzos extra, domicilios, cafés, panadería y snacks',
    aliases: [
      'comida',
      'comida fuera',
      'almuerzo',
      'almuerzo afuera',
      'cafe',
      'cafes',
      'domicilio',
      'rappi comida',
      'cena',
      'desayuno',
      'snack',
    ],
  },
  {
    id: 'cat_transporte_extra',
    name: 'Transporte extra',
    type: 'HORMIGA',
    shortTitle: '🛵 Transporte extra',
    description: 'Parqueaderos, peajes, Uber/Didi o imprevistos moto',
    aliases: [
      'transporte',
      'transporte extra',
      'parqueadero',
      'uber',
      'didi',
      'peaje',
      'taller moto',
      'aceite moto',
    ],
  },
  {
    id: 'cat_antojos',
    name: 'Antojos / Salidas',
    type: 'HORMIGA',
    shortTitle: '🎉 Antojos / Salidas',
    description: 'Salidas, cine, mecato, regalos o compras pequeñas',
    aliases: ['antojos', 'antojo', 'salida', 'salidas', 'cine', 'cerveza', 'mecato'],
  },
  {
    id: 'cat_otros',
    name: 'Otros / Imprevistos',
    type: 'HORMIGA',
    shortTitle: '📦 Otros / Compras',
    description: 'Compras puntuales, tecnología, ropa o gastos varios',
    aliases: ['otros', 'otro', 'imprevisto', 'imprevistos', 'varios', 'audifonos', 'airpods', 'monitor'],
  },
] as const;

export const EMERGENCY_CATEGORIES: readonly CategoryDefinition[] = [
  {
    id: 'cat_emergencia',
    name: 'Emergencia / Salud',
    type: 'EMERGENCIA',
    shortTitle: '🚨 Emergencia / Salud',
    description: 'Urgencias médicas, medicamentos, avería grave moto u hogar',
    aliases: [
      'emergencia',
      'emergencias',
      'urgencia',
      'salud',
      'medico',
      'medicina',
      'medicamentos',
      'drogueria',
      'farmacia',
      'hospital',
      'clinica',
      'odontologo',
      'averia',
      'grua',
    ],
  },
] as const;

export const ALL_CATEGORIES: readonly CategoryDefinition[] = [
  ...VARIABLE_CATEGORIES,
  ...ANT_CATEGORIES,
  ...EMERGENCY_CATEGORIES,
] as const;

export type CardIssuerId = 'nu' | 'glim' | 'bogota' | 'rappi' | 'lemon';

export type CardIssuerName =
  | 'Nu'
  | 'Glim'
  | 'Banco de Bogotá'
  | 'RappiCard'
  | 'Lemon';

export type CardKind = 'Crédito' | 'Débito';

export interface CardIssuerDefinition {
  readonly id: CardIssuerId;
  readonly name: CardIssuerName;
  /** Max 24 chars for WhatsApp Interactive List row title */
  readonly shortTitle: string;
  readonly description: string;
  readonly aliases: readonly string[];
}

export const CARD_ISSUERS: readonly CardIssuerDefinition[] = [
  {
    id: 'nu',
    name: 'Nu',
    shortTitle: '🟣 Nu',
    description: 'Tarjeta Nu (Crédito o Débito)',
    aliases: ['nu', 'nubank', 'morada'],
  },
  {
    id: 'glim',
    name: 'Glim',
    shortTitle: '✨ Glim',
    description: 'Tarjeta Glim (Crédito o Débito)',
    aliases: ['glim'],
  },
  {
    id: 'bogota',
    name: 'Banco de Bogotá',
    shortTitle: '🏦 Banco de Bogotá',
    description: 'Tarjeta Banco de Bogotá (Crédito o Débito)',
    aliases: ['banco de bogota', 'bogota', 'bog'],
  },
  {
    id: 'rappi',
    name: 'RappiCard',
    shortTitle: '🛵 RappiCard',
    description: 'Tarjeta RappiCard (Crédito o Débito)',
    aliases: ['rappicard', 'rappi card', 'rappi'],
  },
  {
    id: 'lemon',
    name: 'Lemon',
    shortTitle: '🍋 Lemon',
    description: 'Tarjeta Lemon (Crédito o Débito)',
    aliases: ['lemon', 'lemon card', 'lemon cash'],
  },
] as const;

export type PaymentMethodName =
  | 'Efectivo'
  | 'Nu Débito'
  | 'Nu Crédito'
  | 'Glim Débito'
  | 'Glim Crédito'
  | 'Banco de Bogotá Débito'
  | 'Banco de Bogotá Crédito'
  | 'RappiCard Débito'
  | 'RappiCard Crédito'
  | 'Lemon Débito'
  | 'Lemon Crédito';

export const DEFAULT_PAYMENT_METHOD: PaymentMethodName = 'Efectivo';

export const CREDIT_PAYMENT_METHODS: readonly PaymentMethodName[] = [
  'Nu Crédito',
  'Glim Crédito',
  'Banco de Bogotá Crédito',
  'RappiCard Crédito',
  'Lemon Crédito',
] as const;

export const ALL_PAYMENT_METHODS: readonly PaymentMethodName[] = [
  'Efectivo',
  'Nu Débito',
  'Nu Crédito',
  'Glim Débito',
  'Glim Crédito',
  'Banco de Bogotá Débito',
  'Banco de Bogotá Crédito',
  'RappiCard Débito',
  'RappiCard Crédito',
  'Lemon Débito',
  'Lemon Crédito',
] as const;

function normalizeLookup(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function buildCardPaymentMethod(
  issuer: CardIssuerName,
  kind: CardKind,
): PaymentMethodName {
  return `${issuer} ${kind}` as PaymentMethodName;
}

export function findCardIssuer(query: string): CardIssuerDefinition | undefined {
  const normalized = normalizeLookup(query);
  if (!normalized) return undefined;

  return CARD_ISSUERS.find(
    (issuer) =>
      normalizeLookup(issuer.id) === normalized ||
      normalizeLookup(issuer.name) === normalized ||
      normalizeLookup(issuer.shortTitle) === normalized ||
      issuer.aliases.some((alias) => normalizeLookup(alias) === normalized),
  );
}

export function findCategoryByIdOrName(
  query: string,
): CategoryDefinition | undefined {
  const normalized = normalizeLookup(query);
  if (!normalized) return undefined;

  return ALL_CATEGORIES.find(
    (cat) =>
      normalizeLookup(cat.id) === normalized ||
      normalizeLookup(cat.name) === normalized ||
      normalizeLookup(cat.shortTitle) === normalized ||
      cat.aliases.some((alias) => normalizeLookup(alias) === normalized),
  );
}

/**
 * Resuelve nombres canónicos, combinaciones libres ("rappi credito", "bogota debito")
 * y también valores legados ("Nu Débito / Efectivo", "TC Bogotá", "TC Nu").
 */
export function findPaymentMethod(query: string): PaymentMethodName | undefined {
  const normalized = normalizeLookup(query);
  if (!normalized) return undefined;

  // Compatibilidad con filas anteriores
  if (normalized === 'nu debito / efectivo' || normalized === 'pm_nu_debito') {
    return 'Nu Débito';
  }
  if (normalized === 'tc bogota' || normalized === 'pm_tc_bogota') {
    return 'Banco de Bogotá Crédito';
  }
  if (normalized === 'tc nu' || normalized === 'pm_tc_nu') {
    return 'Nu Crédito';
  }
  if (
    normalized === 'efectivo' ||
    normalized === 'cash' ||
    normalized === '1'
  ) {
    return 'Efectivo';
  }

  for (const pm of ALL_PAYMENT_METHODS) {
    if (normalizeLookup(pm) === normalized) {
      return pm;
    }
  }

  const isCredit = /\b(credito|tc|tdc)\b/.test(normalized);
  const isDebit = /\b(debito|ahorros|cuenta)\b/.test(normalized);

  for (const issuer of CARD_ISSUERS) {
    const matchesIssuer =
      normalized.includes(normalizeLookup(issuer.name)) ||
      issuer.aliases.some((a) =>
        new RegExp(`\\b${normalizeLookup(a)}\\b`).test(normalized),
      );
    if (matchesIssuer) {
      if (isCredit) return buildCardPaymentMethod(issuer.name, 'Crédito');
      if (isDebit) return buildCardPaymentMethod(issuer.name, 'Débito');
      // RappiCard es por defecto tarjeta de crédito si no especifica; el resto Débito salvo que diga TC
      return issuer.id === 'rappi'
        ? 'RappiCard Crédito'
        : buildCardPaymentMethod(issuer.name, 'Débito');
    }
  }

  return undefined;
}

export function isCreditCardPayment(method: PaymentMethodName): boolean {
  return method.endsWith('Crédito');
}

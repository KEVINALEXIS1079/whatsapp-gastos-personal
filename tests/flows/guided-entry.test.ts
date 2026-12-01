import { describe, expect, it } from 'vitest';
import { MessageRouter } from '../../src/flows/router.js';
import {
  DriveService,
  InMemoryDriveGateway,
} from '../../src/services/drive.service.js';
import {
  GeminiService,
  StubGeminiGateway,
} from '../../src/services/gemini.service.js';
import {
  InMemorySheetsGateway,
  SheetsService,
} from '../../src/services/sheets.service.js';
import {
  FakeWhatsAppGateway,
  WhatsAppService,
} from '../../src/services/whatsapp.service.js';

describe('Guided Menu Flow (Cash vs 5 Card Issuers + Crédito/Débito) & Live Free Balance Config', () => {
  const userPhone = '573001112233';

  it('completes guided flow selecting 2. Tarjeta -> Banco de Bogotá -> Crédito and handles image+amount in guided_amount', async () => {
    const sheets = new SheetsService(new InMemorySheetsGateway());
    await sheets.ensureWorkbookStructure();
    const drive = new DriveService(new InMemoryDriveGateway(), 'root-drive');
    const waGateway = new FakeWhatsAppGateway();
    waGateway.seedMedia('media_airpods', {
      buffer: Buffer.from('airpods-photo'),
      mimeType: 'image/jpeg',
    });
    const whatsapp = new WhatsAppService(waGateway);

    const geminiGateway = new StubGeminiGateway();
    geminiGateway.setShouldFail(true);
    const gemini = new GeminiService(geminiGateway);

    const now = new Date('2026-11-27T18:30:00-05:00');
    const router = new MessageRouter({
      sheets,
      drive,
      whatsapp,
      gemini,
      nowProvider: () => now,
    });

    // 1. nuevo -> pick Otros / Imprevistos
    await router.handleEvent({
      kind: 'text',
      from: userPhone,
      wamid: 'g1',
      timestamp: now,
      text: 'nuevo',
    });
    await router.handleEvent({
      kind: 'list_reply',
      from: userPhone,
      wamid: 'g2',
      timestamp: now,
      rowId: 'guided_cat:cat_otros',
      rowTitle: '📦 Otros / Imprevistos',
    });
    expect((await sheets.getSession(now)).step).toBe('guided_amount');

    // 2. Send photo directly with "Audífonos 980 mil" in guided_amount!
    await router.handleEvent({
      kind: 'image',
      from: userPhone,
      wamid: 'g3',
      timestamp: now,
      mediaId: 'media_airpods',
      mimeType: 'image/jpeg',
      caption: 'Audífonos 980 mil',
    });
    expect((await sheets.getSession(now)).step).toBe('guided_payment_root');

    // 3. Choose 2️⃣ Tarjeta
    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'g4',
      timestamp: now,
      buttonId: 'guided_pm_root:card',
      buttonTitle: '2️⃣ Tarjeta',
    });
    expect((await sheets.getSession(now)).step).toBe('guided_payment_issuer');

    // 4. Pick Banco de Bogotá from the 5-card list
    await router.handleEvent({
      kind: 'list_reply',
      from: userPhone,
      wamid: 'g5',
      timestamp: now,
      rowId: 'guided_issuer:bogota',
      rowTitle: '🏦 Banco de Bogotá',
    });
    expect((await sheets.getSession(now)).step).toBe('guided_payment_kind');

    // 5. Choose Crédito
    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'g6',
      timestamp: now,
      buttonId: 'guided_kind:bogota:credit',
      buttonTitle: '💳 Crédito',
    });

    const saved = await sheets.getExpenseById('G-202611-0001');
    expect(saved).toMatchObject({
      category: 'Otros / Imprevistos',
      amount: 980000,
      paymentMethod: 'Banco de Bogotá Crédito',
      period: '2026-11',
    });
    expect(saved?.photoUrl).toContain('https://drive.google.com/file/d/');
  });

  it('configures real free balance via button cmd:libre or command "libre 320k"', async () => {
    const sheets = new SheetsService(new InMemorySheetsGateway());
    await sheets.ensureWorkbookStructure();
    const drive = new DriveService(new InMemoryDriveGateway(), 'root-drive');
    const waGateway = new FakeWhatsAppGateway();
    const whatsapp = new WhatsAppService(waGateway);
    const gemini = new GeminiService(new StubGeminiGateway());

    const now = new Date('2026-11-27T18:35:00-05:00');
    const router = new MessageRouter({
      sheets,
      drive,
      whatsapp,
      gemini,
      nowProvider: () => now,
    });

    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'l1',
      timestamp: now,
      buttonId: 'cmd:libre',
      buttonTitle: '⚙️ Saldo libre',
    });
    expect((await sheets.getSession(now)).step).toBe('configuring_free_pocket');

    await router.handleEvent({
      kind: 'text',
      from: userPhone,
      wamid: 'l2',
      timestamp: now,
      text: '320k',
    });

    const snap = await sheets.getPeriodBudgetSnapshot('2026-11');
    expect(snap.pocketRemaining).toBe(320000);
    expect((await sheets.getSession(now)).step).toBe('idle');
  });

  it('preserves description and amount if user types "Compra de monitor de 500 mil" right after tapping Nuevo gasto', async () => {
    const sheets = new SheetsService(new InMemorySheetsGateway());
    await sheets.ensureWorkbookStructure();
    const drive = new DriveService(new InMemoryDriveGateway(), 'root-drive');
    const waGateway = new FakeWhatsAppGateway();
    const whatsapp = new WhatsAppService(waGateway);
    const gemini = new GeminiService(new StubGeminiGateway());
    const now = new Date('2026-11-27T19:56:00-05:00');
    const router = new MessageRouter({
      sheets,
      drive,
      whatsapp,
      gemini,
      nowProvider: () => now,
    });

    // 1. Tap Nuevo gasto
    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'm1',
      timestamp: now,
      buttonId: 'cmd:nuevo',
      buttonTitle: '➕ Nuevo gasto',
    });

    // 2. Type "Compra de monitor de 500 mil" before picking category
    await router.handleEvent({
      kind: 'text',
      from: userPhone,
      wamid: 'm2',
      timestamp: now,
      text: 'Compra de monitor de 500 mil',
    });

    // 3. Pick category -> skips guided_amount because 500.000 was already captured!
    await router.handleEvent({
      kind: 'list_reply',
      from: userPhone,
      wamid: 'm3',
      timestamp: now,
      rowId: 'guided_cat:cat_antojos',
      rowTitle: '🎉 Antojos / Salidas',
    });
    expect((await sheets.getSession(now)).step).toBe('guided_details');

    // 4. Tap Continuar -> Efectivo
    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'm4',
      timestamp: now,
      buttonId: 'guided:skip_details',
      buttonTitle: '⏭️ Continuar',
    });
    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'm5',
      timestamp: now,
      buttonId: 'guided_pm_root:cash',
      buttonTitle: '1️⃣ Efectivo',
    });

    const saved = await sheets.getExpenseById('G-202611-0001');
    expect(saved).toMatchObject({
      category: 'Antojos / Salidas',
      amount: 500000,
      description: 'Compra de monitor',
      paymentMethod: 'Efectivo',
    });
  });
});

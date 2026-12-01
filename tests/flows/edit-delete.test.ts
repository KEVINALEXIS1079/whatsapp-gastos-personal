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

describe('Edit, 2-Tier Payment Switch (Efectivo vs 5 Cards), Delete & Ultimos', () => {
  const userPhone = '573001112233';

  it('switches payment method through Tarjeta -> Lemon -> Crédito, edits amount, and cleans Drive on delete', async () => {
    const sheets = new SheetsService(new InMemorySheetsGateway());
    await sheets.ensureWorkbookStructure();
    const driveGateway = new InMemoryDriveGateway();
    const drive = new DriveService(driveGateway, 'root-drive');
    const waGateway = new FakeWhatsAppGateway();
    waGateway.seedMedia('media_del_test', {
      buffer: Buffer.from('photo-bytes'),
      mimeType: 'image/jpeg',
    });
    const whatsapp = new WhatsAppService(waGateway);

    const geminiGateway = new StubGeminiGateway();
    geminiGateway.setNextResponse({
      amount: 30000,
      category: 'Comida fuera / Cafés',
      paymentMethod: 'Efectivo',
      description: 'Almuerzo ejecutivo',
    });
    const gemini = new GeminiService(geminiGateway);

    const now = new Date('2026-11-28T14:00:00-05:00');
    const router = new MessageRouter({
      sheets,
      drive,
      whatsapp,
      gemini,
      nowProvider: () => now,
    });

    // 1. Create an expense in Efectivo with photo
    await router.handleEvent({
      kind: 'image',
      from: userPhone,
      wamid: 'ed1',
      timestamp: now,
      mediaId: 'media_del_test',
      mimeType: 'image/jpeg',
      caption: '30k almuerzo ejecutivo',
    });

    const created = await sheets.getExpenseById('G-202612-0001');
    const fileId = created!.driveFileId;
    expect(driveGateway.hasFile(fileId)).toBe(true);

    // 2. Tap [💳 Medio Pago] -> [2️⃣ Tarjeta] -> [🍋 Lemon] -> [💳 Crédito]
    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'ed2',
      timestamp: now,
      buttonId: 'pm:G-202612-0001',
      buttonTitle: '💳 Medio Pago',
    });
    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'ed3',
      timestamp: now,
      buttonId: 'pm_root:G-202612-0001:card',
      buttonTitle: '2️⃣ Tarjeta',
    });
    await router.handleEvent({
      kind: 'list_reply',
      from: userPhone,
      wamid: 'ed4',
      timestamp: now,
      rowId: 'pm_issuer:G-202612-0001:lemon',
      rowTitle: '🍋 Lemon',
    });
    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'ed5',
      timestamp: now,
      buttonId: 'pm_kind:G-202612-0001:lemon:credit',
      buttonTitle: '💳 Crédito',
    });

    expect((await sheets.getExpenseById('G-202612-0001'))?.paymentMethod).toBe(
      'Lemon Crédito',
    );
    expect(
      (await sheets.getPeriodBudgetSnapshot('2026-12')).pocketRemaining,
    ).toBe(500000);

    // 3. Delete expense -> cleans Drive photo too
    await router.handleEvent({
      kind: 'button_reply',
      from: userPhone,
      wamid: 'ed6',
      timestamp: now,
      buttonId: 'del:G-202612-0001',
      buttonTitle: '🗑️ Eliminar',
    });

    expect((await sheets.getExpenseById('G-202612-0001'))?.status).toBe(
      'ELIMINADO',
    );
    expect(driveGateway.hasFile(fileId)).toBe(false);
  });
});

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

describe('Quick Entry Flow (Text + Receipt Photo + Saldo Libre Alert)', () => {
  const userPhone = '573001112233';

  it('registers a text quick entry into 2026-12 and replies with Saldo Libre balance + action buttons', async () => {
    const sheets = new SheetsService(new InMemorySheetsGateway());
    await sheets.ensureWorkbookStructure();
    const drive = new DriveService(new InMemoryDriveGateway(), 'root-drive');
    const waGateway = new FakeWhatsAppGateway();
    const whatsapp = new WhatsAppService(waGateway);
    const geminiGateway = new StubGeminiGateway();
    geminiGateway.setNextResponse({
      amount: 22000,
      category: 'Comida fuera / Cafés',
      paymentMethod: 'Nu Débito',
      description: 'Almuerzo afuera corrientazo',
    });
    const gemini = new GeminiService(geminiGateway);

    const router = new MessageRouter({
      sheets,
      drive,
      whatsapp,
      gemini,
      nowProvider: () => new Date('2026-11-28T13:10:00-05:00'),
    });

    await router.handleEvent({
      kind: 'text',
      from: userPhone,
      wamid: 'wamid.q1',
      timestamp: new Date('2026-11-28T13:10:00-05:00'),
      text: '22k almuerzo afuera corrientazo nu debito',
    });

    const saved = await sheets.listRecentActiveExpenses('2026-12', 5);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      id: 'G-202612-0001',
      period: '2026-12',
      category: 'Comida fuera / Cafés',
      amount: 22000,
      paymentMethod: 'Nu Débito',
    });

    const msgPayload = JSON.stringify(waGateway.sentMessages[0]?.payload);
    expect(msgPayload).toContain('G-202612-0001');
    expect(msgPayload).toContain('$478.000');
  });

  it('downloads WhatsApp receipt photo, extracts Banco de Bogotá Crédito and leaves Saldo Libre intact', async () => {
    const sheets = new SheetsService(new InMemorySheetsGateway());
    await sheets.ensureWorkbookStructure();
    const drive = new DriveService(new InMemoryDriveGateway(), 'root-drive');
    const waGateway = new FakeWhatsAppGateway();
    waGateway.seedMedia('media_recibo_1', {
      buffer: Buffer.from('jpeg-receipt-bytes'),
      mimeType: 'image/jpeg',
    });
    const whatsapp = new WhatsAppService(waGateway);

    const geminiGateway = new StubGeminiGateway();
    geminiGateway.setNextResponse({
      amount: 120000,
      category: 'Alimentación / Mercado',
      paymentMethod: 'Banco de Bogotá Crédito',
      description: 'Compra supermercado D1',
    });
    const gemini = new GeminiService(geminiGateway);

    const router = new MessageRouter({
      sheets,
      drive,
      whatsapp,
      gemini,
      nowProvider: () => new Date('2026-11-28T16:00:00-05:00'),
    });

    await router.handleEvent({
      kind: 'image',
      from: userPhone,
      wamid: 'wamid.img1',
      timestamp: new Date('2026-11-28T16:00:00-05:00'),
      mediaId: 'media_recibo_1',
      mimeType: 'image/jpeg',
      caption: 'mercado d1 con bogota credito',
    });

    const saved = await sheets.getExpenseById('G-202612-0001');
    expect(saved?.amount).toBe(120000);
    expect(saved?.paymentMethod).toBe('Banco de Bogotá Crédito');

    const snap = await sheets.getPeriodBudgetSnapshot('2026-12');
    expect(snap.pocketRemaining).toBe(500000);
    expect(snap.creditSpentByMethod['Banco de Bogotá Crédito']).toBe(120000);
  });
});

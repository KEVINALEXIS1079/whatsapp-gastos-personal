import { describe, expect, it } from 'vitest';
import {
  DriveService,
  InMemoryDriveGateway,
} from '../../src/services/drive.service.js';

describe('DriveService (Receipts by Billing Period)', () => {
  it('reuses existing period folder without duplicating and uploads image with clean filename', async () => {
    const gateway = new InMemoryDriveGateway();
    const service = new DriveService(gateway, 'root-folder-123');

    const first = await service.uploadReceipt({
      period: '2026-12',
      expenseId: 'G-202612-0001',
      category: 'Comida fuera / Cafés',
      buffer: Buffer.from('fake-jpg-1'),
      mimeType: 'image/jpeg',
    });

    const second = await service.uploadReceipt({
      period: '2026-12',
      expenseId: 'G-202612-0002',
      category: 'Alimentación / Mercado',
      buffer: Buffer.from('fake-png-2'),
      mimeType: 'image/png',
    });

    expect(gateway.listFolders('root-folder-123')).toHaveLength(1);
    expect(first.fileName).toBe('G-202612-0001_comida-fuera-cafes.jpg');
    expect(second.fileName).toBe('G-202612-0002_alimentacion-mercado.png');
    expect(first.webViewLink).toContain(first.fileId);
  });

  it('deletes receipt cleanly and ignores already-deleted (404) files safely', async () => {
    const gateway = new InMemoryDriveGateway();
    const service = new DriveService(gateway, 'root-folder-123');

    const uploaded = await service.uploadReceipt({
      period: '2026-12',
      expenseId: 'G-202612-0003',
      category: 'Aseo',
      buffer: Buffer.from('fake-webp'),
      mimeType: 'image/webp',
    });

    expect(gateway.hasFile(uploaded.fileId)).toBe(true);
    await service.deleteReceipt(uploaded.fileId);
    expect(gateway.hasFile(uploaded.fileId)).toBe(false);

    // Calling deleteReceipt again on missing file should not throw
    await expect(service.deleteReceipt(uploaded.fileId)).resolves.toBeUndefined();
  });
});

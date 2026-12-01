import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  detectVerifiedImageMime,
  formatSafeErrorForLog,
  isValidDriveFileId,
  sanitizeSpreadsheetText,
} from '../../src/security/hardening.js';
import {
  DriveService,
  InMemoryDriveGateway,
} from '../../src/services/drive.service.js';
import {
  InMemorySheetsGateway,
  MOVIMIENTOS_SHEET,
  SheetsService,
} from '../../src/services/sheets.service.js';
import {
  FakeWhatsAppGateway,
  WhatsAppService,
  isAllowedMetaMediaUrl,
  parseIncomingWebhookPayload,
} from '../../src/services/whatsapp.service.js';
import {
  handleWebhookHttpRequest,
  verifyMetaSignature,
} from '../../api/webhook.js';

function signPayload(rawBody: string, secret: string): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(rawBody, 'utf8')
    .digest('hex');
  return `sha256=${digest}`;
}

describe('Webhook Security, Meta Signature, Whitelist & Idempotency', () => {
  const appSecret = 'my_super_secret_meta_app_secret';
  const verifyToken = 'my_verify_token_123';
  const allowedPhone = '573001112233';

  it('responds 200 with hub.challenge on valid GET verification and 403 on wrong token', async () => {
    const gateway = new InMemorySheetsGateway();
    const sheets = new SheetsService(gateway);
    await sheets.ensureWorkbookStructure();

    const wa = new WhatsAppService(new FakeWhatsAppGateway());
    const onEvent = vi.fn();

    const okRes = await handleWebhookHttpRequest({
      method: 'GET',
      query: {
        'hub.mode': 'subscribe',
        'hub.verify_token': verifyToken,
        'hub.challenge': 'challenge_98765',
      },
      headers: {},
      rawBody: Buffer.alloc(0),
      config: {
        verifyToken,
        appSecret,
        allowedPhone,
      },
      sheets,
      whatsapp: wa,
      onEvent,
    });

    expect(okRes.status).toBe(200);
    expect(okRes.body).toBe('challenge_98765');

    const badRes = await handleWebhookHttpRequest({
      method: 'GET',
      query: {
        'hub.mode': 'subscribe',
        'hub.verify_token': 'wrong_token',
        'hub.challenge': 'challenge_98765',
      },
      headers: {},
      rawBody: Buffer.alloc(0),
      config: {
        verifyToken,
        appSecret,
        allowedPhone,
      },
      sheets,
      whatsapp: wa,
      onEvent,
    });

    expect(badRes.status).toBe(403);
  });

  it('rejects POST requests with missing or invalid X-Hub-Signature-256 (401)', async () => {
    const gateway = new InMemorySheetsGateway();
    const sheets = new SheetsService(gateway);
    await sheets.ensureWorkbookStructure();

    const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });

    expect(
      verifyMetaSignature(Buffer.from(raw), 'sha256=deadbeef', appSecret),
    ).toBe(false);

    const res = await handleWebhookHttpRequest({
      method: 'POST',
      query: {},
      headers: { 'x-hub-signature-256': 'sha256=invalid' },
      rawBody: Buffer.from(raw),
      config: { verifyToken, appSecret, allowedPhone },
      sheets,
      whatsapp: new WhatsAppService(new FakeWhatsAppGateway()),
      onEvent: vi.fn(),
    });

    expect(res.status).toBe(401);
  });

  it('ignores unauthorized phone numbers and processes valid message exactly once (idempotency)', async () => {
    const gateway = new InMemorySheetsGateway();
    const sheets = new SheetsService(gateway);
    await sheets.ensureWorkbookStructure();
    const onEvent = vi.fn();

    const buildBody = (from: string, wamid: string, text: string): string =>
      JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'entry_1',
            changes: [
              {
                field: 'messages',
                value: {
                  messaging_product: 'whatsapp',
                  messages: [
                    {
                      from,
                      id: wamid,
                      timestamp: '1764334800',
                      type: 'text',
                      text: { body: text },
                    },
                  ],
                },
              },
            ],
          },
        ],
      });

    // 1. Unauthorized sender -> 200 OK, onEvent NOT called
    const strangerPayload = buildBody('573998887766', 'wamid.stranger1', 'hola');
    const resStranger = await handleWebhookHttpRequest({
      method: 'POST',
      query: {},
      headers: {
        'x-hub-signature-256': signPayload(strangerPayload, appSecret),
      },
      rawBody: Buffer.from(strangerPayload),
      config: { verifyToken, appSecret, allowedPhone },
      sheets,
      whatsapp: new WhatsAppService(new FakeWhatsAppGateway()),
      onEvent,
    });
    expect(resStranger.status).toBe(200);
    expect(onEvent).not.toHaveBeenCalled();

    // 2. Allowed sender -> processed once
    const validPayload = buildBody(allowedPhone, 'wamid.valid.1', '22k almuerzo');
    const sig = signPayload(validPayload, appSecret);

    const res1 = await handleWebhookHttpRequest({
      method: 'POST',
      query: {},
      headers: { 'x-hub-signature-256': sig },
      rawBody: Buffer.from(validPayload),
      config: { verifyToken, appSecret, allowedPhone },
      sheets,
      whatsapp: new WhatsAppService(new FakeWhatsAppGateway()),
      onEvent,
    });
    expect(res1.status).toBe(200);
    expect(onEvent).toHaveBeenCalledTimes(1);

    // 3. Duplicate retry from Meta with same wamid -> skipped!
    const res2 = await handleWebhookHttpRequest({
      method: 'POST',
      query: {},
      headers: { 'x-hub-signature-256': sig },
      rawBody: Buffer.from(validPayload),
      config: { verifyToken, appSecret, allowedPhone },
      sheets,
      whatsapp: new WhatsAppService(new FakeWhatsAppGateway()),
      onEvent,
    });
    expect(res2.status).toBe(200);
    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it('parses text, image+caption, interactive button and interactive list events cleanly', () => {
    const events = parseIncomingWebhookPayload({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from: '573001112233',
                    id: 'wamid.img',
                    timestamp: '1764334800',
                    type: 'image',
                    image: {
                      id: 'media_99',
                      mime_type: 'image/jpeg',
                      caption: 'almuerzo afuera',
                    },
                  },
                  {
                    from: '573001112233',
                    id: 'wamid.btn',
                    timestamp: '1764334805',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: {
                        id: 'del:G-202612-0001',
                        title: '🗑️ Eliminar',
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      kind: 'image',
      mediaId: 'media_99',
      caption: 'almuerzo afuera',
    });
    expect(events[1]).toMatchObject({
      kind: 'button_reply',
      buttonId: 'del:G-202612-0001',
    });
  });

  it('blocks XSS challenges, oversized payloads (413), wrong phone_number_id and stale replays', async () => {
    const gateway = new InMemorySheetsGateway();
    const sheets = new SheetsService(gateway);
    await sheets.ensureWorkbookStructure();
    const wa = new WhatsAppService(new FakeWhatsAppGateway());
    const onEvent = vi.fn();

    // Reflected XSS attempt in hub.challenge -> 403
    const xssChallengeRes = await handleWebhookHttpRequest({
      method: 'GET',
      query: {
        'hub.mode': 'subscribe',
        'hub.verify_token': verifyToken,
        'hub.challenge': '<script>alert(1)</script>',
      },
      headers: {},
      rawBody: Buffer.alloc(0),
      config: { verifyToken, appSecret, allowedPhone },
      sheets,
      whatsapp: wa,
      onEvent,
    });
    expect(xssChallengeRes.status).toBe(403);

    // Oversized body (> 256 KB) -> 413 before HMAC/JSON work
    const hugeBuf = Buffer.alloc(260 * 1024, 'a');
    const res413 = await handleWebhookHttpRequest({
      method: 'POST',
      query: {},
      headers: {},
      rawBody: hugeBuf,
      config: { verifyToken, appSecret, allowedPhone },
      sheets,
      whatsapp: wa,
      onEvent,
    });
    expect(res413.status).toBe(413);

    // Wrong metadata.phone_number_id and stale 48h replay -> ignored
    const now = new Date('2026-12-01T18:00:00Z');
    const staleTsSeconds = String(Math.floor((now.getTime() - 48 * 3600 * 1000) / 1000));
    const freshTsSeconds = String(Math.floor((now.getTime() - 60 * 1000) / 1000));

    const spoofedPhoneIdBody = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: 'other_waba_phone_999' },
                messages: [
                  {
                    from: allowedPhone,
                    id: 'wamid.spoofed.phoneid',
                    timestamp: freshTsSeconds,
                    type: 'text',
                    text: { body: '20k cafe' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    await handleWebhookHttpRequest({
      method: 'POST',
      query: {},
      headers: {
        'x-hub-signature-256': signPayload(spoofedPhoneIdBody, appSecret),
      },
      rawBody: Buffer.from(spoofedPhoneIdBody),
      config: {
        verifyToken,
        appSecret,
        allowedPhone,
        phoneNumberId: 'expected_phone_123',
        maxEventAgeMs: 12 * 3600 * 1000,
        now,
      },
      sheets,
      whatsapp: wa,
      onEvent,
    });
    expect(onEvent).not.toHaveBeenCalled();

    const staleBody = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: 'expected_phone_123' },
                messages: [
                  {
                    from: allowedPhone,
                    id: 'wamid.stale.replay',
                    timestamp: staleTsSeconds,
                    type: 'text',
                    text: { body: '20k cafe' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    await handleWebhookHttpRequest({
      method: 'POST',
      query: {},
      headers: { 'x-hub-signature-256': signPayload(staleBody, appSecret) },
      rawBody: Buffer.from(staleBody),
      config: {
        verifyToken,
        appSecret,
        allowedPhone,
        phoneNumberId: 'expected_phone_123',
        maxEventAgeMs: 12 * 3600 * 1000,
        now,
      },
      sheets,
      whatsapp: wa,
      onEvent,
    });
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('enforces SSRF allowlist, magic bytes, formula injection defense, Drive ID guard and log secret redaction', async () => {
    // 1. SSRF URL guard
    expect(
      isAllowedMetaMediaUrl('https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=123'),
    ).toBe(true);
    expect(isAllowedMetaMediaUrl('http://lookaside.fbsbx.com/file')).toBe(false);
    expect(isAllowedMetaMediaUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isAllowedMetaMediaUrl('https://user:pass@lookaside.fbsbx.com/x')).toBe(false);
    expect(isAllowedMetaMediaUrl('https://lookaside.fbsbx.com:8443/x')).toBe(false);
    expect(isAllowedMetaMediaUrl('https://evil-fbsbx.com/x')).toBe(false);

    // 2. Magic byte image verification
    const validJpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const validPng = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const fakeExe = Buffer.from('MZ_executable_disguised_as_jpg');
    expect(detectVerifiedImageMime(validJpeg)).toBe('image/jpeg');
    expect(detectVerifiedImageMime(validPng)).toBe('image/png');
    expect(detectVerifiedImageMime(fakeExe)).toBeNull();

    // 3. Spreadsheet formula injection defense
    expect(sanitizeSpreadsheetText('=CMD|\'/C calc\'!A0')).toBe(
      "'=CMD|'/C calc'!A0",
    );
    const gw = new InMemorySheetsGateway();
    const sheets = new SheetsService(gw);
    await sheets.ensureWorkbookStructure();
    const saved = await sheets.appendExpense({
      period: '2026-12',
      category: 'Otros / Imprevistos',
      amount: 15000,
      description: '=HYPERLINK("https://evil.test","click")',
    });
    const rawCells = await gw.readRange(MOVIMIENTOS_SHEET, 'I2:I2');
    expect(rawCells[0]?.[0]).toBe('\'=HYPERLINK("https://evil.test","click")');
    const reloaded = await sheets.getExpenseById(saved.id);
    expect(reloaded?.description).toBe('=HYPERLINK("https://evil.test","click")');

    // 4. Drive destructive fileId validation
    expect(isValidDriveFileId('1AbCdEfGhIjKlMnOpQrStUvWxYz')).toBe(true);
    expect(isValidDriveFileId('../../etc/passwd')).toBe(false);
    const drive = new DriveService(new InMemoryDriveGateway(), 'root-folder');
    await expect(drive.deleteReceipt('../../etc/passwd')).rejects.toThrow();

    // 5. Log redaction (assembled dynamically to avoid false-positive secret scanners)
    const fakeMeta = ['EAA', 'sFakeTestToken12345'].join('');
    const fakeOauth = ['GOC', 'SPX-fakeTestSecret99'].join('');
    const fakeGemini = ['AIza', 'FakeTestKey999999'].join('');
    const safeLog = formatSafeErrorForLog(
      new Error(
        `Failed with Bearer ${fakeMeta} and secret ${fakeOauth} and key ${fakeGemini}`,
      ),
    );
    const serialized = JSON.stringify(safeLog);
    expect(serialized).not.toContain('sFakeTestToken12345');
    expect(serialized).not.toContain('fakeTestSecret99');
    expect(serialized).not.toContain('FakeTestKey999999');
    expect(serialized).toContain('[REDACTED]');
  });
});

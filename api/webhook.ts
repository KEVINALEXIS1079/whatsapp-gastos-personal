import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { URL } from 'node:url';
import {
  loadEnv,
  normalizePhoneNumber,
  resolveGoogleCredentialsFromEnv,
} from '../src/config/env.js';
import { MessageRouter } from '../src/flows/router.js';
import {
  constantTimeSecretEquals,
  formatSafeErrorForLog,
} from '../src/security/hardening.js';
import {
  DriveService,
  GoogleDriveGateway,
} from '../src/services/drive.service.js';
import {
  GeminiService,
  GoogleGeminiGateway,
} from '../src/services/gemini.service.js';
import {
  GoogleSheetsGateway,
  SheetsService,
} from '../src/services/sheets.service.js';
import {
  MetaWhatsAppGateway,
  WhatsAppService,
  parseIncomingWebhookPayload,
  type IncomingWhatsAppEvent,
} from '../src/services/whatsapp.service.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

const MAX_WEBHOOK_BODY_BYTES = 256 * 1024; // 256 KB
const DEFAULT_MAX_EVENT_AGE_MS = 12 * 60 * 60 * 1000; // 12 horas anti-replay
const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000; // 10 min tolerancia de reloj
const MAX_EVENTS_PER_BATCH = 10;

export function verifyMetaSignature(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = signatureHeader.slice('sha256='.length).trim();
  if (!/^[a-f0-9]{64}$/i.test(providedHex)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex');

  return constantTimeSecretEquals(
    providedHex.toLowerCase(),
    expectedHex.toLowerCase(),
  );
}

export interface WebhookSecurityConfig {
  readonly verifyToken: string;
  readonly appSecret: string;
  readonly allowedPhone: string;
  readonly phoneNumberId?: string;
  readonly maxEventAgeMs?: number;
  readonly now?: Date;
}

export interface WebhookHttpResult {
  readonly status: number;
  readonly body: string;
}

export async function handleWebhookHttpRequest(params: {
  method: string;
  query: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
  rawBody: Buffer;
  config: WebhookSecurityConfig;
  sheets: SheetsService;
  whatsapp: WhatsAppService;
  onEvent: (event: IncomingWhatsAppEvent) => Promise<void> | void;
}): Promise<WebhookHttpResult> {
  const method = params.method.toUpperCase();

  if (method === 'GET') {
    const mode = String(params.query['hub.mode'] ?? '');
    const token = String(params.query['hub.verify_token'] ?? '');
    const challenge = String(params.query['hub.challenge'] ?? '');

    if (
      mode === 'subscribe' &&
      token.length > 0 &&
      challenge.length > 0 &&
      challenge.length <= 256 &&
      /^[\w.-]+$/.test(challenge) &&
      constantTimeSecretEquals(token, params.config.verifyToken)
    ) {
      return { status: 200, body: challenge };
    }
    return { status: 403, body: 'Forbidden' };
  }

  if (method !== 'POST') {
    return { status: 405, body: 'Method Not Allowed' };
  }

  if (params.rawBody.byteLength > MAX_WEBHOOK_BODY_BYTES) {
    return { status: 413, body: 'Payload Too Large' };
  }

  const sigHeaderRaw = params.headers['x-hub-signature-256'];
  const sigHeader = Array.isArray(sigHeaderRaw)
    ? sigHeaderRaw[0]
    : sigHeaderRaw;

  if (
    !verifyMetaSignature(params.rawBody, sigHeader, params.config.appSecret)
  ) {
    return { status: 401, body: 'Invalid signature' };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(params.rawBody.toString('utf8'));
  } catch {
    return { status: 400, body: 'Invalid JSON' };
  }

  const events = parseIncomingWebhookPayload(parsedJson).slice(
    0,
    MAX_EVENTS_PER_BATCH,
  );
  const allowedNormalized = normalizePhoneNumber(params.config.allowedPhone);
  const expectedPhoneId = params.config.phoneNumberId?.trim();
  const nowMs = (params.config.now ?? new Date()).getTime();
  const maxAgeMs = params.config.maxEventAgeMs;

  for (const event of events) {
    if (
      expectedPhoneId &&
      event.recipientPhoneNumberId &&
      event.recipientPhoneNumberId !== expectedPhoneId
    ) {
      continue;
    }

    if (normalizePhoneNumber(event.from) !== allowedNormalized) {
      continue;
    }

    if (maxAgeMs !== undefined) {
      const ageMs = nowMs - event.timestamp.getTime();
      if (ageMs > maxAgeMs || ageMs < -MAX_FUTURE_SKEW_MS) {
        continue;
      }
    }

    if (await params.sheets.hasProcessedMessage(event.wamid)) {
      continue;
    }

    await params.sheets.markMessageProcessed(event.wamid);
    await params.onEvent(event);
  }

  return { status: 200, body: 'OK' };
}

function applySecurityHeaders(res: ServerResponse): void {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'",
  );
  res.setHeader(
    'Strict-Transport-Security',
    'max-age=63072000; includeSubDomains; preload',
  );
  res.setHeader('Cache-Control', 'no-store');
}

async function readRawStream(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.byteLength;
    if (total > MAX_WEBHOOK_BODY_BYTES + 1024) {
      chunks.push(buf.subarray(0, 1024));
      break;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

type WebhookNodeRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
};

function extractQueryParams(
  req: WebhookNodeRequest,
): Record<string, string | string[] | undefined> {
  if (req.query && Object.keys(req.query).length > 0) {
    return req.query;
  }
  const parsedUrl = new URL(req.url ?? '/', 'https://localhost');
  const out: Record<string, string> = {};
  parsedUrl.searchParams.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

export default async function handler(
  req: WebhookNodeRequest,
  res: ServerResponse,
): Promise<void> {
  applySecurityHeaders(res);

  try {
    const env = loadEnv();
    const googleCreds = resolveGoogleCredentialsFromEnv(env);
    const sheets = new SheetsService(
      new GoogleSheetsGateway({
        credentials: googleCreds,
        spreadsheetId: env.GOOGLE_SHEET_ID,
      }),
    );
    const drive = new DriveService(
      new GoogleDriveGateway({
        credentials: googleCreds,
      }),
      env.GOOGLE_DRIVE_FOLDER_ID,
    );
    const whatsapp = new WhatsAppService(
      new MetaWhatsAppGateway({
        accessToken: env.WHATSAPP_ACCESS_TOKEN,
        phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
      }),
    );
    const gemini = new GeminiService(
      new GoogleGeminiGateway({
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODEL,
      }),
    );

    const router = new MessageRouter({
      sheets,
      drive,
      whatsapp,
      gemini,
    });

    const rawBody =
      req.method === 'POST' ? await readRawStream(req) : Buffer.alloc(0);

    const result = await handleWebhookHttpRequest({
      method: req.method ?? 'GET',
      query: extractQueryParams(req),
      headers: req.headers as Record<string, string | string[] | undefined>,
      rawBody,
      config: {
        verifyToken: env.WHATSAPP_VERIFY_TOKEN,
        appSecret: env.WHATSAPP_APP_SECRET,
        allowedPhone: env.ALLOWED_WA_PHONE,
        phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
        maxEventAgeMs: DEFAULT_MAX_EVENT_AGE_MS,
      },
      sheets,
      whatsapp,
      onEvent: (event) => router.handleEvent(event),
    });

    res.statusCode = result.status;
    res.end(result.body);
  } catch (err: unknown) {
    console.error('Webhook processing error:', formatSafeErrorForLog(err));
    res.statusCode = 500;
    res.end('Internal Server Error');
  }
}

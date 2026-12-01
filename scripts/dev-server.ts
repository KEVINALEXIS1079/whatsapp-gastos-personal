import 'dotenv/config';
import http from 'node:http';
import { URL } from 'node:url';
import { handleWebhookHttpRequest } from '../api/webhook.js';
import {
  loadEnv,
  resolveGoogleCredentialsFromEnv,
} from '../src/config/env.js';
import { MessageRouter } from '../src/flows/router.js';
import { formatSafeErrorForLog } from '../src/security/hardening.js';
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
} from '../src/services/whatsapp.service.js';

const PORT = Number(process.env.PORT ?? 3000);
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
const router = new MessageRouter({ sheets, drive, whatsapp, gemini });

const HOST = '127.0.0.1';
const MAX_DEV_BODY_BYTES = 256 * 1024;

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
    if (reqUrl.pathname !== '/api/webhook') {
      res.writeHead(404, { 'X-Content-Type-Options': 'nosniff' }).end('Not Found');
      return;
    }

    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of req) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      total += buf.byteLength;
      if (total > MAX_DEV_BODY_BYTES + 1024) {
        chunks.push(buf.subarray(0, 1024));
        break;
      }
      chunks.push(buf);
    }
    const rawBody = Buffer.concat(chunks);

    const queryObj: Record<string, string> = {};
    reqUrl.searchParams.forEach((v, k) => {
      queryObj[k] = v;
    });

    const result = await handleWebhookHttpRequest({
      method: req.method ?? 'GET',
      query: queryObj,
      headers: req.headers as Record<string, string | string[] | undefined>,
      rawBody,
      config: {
        verifyToken: env.WHATSAPP_VERIFY_TOKEN,
        appSecret: env.WHATSAPP_APP_SECRET,
        allowedPhone: env.ALLOWED_WA_PHONE,
        phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
      },
      sheets,
      whatsapp,
      onEvent: (ev) => router.handleEvent(ev),
    });

    res.writeHead(result.status, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Cache-Control': 'no-store',
    });
    res.end(result.body);
  } catch (err: unknown) {
    console.error('Dev server error:', formatSafeErrorForLog(err));
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`🚀 Servidor local de desarrollo escuchando en http://${HOST}:${PORT}/api/webhook`);
});

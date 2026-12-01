import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { google } from 'googleapis';
import { resolveGoogleCredentialsFromEnv } from '../src/config/env.js';
import {
  createGoogleAuthClient,
  type GoogleAuthCredentials,
} from '../src/config/google-auth.js';
import { formatSafeErrorForLog } from '../src/security/hardening.js';
import {
  CONFIG_BOT_SHEET,
  DASHBOARD_SHEET,
  GoogleSheetsGateway,
  MOVIMIENTOS_SHEET,
  PRESUPUESTO_2026_SHEET,
  PRESUPUESTO_2027_SHEET,
  SheetsService,
} from '../src/services/sheets.service.js';
import { applyVisualStylingAndCharts } from '../src/services/sheets-visuals.js';

function upsertEnvVar(envPath: string, key: string, value: string): void {
  const escapedVal = value.includes('\n')
    ? `"${value.replace(/\r?\n/g, '\\n')}"`
    : value;
  const content = fs.existsSync(envPath)
    ? fs.readFileSync(envPath, 'utf8')
    : '';
  const regex = new RegExp(`^${key}=.*$`, 'm');

  const updated = regex.test(content)
    ? content.replace(regex, `${key}=${escapedVal}`)
    : `${content.trimEnd()}\n${key}=${escapedVal}\n`;

  fs.writeFileSync(envPath, updated, 'utf8');
}

function extractSheetId(raw: string): string {
  const match = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(raw);
  return match?.[1] ?? raw.trim();
}

async function discoverOrCreateSheetInFolder(params: {
  credentials: GoogleAuthCredentials;
  folderId: string;
}): Promise<string> {
  const auth = createGoogleAuthClient(params.credentials, [
    'https://www.googleapis.com/auth/drive',
    'https://www.googleapis.com/auth/spreadsheets',
  ]);
  const drive = google.drive({ version: 'v3', auth });

  const folderMeta = await drive.files.get({
    fileId: params.folderId,
    fields: 'id, name',
    supportsAllDrives: true,
  });
  console.log(`📁 Carpeta Drive conectada: "${folderMeta.data.name}"`);

  const res = await drive.files.list({
    q: `'${params.folderId}' in parents and trashed = false`,
    fields: 'files(id, name, mimeType)',
    pageSize: 20,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  const files = res.data.files ?? [];
  const existingSheet = files.find(
    (f) => f.mimeType === 'application/vnd.google-apps.spreadsheet',
  );

  if (existingSheet?.id) {
    console.log(
      `🔎 Google Sheet encontrado en la carpeta: "${existingSheet.name}" (${existingSheet.id})`,
    );
    return existingSheet.id;
  }

  const created = await drive.files.create({
    supportsAllDrives: true,
    fields: 'id, name',
    requestBody: {
      name: 'Finanzas Personales',
      mimeType: 'application/vnd.google-apps.spreadsheet',
      parents: [params.folderId],
    },
  });

  if (!created.data.id) {
    throw new Error('No se pudo crear el Google Sheet en la carpeta.');
  }

  console.log(
    `✨ Google Sheet creado automáticamente: "${created.data.name}" (${created.data.id})`,
  );
  return created.data.id;
}

async function main(): Promise<void> {
  const envPath = path.resolve(process.cwd(), '.env');
  const jsonKeyPath = path.resolve(process.cwd(), 'google-credentials.json');

  if (
    !process.env.GOOGLE_OAUTH_REFRESH_TOKEN &&
    fs.existsSync(jsonKeyPath)
  ) {
    const rawJson = JSON.parse(fs.readFileSync(jsonKeyPath, 'utf8')) as {
      client_email?: string;
      private_key?: string;
    };
    if (rawJson.client_email && rawJson.private_key) {
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = rawJson.client_email;
      process.env.GOOGLE_PRIVATE_KEY = rawJson.private_key;
      upsertEnvVar(envPath, 'GOOGLE_SERVICE_ACCOUNT_EMAIL', rawJson.client_email);
      upsertEnvVar(envPath, 'GOOGLE_PRIVATE_KEY', rawJson.private_key);
    }
  }

  const credentials = resolveGoogleCredentialsFromEnv(process.env);
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() ?? '';
  let sheetId = extractSheetId(process.env.GOOGLE_SHEET_ID ?? '');

  if (!sheetId && folderId) {
    sheetId = await discoverOrCreateSheetInFolder({
      credentials,
      folderId,
    });
    upsertEnvVar(envPath, 'GOOGLE_SHEET_ID', sheetId);
  }

  if (!sheetId) {
    throw new Error('Falta GOOGLE_SHEET_ID o GOOGLE_DRIVE_FOLDER_ID en .env');
  }

  const gateway = new GoogleSheetsGateway({
    credentials,
    spreadsheetId: sheetId,
  });

  const resetBudget = process.argv.includes('--reset-budget');
  const service = new SheetsService(gateway);
  await service.ensureWorkbookStructure({
    refreshFormulaSheets: resetBudget,
    refreshDashboard: true,
    defaultPeriod: 'TODOS',
  });
  const normalizedCount = await service.normalizeLegacyRows();
  await applyVisualStylingAndCharts(gateway);

  console.log('✅ Google Sheet configurado correctamente:');
  console.log(`   • ${DASHBOARD_SHEET} (totales Hormiga vs. Emergencia vs. Variable + 3 gráficos en vivo)`);
  console.log(`   • ${MOVIMIENTOS_SHEET} (colores automáticos por Tipo y Estado; ${normalizedCount} fila(s) normalizada(s))`);
  console.log(`   • ${PRESUPUESTO_2026_SHEET} (cifras 2026 + fórmulas SUMIFS en vivo)`);
  console.log(`   • ${PRESUPUESTO_2027_SHEET} (cifras 2027 + fórmulas SUMIFS en vivo)`);
  console.log(`   • ${CONFIG_BOT_SHEET} (estado oculto e idempotencia del bot)`);
}

main().catch((err: unknown) => {
  console.error('❌ Error configurando Google Sheet:', formatSafeErrorForLog(err));
  process.exitCode = 1;
});

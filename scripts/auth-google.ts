import 'dotenv/config';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { URL } from 'node:url';
import { google } from 'googleapis';
import {
  constantTimeSecretEquals,
  formatSafeErrorForLog,
} from '../src/security/hardening.js';

const CALLBACK_HOST = '127.0.0.1';
const CALLBACK_PORT = 4321;
const REDIRECT_URI = `http://localhost:${CALLBACK_PORT}/oauth2callback`;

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

  fs.writeFileSync(envPath, updated, { encoding: 'utf8', mode: 0o600 });
}

function findOAuthClientJson(): {
  clientId: string;
  clientSecret: string;
  sourceFile: string;
} | null {
  const searchDirs = [process.cwd(), path.join(os.homedir(), 'Downloads')];

  for (const dir of searchDirs) {
    if (!fs.existsSync(dir)) continue;
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => path.join(dir, f))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);

    for (const fullPath of files) {
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as {
          installed?: { client_id?: string; client_secret?: string };
          web?: { client_id?: string; client_secret?: string };
        };
        const cfg = parsed.installed ?? parsed.web;
        if (cfg?.client_id && cfg?.client_secret) {
          return {
            clientId: cfg.client_id,
            clientSecret: cfg.client_secret,
            sourceFile: fullPath,
          };
        }
      } catch {
        continue;
      }
    }
  }
  return null;
}

function openUrlInBrowser(url: string): void {
  const bravePath =
    'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
  if (fs.existsSync(bravePath)) {
    spawn(bravePath, [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('cmd.exe', ['/c', 'start', '', url], {
      detached: true,
      stdio: 'ignore',
    }).unref();
  }
}

async function main(): Promise<void> {
  const envPath = path.resolve(process.cwd(), '.env');
  const found = findOAuthClientJson();

  const clientId = found?.clientId ?? process.env.GOOGLE_OAUTH_CLIENT_ID ?? '';
  const clientSecret =
    found?.clientSecret ?? process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? '';

  if (!clientId || !clientSecret) {
    throw new Error(
      'No encontré ningún archivo client_secret_*.json en Descargas ni en el proyecto.',
    );
  }

  if (found) {
    console.log(`🔎 OAuth JSON detectado: ${path.basename(found.sourceFile)}`);
  }

  const oauth2Client = new google.auth.OAuth2(
    clientId,
    clientSecret,
    REDIRECT_URI,
  );

  const oauthState = crypto.randomBytes(24).toString('hex');

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    state: oauthState,
    scope: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive',
    ],
  });

  console.log('\n🌐 Abriendo ventana de autorización en el navegador...');
  console.log(`Si no se abre sola, entra aquí:\n${authUrl}\n`);
  openUrlInBrowser(authUrl);

  const code = await new Promise<string>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');

      const reqUrl = new URL(req.url ?? '/', REDIRECT_URI);
      if (reqUrl.pathname !== '/oauth2callback') {
        res.writeHead(404).end();
        return;
      }
      const authCode = reqUrl.searchParams.get('code');
      const returnedState = reqUrl.searchParams.get('state') ?? '';
      const err = reqUrl.searchParams.get('error');

      if (!constantTimeSecretEquals(returnedState, oauthState)) {
        res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h2>❌ Estado OAuth inválido (posible intento CSRF bloqueado).</h2>');
        server.close();
        reject(new Error('OAuth state mismatch'));
        return;
      }

      if (err || !authCode) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h2>❌ Autorización cancelada.</h2>');
        server.close();
        reject(new Error(`Error OAuth: ${err ?? 'sin código'}`));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<h2>✅ ¡Cuenta de Google conectada con éxito! Ya puedes cerrar esta pestaña.</h2>',
      );
      server.close();
      resolve(authCode);
    });

    server.listen(CALLBACK_PORT, CALLBACK_HOST);
  });

  const { tokens } = await oauth2Client.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error(
      'Google no devolvió refresh_token. Intenta nuevamente aceptando todos los permisos.',
    );
  }

  upsertEnvVar(envPath, 'GOOGLE_OAUTH_CLIENT_ID', clientId);
  upsertEnvVar(envPath, 'GOOGLE_OAUTH_CLIENT_SECRET', clientSecret);
  upsertEnvVar(envPath, 'GOOGLE_OAUTH_REFRESH_TOKEN', tokens.refresh_token);

  console.log('✅ Refresh token guardado en .env. Creando y configurando Google Sheet...');
}

main().catch((err: unknown) => {
  console.error('❌ Error en autorización Google OAuth:', formatSafeErrorForLog(err));
  process.exitCode = 1;
});

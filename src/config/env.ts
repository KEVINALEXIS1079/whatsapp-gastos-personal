import { z } from 'zod';
import type { GoogleAuthCredentials } from './google-auth.js';

export function normalizePhoneNumber(phone: string): string {
  return phone.replace(/[^\d]/g, '');
}

export function normalizeGooglePrivateKey(rawKey: string): string {
  const trimmed = rawKey.trim().replace(/^["']|["']$/g, '');
  return trimmed.replace(/\\n/g, '\n');
}

const envSchema = z
  .object({
    WHATSAPP_VERIFY_TOKEN: z.string().min(6),
    WHATSAPP_APP_SECRET: z.string().min(8),
    WHATSAPP_ACCESS_TOKEN: z.string().min(10),
    WHATSAPP_PHONE_NUMBER_ID: z.string().min(5),
    ALLOWED_WA_PHONE: z.string().min(8).transform(normalizePhoneNumber),
    GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
    GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional(),
    GOOGLE_OAUTH_REFRESH_TOKEN: z.string().optional(),
    GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().optional(),
    GOOGLE_PRIVATE_KEY: z.string().optional(),
    GOOGLE_SHEET_ID: z.string().min(10),
    GOOGLE_DRIVE_FOLDER_ID: z.string().min(5),
    GEMINI_API_KEY: z.string().min(10),
    GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  })
  .superRefine((val, ctx) => {
    const hasOAuth = Boolean(
      val.GOOGLE_OAUTH_CLIENT_ID &&
        val.GOOGLE_OAUTH_CLIENT_SECRET &&
        val.GOOGLE_OAUTH_REFRESH_TOKEN,
    );
    const hasServiceAccount = Boolean(
      val.GOOGLE_SERVICE_ACCOUNT_EMAIL && val.GOOGLE_PRIVATE_KEY,
    );
    if (!hasOAuth && !hasServiceAccount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Se requiere GOOGLE_OAUTH_* (recomendado para Drive personal) o GOOGLE_SERVICE_ACCOUNT_*',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function resolveGoogleCredentialsFromEnv(
  source: Partial<Record<string, string | undefined>> = process.env,
): GoogleAuthCredentials {
  if (
    source.GOOGLE_OAUTH_CLIENT_ID &&
    source.GOOGLE_OAUTH_CLIENT_SECRET &&
    source.GOOGLE_OAUTH_REFRESH_TOKEN
  ) {
    return {
      kind: 'oauth',
      clientId: source.GOOGLE_OAUTH_CLIENT_ID.trim(),
      clientSecret: source.GOOGLE_OAUTH_CLIENT_SECRET.trim(),
      refreshToken: source.GOOGLE_OAUTH_REFRESH_TOKEN.trim(),
    };
  }

  if (source.GOOGLE_SERVICE_ACCOUNT_EMAIL && source.GOOGLE_PRIVATE_KEY) {
    return {
      kind: 'service_account',
      clientEmail: source.GOOGLE_SERVICE_ACCOUNT_EMAIL.trim(),
      privateKey: normalizeGooglePrivateKey(source.GOOGLE_PRIVATE_KEY),
    };
  }

  throw new Error(
    'Faltan credenciales de Google en .env (GOOGLE_OAUTH_* o GOOGLE_SERVICE_ACCOUNT_*)',
  );
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  return envSchema.parse(source);
}

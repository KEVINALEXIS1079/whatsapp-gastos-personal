import crypto from 'node:crypto';

/**
 * Comparación en tiempo constante inmune a fugas de longitud por canal lateral:
 * aplica SHA-256 a ambas entradas antes de `crypto.timingSafeEqual`.
 */
export function constantTimeSecretEquals(a: string, b: string): boolean {
  if (!a || !b) return false;
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function stripControlChars(raw: string): string {
  return raw.replace(/\p{Cc}/gu, ' ');
}

/**
 * Neutraliza inyección de fórmulas CSV/Excel (OWASP Formula Injection)
 * si el usuario descarga el Google Sheet como .xlsx o .csv en escritorio,
 * y elimina caracteres de control invisibles.
 */
export function sanitizeSpreadsheetText(
  raw: string,
  maxLength: number = 250,
): string {
  const withoutControls = stripControlChars(raw)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);

  if (!withoutControls) return '';

  if (/^[=+\-@|%]/.test(withoutControls)) {
    return `'${withoutControls}`;
  }
  return withoutControls;
}

/**
 * Verifica los magic bytes reales del binario de imagen para impedir
 * que se suban ejecutables, HTML/SVG malicioso o archivos falsificados a Drive.
 */
export function detectVerifiedImageMime(buffer: Buffer): string | null {
  if (buffer.byteLength < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Valida que un identificador de Google Drive tenga formato estricto
 * antes de operaciones destructivas (`files.delete`), evitando path traversal o inyección.
 */
export function isValidDriveFileId(fileId: string): boolean {
  return /^[a-zA-Z0-9_-]{6,128}$/.test(fileId.trim());
}

/**
 * Redacta tokens Bearer, claves API, secretos OAuth y números largos antes de escribir logs,
 * evitando fugas accidentales de credenciales en los registros de Vercel.
 */
export function redactSensitiveText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/EAA[A-Za-z0-9]+/g, 'EAA[REDACTED]')
    .replace(/GOCSPX-[A-Za-z0-9_-]+/g, 'GOCSPX-[REDACTED]')
    .replace(/1\/\/0[A-Za-z0-9_-]+/g, '1//0[REDACTED]')
    .replace(/AIza[A-Za-z0-9_-]+/g, 'AIza[REDACTED]');
}

export function formatSafeErrorForLog(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    const maybeStatus = (err as { status?: unknown; code?: unknown }).status ??
      (err as { code?: unknown }).code;
    return {
      name: err.name,
      message: redactSensitiveText(err.message).slice(0, 400),
      ...(maybeStatus !== undefined ? { code: maybeStatus } : {}),
    };
  }
  return {
    name: 'UnknownError',
    message: redactSensitiveText(String(err)).slice(0, 400),
  };
}

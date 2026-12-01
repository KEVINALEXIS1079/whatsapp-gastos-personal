import {
  ANT_CATEGORIES,
  CARD_ISSUERS,
  EMERGENCY_CATEGORIES,
  VARIABLE_CATEGORIES,
} from '../config/categories.js';
import {
  detectVerifiedImageMime,
  redactSensitiveText,
} from '../security/hardening.js';

export interface ReplyButtonOption {
  /** Max 256 chars */
  readonly id: string;
  /** Max 20 chars enforced by Meta */
  readonly title: string;
}

export interface ListRowOption {
  /** Max 200 chars */
  readonly id: string;
  /** Max 24 chars enforced by Meta */
  readonly title: string;
  /** Max 72 chars enforced by Meta */
  readonly description?: string;
}

export interface ListSectionOption {
  /** Max 24 chars enforced by Meta */
  readonly title: string;
  readonly rows: readonly ListRowOption[];
}

export interface DownloadedMedia {
  readonly buffer: Buffer;
  readonly mimeType: string;
}

export interface WhatsAppGateway {
  sendPayload(to: string, payload: Record<string, unknown>): Promise<void>;
  downloadMedia(mediaId: string): Promise<DownloadedMedia>;
}

const ALLOWED_META_MEDIA_HOST_SUFFIXES = [
  '.fbsbx.com',
  '.fbcdn.net',
  '.whatsapp.net',
  '.facebook.com',
] as const;

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_MEDIA_BYTES = 8 * 1024 * 1024; // 8 MB
const HTTP_TIMEOUT_MS = 15_000;
const MAX_INCOMING_TEXT_CHARS = 1_000;

export function isAllowedMetaMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase();
    // Bloquear literales IPv4 / IPv6
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
      return false;
    }
    return ALLOWED_META_MEDIA_HOST_SUFFIXES.some(
      (suffix) => host.endsWith(suffix) || host === suffix.slice(1),
    );
  } catch {
    return false;
  }
}

export class MetaWhatsAppGateway implements WhatsAppGateway {
  private readonly accessToken: string;
  private readonly phoneNumberId: string;
  private readonly apiVersion: string;

  constructor(params: {
    accessToken: string;
    phoneNumberId: string;
    apiVersion?: string;
  }) {
    this.accessToken = params.accessToken;
    this.phoneNumberId = params.phoneNumberId;
    this.apiVersion = params.apiVersion ?? 'v21.0';
  }

  async sendPayload(
    to: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const url = `https://graph.facebook.com/${this.apiVersion}/${encodeURIComponent(this.phoneNumberId)}/messages`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        ...payload,
      }),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(
        `WhatsApp Graph API error (${res.status}): ${redactSensitiveText(errBody).slice(0, 250)}`,
      );
    }
  }

  async downloadMedia(mediaId: string): Promise<DownloadedMedia> {
    if (!/^[\w.-]{1,128}$/.test(mediaId)) {
      throw new Error('ID de media inválido');
    }

    const metaUrl = `https://graph.facebook.com/${this.apiVersion}/${encodeURIComponent(mediaId)}`;
    const metaRes = await fetch(metaUrl, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
      redirect: 'error',
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    if (!metaRes.ok) {
      throw new Error(`Error consultando metadata de imagen (${metaRes.status})`);
    }

    const metaJson = (await metaRes.json()) as {
      url?: string;
      mime_type?: string;
      file_size?: number;
    };

    const downloadUrl = metaJson.url ?? '';
    if (!isAllowedMetaMediaUrl(downloadUrl)) {
      throw new Error('URL de descarga de media no pertenece a un dominio oficial de Meta');
    }

    const mimeType = (metaJson.mime_type ?? 'image/jpeg').toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      throw new Error(`Formato de archivo no soportado: ${mimeType}`);
    }

    if (metaJson.file_size && metaJson.file_size > MAX_MEDIA_BYTES) {
      throw new Error('La imagen supera el límite permitido de 8 MB');
    }

    const binRes = await fetch(downloadUrl, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
      redirect: 'error',
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    if (!binRes.ok) {
      throw new Error(`Error descargando imagen de WhatsApp (${binRes.status})`);
    }

    const arrayBuf = await binRes.arrayBuffer();
    if (arrayBuf.byteLength > MAX_MEDIA_BYTES) {
      throw new Error('La imagen descargada supera el límite permitido de 8 MB');
    }

    const buffer = Buffer.from(arrayBuf);
    const verifiedMime = detectVerifiedImageMime(buffer);
    if (!verifiedMime) {
      throw new Error(
        'El archivo recibido no corresponde a una imagen válida (JPEG, PNG o WebP)',
      );
    }

    return {
      buffer,
      mimeType: verifiedMime,
    };
  }
}

export interface SentWhatsAppMessage {
  readonly to: string;
  readonly payload: Record<string, unknown>;
}

export class FakeWhatsAppGateway implements WhatsAppGateway {
  public readonly sentMessages: SentWhatsAppMessage[] = [];
  private readonly mediaStore = new Map<string, DownloadedMedia>();

  seedMedia(mediaId: string, media: DownloadedMedia): void {
    this.mediaStore.set(mediaId, media);
  }

  async sendPayload(
    to: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    this.sentMessages.push({ to, payload });
  }

  async downloadMedia(mediaId: string): Promise<DownloadedMedia> {
    const item = this.mediaStore.get(mediaId);
    if (!item) {
      throw new Error(`Media no encontrada en FakeWhatsAppGateway: ${mediaId}`);
    }
    return item;
  }
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}…`;
}

export class WhatsAppService {
  constructor(private readonly gateway: WhatsAppGateway) {}

  async sendText(to: string, body: string): Promise<void> {
    await this.gateway.sendPayload(to, {
      type: 'text',
      text: { body, preview_url: false },
    });
  }

  async sendButtons(
    to: string,
    bodyText: string,
    buttons: readonly ReplyButtonOption[],
  ): Promise<void> {
    const capped = buttons.slice(0, 3).map((btn) => ({
      type: 'reply',
      reply: {
        id: btn.id.slice(0, 256),
        title: truncate(btn.title, 20),
      },
    }));

    await this.gateway.sendPayload(to, {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: truncate(bodyText, 1024) },
        action: { buttons: capped },
      },
    });
  }

  async sendList(params: {
    to: string;
    bodyText: string;
    buttonLabel: string;
    sections: readonly ListSectionOption[];
  }): Promise<void> {
    const sections = params.sections.map((sec) => ({
      title: truncate(sec.title, 24),
      rows: sec.rows.map((row) => ({
        id: row.id.slice(0, 200),
        title: truncate(row.title, 24),
        ...(row.description
          ? { description: truncate(row.description, 72) }
          : {}),
      })),
    }));

    await this.gateway.sendPayload(params.to, {
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: truncate(params.bodyText, 1024) },
        action: {
          button: truncate(params.buttonLabel, 20),
          sections,
        },
      },
    });
  }

  async sendCategoryPickerList(
    to: string,
    bodyText: string,
    rowIdPrefix: string = 'cat_pick:',
  ): Promise<void> {
    await this.sendList({
      to,
      bodyText,
      buttonLabel: 'Elegir categoría',
      sections: [
        {
          title: 'Presupuesto Variable',
          rows: VARIABLE_CATEGORIES.map((c) => ({
            id: `${rowIdPrefix}${c.id}`,
            title: c.shortTitle,
            description: c.description,
          })),
        },
        {
          title: 'Gastos Hormiga',
          rows: ANT_CATEGORIES.map((c) => ({
            id: `${rowIdPrefix}${c.id}`,
            title: c.shortTitle,
            description: c.description,
          })),
        },
        {
          title: 'Emergencias',
          rows: EMERGENCY_CATEGORIES.map((c) => ({
            id: `${rowIdPrefix}${c.id}`,
            title: c.shortTitle,
            description: c.description,
          })),
        },
      ],
    });
  }

  async downloadMedia(mediaId: string): Promise<DownloadedMedia> {
    return this.gateway.downloadMedia(mediaId);
  }

  async sendCardIssuerPickerList(
    to: string,
    bodyText: string,
    rowIdPrefix: string,
  ): Promise<void> {
    await this.sendList({
      to,
      bodyText,
      buttonLabel: 'Elegir entidad',
      sections: [
        {
          title: 'Tarjetas disponibles',
          rows: CARD_ISSUERS.map((issuer) => ({
            id: `${rowIdPrefix}${issuer.id}`,
            title: issuer.shortTitle,
            description: issuer.description,
          })),
        },
      ],
    });
  }
}

export type IncomingWhatsAppEvent =
  | {
      readonly kind: 'text';
      readonly from: string;
      readonly wamid: string;
      readonly timestamp: Date;
      readonly text: string;
      readonly recipientPhoneNumberId?: string;
    }
  | {
      readonly kind: 'image';
      readonly from: string;
      readonly wamid: string;
      readonly timestamp: Date;
      readonly mediaId: string;
      readonly mimeType: string;
      readonly caption: string;
      readonly recipientPhoneNumberId?: string;
    }
  | {
      readonly kind: 'button_reply';
      readonly from: string;
      readonly wamid: string;
      readonly timestamp: Date;
      readonly buttonId: string;
      readonly buttonTitle: string;
      readonly recipientPhoneNumberId?: string;
    }
  | {
      readonly kind: 'list_reply';
      readonly from: string;
      readonly wamid: string;
      readonly timestamp: Date;
      readonly rowId: string;
      readonly rowTitle: string;
      readonly recipientPhoneNumberId?: string;
    };

export function parseIncomingWebhookPayload(
  payload: unknown,
): IncomingWhatsAppEvent[] {
  const events: IncomingWhatsAppEvent[] = [];
  if (!payload || typeof payload !== 'object') return events;

  const entries = (payload as { entry?: unknown[] }).entry;
  if (!Array.isArray(entries)) return events;

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;

    for (const change of changes) {
      const valObj = (
        change as {
          value?: {
            metadata?: { phone_number_id?: unknown };
            messages?: Array<Record<string, unknown>>;
          };
        }
      )?.value;
      const recipientPhoneNumberId =
        typeof valObj?.metadata?.phone_number_id === 'string'
          ? valObj.metadata.phone_number_id.trim()
          : undefined;

      const messages = valObj?.messages;
      if (!Array.isArray(messages)) continue;

      for (const msg of messages) {
        const from = typeof msg.from === 'string' ? msg.from : '';
        const wamid = typeof msg.id === 'string' ? msg.id : '';
        if (!from || !wamid || wamid.length > 180) continue;

        const tsSeconds = Number(msg.timestamp ?? NaN);
        const timestamp = Number.isFinite(tsSeconds)
          ? new Date(tsSeconds * 1000)
          : new Date();

        const type = msg.type;
        if (type === 'text') {
          const body = (msg.text as { body?: string } | undefined)?.body ?? '';
          if (body.trim()) {
            events.push({
              kind: 'text',
              from,
              wamid,
              timestamp,
              text: body.trim().slice(0, MAX_INCOMING_TEXT_CHARS),
              ...(recipientPhoneNumberId ? { recipientPhoneNumberId } : {}),
            });
          }
        } else if (type === 'image') {
          const img = msg.image as
            | { id?: string; mime_type?: string; caption?: string }
            | undefined;
          if (img?.id && /^[\w.-]{1,128}$/.test(img.id)) {
            events.push({
              kind: 'image',
              from,
              wamid,
              timestamp,
              mediaId: img.id,
              mimeType: img.mime_type ?? 'image/jpeg',
              caption: (img.caption?.trim() ?? '').slice(
                0,
                MAX_INCOMING_TEXT_CHARS,
              ),
              ...(recipientPhoneNumberId ? { recipientPhoneNumberId } : {}),
            });
          }
        } else if (type === 'interactive') {
          const inter = msg.interactive as
            | {
                type?: string;
                button_reply?: { id?: string; title?: string };
                list_reply?: { id?: string; title?: string };
              }
            | undefined;

          if (inter?.type === 'button_reply' && inter.button_reply?.id) {
            events.push({
              kind: 'button_reply',
              from,
              wamid,
              timestamp,
              buttonId: inter.button_reply.id.slice(0, 256),
              buttonTitle: (inter.button_reply.title ?? '').slice(0, 64),
              ...(recipientPhoneNumberId ? { recipientPhoneNumberId } : {}),
            });
          } else if (inter?.type === 'list_reply' && inter.list_reply?.id) {
            events.push({
              kind: 'list_reply',
              from,
              wamid,
              timestamp,
              rowId: inter.list_reply.id.slice(0, 200),
              rowTitle: (inter.list_reply.title ?? '').slice(0, 64),
              ...(recipientPhoneNumberId ? { recipientPhoneNumberId } : {}),
            });
          }
        }
      }
    }
  }

  return events;
}

import { Readable } from 'node:stream';
import { google } from 'googleapis';
import {
  createGoogleAuthClient,
  type GoogleAuthCredentials,
} from '../config/google-auth.js';
import { isValidDriveFileId } from '../security/hardening.js';

export interface UploadedDriveFile {
  readonly fileId: string;
  readonly webViewLink: string;
  readonly fileName: string;
}

export interface DriveGateway {
  findSubfolderId(parentFolderId: string, folderName: string): Promise<string | null>;
  createSubfolder(parentFolderId: string, folderName: string): Promise<string>;
  uploadFile(params: {
    folderId: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{ fileId: string; webViewLink: string }>;
  deleteFile(fileId: string): Promise<void>;
}

function escapeDriveQueryLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export class GoogleDriveGateway implements DriveGateway {
  private readonly drive;

  constructor(
    params:
      | { credentials: GoogleAuthCredentials }
      | { clientEmail: string; privateKey: string },
  ) {
    const creds: GoogleAuthCredentials =
      'credentials' in params
        ? params.credentials
        : {
            kind: 'service_account',
            clientEmail: params.clientEmail,
            privateKey: params.privateKey,
          };
    const auth = createGoogleAuthClient(creds, [
      'https://www.googleapis.com/auth/drive',
    ]);
    this.drive = google.drive({ version: 'v3', auth });
  }

  async findSubfolderId(
    parentFolderId: string,
    folderName: string,
  ): Promise<string | null> {
    const q = [
      `name = '${escapeDriveQueryLiteral(folderName)}'`,
      `'${escapeDriveQueryLiteral(parentFolderId)}' in parents`,
      `mimeType = 'application/vnd.google-apps.folder'`,
      `trashed = false`,
    ].join(' and ');

    const res = await this.drive.files.list({
      q,
      fields: 'files(id, name)',
      pageSize: 1,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    return res.data.files?.[0]?.id ?? null;
  }

  async createSubfolder(
    parentFolderId: string,
    folderName: string,
  ): Promise<string> {
    const res = await this.drive.files.create({
      supportsAllDrives: true,
      fields: 'id',
      requestBody: {
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentFolderId],
      },
    });

    const id = res.data.id;
    if (!id) {
      throw new Error(`No se pudo crear la carpeta ${folderName} en Drive`);
    }
    return id;
  }

  async uploadFile(params: {
    folderId: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{ fileId: string; webViewLink: string }> {
    const res = await this.drive.files.create({
      supportsAllDrives: true,
      fields: 'id, webViewLink',
      requestBody: {
        name: params.fileName,
        parents: [params.folderId],
      },
      media: {
        mimeType: params.mimeType,
        body: Readable.from(params.buffer),
      },
    });

    const fileId = res.data.id;
    if (!fileId) {
      throw new Error('Google Drive no retornó un ID de archivo al subir el recibo');
    }

    const webViewLink =
      res.data.webViewLink ?? `https://drive.google.com/file/d/${fileId}/view`;

    return { fileId, webViewLink };
  }

  async deleteFile(fileId: string): Promise<void> {
    try {
      await this.drive.files.delete({
        fileId,
        supportsAllDrives: true,
      });
    } catch (err: unknown) {
      const code = (err as { code?: number })?.code;
      if (code === 404) {
        return;
      }
      throw err;
    }
  }
}

export class InMemoryDriveGateway implements DriveGateway {
  private seq = 1;
  private readonly folders = new Map<
    string,
    { id: string; parentId: string; name: string }
  >();
  private readonly files = new Map<
    string,
    { id: string; folderId: string; fileName: string; mimeType: string; size: number }
  >();

  listFolders(parentFolderId: string): Array<{ id: string; name: string }> {
    return Array.from(this.folders.values())
      .filter((f) => f.parentId === parentFolderId)
      .map((f) => ({ id: f.id, name: f.name }));
  }

  hasFile(fileId: string): boolean {
    return this.files.has(fileId);
  }

  async findSubfolderId(
    parentFolderId: string,
    folderName: string,
  ): Promise<string | null> {
    for (const folder of this.folders.values()) {
      if (folder.parentId === parentFolderId && folder.name === folderName) {
        return folder.id;
      }
    }
    return null;
  }

  async createSubfolder(
    parentFolderId: string,
    folderName: string,
  ): Promise<string> {
    const id = `folder_${this.seq++}`;
    this.folders.set(id, { id, parentId: parentFolderId, name: folderName });
    return id;
  }

  async uploadFile(params: {
    folderId: string;
    fileName: string;
    mimeType: string;
    buffer: Buffer;
  }): Promise<{ fileId: string; webViewLink: string }> {
    const fileId = `file_${this.seq++}`;
    this.files.set(fileId, {
      id: fileId,
      folderId: params.folderId,
      fileName: params.fileName,
      mimeType: params.mimeType,
      size: params.buffer.byteLength,
    });
    return {
      fileId,
      webViewLink: `https://drive.google.com/file/d/${fileId}/view`,
    };
  }

  async deleteFile(fileId: string): Promise<void> {
    this.files.delete(fileId);
  }
}

function slugifyCategory(category: string): string {
  return category
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extensionFromMimeType(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('pdf')) return 'pdf';
  return 'jpg';
}

export class DriveService {
  private readonly folderCache = new Map<string, string>();

  constructor(
    private readonly gateway: DriveGateway,
    private readonly rootFolderId: string,
  ) {}

  private async ensurePeriodFolder(period: string): Promise<string> {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
      throw new Error('Formato de periodo inválido para carpeta Drive');
    }
    const cached = this.folderCache.get(period);
    if (cached) return cached;

    const existingId = await this.gateway.findSubfolderId(
      this.rootFolderId,
      period,
    );
    if (existingId) {
      this.folderCache.set(period, existingId);
      return existingId;
    }

    const createdId = await this.gateway.createSubfolder(
      this.rootFolderId,
      period,
    );
    this.folderCache.set(period, createdId);
    return createdId;
  }

  async uploadReceipt(params: {
    period: string;
    expenseId: string;
    category: string;
    buffer: Buffer;
    mimeType: string;
  }): Promise<UploadedDriveFile> {
    const folderId = await this.ensurePeriodFolder(params.period);
    const ext = extensionFromMimeType(params.mimeType);
    const slug = slugifyCategory(params.category) || 'recibo';
    const fileName = `${params.expenseId}_${slug}.${ext}`;

    const { fileId, webViewLink } = await this.gateway.uploadFile({
      folderId,
      fileName,
      mimeType: params.mimeType,
      buffer: params.buffer,
    });

    return { fileId, webViewLink, fileName };
  }

  async deleteReceipt(fileId: string): Promise<void> {
    const trimmed = fileId.trim();
    if (!trimmed) return;
    if (!isValidDriveFileId(trimmed)) {
      throw new Error('Identificador de archivo Drive rechazado por validación de seguridad');
    }
    await this.gateway.deleteFile(trimmed);
  }
}

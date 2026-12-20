import nodemailer from 'nodemailer';
import path from 'node:path';
import fs from 'node:fs';
import { config, isSmtpConfigured } from '../config.js';
import type { ProviderHealthStatus } from '../providers/types.js';

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

export interface StoredAttachmentMeta {
  id: string;
  originalName: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
}

const SAFE_STORED_FILENAME_REGEX = /^[0-9a-f-]{36}\.(pdf|doc|docx|png|jpg|jpeg|webp)$/i;

export function resolveSafeAttachmentPath(storedFilename: string): string | null {
  const base = path.basename(storedFilename ?? '');
  if (!base || base !== storedFilename || !SAFE_STORED_FILENAME_REGEX.test(base)) {
    return null;
  }
  const uploadRoot = path.resolve(config.uploadDir);
  const resolved = path.resolve(uploadRoot, base);
  if (!resolved.startsWith(uploadRoot + path.sep)) {
    return null;
  }
  return resolved;
}

export function validateAttachmentFile(file: {
  originalname: string;
  mimetype: string;
  size: number;
}): { valid: boolean; error?: string } {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_ATTACHMENT_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Unsupported file extension "${ext}". Allowed: PDF, PNG, JPG, JPEG, WEBP.`,
    };
  }
  if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(file.mimetype.toLowerCase())) {
    return {
      valid: false,
      error: `Unsupported MIME type "${file.mimetype}". Allowed: PDF, PNG, JPG, JPEG, WEBP.`,
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'Attachment file is empty.' };
  }
  if (file.size > config.maxAttachmentSizeBytes) {
    const limitMb = Math.round(config.maxAttachmentSizeBytes / (1024 * 1024));
    return {
      valid: false,
      error: `File exceeds maximum allowed size of ${limitMb} MB.`,
    };
  }
  return { valid: true };
}

export function formatSmtpError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'SMTP error');
  const code = (err as { code?: string; responseCode?: number } | undefined)?.code ?? '';
  const responseCode = (err as { responseCode?: number } | undefined)?.responseCode;
  const lower = raw.toLowerCase();

  if (
    code === 'EAUTH' ||
    responseCode === 535 ||
    lower.includes('invalid login') ||
    lower.includes('username and password not accepted') ||
    lower.includes('badcredentials')
  ) {
    return 'Gmail/SMTP authentication failed (535). Verify SMTP_USER is your full email address and SMTP_PASS is a valid 16-character Google App Password.';
  }

  if (
    code === 'ETIMEDOUT' ||
    code === 'ESOCKET' ||
    code === 'ECONNREFUSED' ||
    lower.includes('timeout') ||
    lower.includes('econnrefused')
  ) {
    return `SMTP connection timed out or was refused (${config.smtp.host}:${config.smtp.port}). Check host, port (587 STARTTLS or 465 SSL), and firewall settings.`;
  }

  if (
    responseCode === 421 ||
    responseCode === 450 ||
    responseCode === 550 && lower.includes('limit') ||
    lower.includes('daily user sending limit') ||
    lower.includes('rate limit') ||
    lower.includes('too many')
  ) {
    return 'SMTP sending limit or rate limit reached. Wait before sending additional emails and reduce batch size.';
  }

  return raw;
}

export function createSmtpTransporter() {
  return nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
    auth: {
      user: config.smtp.user,
      pass: config.smtp.password,
    },
  });
}

export async function testSmtpConnection(): Promise<ProviderHealthStatus> {
  const now = new Date().toISOString();
  if (!isSmtpConfigured()) {
    return {
      provider: 'SMTP',
      configured: false,
      status: 'Not configured',
      message:
        'Set SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS in .env to enable real email sending.',
      lastCheckedAt: now,
    };
  }

  try {
    const transporter = createSmtpTransporter();
    await transporter.verify();
    return {
      provider: 'SMTP',
      configured: true,
      status: 'Connected',
      message: `SMTP server ${config.smtp.host}:${config.smtp.port} verified and ready.`,
      lastCheckedAt: now,
      lastSuccessfulRequest: now,
    };
  } catch (err) {
    return {
      provider: 'SMTP',
      configured: true,
      status: 'Error',
      message: formatSmtpError(err),
      lastCheckedAt: now,
    };
  }
}

export async function sendEmailViaSmtp(params: {
  to: string;
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
  attachments?: StoredAttachmentMeta[];
}): Promise<{ accepted: boolean; messageId?: string; error?: string }> {
  if (!isSmtpConfigured()) {
    return {
      accepted: false,
      error: 'SMTP is not configured on the server.',
    };
  }

  const fromEmail =
    params.fromEmail?.trim() || config.smtp.fromEmail || config.smtp.user;
  const fromName = params.fromName?.trim() || config.smtp.fromName || '';
  const fromHeader = fromName ? `"${fromName}" <${fromEmail}>` : fromEmail;

  const nodemailerAttachments = (params.attachments ?? [])
    .map((att) => {
      const safePath = resolveSafeAttachmentPath(att.storedFilename);
      if (!safePath || !fs.existsSync(safePath)) return null;
      return {
        filename: att.originalName,
        path: safePath,
        contentType: att.mimeType,
      };
    })
    .filter((att): att is { filename: string; path: string; contentType: string } => att !== null);

  try {
    const transporter = createSmtpTransporter();
    const info = await transporter.sendMail({
      from: fromHeader,
      to: params.to,
      cc: params.cc && params.cc.length > 0 ? params.cc : undefined,
      bcc: params.bcc && params.bcc.length > 0 ? params.bcc : undefined,
      replyTo: params.replyTo?.trim() || undefined,
      subject: params.subject,
      text: params.text,
      html: params.html?.trim() || undefined,
      attachments: nodemailerAttachments,
    });

    const rejected = info.rejected ?? [];
    if (rejected.length > 0) {
      return {
        accepted: false,
        error: `SMTP server rejected recipient: ${rejected.join(', ')}`,
      };
    }

    return {
      accepted: true,
      messageId: info.messageId,
    };
  } catch (err) {
    return {
      accepted: false,
      error: formatSmtpError(err),
    };
  }
}

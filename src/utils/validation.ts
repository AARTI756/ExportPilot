import type { EmailValidationStatus } from '../types/buyer';

const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;

export function validateEmailFormat(email: string | undefined | null): EmailValidationStatus {
  const trimmed = (email ?? '').trim();
  if (!trimmed) return 'Missing email';
  if (trimmed.includes(' ') || (trimmed.match(/@/g) ?? []).length !== 1) {
    return 'Invalid email';
  }
  return EMAIL_REGEX.test(trimmed) ? 'Format-valid email' : 'Invalid email';
}

export function getEmailValidationDetail(
  email: string | undefined | null,
  status?: EmailValidationStatus
): string {
  const trimmed = (email ?? '').trim();
  if (!trimmed) return 'No email address provided';
  if ((trimmed.match(/@/g) ?? []).length > 1) return 'Contains multiple @ symbols';
  if (!trimmed.includes('@')) return 'Missing @ symbol';
  if (trimmed.includes(' ')) return 'Contains whitespace';
  const parts = trimmed.split('@');
  if (!parts[1] || !parts[1].includes('.')) return 'Missing domain extension (e.g. .com)';
  if (!EMAIL_REGEX.test(trimmed)) return 'Invalid email syntax';
  if (status === 'Verified email') return 'Provider-verified mailbox (syntax valid)';
  if (status === 'Provider-reported email') {
    return 'Provider-reported email (syntax valid, mailbox not independently verified)';
  }
  return 'Format-valid syntax (does not prove mailbox exists)';
}

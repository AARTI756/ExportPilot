import type { EmailValidationStatus } from '../types/buyer';

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;

export function validateEmailFormat(email: string | undefined | null): EmailValidationStatus {
  const trimmed = (email ?? '').trim();
  if (!trimmed) {
    return 'Missing email';
  }
  if (trimmed.includes(' ') || (trimmed.match(/@/g) ?? []).length !== 1) {
    return 'Invalid format';
  }
  return EMAIL_REGEX.test(trimmed) ? 'Valid format' : 'Invalid format';
}

export function getEmailValidationDetail(email: string | undefined | null): string {
  const trimmed = (email ?? '').trim();
  if (!trimmed) return 'No email address provided';
  if ((trimmed.match(/@/g) ?? []).length > 1) return 'Contains multiple @ symbols';
  if (!trimmed.includes('@')) return 'Missing @ symbol';
  if (trimmed.includes(' ')) return 'Contains whitespace';
  const parts = trimmed.split('@');
  if (!parts[1] || !parts[1].includes('.')) return 'Missing domain extension (e.g. .com)';
  if (!EMAIL_REGEX.test(trimmed)) return 'Invalid email syntax';
  return 'Valid RFC-style email syntax';
}

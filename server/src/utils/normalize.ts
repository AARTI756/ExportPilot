export type EmailStatus =
  | 'Verified email'
  | 'Provider-reported email'
  | 'Format-valid email'
  | 'Unverified email'
  | 'Invalid email'
  | 'Missing email';

const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;

export function normalizeEmail(email: string | undefined | null): string {
  return (email ?? '').trim().toLowerCase();
}

export function normalizeDomain(website: string | undefined | null): string {
  const raw = (website ?? '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const withProtocol =
      raw.startsWith('http://') || raw.startsWith('https://')
        ? raw
        : `https://${raw}`;
    const url = new URL(withProtocol);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return raw
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .split('?')[0]
      .trim();
  }
}

export function normalizeCompanyName(name: string | undefined | null): string {
  return (name ?? '')
    .toLowerCase()
    .replace(/\b(llc|inc|ltd|corp|co|company|gmbh|pty|pvt|limited)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeLocationPart(val: string | undefined | null): string {
  return (val ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePhone(phone: string | undefined | null): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length >= 7 ? digits : '';
}

export function validateEmailSyntax(
  email: string | undefined | null,
  providerReported = false,
  providerVerified = false
): EmailStatus {
  const trimmed = normalizeEmail(email);
  if (!trimmed) return 'Missing email';
  if (trimmed.includes(' ') || (trimmed.match(/@/g) ?? []).length !== 1) {
    return 'Invalid email';
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return 'Invalid email';
  }
  if (providerVerified) return 'Verified email';
  if (providerReported) return 'Provider-reported email';
  return 'Format-valid email';
}

export function similarityScore(a: string, b: string): number {
  const s1 = normalizeCompanyName(a);
  const s2 = normalizeCompanyName(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  const tokens1 = new Set(s1.split(' '));
  const tokens2 = new Set(s2.split(' '));
  let intersection = 0;
  tokens1.forEach((t) => {
    if (tokens2.has(t)) intersection += 1;
  });
  const union = new Set([...tokens1, ...tokens2]).size;
  return union === 0 ? 0 : intersection / union;
}

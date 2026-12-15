import type { Buyer, DuplicateGroup } from '../types/buyer';

export function normalizeDomain(website: string | undefined | null): string {
  const raw = (website ?? '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const withProtocol = raw.startsWith('http://') || raw.startsWith('https://')
      ? raw
      : `https://${raw}`;
    const url = new URL(withProtocol);
    return url.hostname.replace(/^www\./, '');
  } catch {
    return raw
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .trim();
  }
}

export function normalizeCompanyCountry(companyName: string, country: string): string {
  const cleanCompany = companyName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cleanCountry = country.toLowerCase().trim();
  if (!cleanCompany || !cleanCountry) return '';
  return `${cleanCompany}::${cleanCountry}`;
}

export function detectDuplicates(buyers: Buyer[]): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  const seenPairSignatures = new Set<string>();

  const addGroup = (
    matchType: DuplicateGroup['matchType'],
    matchKey: string,
    reason: string,
    records: Buyer[]
  ) => {
    if (records.length < 2) return;
    const idsSignature = records
      .map((r) => r.id)
      .sort()
      .join('|');
    const sig = `${matchType}:${idsSignature}`;
    if (seenPairSignatures.has(sig)) return;
    seenPairSignatures.add(sig);
    groups.push({
      id: `DUP-${groups.length + 1}`,
      matchType,
      matchKey,
      reason,
      records,
    });
  };

  // 1. Normalized email
  const byEmail = new Map<string, Buyer[]>();
  for (const b of buyers) {
    const email = b.email.trim().toLowerCase();
    if (!email) continue;
    const list = byEmail.get(email) ?? [];
    list.push(b);
    byEmail.set(email, list);
  }
  byEmail.forEach((records, email) => {
    addGroup(
      'Email',
      email,
      `Exact normalized email match: "${email}"`,
      records
    );
  });

  // 2. Normalized website domain
  const byDomain = new Map<string, Buyer[]>();
  for (const b of buyers) {
    const domain = normalizeDomain(b.website);
    if (!domain) continue;
    const list = byDomain.get(domain) ?? [];
    list.push(b);
    byDomain.set(domain, list);
  }
  byDomain.forEach((records, domain) => {
    addGroup(
      'Website Domain',
      domain,
      `Shared website domain: "${domain}"`,
      records
    );
  });

  // 3. Company name + country
  const byCompanyCountry = new Map<string, Buyer[]>();
  for (const b of buyers) {
    const key = normalizeCompanyCountry(b.companyName, b.country);
    if (!key) continue;
    const list = byCompanyCountry.get(key) ?? [];
    list.push(b);
    byCompanyCountry.set(key, list);
  }
  byCompanyCountry.forEach((records, key) => {
    const [company, country] = key.split('::');
    addGroup(
      'Company & Country',
      key,
      `Matching company name ("${company}") and country ("${country}")`,
      records
    );
  });

  return groups;
}

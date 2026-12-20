import crypto from 'node:crypto';
import { getDb } from '../db/index.js';
import type { DiscoveredCompanyCandidate } from '../providers/types.js';
import {
  normalizeCompanyName,
  normalizeDomain,
  normalizeEmail,
  normalizeLocationPart,
  normalizePhone,
  similarityScore,
  validateEmailSyntax,
} from '../utils/normalize.js';

export interface ExistingBuyerRow {
  id: string;
  user_id: string;
  place_id: string | null;
  osm_id: string | null;
  external_id: string | null;
  company_name: string;
  normalized_company_name: string;
  contact_name: string;
  designation: string;
  business_category: string;
  product_relevance: string;
  country: string;
  normalized_country: string;
  state: string;
  city: string;
  normalized_city: string;
  full_address: string;
  postal_code: string;
  latitude: number | null;
  longitude: number | null;
  website: string;
  normalized_domain: string;
  email: string;
  normalized_email: string;
  email_status: string;
  phone: string;
  normalized_phone: string;
  phone_status: string;
  provider_source: string;
  source_url: string;
  data_provenance: string;
  verification_status: string;
  location_verification_status?: string;
  website_verification_status?: string;
  classification: string;
  classification_confidence: number | null;
  relevance_score: number | null;
  classification_reasoning: string;
  classification_evidence: string;
  classification_missing_info: string;
  classification_source: string;
  search_id: string | null;
  outreach_status: string;
  notes: string;
  date_discovered: string;
  date_last_enriched: string | null;
}

const EMAIL_RANK: Record<string, number> = {
  'Verified email': 5,
  'Provider-reported email': 4,
  'Format-valid email': 3,
  'Unverified email': 2,
  'Invalid email': 1,
  'Missing email': 0,
};

export async function findMatchingBuyer(
  userId: string,
  candidate: DiscoveredCompanyCandidate
): Promise<{ match: ExistingBuyerRow | null; matchReason: string }> {
  const db = getDb();
  const normDomain = normalizeDomain(candidate.website);
  const normEmail = normalizeEmail(candidate.email);
  const normCompany = normalizeCompanyName(candidate.companyName);
  const normCountry = normalizeLocationPart(candidate.country);
  const normCity = normalizeLocationPart(candidate.city);
  const normPhone = normalizePhone(candidate.phone);

  // Priority 1: OSM type+ID or Google Place ID
  if (candidate.osmId && candidate.osmId.trim()) {
    const byOsm = await db.queryOne<ExistingBuyerRow>(
      'SELECT * FROM buyers WHERE user_id = $1 AND osm_id = $2',
      [userId, candidate.osmId.trim()]
    );
    if (byOsm) return { match: byOsm, matchReason: 'OSM ID match' };
  }

  if (candidate.placeId && candidate.placeId.trim()) {
    const byPlace = await db.queryOne<ExistingBuyerRow>(
      'SELECT * FROM buyers WHERE user_id = $1 AND place_id = $2',
      [userId, candidate.placeId.trim()]
    );
    if (byPlace) return { match: byPlace, matchReason: 'Place ID match' };
  }

  // Priority 2: Normalized business website / domain
  if (normDomain) {
    const byDomain = await db.queryOne<ExistingBuyerRow>(
      'SELECT * FROM buyers WHERE user_id = $1 AND normalized_domain = $2',
      [userId, normDomain]
    );
    if (byDomain) return { match: byDomain, matchReason: 'Website domain match' };
  }

  // Priority 3: Normalized business email
  if (normEmail) {
    const byEmail = await db.queryOne<ExistingBuyerRow>(
      'SELECT * FROM buyers WHERE user_id = $1 AND normalized_email = $2',
      [userId, normEmail]
    );
    if (byEmail) return { match: byEmail, matchReason: 'Email match' };
  }

  // Priority 4: Normalized company name + country + city
  if (normCompany && normCountry) {
    const byCompanyLoc = await db.queryOne<ExistingBuyerRow>(
      `SELECT * FROM buyers
       WHERE user_id = $1 AND normalized_company_name = $2 AND normalized_country = $3 AND normalized_city = $4`,
      [userId, normCompany, normCountry, normCity]
    );
    if (byCompanyLoc) {
      return { match: byCompanyLoc, matchReason: 'Company + country + city match' };
    }
  }

  // Priority 5: Normalized phone number
  if (normPhone) {
    const byPhone = await db.queryOne<ExistingBuyerRow>(
      'SELECT * FROM buyers WHERE user_id = $1 AND normalized_phone = $2',
      [userId, normPhone]
    );
    if (byPhone) return { match: byPhone, matchReason: 'Phone number match' };
  }

  return { match: null, matchReason: '' };
}

export async function upsertDiscoveredCandidate(
  userId: string,
  candidate: DiscoveredCompanyCandidate,
  searchId: string | null,
  provenance = 'provider_api'
): Promise<{
  buyerId: string;
  isNew: boolean;
  matchReason: string;
  row: ExistingBuyerRow;
}> {
  const db = getDb();
  const now = new Date().toISOString();
  const { match, matchReason } = await findMatchingBuyer(userId, candidate);

  const normDomain = normalizeDomain(candidate.website);
  const normEmail = normalizeEmail(candidate.email);
  const normCompany = normalizeCompanyName(candidate.companyName);
  const normCountry = normalizeLocationPart(candidate.country);
  const normCity = normalizeLocationPart(candidate.city);
  const normPhone = normalizePhone(candidate.phone);
  const candidateEmailStatus = validateEmailSyntax(
    candidate.email,
    candidate.emailProviderReported,
    candidate.emailProviderVerified
  );
  const candidatePhoneStatus = candidate.phone.trim()
    ? candidate.phoneProviderVerified
      ? 'Independently verified'
      : 'Source-provided'
    : 'Missing';

  if (match) {
    // Merge without overwriting better existing data with empty or lower-quality values
    const mergedEmail =
      (EMAIL_RANK[candidateEmailStatus] ?? 0) > (EMAIL_RANK[match.email_status] ?? 0)
        ? candidate.email.trim()
        : match.email;
    const mergedNormEmail = normalizeEmail(mergedEmail);
    const mergedEmailStatus =
      (EMAIL_RANK[candidateEmailStatus] ?? 0) > (EMAIL_RANK[match.email_status] ?? 0)
        ? candidateEmailStatus
        : match.email_status;

    const mergedPhone = match.phone || candidate.phone.trim();
    const mergedNormPhone = match.normalized_phone || normPhone;
    const mergedPhoneStatus =
      match.phone_status !== 'Missing' ? match.phone_status : candidatePhoneStatus;

    const mergedWebsite = match.website || candidate.website.trim();
    const mergedNormDomain = match.normalized_domain || normDomain;
    const mergedPlaceId = match.place_id || candidate.placeId || null;
    const mergedOsmId = match.osm_id || candidate.osmId || null;
    const mergedLat = match.latitude ?? candidate.latitude ?? null;
    const mergedLon = match.longitude ?? candidate.longitude ?? null;
    const mergedContactName = match.contact_name || candidate.contactName || '';
    const mergedDesignation = match.designation || candidate.designation || '';
    const mergedAddress = match.full_address || candidate.fullAddress || '';
    const mergedPostal = match.postal_code || candidate.postalCode || '';
    const mergedState = match.state || candidate.state || '';
    const mergedCity = match.city || candidate.city || '';
    const mergedNormCity = match.normalized_city || normCity;

    await db.execute(
      `UPDATE buyers SET
        place_id = $1,
        osm_id = $2,
        latitude = $3,
        longitude = $4,
        contact_name = $5,
        designation = $6,
        state = $7,
        city = $8,
        normalized_city = $9,
        full_address = $10,
        postal_code = $11,
        website = $12,
        normalized_domain = $13,
        email = $14,
        normalized_email = $15,
        email_status = $16,
        phone = $17,
        normalized_phone = $18,
        phone_status = $19,
        date_last_enriched = $20,
        updated_at = $21
       WHERE id = $22`,
      [
        mergedPlaceId,
        mergedOsmId,
        mergedLat,
        mergedLon,
        mergedContactName,
        mergedDesignation,
        mergedState,
        mergedCity,
        mergedNormCity,
        mergedAddress,
        mergedPostal,
        mergedWebsite,
        mergedNormDomain,
        mergedEmail,
        mergedNormEmail,
        mergedEmailStatus,
        mergedPhone,
        mergedNormPhone,
        mergedPhoneStatus,
        now,
        now,
        match.id,
      ]
    );

    // Record source provenance
    await db.execute(
      `INSERT INTO buyer_sources (id, buyer_id, provider, external_id, source_url, raw_payload, fields_provided, retrieved_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        crypto.randomUUID(),
        match.id,
        candidate.providerSource,
        candidate.externalId ?? '',
        candidate.sourceUrl ?? '',
        candidate.rawPayload ? JSON.stringify(candidate.rawPayload) : null,
        JSON.stringify(candidate.fieldsProvided),
        candidate.retrievedAt || now,
      ]
    );

    // If candidate brought a new contact email/name, store in buyer_contacts without duplicating company
    if (candidate.contactName || normEmail) {
      const existingContact = normEmail
        ? await db.queryOne<{ id: string }>(
            'SELECT id FROM buyer_contacts WHERE buyer_id = $1 AND normalized_email = $2',
            [match.id, normEmail]
          )
        : null;
      if (!existingContact) {
        await db.execute(
          `INSERT INTO buyer_contacts (id, buyer_id, user_id, contact_name, designation, email, normalized_email, email_status, phone, phone_status, provider_source, source_url, retrieved_at, is_primary)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [
            crypto.randomUUID(),
            match.id,
            userId,
            candidate.contactName ?? '',
            candidate.designation ?? '',
            candidate.email.trim(),
            normEmail,
            candidateEmailStatus,
            candidate.phone.trim(),
            candidatePhoneStatus,
            candidate.providerSource,
            candidate.sourceUrl ?? '',
            candidate.retrievedAt || now,
            false,
          ]
        );
      }
    }

    const updated = (await db.queryOne<ExistingBuyerRow>(
      'SELECT * FROM buyers WHERE id = $1',
      [match.id]
    ))!;
    return { buyerId: match.id, isNew: false, matchReason, row: updated };
  }

  // Insert brand-new company record
  const newId = crypto.randomUUID();
  await db.execute(
    `INSERT INTO buyers (
      id, user_id, place_id, osm_id, external_id, company_name, normalized_company_name,
      contact_name, designation, business_category, product_relevance,
      country, normalized_country, state, city, normalized_city,
      full_address, postal_code, latitude, longitude, website, normalized_domain,
      email, normalized_email, email_status,
      phone, normalized_phone, phone_status,
      provider_source, source_url, data_provenance, verification_status,
      location_verification_status, website_verification_status,
      classification, classification_reasoning, classification_source,
      search_id, outreach_status, notes,
      date_discovered, date_last_enriched, created_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11,
      $12, $13, $14, $15, $16,
      $17, $18, $19, $20, $21, $22,
      $23, $24, $25,
      $26, $27, $28,
      $29, $30, $31, $32,
      $33, $34,
      $35, $36, $37,
      $38, $39, $40,
      $41, $42, $43, $44
    )`,
    [
      newId,
      userId,
      candidate.placeId || null,
      candidate.osmId || null,
      candidate.externalId || null,
      candidate.companyName.trim(),
      normCompany,
      (candidate.contactName ?? '').trim(),
      (candidate.designation ?? '').trim(),
      candidate.businessCategory || 'Other',
      candidate.productRelevance || '',
      candidate.country.trim(),
      normCountry,
      candidate.state.trim(),
      candidate.city.trim(),
      normCity,
      candidate.fullAddress.trim(),
      candidate.postalCode.trim(),
      candidate.latitude ?? null,
      candidate.longitude ?? null,
      candidate.website.trim(),
      normDomain,
      candidate.email.trim(),
      normEmail,
      candidateEmailStatus,
      candidate.phone.trim(),
      normPhone,
      candidatePhoneStatus,
      candidate.providerSource,
      candidate.sourceUrl.trim(),
      provenance,
      candidate.emailProviderVerified ? 'Provider Verified' : 'Unverified',
      candidate.locationVerificationStatus ?? 'Unverified',
      candidate.websiteVerificationStatus ?? 'Unverified',
      'Unclassified',
      '',
      'unclassified',
      searchId,
      'Not contacted',
      '',
      now,
      now,
      now,
      now,
    ]
  );

  await db.execute(
    `INSERT INTO buyer_sources (id, buyer_id, provider, external_id, source_url, raw_payload, fields_provided, retrieved_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      crypto.randomUUID(),
      newId,
      candidate.providerSource,
      candidate.externalId ?? '',
      candidate.sourceUrl ?? '',
      candidate.rawPayload ? JSON.stringify(candidate.rawPayload) : null,
      JSON.stringify(candidate.fieldsProvided),
      candidate.retrievedAt || now,
    ]
  );

  if (candidate.contactName || normEmail || candidate.phone) {
    await db.execute(
      `INSERT INTO buyer_contacts (id, buyer_id, user_id, contact_name, designation, email, normalized_email, email_status, phone, phone_status, provider_source, source_url, retrieved_at, is_primary)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        crypto.randomUUID(),
        newId,
        userId,
        candidate.contactName ?? '',
        candidate.designation ?? '',
        candidate.email.trim(),
        normEmail,
        candidateEmailStatus,
        candidate.phone.trim(),
        candidatePhoneStatus,
        candidate.providerSource,
        candidate.sourceUrl ?? '',
        candidate.retrievedAt || now,
        true,
      ]
    );
  }

  const inserted = (await db.queryOne<ExistingBuyerRow>(
    'SELECT * FROM buyers WHERE id = $1',
    [newId]
  ))!;
  return { buyerId: newId, isNew: true, matchReason: '', row: inserted };
}

export async function findDuplicateGroupsForReview(userId: string) {
  const db = getDb();
  const buyers = await db.query<ExistingBuyerRow>(
    'SELECT * FROM buyers WHERE user_id = $1 ORDER BY created_at DESC',
    [userId]
  );

  const groups: {
    id: string;
    matchType: string;
    matchKey: string;
    reason: string;
    records: ExistingBuyerRow[];
  }[] = [];

  const seenSigs = new Set<string>();
  const addGroup = (
    matchType: string,
    matchKey: string,
    reason: string,
    records: ExistingBuyerRow[]
  ) => {
    if (records.length < 2) return;
    const sig = `${matchType}:${records.map((r) => r.id).sort().join('|')}`;
    if (seenSigs.has(sig)) return;
    seenSigs.add(sig);
    groups.push({
      id: `DUP-${groups.length + 1}`,
      matchType,
      matchKey,
      reason,
      records,
    });
  };

  // Exact email, domain, phone, company+country+city, plus fuzzy company+country
  const byEmail = new Map<string, ExistingBuyerRow[]>();
  const byDomain = new Map<string, ExistingBuyerRow[]>();
  const byPhone = new Map<string, ExistingBuyerRow[]>();
  const byCompanyCountry = new Map<string, ExistingBuyerRow[]>();

  for (const b of buyers) {
    if (b.normalized_email) {
      byEmail.set(b.normalized_email, [...(byEmail.get(b.normalized_email) ?? []), b]);
    }
    if (b.normalized_domain) {
      byDomain.set(b.normalized_domain, [...(byDomain.get(b.normalized_domain) ?? []), b]);
    }
    if (b.normalized_phone) {
      byPhone.set(b.normalized_phone, [...(byPhone.get(b.normalized_phone) ?? []), b]);
    }
    if (b.normalized_company_name && b.normalized_country) {
      const key = `${b.normalized_company_name}::${b.normalized_country}`;
      byCompanyCountry.set(key, [...(byCompanyCountry.get(key) ?? []), b]);
    }
  }

  byEmail.forEach((recs, key) =>
    addGroup('Normalized Email', key, `Shared email: ${key}`, recs)
  );
  byDomain.forEach((recs, key) =>
    addGroup('Website Domain', key, `Shared website domain: ${key}`, recs)
  );
  byPhone.forEach((recs, key) =>
    addGroup('Phone Number', key, `Shared phone digits: ${key}`, recs)
  );
  byCompanyCountry.forEach((recs, key) =>
    addGroup('Company & Country', key, `Matching company name and country (${key.replace('::', ', ')})`, recs)
  );

  // Fuzzy similarity within same country & city
  for (let i = 0; i < buyers.length; i += 1) {
    for (let j = i + 1; j < buyers.length; j += 1) {
      const a = buyers[i];
      const b = buyers[j];
      if (a.normalized_country !== b.normalized_country) continue;
      if (a.normalized_city && b.normalized_city && a.normalized_city !== b.normalized_city) {
        continue;
      }
      const score = similarityScore(a.company_name, b.company_name);
      if (score >= 0.75 && score < 1) {
        addGroup(
          'Fuzzy Name Match',
          `${a.company_name} ~ ${b.company_name}`,
          `Similar company names (${Math.round(score * 100)}% token overlap) in ${a.country}`,
          [a, b]
        );
      }
    }
  }

  return groups;
}

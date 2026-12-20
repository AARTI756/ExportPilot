import crypto from 'node:crypto';
import { getDb } from '../db/index.js';
import { enrichCompanyWithApollo } from '../providers/apollo.js';
import { isApolloConfigured } from '../config.js';
import { normalizeDomain, normalizeEmail, normalizePhone, validateEmailSyntax, } from '../utils/normalize.js';
const EMAIL_IN_PAGE_REGEX = /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}/g;
async function researchBusinessWebsiteContactPage(website) {
    const domain = normalizeDomain(website);
    if (!domain)
        return { emails: [], sourceUrl: '' };
    const baseUrl = /^https?:\/\//i.test(website) ? website : `https://${website}`;
    try {
        const parsed = new URL(baseUrl);
        // Respect robots.txt for /contact
        try {
            const robotsRes = await fetch(`${parsed.origin}/robots.txt`, {
                signal: AbortSignal.timeout(4000),
            });
            if (robotsRes.ok) {
                const robotsTxt = await robotsRes.text();
                if (/Disallow:\s*\/\s*$/im.test(robotsTxt)) {
                    return {
                        emails: [],
                        sourceUrl: parsed.origin,
                        error: 'Website robots.txt disallows automated access',
                    };
                }
            }
        }
        catch {
            // ignore robots fetch timeout
        }
        const candidateUrls = [parsed.href, `${parsed.origin}/contact`, `${parsed.origin}/contact-us`];
        const found = new Set();
        let usedUrl = parsed.href;
        for (const targetUrl of candidateUrls) {
            try {
                const res = await fetch(targetUrl, {
                    headers: { 'User-Agent': 'ExportPilot-ContactResearch/1.0' },
                    signal: AbortSignal.timeout(5000),
                });
                if (!res.ok)
                    continue;
                const html = await res.text();
                const matches = html.match(EMAIL_IN_PAGE_REGEX) ?? [];
                for (const m of matches) {
                    const clean = normalizeEmail(m);
                    if (clean &&
                        !clean.endsWith('.png') &&
                        !clean.endsWith('.jpg') &&
                        !clean.includes('wixpress') &&
                        !clean.includes('sentry.io')) {
                        found.add(clean);
                        usedUrl = targetUrl;
                    }
                }
                if (found.size > 0)
                    break;
            }
            catch {
                // try next path
            }
        }
        return { emails: Array.from(found).slice(0, 5), sourceUrl: usedUrl };
    }
    catch (err) {
        return {
            emails: [],
            sourceUrl: baseUrl,
            error: err instanceof Error ? err.message : 'Website lookup failed',
        };
    }
}
export async function enrichBuyerRecord(userId, buyerId, options = {}) {
    const db = getDb();
    const buyer = await db.queryOne('SELECT * FROM buyers WHERE id = $1 AND user_id = $2', [buyerId, userId]);
    if (!buyer) {
        throw new Error('Buyer record not found');
    }
    const now = new Date().toISOString();
    const providersUsed = [];
    const notes = [];
    let contactsAdded = 0;
    const domain = buyer.normalized_domain || normalizeDomain(buyer.website);
    // 1. Apollo enrichment if configured
    if (options.useApollo !== false && isApolloConfigured()) {
        const apolloRes = await enrichCompanyWithApollo(domain, buyer.company_name);
        if (apolloRes.error) {
            notes.push(`Apollo: ${apolloRes.error}`);
        }
        else {
            providersUsed.push('Apollo');
            for (const c of apolloRes.contacts) {
                const normEmail = normalizeEmail(c.email);
                const emailStatus = validateEmailSyntax(c.email, Boolean(normEmail), c.emailVerified);
                const existing = normEmail
                    ? await db.queryOne('SELECT id FROM buyer_contacts WHERE buyer_id = $1 AND normalized_email = $2', [buyerId, normEmail])
                    : null;
                if (!existing && (c.contactName || normEmail)) {
                    await db.execute(`INSERT INTO buyer_contacts (id, buyer_id, user_id, contact_name, designation, email, normalized_email, email_status, phone, phone_status, provider_source, source_url, retrieved_at, is_primary)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Apollo', $11, $12, $13)`, [
                        crypto.randomUUID(),
                        buyerId,
                        userId,
                        c.contactName,
                        c.designation,
                        c.email,
                        normEmail,
                        emailStatus,
                        c.phone,
                        c.phone ? 'Source-provided' : 'Missing',
                        c.sourceUrl,
                        now,
                        false,
                    ]);
                    contactsAdded += 1;
                }
                // Update primary buyer row if currently missing email/contact
                if (!buyer.normalized_email && normEmail) {
                    await db.execute(`UPDATE buyers SET email = $1, normalized_email = $2, email_status = $3,
              contact_name = COALESCE(NULLIF(contact_name, ''), $4),
              designation = COALESCE(NULLIF(designation, ''), $5),
              phone = COALESCE(NULLIF(phone, ''), $6),
              normalized_phone = COALESCE(NULLIF(normalized_phone, ''), $7),
              date_last_enriched = $8, updated_at = $9
             WHERE id = $10`, [
                        c.email,
                        normEmail,
                        emailStatus,
                        c.contactName,
                        c.designation,
                        c.phone,
                        normalizePhone(c.phone),
                        now,
                        now,
                        buyerId,
                    ]);
                    buyer.normalized_email = normEmail;
                }
            }
        }
    }
    else if (options.useApollo) {
        notes.push('Apollo is not configured (APOLLO_API_KEY missing).');
    }
    // 2. Permitted public website contact-page research (never guesses emails)
    if (options.useWebsiteResearch && buyer.website) {
        const webRes = await researchBusinessWebsiteContactPage(buyer.website);
        if (webRes.error) {
            notes.push(`Website research: ${webRes.error}`);
        }
        else if (webRes.emails.length > 0) {
            providersUsed.push('Website Contact Page');
            for (const foundEmail of webRes.emails) {
                const emailStatus = validateEmailSyntax(foundEmail, false, false);
                const existing = await db.queryOne('SELECT id FROM buyer_contacts WHERE buyer_id = $1 AND normalized_email = $2', [buyerId, foundEmail]);
                if (!existing) {
                    await db.execute(`INSERT INTO buyer_contacts (id, buyer_id, user_id, contact_name, designation, email, normalized_email, email_status, phone, phone_status, provider_source, source_url, retrieved_at, is_primary)
             VALUES ($1, $2, $3, '', 'Public Contact', $4, $5, $6, '', 'Missing', 'Website Contact Page', $7, $8, $9)`, [
                        crypto.randomUUID(),
                        buyerId,
                        userId,
                        foundEmail,
                        foundEmail,
                        emailStatus,
                        webRes.sourceUrl,
                        now,
                        false,
                    ]);
                    contactsAdded += 1;
                }
                if (!buyer.normalized_email) {
                    await db.execute(`UPDATE buyers SET email = $1, normalized_email = $2, email_status = $3, date_last_enriched = $4, updated_at = $5 WHERE id = $6`, [foundEmail, foundEmail, emailStatus, now, now, buyerId]);
                    buyer.normalized_email = foundEmail;
                }
            }
        }
        else {
            notes.push('No public email found on business website.');
        }
    }
    const refreshed = (await db.queryOne('SELECT * FROM buyers WHERE id = $1', [buyerId]));
    return { buyer: refreshed, contactsAdded, providersUsed, notes };
}

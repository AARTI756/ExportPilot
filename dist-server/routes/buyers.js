import { Router } from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { findDuplicateGroupsForReview, upsertDiscoveredCandidate, } from '../services/deduplication.js';
import { enrichBuyerRecord } from '../services/enrichment.js';
import { analyzeWebsiteEvidenceWithGemini, classifyBuyerWithGemini, } from '../providers/gemini.js';
import { investigateWebsiteWithFirecrawl } from '../providers/firecrawl.js';
import { computeBuyerVerificationFields } from '../utils/verification.js';
import { normalizeCompanyName, normalizeDomain, normalizeEmail, normalizeLocationPart, normalizePhone, validateEmailSyntax, } from '../utils/normalize.js';
export const buyersRouter = Router();
buyersRouter.use(requireAuth);
const BuyerInputSchema = z.object({
    placeId: z.string().max(200).optional(),
    osmId: z.string().max(200).optional(),
    latitude: z.number().optional(),
    longitude: z.number().optional(),
    companyName: z.string().min(1).max(200),
    contactName: z.string().max(150).optional().default(''),
    designation: z.string().max(150).optional().default(''),
    businessCategory: z.string().max(80).optional().default('Other'),
    productRelevance: z.string().max(200).optional().default(''),
    country: z.string().min(1).max(100),
    state: z.string().max(100).optional().default(''),
    city: z.string().max(100).optional().default(''),
    fullAddress: z.string().max(300).optional().default(''),
    postalCode: z.string().max(30).optional().default(''),
    website: z.string().max(300).optional().default(''),
    email: z.string().max(200).optional().default(''),
    phone: z.string().max(60).optional().default(''),
    providerSource: z.string().max(80).optional().default('Manual Entry'),
    sourceUrl: z.string().max(300).optional().default(''),
    classification: z
        .enum(['Relevant buyer', 'Potential buyer', 'Low relevance', 'Individual', 'Unclassified'])
        .optional()
        .default('Unclassified'),
    notes: z.string().max(2000).optional().default(''),
});
const BuyerUpdateSchema = z.object({
    companyName: z.string().min(1).max(200).optional(),
    contactName: z.string().max(150).optional(),
    designation: z.string().max(150).optional(),
    businessCategory: z.string().max(80).optional(),
    productRelevance: z.string().max(200).optional(),
    country: z.string().min(1).max(100).optional(),
    state: z.string().max(100).optional(),
    city: z.string().max(100).optional(),
    fullAddress: z.string().max(300).optional(),
    postalCode: z.string().max(30).optional(),
    website: z.string().max(300).optional(),
    email: z.string().max(200).optional(),
    phone: z.string().max(60).optional(),
    classification: z
        .enum(['Relevant buyer', 'Potential buyer', 'Low relevance', 'Individual', 'Unclassified'])
        .optional(),
    notes: z.string().max(2000).optional(),
});
buyersRouter.get('/', async (req, res) => {
    const db = getDb();
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const country = String(req.query.country ?? '').trim();
    const category = String(req.query.category ?? '').trim();
    const emailStatus = String(req.query.emailStatus ?? '').trim();
    const classification = String(req.query.classification ?? '').trim();
    const provider = String(req.query.provider ?? '').trim();
    const verificationStatus = String(req.query.verificationStatus ?? '').trim();
    const productRelevance = String(req.query.productRelevance ?? '').trim();
    const importerEvidence = String(req.query.importerEvidence ?? '').trim();
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize ?? 50)));
    const sortField = String(req.query.sortField ?? 'created_at');
    const sortDir = String(req.query.sortDir ?? 'desc') === 'asc' ? 'asc' : 'desc';
    const all = await db.query('SELECT * FROM buyers WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
    const countries = Array.from(new Set(all.map((b) => b.country).filter(Boolean))).sort();
    const categories = Array.from(new Set(all.map((b) => b.business_category).filter(Boolean))).sort();
    const sources = Array.from(new Set(all.map((b) => b.provider_source).filter(Boolean))).sort();
    const filtered = all.filter((b) => {
        if (search) {
            const hay = `${b.company_name} ${b.contact_name} ${b.email} ${b.city} ${b.state} ${b.country} ${b.product_relevance} ${b.full_address}`.toLowerCase();
            if (!hay.includes(search))
                return false;
        }
        if (country && b.country !== country)
            return false;
        if (category && b.business_category !== category)
            return false;
        if (emailStatus && b.email_status !== emailStatus)
            return false;
        if (classification && b.classification !== classification)
            return false;
        if (provider && !b.provider_source.toLowerCase().includes(provider.toLowerCase()))
            return false;
        const rec = b;
        if (verificationStatus) {
            const webV = rec.website_verification_status ?? '';
            const locV = rec.location_verification_status ?? '';
            if (webV !== verificationStatus && locV !== verificationStatus)
                return false;
        }
        if (productRelevance && (rec.product_relevance_label ?? 'Unverified') !== productRelevance) {
            return false;
        }
        if (importerEvidence && (rec.importer_evidence_label ?? 'Unverified') !== importerEvidence) {
            return false;
        }
        return true;
    });
    const allowedSortCols = new Set(['created_at', 'company_name', 'country', 'email_status']);
    const safeSortCol = allowedSortCols.has(sortField) ? sortField : 'created_at';
    filtered.sort((a, b) => {
        const valA = String(a[safeSortCol] ?? '').toLowerCase();
        const valB = String(b[safeSortCol] ?? '').toLowerCase();
        if (valA < valB)
            return sortDir === 'asc' ? -1 : 1;
        if (valA > valB)
            return sortDir === 'asc' ? 1 : -1;
        return 0;
    });
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(page, totalPages);
    const items = filtered
        .slice((safePage - 1) * pageSize, safePage * pageSize)
        .map((b) => ({
        ...b,
        ...computeBuyerVerificationFields({
            businessCategory: b.business_category,
            classification: b.classification,
            classificationEvidence: b.classification_evidence,
            website: b.website,
            websiteVerificationStatus: b.website_verification_status,
            locationVerificationStatus: b.location_verification_status,
            email: b.email,
            emailStatus: b.email_status,
            phone: b.phone,
            phoneStatus: b.phone_status,
        }),
    }));
    res.json({
        buyers: items,
        total,
        page: safePage,
        pageSize,
        totalPages,
        filterOptions: { countries, categories, sources },
    });
});
buyersRouter.post('/', async (req, res) => {
    const parsed = BuyerInputSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid buyer payload' });
        return;
    }
    const d = parsed.data;
    const result = await upsertDiscoveredCandidate(req.user.id, {
        placeId: d.placeId,
        osmId: d.osmId,
        externalId: d.osmId || d.placeId,
        latitude: d.latitude,
        longitude: d.longitude,
        companyName: d.companyName,
        contactName: d.contactName,
        designation: d.designation,
        businessCategory: d.businessCategory,
        productRelevance: d.productRelevance,
        country: d.country,
        state: d.state,
        city: d.city,
        fullAddress: d.fullAddress,
        postalCode: d.postalCode,
        website: d.website,
        email: d.email,
        emailProviderReported: false,
        emailProviderVerified: false,
        phone: d.phone,
        phoneProviderVerified: false,
        providerSource: d.providerSource || 'Manual Entry',
        sourceUrl: d.sourceUrl,
        fieldsProvided: ['companyName'],
        retrievedAt: new Date().toISOString(),
    }, null, 'manual');
    // Apply manual classification if specified
    if (d.classification && d.classification !== 'Unclassified') {
        const db = getDb();
        await db.execute(`UPDATE buyers SET classification = $1, classification_source = 'manual', notes = COALESCE(NULLIF($2, ''), notes) WHERE id = $3`, [d.classification, d.notes, result.buyerId]);
    }
    const db = getDb();
    const buyer = await db.queryOne('SELECT * FROM buyers WHERE id = $1', [result.buyerId]);
    res.status(result.isNew ? 201 : 200).json({
        buyer,
        isNew: result.isNew,
        mergedReason: result.matchReason || undefined,
    });
});
buyersRouter.post('/import', async (req, res) => {
    const rows = Array.isArray(req.body?.buyers) ? req.body.buyers : [];
    if (rows.length === 0) {
        res.status(400).json({ error: 'No buyer rows provided for import' });
        return;
    }
    let created = 0;
    let merged = 0;
    const errors = [];
    for (let i = 0; i < rows.length; i += 1) {
        const parsed = BuyerInputSchema.safeParse(rows[i]);
        if (!parsed.success) {
            errors.push(`Row ${i + 1}: ${parsed.error.issues[0]?.message ?? 'Invalid row'}`);
            continue;
        }
        const d = parsed.data;
        const out = await upsertDiscoveredCandidate(req.user.id, {
            companyName: d.companyName,
            contactName: d.contactName,
            designation: d.designation,
            businessCategory: d.businessCategory,
            productRelevance: d.productRelevance,
            country: d.country,
            state: d.state,
            city: d.city,
            fullAddress: d.fullAddress,
            postalCode: d.postalCode,
            website: d.website,
            email: d.email,
            emailProviderReported: false,
            emailProviderVerified: false,
            phone: d.phone,
            phoneProviderVerified: false,
            providerSource: d.providerSource || 'CSV Import',
            sourceUrl: d.sourceUrl,
            fieldsProvided: ['companyName'],
            retrievedAt: new Date().toISOString(),
        }, null, 'csv_import');
        if (out.isNew)
            created += 1;
        else
            merged += 1;
    }
    const db = getDb();
    await db.execute(`INSERT INTO activity_logs (id, user_id, type, title, description, created_at)
     VALUES ($1, $2, 'database', 'CSV Import Completed', $3, $4)`, [
        crypto.randomUUID(),
        req.user.id,
        `Imported ${created} new and merged ${merged} existing buyer records.`,
        new Date().toISOString(),
    ]);
    res.json({ created, merged, errors });
});
buyersRouter.get('/duplicates/groups', async (req, res) => {
    const groups = await findDuplicateGroupsForReview(req.user.id);
    res.json({ groups });
});
buyersRouter.post('/duplicates/merge', async (req, res) => {
    const keepId = String(req.body?.keepId ?? '');
    const removeIds = Array.isArray(req.body?.removeIds)
        ? req.body.removeIds.filter((x) => typeof x === 'string')
        : [];
    if (!keepId || removeIds.length === 0) {
        res.status(400).json({ error: 'keepId and removeIds are required' });
        return;
    }
    const db = getDb();
    const keepRow = await db.queryOne('SELECT * FROM buyers WHERE id = $1 AND user_id = $2', [keepId, req.user.id]);
    if (!keepRow) {
        res.status(404).json({ error: 'Target buyer to retain was not found' });
        return;
    }
    for (const remId of removeIds) {
        if (remId === keepId)
            continue;
        const remRow = await db.queryOne('SELECT * FROM buyers WHERE id = $1 AND user_id = $2', [remId, req.user.id]);
        if (!remRow)
            continue;
        // Move contacts and sources to the retained buyer
        await db.execute('UPDATE buyer_contacts SET buyer_id = $1 WHERE buyer_id = $2', [
            keepId,
            remId,
        ]);
        await db.execute('UPDATE buyer_sources SET buyer_id = $1 WHERE buyer_id = $2', [
            keepId,
            remId,
        ]);
        await db.execute('DELETE FROM buyers WHERE id = $1 AND user_id = $2', [
            remId,
            req.user.id,
        ]);
    }
    await db.execute(`INSERT INTO activity_logs (id, user_id, type, title, description, created_at)
     VALUES ($1, $2, 'duplicate', 'Duplicate Records Merged', $3, $4)`, [
        crypto.randomUUID(),
        req.user.id,
        `Retained ${keepRow.company_name} and merged ${removeIds.length} duplicate record(s).`,
        new Date().toISOString(),
    ]);
    res.json({ mergedCount: removeIds.length, retainedId: keepId });
});
buyersRouter.post('/validate-emails', async (req, res) => {
    const db = getDb();
    const checkMx = Boolean(req.body?.checkMx);
    const buyers = await db.query('SELECT * FROM buyers WHERE user_id = $1', [req.user.id]);
    let verified = 0;
    let providerReported = 0;
    let formatValid = 0;
    let invalid = 0;
    let missing = 0;
    const mxDomainMap = {};
    for (const b of buyers) {
        const isProviderVerified = b.email_status === 'Verified email';
        const isProviderReported = b.email_status === 'Provider-reported email';
        const nextStatus = validateEmailSyntax(b.email, isProviderReported, isProviderVerified);
        if (nextStatus === 'Verified email')
            verified += 1;
        else if (nextStatus === 'Provider-reported email')
            providerReported += 1;
        else if (nextStatus === 'Format-valid email')
            formatValid += 1;
        else if (nextStatus === 'Invalid email')
            invalid += 1;
        else
            missing += 1;
        if (checkMx &&
            b.normalized_email &&
            ['Verified email', 'Provider-reported email', 'Format-valid email'].includes(nextStatus)) {
            const domain = b.normalized_email.split('@')[1];
            if (domain && mxDomainMap[domain] === undefined) {
                try {
                    const records = await Promise.race([
                        dns.resolveMx(domain),
                        new Promise((_, reject) => setTimeout(() => reject(new Error('MX timeout')), 2500)),
                    ]);
                    mxDomainMap[domain] = Array.isArray(records) && records.length > 0;
                }
                catch {
                    mxDomainMap[domain] = false;
                }
            }
        }
        if (nextStatus !== b.email_status) {
            await db.execute('UPDATE buyers SET email_status = $1, updated_at = $2 WHERE id = $3', [
                nextStatus,
                new Date().toISOString(),
                b.id,
            ]);
        }
    }
    const domainsWithMx = Object.values(mxDomainMap).filter(Boolean).length;
    res.json({
        summary: {
            total: buyers.length,
            verified,
            providerReported,
            formatValid,
            invalid,
            missing,
            mxCheckedDomains: Object.keys(mxDomainMap).length,
            domainsWithMx,
        },
        mxByDomain: mxDomainMap,
    });
});
buyersRouter.post('/classify', async (req, res) => {
    const db = getDb();
    const buyerIds = Array.isArray(req.body?.buyerIds)
        ? req.body.buyerIds
        : [];
    const onlyUnclassified = Boolean(req.body?.onlyUnclassified);
    let targets = await db.query('SELECT * FROM buyers WHERE user_id = $1', [req.user.id]);
    if (buyerIds.length > 0) {
        targets = targets.filter((b) => buyerIds.includes(b.id));
    }
    else if (onlyUnclassified) {
        targets = targets.filter((b) => b.classification === 'Unclassified');
    }
    let classifiedCount = 0;
    let fallbackCount = 0;
    const warnings = [];
    for (const b of targets.slice(0, 50)) {
        const out = await classifyBuyerWithGemini({
            companyName: b.company_name,
            contactName: b.contact_name,
            designation: b.designation,
            businessCategory: b.business_category,
            productRelevance: b.product_relevance,
            website: b.website,
            email: b.email,
            phone: b.phone,
            fullAddress: b.full_address,
            notes: b.notes,
        });
        if (out.fallbackUsed) {
            fallbackCount += 1;
            if (out.warning && !warnings.includes(out.warning)) {
                warnings.push(out.warning);
            }
        }
        await db.execute(`UPDATE buyers SET
        business_category = $1,
        classification = $2,
        classification_confidence = $3,
        relevance_score = $4,
        classification_reasoning = $5,
        classification_evidence = $6,
        classification_missing_info = $7,
        classification_source = $8,
        updated_at = $9
       WHERE id = $10`, [
            out.result.businessCategory,
            out.result.classification,
            out.result.confidence,
            out.result.relevanceScore,
            out.result.reasoning,
            out.result.evidence,
            out.result.missingInformation,
            out.result.source,
            new Date().toISOString(),
            b.id,
        ]);
        classifiedCount += 1;
    }
    res.json({ classifiedCount, fallbackCount, warnings });
});
buyersRouter.post('/bulk-delete', async (req, res) => {
    const ids = Array.isArray(req.body?.ids)
        ? req.body.ids.filter((x) => typeof x === 'string')
        : [];
    if (ids.length === 0) {
        res.status(400).json({ error: 'No buyer IDs provided' });
        return;
    }
    const db = getDb();
    let deleted = 0;
    for (const id of ids) {
        const r = await db.execute('DELETE FROM buyers WHERE id = $1 AND user_id = $2', [
            id,
            req.user.id,
        ]);
        deleted += r.rowCount;
    }
    res.json({ deleted });
});
buyersRouter.get('/:id', async (req, res) => {
    const db = getDb();
    const buyer = await db.queryOne('SELECT * FROM buyers WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    if (!buyer) {
        res.status(404).json({ error: 'Buyer not found' });
        return;
    }
    const contacts = await db.query('SELECT * FROM buyer_contacts WHERE buyer_id = $1 ORDER BY is_primary DESC, retrieved_at DESC', [buyer.id]);
    const sources = await db.query('SELECT id, provider, external_id, source_url, fields_provided, retrieved_at FROM buyer_sources WHERE buyer_id = $1 ORDER BY retrieved_at DESC', [buyer.id]);
    res.json({ buyer, contacts, sources });
});
buyersRouter.put('/:id', async (req, res) => {
    const db = getDb();
    const existing = await db.queryOne('SELECT * FROM buyers WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    if (!existing) {
        res.status(404).json({ error: 'Buyer not found' });
        return;
    }
    const parsed = BuyerUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid update' });
        return;
    }
    const d = parsed.data;
    const nextEmail = d.email !== undefined ? d.email.trim() : existing.email;
    const nextNormEmail = normalizeEmail(nextEmail);
    const nextEmailStatus = d.email !== undefined
        ? validateEmailSyntax(nextEmail, false, false)
        : existing.email_status;
    const nextWebsite = d.website !== undefined ? d.website.trim() : existing.website;
    const nextPhone = d.phone !== undefined ? d.phone.trim() : existing.phone;
    const nextCompany = d.companyName !== undefined ? d.companyName.trim() : existing.company_name;
    const nextCountry = d.country !== undefined ? d.country.trim() : existing.country;
    const nextCity = d.city !== undefined ? d.city.trim() : existing.city;
    await db.execute(`UPDATE buyers SET
      company_name = $1,
      normalized_company_name = $2,
      contact_name = $3,
      designation = $4,
      business_category = $5,
      product_relevance = $6,
      country = $7,
      normalized_country = $8,
      state = $9,
      city = $10,
      normalized_city = $11,
      full_address = $12,
      postal_code = $13,
      website = $14,
      normalized_domain = $15,
      email = $16,
      normalized_email = $17,
      email_status = $18,
      phone = $19,
      normalized_phone = $20,
      classification = $21,
      classification_source = $22,
      notes = $23,
      updated_at = $24
     WHERE id = $25 AND user_id = $26`, [
        nextCompany,
        normalizeCompanyName(nextCompany),
        d.contactName !== undefined ? d.contactName.trim() : existing.contact_name,
        d.designation !== undefined ? d.designation.trim() : existing.designation,
        d.businessCategory !== undefined ? d.businessCategory : existing.business_category,
        d.productRelevance !== undefined ? d.productRelevance : existing.product_relevance,
        nextCountry,
        normalizeLocationPart(nextCountry),
        d.state !== undefined ? d.state.trim() : existing.state,
        nextCity,
        normalizeLocationPart(nextCity),
        d.fullAddress !== undefined ? d.fullAddress.trim() : existing.full_address,
        d.postalCode !== undefined ? d.postalCode.trim() : existing.postal_code,
        nextWebsite,
        normalizeDomain(nextWebsite),
        nextEmail,
        nextNormEmail,
        nextEmailStatus,
        nextPhone,
        normalizePhone(nextPhone),
        d.classification !== undefined ? d.classification : existing.classification,
        d.classification !== undefined ? 'manual' : existing.classification_source,
        d.notes !== undefined ? d.notes : existing.notes,
        new Date().toISOString(),
        existing.id,
        req.user.id,
    ]);
    const updated = await db.queryOne('SELECT * FROM buyers WHERE id = $1', [existing.id]);
    res.json({ buyer: updated });
});
buyersRouter.delete('/:id', async (req, res) => {
    const db = getDb();
    const r = await db.execute('DELETE FROM buyers WHERE id = $1 AND user_id = $2', [
        req.params.id,
        req.user.id,
    ]);
    if (r.rowCount === 0) {
        res.status(404).json({ error: 'Buyer not found' });
        return;
    }
    res.json({ deleted: true });
});
buyersRouter.post('/:id/enrich', async (req, res) => {
    try {
        const out = await enrichBuyerRecord(req.user.id, req.params.id, {
            useApollo: req.body?.useApollo !== false,
            useWebsiteResearch: Boolean(req.body?.useWebsiteResearch),
        });
        res.json(out);
    }
    catch (err) {
        res.status(404).json({
            error: err instanceof Error ? err.message : 'Enrichment failed',
        });
    }
});
async function runBuyerWebsiteInvestigation(userId, buyerId, opts) {
    const db = getDb();
    const buyer = await db.queryOne('SELECT * FROM buyers WHERE id = $1 AND user_id = $2', [buyerId, userId]);
    if (!buyer) {
        return { statusCode: 404, error: 'Buyer not found' };
    }
    if (!buyer.website?.trim()) {
        await db.execute("UPDATE buyers SET website_investigation_status = 'Website unavailable', updated_at = $1 WHERE id = $2 AND user_id = $3", [new Date().toISOString(), buyer.id, userId]);
        return { statusCode: 400, error: 'Buyer has no website URL to investigate.' };
    }
    const targetProduct = opts.targetProduct?.trim() || buyer.product_relevance || '';
    const fc = await investigateWebsiteWithFirecrawl({
        url: buyer.website,
        targetProduct,
        maxPages: opts.maxPages ?? 4,
        forceRefresh: opts.forceRefresh,
    });
    if (!fc.ok) {
        if (fc.error?.code === 'invalid_url' || fc.error?.code === 'ssrf_blocked') {
            return { statusCode: 400, error: fc.error.message, code: fc.error.code };
        }
        const statusMap = {
            not_configured: 400,
            auth_error: 401,
            quota_exceeded: 402,
            rate_limited: 429,
            empty_extraction: 422,
        };
        return {
            statusCode: statusMap[fc.error?.code ?? ''] ?? 502,
            error: fc.error?.message ?? 'Website investigation failed.',
            code: fc.error?.code,
        };
    }
    const { analysis, warning: aiWarning } = await analyzeWebsiteEvidenceWithGemini({
        companyName: buyer.company_name,
        targetProduct,
        targetCountry: buyer.country,
        targetCity: buyer.city,
        websiteDomain: fc.websiteDomain,
        extractedCompanyName: fc.companyName,
        companyDescription: fc.companyDescription,
        relevantProducts: fc.relevantProducts,
        wholesaleEvidence: fc.wholesaleEvidence,
        importerEvidence: fc.importerEvidence,
        address: fc.address,
        country: fc.country,
        city: fc.city,
        sourcePages: fc.sourcePages,
    });
    const now = new Date().toISOString();
    await db.execute('DELETE FROM buyer_evidence WHERE buyer_id = $1 AND user_id = $2 AND provider_name = $3', [buyer.id, userId, 'Firecrawl']);
    const evidenceRows = [];
    const addEv = async (evidenceType, summary, sourceUrl, verificationStatus, confidence, rawExcerpt = '') => {
        const id = crypto.randomUUID();
        await db.execute(`INSERT INTO buyer_evidence (
        id, buyer_id, user_id, evidence_type, summary, source_url, provider_name,
        confidence, verification_status, raw_excerpt, retrieved_at
      ) VALUES ($1,$2,$3,$4,$5,$6,'Firecrawl',$7,$8,$9,$10)`, [
            id,
            buyer.id,
            userId,
            evidenceType,
            summary,
            sourceUrl,
            confidence,
            verificationStatus,
            rawExcerpt.slice(0, 500),
            now,
        ]);
        evidenceRows.push({
            id,
            evidence_type: evidenceType,
            summary,
            source_url: sourceUrl,
            provider_name: 'Firecrawl',
            confidence,
            verification_status: verificationStatus,
            raw_excerpt: rawExcerpt.slice(0, 500),
            retrieved_at: now,
        });
    };
    const primaryUrl = analysis.supportingUrls[0] || fc.sourcePages[0]?.url || fc.normalizedUrl;
    await addEv('Company Identity', `${fc.companyName || buyer.company_name} (${fc.websiteDomain}) — ${fc.companyDescription || analysis.explanation}`, primaryUrl, analysis.companyStatus, analysis.confidence, fc.companyDescription);
    await addEv('Product Relevance', fc.relevantProducts.length > 0
        ? `${analysis.productRelevance}: ${fc.relevantProducts.slice(0, 2).join(' | ')}`
        : `${analysis.productRelevance} (${analysis.explanation})`, primaryUrl, analysis.productRelevance, analysis.confidence);
    await addEv('Business Type', fc.wholesaleEvidence.length > 0
        ? `${analysis.businessType}: ${fc.wholesaleEvidence[0]}`
        : `Assessed as ${analysis.businessType}`, primaryUrl, analysis.businessType, analysis.confidence);
    await addEv('Importer Evidence', fc.importerEvidence.length > 0
        ? `${analysis.importerEvidence}: ${fc.importerEvidence[0]}`
        : analysis.importerEvidence, primaryUrl, analysis.importerEvidence, analysis.confidence);
    await addEv('Location Verification', fc.address
        ? `${analysis.locationStatus}: ${fc.address}`
        : `${analysis.locationStatus} (Country: ${analysis.detectedCountry || 'Unspecified'})`, primaryUrl, analysis.locationStatus, analysis.confidence);
    for (const em of fc.publicEmails.slice(0, 3)) {
        await addEv('Public Contact Email', `${em.email} (${em.domainMatchesWebsite ? 'Email domain matches company website' : 'Email domain mismatch — review required'})`, em.sourceUrl, em.domainMatchesWebsite ? 'Format-valid & domain matched (Unverified mailbox)' : 'Unverified (domain mismatch)', em.domainMatchesWebsite ? 75 : 40);
    }
    // Safely update buyer verification labels without overwriting existing non-empty contact info
    const matchedEmail = fc.publicEmails.find((e) => e.domainMatchesWebsite);
    const newEmail = !buyer.email?.trim() && matchedEmail ? matchedEmail.email : buyer.email;
    const newEmailStatus = !buyer.email?.trim() && matchedEmail ? 'Format-valid email' : buyer.email_status;
    const newPhone = !buyer.phone?.trim() && fc.publicPhones[0] ? fc.publicPhones[0] : buyer.phone;
    const newPhoneStatus = !buyer.phone?.trim() && fc.publicPhones[0] ? 'Source-provided' : buyer.phone_status;
    const newAddress = !buyer.full_address?.trim() && fc.address ? fc.address : buyer.full_address;
    const mappedLocStatus = analysis.locationStatus === 'Verified by website evidence'
        ? 'Verified'
        : analysis.locationStatus === 'Conflicting location evidence'
            ? 'Mismatch'
            : 'Unverified';
    const mappedWebStatus = analysis.companyStatus === 'Website identity supported'
        ? 'Verified Domain'
        : 'Review Required';
    const mappedInvStatus = analysis.companyStatus === 'Website identity supported'
        ? 'Investigated'
        : analysis.companyStatus;
    await db.execute(`UPDATE buyers SET
      email = $1,
      email_status = $2,
      phone = $3,
      phone_status = $4,
      full_address = $5,
      website_verification_status = $6,
      location_verification_status = $7,
      website_investigation_status = $8,
      product_relevance_label = $9,
      importer_evidence_label = $10,
      last_investigated_at = $11,
      classification_reasoning = $12,
      classification_evidence = $13,
      updated_at = $14
     WHERE id = $15 AND user_id = $16`, [
        newEmail,
        newEmailStatus,
        newPhone,
        newPhoneStatus,
        newAddress,
        mappedWebStatus,
        mappedLocStatus,
        mappedInvStatus,
        analysis.productRelevance,
        analysis.importerEvidence,
        now,
        analysis.explanation,
        fc.importerEvidence[0] || fc.wholesaleEvidence[0] || buyer.classification_evidence || '',
        now,
        buyer.id,
        userId,
    ]);
    await db.execute(`INSERT INTO activity_logs (id, user_id, type, title, description, created_at)
     VALUES ($1, $2, 'verification', $3, $4, $5)`, [
        crypto.randomUUID(),
        userId,
        `Website investigated: ${buyer.company_name}`,
        `${analysis.productRelevance} • ${analysis.businessType} • ${analysis.importerEvidence} (${fc.sourcePages.length} pages, ${fc.creditsUsed} credits${fc.fromCache ? ', cached' : ''}).`,
        now,
    ]);
    const updated = await db.queryOne('SELECT * FROM buyers WHERE id = $1 AND user_id = $2', [buyer.id, userId]);
    return {
        statusCode: 200,
        buyer: updated
            ? {
                ...updated,
                ...computeBuyerVerificationFields({
                    businessCategory: updated.business_category,
                    classification: updated.classification,
                    classificationEvidence: updated.classification_evidence,
                    website: updated.website,
                    websiteVerificationStatus: mappedWebStatus,
                    locationVerificationStatus: mappedLocStatus,
                    email: updated.email,
                    emailStatus: updated.email_status,
                    phone: updated.phone,
                    phoneStatus: updated.phone_status,
                }),
            }
            : null,
        evidence: evidenceRows,
        analysis,
        creditsUsed: fc.creditsUsed,
        fromCache: fc.fromCache,
        pagesScraped: fc.sourcePages.length,
        warning: aiWarning,
    };
}
buyersRouter.get('/:id/evidence', async (req, res) => {
    const db = getDb();
    const buyer = await db.queryOne('SELECT id FROM buyers WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    if (!buyer) {
        res.status(404).json({ error: 'Buyer not found' });
        return;
    }
    const evidence = await db.query('SELECT * FROM buyer_evidence WHERE buyer_id = $1 AND user_id = $2 ORDER BY retrieved_at DESC', [req.params.id, req.user.id]);
    res.json({ evidence });
});
buyersRouter.post('/investigate-batch', async (req, res) => {
    const buyerIds = Array.isArray(req.body?.buyerIds)
        ? req.body.buyerIds.map(String).slice(0, 10)
        : [];
    const maxPages = Math.min(6, Math.max(1, Number(req.body?.maxPagesPerSite ?? 3)));
    const confirmed = Boolean(req.body?.confirmed);
    if (!confirmed) {
        res.status(400).json({
            error: 'Explicit confirmation is required before running credit-consuming batch website investigations.',
        });
        return;
    }
    if (buyerIds.length === 0) {
        res.status(400).json({ error: 'Select at least one buyer to investigate.' });
        return;
    }
    const results = [];
    let totalCreditsUsed = 0;
    for (const bId of buyerIds) {
        const out = await runBuyerWebsiteInvestigation(req.user.id, bId, {
            maxPages,
            targetProduct: typeof req.body?.targetProduct === 'string' ? req.body.targetProduct : undefined,
        });
        if ('creditsUsed' in out && typeof out.creditsUsed === 'number') {
            totalCreditsUsed += out.creditsUsed;
        }
        results.push({
            buyerId: bId,
            ok: out.statusCode === 200,
            error: out.error,
            buyer: 'buyer' in out ? out.buyer : undefined,
            analysis: 'analysis' in out ? out.analysis : undefined,
            creditsUsed: 'creditsUsed' in out ? out.creditsUsed : 0,
            fromCache: 'fromCache' in out ? out.fromCache : false,
        });
    }
    res.json({ results, totalCreditsUsed });
});
buyersRouter.post('/:id/investigate', async (req, res) => {
    const maxPages = Math.min(8, Math.max(1, Number(req.body?.maxPages ?? 4)));
    const forceRefresh = Boolean(req.body?.forceRefresh);
    const targetProduct = typeof req.body?.targetProduct === 'string' ? req.body.targetProduct : undefined;
    const out = await runBuyerWebsiteInvestigation(req.user.id, req.params.id, {
        maxPages,
        forceRefresh,
        targetProduct,
    });
    if (out.statusCode !== 200) {
        res.status(out.statusCode).json({ error: out.error, code: out.code });
        return;
    }
    res.json(out);
});

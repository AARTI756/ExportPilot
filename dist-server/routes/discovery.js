import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { runDiscoveryAcrossProviders } from '../providers/providerManager.js';
import { classifyBuyerWithGemini, suggestSearchKeywordsWithGemini, } from '../providers/gemini.js';
import { enrichCompanyWithApollo } from '../providers/apollo.js';
import { isApolloConfigured } from '../config.js';
import { findMatchingBuyer, upsertDiscoveredCandidate, } from '../services/deduplication.js';
import { normalizeDomain } from '../utils/normalize.js';
import { computeBuyerVerificationFields } from '../utils/verification.js';
export const discoveryRouter = Router();
discoveryRouter.use(requireAuth);
const SearchSchema = z.object({
    product: z.string().min(1, 'Product name is required').max(120),
    keywords: z.string().max(200).optional().default(''),
    country: z.string().min(1, 'Target country is required').max(100),
    state: z.string().max(100).optional().default(''),
    city: z.string().max(100).optional().default(''),
    postalCode: z.string().max(30).optional().default(''),
    category: z.string().max(80).optional().default(''),
    radiusKm: z.number().min(1).max(500).optional(),
    maxResults: z.number().int().min(1).max(500).default(25),
    providers: z
        .array(z.enum(['serpapi', 'osm_overpass', 'google_places', 'apollo', 'apify']))
        .min(1)
        .default(['serpapi', 'apify']),
    enrichWithApollo: z.boolean().optional().default(false),
    classifyWithAi: z.boolean().optional().default(false),
    includePreviouslyDiscovered: z.boolean().optional().default(false),
    allowBroaderLocation: z.boolean().optional().default(true),
    autoSave: z.boolean().optional().default(true),
    userLat: z.number().optional(),
    userLng: z.number().optional(),
});
discoveryRouter.post('/search', async (req, res) => {
    const parsed = SearchSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid search parameters' });
        return;
    }
    const input = parsed.data;
    const userId = req.user.id;
    const db = getDb();
    const searchId = crypto.randomUUID();
    const now = new Date().toISOString();
    const { candidates, directories, rejectedResults, errors, providersAttempted, providerStats, locationsSearched, coverageCounts, fromCache, } = await runDiscoveryAcrossProviders(userId, {
        ...input,
        providers: input.providers,
    });
    // Deduplicate within this raw batch + check against existing DB records
    const seenBatchKeys = new Set();
    let duplicatesRemoved = 0;
    let alreadyKnown = 0;
    let newUnique = 0;
    let failedSaves = 0;
    let contactsEnriched = 0;
    let noEmailCount = 0;
    const results = [];
    let potentialBuyersCount = 0;
    let verifiedImportersCount = 0;
    const providerBreakdown = {};
    // Insert search_history first so foreign key search_id is valid
    await db.execute(`INSERT INTO search_history (
      id, user_id, product, keywords, country, state, city, postal_code, category,
      radius_km, max_results, providers_used, total_raw, unique_found, already_known,
      new_unique, duplicates_removed, contacts_enriched, no_email_count, provider_errors, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`, [
        searchId,
        userId,
        input.product.trim(),
        input.keywords.trim(),
        input.country.trim(),
        input.state.trim(),
        input.city.trim(),
        input.postalCode.trim(),
        input.category.trim(),
        input.radiusKm ?? null,
        input.maxResults,
        JSON.stringify(providersAttempted),
        candidates.length,
        0,
        0,
        0,
        0,
        0,
        0,
        JSON.stringify(errors),
        now,
    ]);
    for (const candidate of candidates) {
        const batchKey = candidate.osmId ||
            candidate.placeId ||
            candidate.website.toLowerCase() ||
            `${candidate.companyName.toLowerCase()}::${candidate.city.toLowerCase()}::${candidate.country.toLowerCase()}`;
        if (seenBatchKeys.has(batchKey)) {
            duplicatesRemoved += 1;
            continue;
        }
        seenBatchKeys.add(batchKey);
        if (input.enrichWithApollo && !candidate.email && isApolloConfigured()) {
            const domain = normalizeDomain(candidate.website);
            if (domain || candidate.companyName) {
                const apolloRes = await enrichCompanyWithApollo(domain, candidate.companyName);
                if (apolloRes.error && !errors.some((e) => e.provider === 'Apollo')) {
                    errors.push({
                        provider: 'Apollo',
                        code: apolloRes.error.includes('limit') ? 'quota_exceeded' : 'api_error',
                        message: apolloRes.error,
                    });
                }
                const bestContact = apolloRes.contacts.find((c) => c.email) ?? apolloRes.contacts[0];
                if (bestContact) {
                    candidate.contactName = candidate.contactName || bestContact.contactName;
                    candidate.designation = candidate.designation || bestContact.designation;
                    if (bestContact.email) {
                        candidate.email = bestContact.email;
                        candidate.emailProviderReported = true;
                        candidate.emailProviderVerified = bestContact.emailVerified;
                    }
                    if (!candidate.phone && bestContact.phone) {
                        candidate.phone = bestContact.phone;
                    }
                }
            }
        }
        else if (input.enrichWithApollo &&
            !isApolloConfigured() &&
            !errors.some((e) => e.provider === 'Apollo')) {
            errors.push({
                provider: 'Apollo',
                code: 'not_configured',
                message: 'Apollo enrichment skipped: APOLLO_API_KEY is not configured.',
            });
        }
        if (candidate.email)
            contactsEnriched += 1;
        else
            noEmailCount += 1;
        let aiClassification;
        if (input.classifyWithAi) {
            const aiOut = await classifyBuyerWithGemini({
                companyName: candidate.companyName,
                contactName: candidate.contactName ?? '',
                designation: candidate.designation ?? '',
                businessCategory: candidate.businessCategory,
                productRelevance: input.product,
                website: candidate.website,
                email: candidate.email,
                phone: candidate.phone,
                fullAddress: candidate.fullAddress,
                notes: '',
            });
            aiClassification = aiOut.result;
            if (aiOut.warning && !errors.some((e) => e.provider === 'Gemini AI')) {
                errors.push({
                    provider: 'Gemini AI',
                    code: 'api_error',
                    message: aiOut.warning,
                });
            }
        }
        const verif = computeBuyerVerificationFields({
            businessCategory: aiClassification?.businessCategory ?? candidate.businessCategory,
            classification: aiClassification?.classification ?? 'Unclassified',
            classificationEvidence: aiClassification?.evidence,
            website: candidate.website,
            websiteVerificationStatus: candidate.websiteVerificationStatus,
            locationVerificationStatus: candidate.locationVerificationStatus,
            email: candidate.email,
            emailStatus: candidate.email
                ? candidate.emailProviderVerified
                    ? 'Verified email'
                    : candidate.emailProviderReported
                        ? 'Provider-reported email'
                        : 'Format-valid email'
                : 'Missing email',
            emailDomainMismatch: candidate.emailDomainMismatch,
            phone: candidate.phone,
            phoneStatus: candidate.phone
                ? candidate.phoneProviderVerified
                    ? 'Verified'
                    : 'Source-provided'
                : 'Missing',
            prospectClassification: candidate.prospectClassification,
        });
        if (verif.importer_verification_status === 'Verified Importer') {
            verifiedImportersCount += 1;
        }
        if (verif.buyer_classification !== 'Low Relevance' &&
            verif.buyer_classification !== 'Individual' &&
            verif.buyer_classification !== 'Irrelevant' &&
            verif.buyer_classification !== 'Directory / Marketplace') {
            potentialBuyersCount += 1;
        }
        const provKey = candidate.providerSource || 'Unknown';
        providerBreakdown[provKey] = (providerBreakdown[provKey] ?? 0) + 1;
        if (input.autoSave) {
            let upserted;
            try {
                upserted = await upsertDiscoveredCandidate(userId, candidate, searchId, 'provider_api');
            }
            catch (saveErr) {
                failedSaves += 1;
                results.push({
                    placeId: candidate.placeId,
                    osmId: candidate.osmId,
                    status: 'save_failed',
                    coverageLevel: candidate.coverageLevel,
                    matchReason: saveErr instanceof Error ? saveErr.message : 'Failed to save record',
                    companyName: candidate.companyName,
                    contactName: candidate.contactName,
                    designation: candidate.designation,
                    country: candidate.country,
                    state: candidate.state,
                    city: candidate.city,
                    fullAddress: candidate.fullAddress,
                    postalCode: candidate.postalCode,
                    latitude: candidate.latitude,
                    longitude: candidate.longitude,
                    businessCategory: aiClassification?.businessCategory ?? candidate.businessCategory,
                    prospectType: aiClassification?.classification ?? 'Unclassified',
                    relevanceScore: aiClassification?.relevanceScore,
                    aiEvidence: aiClassification?.evidence,
                    aiSource: aiClassification?.source,
                    website: candidate.website,
                    email: candidate.email,
                    phone: candidate.phone,
                    providerSource: candidate.providerSource,
                    sourceUrl: candidate.sourceUrl,
                    retrievedAt: candidate.retrievedAt,
                });
                continue;
            }
            if (aiClassification) {
                await db.execute(`UPDATE buyers SET
            business_category = $1,
            classification = $2,
            classification_confidence = $3,
            relevance_score = $4,
            classification_reasoning = $5,
            classification_evidence = $6,
            classification_missing_info = $7,
            classification_source = $8
           WHERE id = $9`, [
                    aiClassification.businessCategory,
                    aiClassification.classification,
                    aiClassification.confidence,
                    aiClassification.relevanceScore,
                    aiClassification.reasoning,
                    aiClassification.evidence,
                    aiClassification.missingInformation,
                    aiClassification.source,
                    upserted.buyerId,
                ]);
            }
            if (upserted.isNew) {
                newUnique += 1;
                results.push({
                    buyerId: upserted.buyerId,
                    placeId: upserted.row.place_id ?? undefined,
                    osmId: upserted.row.osm_id ?? undefined,
                    status: 'new',
                    coverageLevel: candidate.coverageLevel,
                    companyName: upserted.row.company_name,
                    contactName: upserted.row.contact_name,
                    designation: upserted.row.designation,
                    country: upserted.row.country,
                    state: upserted.row.state,
                    city: upserted.row.city,
                    fullAddress: upserted.row.full_address,
                    postalCode: upserted.row.postal_code,
                    latitude: upserted.row.latitude ?? undefined,
                    longitude: upserted.row.longitude ?? undefined,
                    businessCategory: aiClassification?.businessCategory ?? upserted.row.business_category,
                    prospectType: aiClassification?.classification ?? upserted.row.classification,
                    relevanceScore: aiClassification?.relevanceScore ?? upserted.row.relevance_score ?? undefined,
                    aiEvidence: aiClassification?.evidence ?? upserted.row.classification_evidence,
                    aiSource: aiClassification?.source ?? upserted.row.classification_source,
                    website: upserted.row.website,
                    email: upserted.row.email,
                    phone: upserted.row.phone,
                    providerSource: upserted.row.provider_source,
                    sourceUrl: upserted.row.source_url,
                    prospectLabel: candidate.prospectLabel,
                    prospectClassification: candidate.prospectClassification,
                    contactVerificationStatus: candidate.contactVerificationStatus,
                    locationVerificationStatus: candidate.locationVerificationStatus,
                    websiteVerificationStatus: candidate.websiteVerificationStatus,
                    emailDomainMismatch: candidate.emailDomainMismatch,
                    ...verif,
                    matchReason: candidate.matchReason,
                    retrievedAt: candidate.retrievedAt,
                });
            }
            else {
                alreadyKnown += 1;
                if (input.includePreviouslyDiscovered) {
                    results.push({
                        buyerId: upserted.buyerId,
                        placeId: upserted.row.place_id ?? undefined,
                        osmId: upserted.row.osm_id ?? undefined,
                        status: 'already_known',
                        coverageLevel: candidate.coverageLevel,
                        matchReason: upserted.matchReason,
                        companyName: upserted.row.company_name,
                        contactName: upserted.row.contact_name,
                        designation: upserted.row.designation,
                        country: upserted.row.country,
                        state: upserted.row.state,
                        city: upserted.row.city,
                        fullAddress: upserted.row.full_address,
                        postalCode: upserted.row.postal_code,
                        latitude: upserted.row.latitude ?? undefined,
                        longitude: upserted.row.longitude ?? undefined,
                        businessCategory: upserted.row.business_category,
                        prospectType: upserted.row.classification,
                        relevanceScore: upserted.row.relevance_score ?? undefined,
                        aiEvidence: upserted.row.classification_evidence,
                        aiSource: upserted.row.classification_source,
                        website: upserted.row.website,
                        email: upserted.row.email,
                        phone: upserted.row.phone,
                        providerSource: upserted.row.provider_source,
                        sourceUrl: upserted.row.source_url,
                        ...verif,
                        retrievedAt: candidate.retrievedAt,
                    });
                }
            }
        }
        else {
            const existing = await findMatchingBuyer(userId, candidate);
            if (existing.match) {
                alreadyKnown += 1;
                if (input.includePreviouslyDiscovered) {
                    results.push({
                        buyerId: existing.match.id,
                        placeId: existing.match.place_id ?? candidate.placeId,
                        osmId: existing.match.osm_id ?? candidate.osmId,
                        status: 'already_known',
                        matchReason: existing.matchReason,
                        companyName: candidate.companyName,
                        contactName: candidate.contactName,
                        designation: candidate.designation,
                        country: candidate.country,
                        state: candidate.state,
                        city: candidate.city,
                        fullAddress: candidate.fullAddress,
                        postalCode: candidate.postalCode,
                        latitude: candidate.latitude,
                        longitude: candidate.longitude,
                        businessCategory: aiClassification?.businessCategory ?? candidate.businessCategory,
                        prospectType: aiClassification?.classification ?? existing.match.classification,
                        relevanceScore: aiClassification?.relevanceScore ?? existing.match.relevance_score ?? undefined,
                        aiEvidence: aiClassification?.evidence,
                        aiSource: aiClassification?.source,
                        website: candidate.website,
                        email: candidate.email,
                        phone: candidate.phone,
                        providerSource: candidate.providerSource,
                        sourceUrl: candidate.sourceUrl,
                        ...verif,
                        retrievedAt: candidate.retrievedAt,
                    });
                }
            }
            else {
                newUnique += 1;
                results.push({
                    placeId: candidate.placeId,
                    osmId: candidate.osmId,
                    status: 'new',
                    companyName: candidate.companyName,
                    contactName: candidate.contactName,
                    designation: candidate.designation,
                    country: candidate.country,
                    state: candidate.state,
                    city: candidate.city,
                    fullAddress: candidate.fullAddress,
                    postalCode: candidate.postalCode,
                    latitude: candidate.latitude,
                    longitude: candidate.longitude,
                    businessCategory: aiClassification?.businessCategory ?? candidate.businessCategory,
                    prospectType: aiClassification?.classification ?? 'Unclassified',
                    relevanceScore: aiClassification?.relevanceScore,
                    aiEvidence: aiClassification?.evidence,
                    aiSource: aiClassification?.source,
                    website: candidate.website,
                    email: candidate.email,
                    phone: candidate.phone,
                    providerSource: candidate.providerSource,
                    sourceUrl: candidate.sourceUrl,
                    ...verif,
                    retrievedAt: candidate.retrievedAt,
                });
            }
        }
    }
    const uniqueFound = newUnique + alreadyKnown;
    await db.execute(`UPDATE search_history SET
      unique_found = $1,
      already_known = $2,
      new_unique = $3,
      duplicates_removed = $4,
      failed_saves = $5,
      locations_searched = $6,
      contacts_enriched = $7,
      no_email_count = $8
     WHERE id = $9`, [
        uniqueFound,
        alreadyKnown,
        newUnique,
        duplicatesRemoved,
        failedSaves,
        JSON.stringify(locationsSearched),
        contactsEnriched,
        noEmailCount,
        searchId,
    ]);
    await db.execute(`INSERT INTO activity_logs (id, user_id, type, title, description, created_at)
     VALUES ($1, $2, 'discovery', $3, $4, $5)`, [
        crypto.randomUUID(),
        userId,
        `Buyer search: ${input.product} in ${[input.city, input.state, input.country].filter(Boolean).join(', ')}`,
        `Found ${uniqueFound} unique (${newUnique} newly saved, ${alreadyKnown} already existing, ${duplicatesRemoved} duplicates removed${failedSaves ? `, ${failedSaves} failed saves` : ''}).`,
        now,
    ]);
    // Flexible location expansion suggestions when 0 results are returned
    const expansionSuggestions = candidates.length === 0
        ? {
            canExpandToState: Boolean(input.city && input.state),
            canExpandToCountry: Boolean(input.city || input.state),
            relatedKeywords: [
                `${input.product} importer`,
                `${input.product} wholesale`,
                `${input.product} distributor`,
                input.category ? `${input.category} ${input.product}` : `${input.product} supplier`,
            ],
        }
        : null;
    res.json({
        searchId,
        requestedLimit: input.maxResults,
        fromCache,
        locationsSearched,
        coverageCounts,
        summary: {
            totalRaw: candidates.length,
            uniqueFound,
            alreadyKnown,
            newUnique,
            duplicatesRemoved,
            failedSaves,
            contactsEnriched,
            noEmailCount,
            irrelevantRejected: rejectedResults.length,
            potentialBuyers: potentialBuyersCount,
            verifiedImporters: verifiedImportersCount,
            providerBreakdown,
        },
        providersAttempted,
        providerStats,
        providerErrors: errors,
        expansionSuggestions,
        results,
        directories,
        rejectedResults,
    });
});
discoveryRouter.get('/history', async (req, res) => {
    const db = getDb();
    const rows = await db.query('SELECT * FROM search_history WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [req.user.id]);
    const history = rows.map((r) => ({
        ...r,
        providers_used: typeof r.providers_used === 'string'
            ? JSON.parse(r.providers_used)
            : r.providers_used,
        provider_errors: typeof r.provider_errors === 'string'
            ? JSON.parse(r.provider_errors)
            : r.provider_errors,
    }));
    res.json({ history });
});
discoveryRouter.post('/suggest-keywords', async (req, res) => {
    const product = typeof req.body?.product === 'string' ? req.body.product.trim() : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
    if (!product) {
        res.status(400).json({ error: 'Product name is required' });
        return;
    }
    const out = await suggestSearchKeywordsWithGemini(product, category);
    if (out.error) {
        res.status(400).json({ error: out.error, keywords: [] });
        return;
    }
    res.json({ keywords: out.keywords });
});

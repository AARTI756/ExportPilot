import { config, isSerpApiConfigured } from '../config.js';
import { normalizeDomain, validateEmailSyntax } from '../utils/normalize.js';
const EMAIL_REGEX = /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}/g;
const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g;
const DIRECTORY_OR_PLATFORM_HOSTS = new Set([
    // Search engines & social
    'google.com',
    'bing.com',
    'yahoo.com',
    'duckduckgo.com',
    'linkedin.com',
    'facebook.com',
    'instagram.com',
    'youtube.com',
    'twitter.com',
    'x.com',
    'pinterest.com',
    'tiktok.com',
    'reddit.com',
    'quora.com',
    'wikipedia.org',
    'medium.com',
    'substack.com',
    // Marketplaces
    'amazon.com',
    'ebay.com',
    'etsy.com',
    'walmart.com',
    'alibaba.com',
    'indiamart.com',
    'dhgate.com',
    'made-in-china.com',
    'aliexpress.com',
    // Trade-data, AI/B2B data platforms & directories
    'accio.com',
    'revenuebase.com',
    'revenuebase.ai',
    'seair.co.in',
    'globalsources.com',
    'tradekey.com',
    'volza.com',
    'importyeti.com',
    'panjiva.com',
    'zauba.com',
    'exportersindia.com',
    'tradeindia.com',
    'thomasnet.com',
    'kompass.com',
    'yellowpages.com',
    'superpages.com',
    'spiceexportersdirectory.com',
    'tradeatlas.com',
    'connecttotrade.com',
    'yelp.com',
    'dnb.com',
    'zoominfo.com',
    'apollo.io',
    'rocketreach.co',
    'lusha.com',
    'hunter.io',
    'signalhire.com',
    'crunchbase.com',
    'pitchbook.com',
    'tracxn.com',
    'owler.com',
    'bizapedia.com',
    'opencorporates.com',
    'manta.com',
    'bbb.org',
    'chamberofcommerce.com',
    'mapquest.com',
    'foursquare.com',
    'trustpilot.com',
    'glassdoor.com',
    'indeed.com',
    'europages.com',
    'trademap.org',
    'importgenius.com',
]);
const PLACEHOLDER_EMAIL_DOMAINS = new Set([
    'xyz.com',
    'example.com',
    'example.org',
    'example.net',
    'test.com',
    'domain.com',
    'company.com',
    'email.com',
    'sample.com',
    'yoursite.com',
    'yourdomain.com',
]);
const PLACEHOLDER_EMAIL_LOCALS = new Set([
    'eg.sample',
    'sample',
    'test',
    'example',
    'user',
    'you',
    'demo',
    'noreply',
    'no-reply',
    'donotreply',
    'placeholder',
]);
export function isValidPublicBusinessEmail(email) {
    const clean = email.trim().toLowerCase();
    if (!clean)
        return false;
    if (validateEmailSyntax(clean) === 'Invalid email')
        return false;
    const [local, domain] = clean.split('@');
    if (!local || !domain)
        return false;
    if (PLACEHOLDER_EMAIL_DOMAINS.has(domain))
        return false;
    if (PLACEHOLDER_EMAIL_LOCALS.has(local))
        return false;
    if (local.startsWith('eg.') || clean.includes('wixpress') || clean.includes('sentry.io')) {
        return false;
    }
    if (/\.(png|jpg|jpeg|webp|gif|svg|css|js)$/i.test(domain))
        return false;
    return true;
}
function classifyNonDirectHost(urlStr, title, snippet) {
    let host = '';
    try {
        host = new URL(urlStr).hostname.replace(/^www\./, '').toLowerCase();
    }
    catch {
        return { rejected: true, isDirectory: false, reason: 'Invalid URL' };
    }
    if (Array.from(DIRECTORY_OR_PLATFORM_HOSTS).some((blocked) => host === blocked || host.endsWith(`.${blocked}`))) {
        return {
            rejected: true,
            isDirectory: true,
            reason: `Excluded third-party platform/directory/data provider (${host})`,
        };
    }
    const combined = `${title} ${snippet}`.toLowerCase();
    if (/\b(import data|export data|shipment records|customs data|buyers list|importers directory|suppliers & manufacturers|importers, buyers and distributors)\b/.test(combined)) {
        return {
            rejected: true,
            isDirectory: true,
            reason: 'Excluded trade-data or B2B directory listing page',
        };
    }
    if (/\b(top \d+|best \d+|\d+ best|list of|market report|market size|how to import|buying guide)\b/.test(title.toLowerCase())) {
        return {
            rejected: true,
            isDirectory: false,
            reason: 'Excluded listicle, blog guide, or market report (not a direct company site)',
        };
    }
    return { rejected: false, isDirectory: false, reason: '' };
}
function extractCompanyName(title, url) {
    const cleaned = title.split(/\s[|\-–—:]\s/)[0]?.trim() ?? '';
    if (cleaned.length >= 2 && cleaned.length <= 90) {
        return cleaned;
    }
    try {
        return new URL(url).hostname.replace(/^www\./, '');
    }
    catch {
        return title.slice(0, 80) || 'Web Prospect';
    }
}
function verifyWebsiteIdentity(companyName, websiteUrl, websiteTitle) {
    const domain = normalizeDomain(websiteUrl).split('.')[0] ?? '';
    const nameTokens = companyName
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 3);
    const titleLower = websiteTitle.toLowerCase();
    const domainMatchesName = nameTokens.some((t) => domain.includes(t) || t.includes(domain));
    const titleMatchesName = nameTokens.some((t) => titleLower.includes(t));
    return domainMatchesName || titleMatchesName ? 'Verified Domain' : 'Review Required';
}
function extractActualLocation(html, strippedText, snippet) {
    // 1. Try JSON-LD PostalAddress if present on the company's own site
    const jsonLdMatches = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
    if (jsonLdMatches) {
        for (const block of jsonLdMatches) {
            try {
                const inner = block.replace(/<script[^>]*>|<\/script>/gi, '').trim();
                const parsed = JSON.parse(inner);
                const addr = (parsed.address ??
                    (Array.isArray(parsed['@graph'])
                        ? parsed['@graph'].find((n) => n.address)?.address
                        : undefined));
                if (addr && typeof addr === 'object') {
                    const city = String(addr.addressLocality ?? '').trim();
                    const state = String(addr.addressRegion ?? '').trim();
                    const country = String(addr.addressCountry ?? '').trim();
                    const street = String(addr.streetAddress ?? '').trim();
                    const postal = String(addr.postalCode ?? '').trim();
                    const full = [street, city, state, postal, country].filter(Boolean).join(', ');
                    if (city || state || country || full) {
                        return { city, state, country, fullAddress: full };
                    }
                }
            }
            catch {
                // ignore invalid JSON-LD
            }
        }
    }
    // 2. Try explicit US City, ST ZIP pattern on the company's own site or snippet
    const sourceText = `${strippedText} ${snippet}`;
    const usAddrMatch = sourceText.match(/\b([A-Z][a-zA-Z\s]{2,25}),\s*(NY|New York|CA|California|TX|Texas|NJ|New Jersey|FL|Florida|IL|Illinois|WA|Washington|OR|Oregon|MA|Massachusetts|CO|Colorado|PA|Pennsylvania)\s*(\d{5})?\b/);
    if (usAddrMatch) {
        const city = usAddrMatch[1].trim();
        const state = usAddrMatch[2] === 'NY' ? 'New York' : usAddrMatch[2];
        const zip = usAddrMatch[3] ?? '';
        return {
            city,
            state,
            country: 'United States',
            fullAddress: [city, state, zip, 'United States'].filter(Boolean).join(', '),
        };
    }
    // 3. Check for explicit NY / USA mentions without fabricating a street address
    if (/\b(brooklyn|manhattan|queens|bronx|new york city|nyc)\b/i.test(sourceText)) {
        return {
            city: 'New York',
            state: 'New York',
            country: 'United States',
            fullAddress: '',
        };
    }
    return { city: '', state: '', country: '', fullAddress: '' };
}
function evaluateLocationMatch(actual, requested, combinedText) {
    const reqCity = (requested.city ?? '').trim().toLowerCase();
    const reqState = (requested.state ?? '').trim().toLowerCase();
    const reqCountry = requested.country.trim().toLowerCase();
    const actualAll = `${actual.city} ${actual.state} ${actual.country}`.toLowerCase();
    const textLower = combinedText.toLowerCase();
    // Check obvious foreign/wrong-country mismatch when United States was requested
    if ((reqCountry === 'united states' || reqCountry === 'usa') &&
        /\b(mumbai|delhi|nepal|kathmandu|united kingdom|london|india)\b/.test(actualAll) &&
        !actualAll.includes('united states')) {
        return { status: 'Mismatch', score: 0 };
    }
    if (reqCity) {
        if (actual.city.toLowerCase().includes(reqCity) ||
            (reqCity === 'new york' && /\b(new york|nyc|brooklyn|manhattan|queens)\b/.test(textLower))) {
            return { status: 'Verified', score: 2 };
        }
        if (actual.state.toLowerCase() === reqState && reqState) {
            return { status: 'Unverified', score: 1 };
        }
        if (actual.city || actual.state) {
            return { status: 'Mismatch', score: 0 };
        }
        return { status: 'Unverified', score: 0 };
    }
    if (actual.country.toLowerCase().includes(reqCountry) ||
        textLower.includes(reqCountry) ||
        /\b(usa|u\.s\.|united states)\b/.test(textLower)) {
        return { status: 'Verified', score: 1 };
    }
    return { status: 'Unverified', score: 0 };
}
export function classifySerpApiProspect(params) {
    const combined = `${params.title} ${params.snippet} ${params.websiteText}`.toLowerCase();
    const productTokens = params.product
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2);
    const mentionsProduct = combined.includes(params.product.toLowerCase()) ||
        productTokens.every((t) => combined.includes(t));
    if (!mentionsProduct) {
        return {
            prospectClassification: 'Irrelevant',
            businessCategory: 'Other',
            matchReason: `Website does not show clear relevance to "${params.product}".`,
        };
    }
    const isWholesaleOrDist = /\b(wholesale|wholesaler|distributor|distribution|bulk|b2b|trade account|reseller)\b/.test(combined);
    const isRetail = /\b(shop|store|boutique|retail|healing arts|wellness|studio|gallery|grocery|market|spice)\b/.test(combined);
    const hasExplicitImportEvidence = /\b(we import|direct importer|customs importer|importing from india|importing from nepal|import operations)\b/.test(combined);
    const locLabel = [
        params.actualLocation.city,
        params.actualLocation.state,
        params.actualLocation.country,
    ]
        .filter(Boolean)
        .join(', ');
    const locNote = locLabel
        ? `actual location: ${locLabel}`
        : `location not verified on site (searched ${[
            params.requestedLocation.city,
            params.requestedLocation.state,
            params.requestedLocation.country,
        ]
            .filter(Boolean)
            .join(', ')})`;
    if (hasExplicitImportEvidence) {
        return {
            prospectClassification: 'Verified Importer',
            businessCategory: 'Importer',
            matchReason: `Website states direct importing activity for "${params.product}"; ${locNote}.`,
        };
    }
    if (isWholesaleOrDist) {
        return {
            prospectClassification: 'Potential Wholesaler / Distributor',
            businessCategory: 'Wholesaler',
            matchReason: `Website indicates wholesale/distribution for "${params.product}"; ${locNote}.`,
        };
    }
    if (isRetail) {
        return {
            prospectClassification: 'Potential Retail Buyer',
            businessCategory: 'Retailer',
            matchReason: `Retail business offering "${params.product}"; ${locNote} (not a confirmed importer).`,
        };
    }
    return {
        prospectClassification: 'Potential Retail Buyer',
        businessCategory: 'Other',
        matchReason: `Company website mentions "${params.product}"; ${locNote} (unconfirmed buyer).`,
    };
}
async function inspectCandidateWebsite(websiteUrl, snippet) {
    const companyDomain = normalizeDomain(websiteUrl);
    try {
        const parsed = new URL(websiteUrl);
        const candidateUrls = [
            parsed.href,
            `${parsed.origin}/contact`,
            `${parsed.origin}/contact-us`,
        ];
        let combinedText = '';
        let combinedHtml = '';
        let websiteTitle = '';
        let foundEmail = '';
        let foundPhone = '';
        let emailSourceUrl = parsed.origin;
        let rejectedInvalidEmail = false;
        for (const targetUrl of candidateUrls) {
            try {
                const res = await fetch(targetUrl, {
                    headers: { 'User-Agent': 'ExportPilot-ContactResearch/1.0' },
                    signal: AbortSignal.timeout(4000),
                });
                if (!res.ok)
                    continue;
                const html = await res.text();
                combinedHtml += html.slice(0, 15000);
                if (!websiteTitle) {
                    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
                    websiteTitle = titleMatch ? titleMatch[1].trim() : '';
                }
                const stripped = html
                    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
                    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
                    .replace(/<[^>]+>/g, ' ')
                    .replace(/\s+/g, ' ');
                combinedText += ` ${stripped.slice(0, 3500)}`;
                if (!foundEmail) {
                    const rawEmails = html.match(EMAIL_REGEX) ?? [];
                    for (const e of rawEmails) {
                        if (isValidPublicBusinessEmail(e)) {
                            foundEmail = e.trim().toLowerCase();
                            emailSourceUrl = targetUrl;
                            break;
                        }
                        else {
                            rejectedInvalidEmail = true;
                        }
                    }
                }
                if (!foundPhone) {
                    const phones = (stripped.match(PHONE_REGEX) ?? [])
                        .map((p) => p.trim())
                        .filter((p) => {
                        const digits = p.replace(/\D/g, '');
                        return digits.length >= 10 && digits.length <= 13;
                    });
                    if (phones.length > 0) {
                        foundPhone = phones[0];
                        if (!foundEmail)
                            emailSourceUrl = targetUrl;
                    }
                }
            }
            catch {
                // continue
            }
        }
        const actualLocation = extractActualLocation(combinedHtml, combinedText, snippet);
        let emailDomainMismatch = false;
        let contactVerificationStatus = 'Missing';
        if (foundEmail) {
            const emailDomain = foundEmail.split('@')[1]?.toLowerCase() ?? '';
            emailDomainMismatch =
                Boolean(companyDomain) &&
                    emailDomain !== companyDomain &&
                    !emailDomain.endsWith(`.${companyDomain}`);
            contactVerificationStatus = emailDomainMismatch ? 'Review Required' : 'Unverified';
        }
        else if (foundPhone) {
            contactVerificationStatus = 'Found';
        }
        else if (rejectedInvalidEmail) {
            contactVerificationStatus = 'Invalid';
        }
        return {
            email: foundEmail,
            phone: foundPhone,
            sourceUrl: emailSourceUrl,
            websiteTitle,
            websiteText: combinedText.slice(0, 4000),
            actualLocation,
            emailDomainMismatch,
            contactVerificationStatus,
        };
    }
    catch {
        return {
            email: '',
            phone: '',
            sourceUrl: websiteUrl,
            websiteTitle: '',
            websiteText: '',
            actualLocation: { city: '', state: '', country: '', fullAddress: '' },
            emailDomainMismatch: false,
            contactVerificationStatus: 'Missing',
        };
    }
}
export function buildSerpApiQuery(input) {
    const location = [input.city, input.state, input.country]
        .filter((v) => v && v.trim())
        .join(' ');
    const base = [input.product, input.keywords].filter((v) => v && v.trim()).join(' ');
    const rolePart = input.category?.trim() ||
        '(importer OR distributor OR "wholesale supplier" OR retailer)';
    return `${base} ${rolePart} ${location} -site:facebook.com -site:yelp.com -site:linkedin.com -site:etsy.com`.trim();
}
export async function searchSerpApi(input, limit, options = {}) {
    if (!isSerpApiConfigured()) {
        return {
            provider: 'SerpApi',
            candidates: [],
            directories: [],
            rejectedResults: [],
            error: {
                provider: 'SerpApi',
                code: 'not_configured',
                message: 'SERPAPI_API_KEY is not configured in server environment variables.',
            },
        };
    }
    const safeLimit = Math.min(Math.max(1, limit), 100);
    const q = options.rawQueryOverride?.trim() || buildSerpApiQuery(input);
    const searchedLocation = [input.city, input.state, input.country]
        .filter((v) => v && v.trim())
        .join(', ');
    const params = new URLSearchParams({
        engine: 'google',
        q,
        num: String(Math.min(Math.max(safeLimit, 10), 20)),
        api_key: config.serpApiKey.trim(),
    });
    try {
        const response = await fetch(`https://serpapi.com/search.json?${params.toString()}`, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(15000),
        });
        const data = (await response.json().catch(() => ({})));
        if (!response.ok || data.error) {
            const rawErr = data.error ?? `SerpApi HTTP ${response.status}`;
            const sanitizedMsg = rawErr.replace(config.serpApiKey.trim(), '[REDACTED]');
            const code = response.status === 429 || sanitizedMsg.toLowerCase().includes('credit')
                ? 'quota_exceeded'
                : response.status === 401 ||
                    response.status === 403 ||
                    sanitizedMsg.toLowerCase().includes('invalid api key')
                    ? 'auth_error'
                    : 'api_error';
            return {
                provider: 'SerpApi',
                candidates: [],
                directories: [],
                rejectedResults: [],
                error: { provider: 'SerpApi', code, message: sanitizedMsg },
            };
        }
        const now = new Date().toISOString();
        const candidatesWithScore = [];
        const directories = [];
        const rejectedResults = [];
        for (const item of data.organic_results ?? []) {
            if (!item.link)
                continue;
            const title = item.title ?? '';
            const snippet = item.snippet ?? '';
            let domain = '';
            try {
                domain = new URL(item.link).hostname.replace(/^www\./, '');
            }
            catch {
                domain = item.link;
            }
            const hostCheck = classifyNonDirectHost(item.link, title, snippet);
            if (hostCheck.rejected) {
                if (hostCheck.isDirectory) {
                    directories.push({
                        title: title || domain,
                        url: item.link,
                        domain,
                        snippet,
                        category: 'Directory / Marketplace',
                    });
                }
                rejectedResults.push({
                    title: title || domain,
                    url: item.link,
                    domain,
                    reason: hostCheck.reason,
                });
                continue;
            }
            const companyName = extractCompanyName(title, item.link);
            let websiteOrigin = item.link;
            try {
                websiteOrigin = new URL(item.link).origin;
            }
            catch {
                // keep link
            }
            const inspected = options.skipWebsiteFetch
                ? {
                    email: '',
                    phone: '',
                    sourceUrl: websiteOrigin,
                    websiteTitle: title,
                    websiteText: '',
                    actualLocation: { city: '', state: '', country: '', fullAddress: '' },
                    emailDomainMismatch: false,
                    contactVerificationStatus: 'Missing',
                }
                : await inspectCandidateWebsite(websiteOrigin, snippet);
            const websiteVerificationStatus = verifyWebsiteIdentity(companyName, websiteOrigin, inspected.websiteTitle || title);
            const locMatch = evaluateLocationMatch(inspected.actualLocation, { city: input.city, state: input.state, country: input.country }, `${title} ${snippet} ${inspected.websiteText}`);
            if (locMatch.status === 'Mismatch') {
                rejectedResults.push({
                    title: companyName,
                    url: websiteOrigin,
                    domain,
                    reason: `Location mismatch: actual location (${[
                        inspected.actualLocation.city,
                        inspected.actualLocation.state,
                        inspected.actualLocation.country,
                    ]
                        .filter(Boolean)
                        .join(', ')}) does not match searched location (${searchedLocation}).`,
                });
                continue;
            }
            const classified = classifySerpApiProspect({
                title,
                snippet,
                websiteText: inspected.websiteText,
                product: input.product,
                actualLocation: inspected.actualLocation,
                requestedLocation: { city: input.city, state: input.state, country: input.country },
            });
            if (classified.prospectClassification === 'Irrelevant') {
                rejectedResults.push({
                    title: companyName,
                    url: websiteOrigin,
                    domain,
                    reason: classified.matchReason,
                });
                continue;
            }
            const fieldsProvided = ['companyName', 'website'];
            if (inspected.email)
                fieldsProvided.push('email');
            if (inspected.phone)
                fieldsProvided.push('phone');
            // Store actual company location ONLY when extracted; do NOT overwrite actual address with search query!
            candidatesWithScore.push({
                locScore: locMatch.score,
                item: {
                    companyName,
                    businessCategory: classified.businessCategory,
                    productRelevance: input.product,
                    country: inspected.actualLocation.country || input.country,
                    state: inspected.actualLocation.state,
                    city: inspected.actualLocation.city,
                    fullAddress: inspected.actualLocation.fullAddress,
                    postalCode: '',
                    website: websiteOrigin,
                    email: inspected.email,
                    emailProviderReported: false,
                    emailProviderVerified: false,
                    phone: inspected.phone,
                    phoneProviderVerified: false,
                    providerSource: 'SerpApi (Web Discovered)',
                    sourceUrl: inspected.sourceUrl || websiteOrigin,
                    prospectLabel: 'Potential Prospect – Web Discovered',
                    prospectClassification: classified.prospectClassification,
                    contactVerificationStatus: inspected.contactVerificationStatus,
                    locationVerificationStatus: locMatch.status,
                    websiteVerificationStatus,
                    emailDomainMismatch: inspected.emailDomainMismatch,
                    searchedLocation,
                    matchReason: classified.matchReason,
                    fieldsProvided,
                    retrievedAt: now,
                },
            });
        }
        // Prioritize candidates physically verified in the searched location
        candidatesWithScore.sort((a, b) => b.locScore - a.locScore);
        const candidates = candidatesWithScore.slice(0, safeLimit).map((c) => c.item);
        return { provider: 'SerpApi', candidates, directories, rejectedResults };
    }
    catch (err) {
        const isTimeout = err instanceof Error &&
            (err.name === 'TimeoutError' || err.name === 'AbortError');
        return {
            provider: 'SerpApi',
            candidates: [],
            directories: [],
            rejectedResults: [],
            error: {
                provider: 'SerpApi',
                code: 'api_error',
                message: isTimeout
                    ? 'SerpApi request timed out.'
                    : 'Network error calling SerpApi.',
            },
        };
    }
}
export async function testSerpApiConnection() {
    const now = new Date().toISOString();
    if (!isSerpApiConfigured()) {
        return {
            provider: 'SerpApi',
            configured: false,
            status: 'Not configured',
            message: 'Set SERPAPI_API_KEY in .env to enable Google web discovery via SerpApi.',
            lastCheckedAt: now,
        };
    }
    try {
        const res = await fetch(`https://serpapi.com/account.json?api_key=${encodeURIComponent(config.serpApiKey.trim())}`, { signal: AbortSignal.timeout(10000) });
        const data = (await res.json().catch(() => ({})));
        if (!res.ok || data.error) {
            return {
                provider: 'SerpApi',
                configured: true,
                status: 'Error',
                message: (data.error ?? `SerpApi HTTP ${res.status}`).replace(config.serpApiKey.trim(), '[REDACTED]'),
                lastCheckedAt: now,
            };
        }
        return {
            provider: 'SerpApi',
            configured: true,
            status: 'Connected',
            message: `SerpApi authenticated (${data.plan_name ?? 'Active plan'}; ${data.total_searches_left ?? 'N/A'} searches left).`,
            quotaNote: data.total_searches_left !== undefined
                ? `${data.total_searches_left} searches left (${data.plan_name ?? 'Active plan'})`
                : undefined,
            lastCheckedAt: now,
            lastSuccessfulRequest: now,
        };
    }
    catch (err) {
        return {
            provider: 'SerpApi',
            configured: true,
            status: 'Error',
            message: err instanceof Error ? err.message : 'SerpApi connection failed',
            lastCheckedAt: now,
        };
    }
}

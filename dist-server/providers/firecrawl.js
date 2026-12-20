import net from 'node:net';
import { config, isFirecrawlConfigured } from '../config.js';
import { normalizeDomain } from '../utils/normalize.js';
import { isValidPublicBusinessEmail } from './serpapi.js';
const FIRECRAWL_API_BASE = 'https://api.firecrawl.dev/v2';
const EMAIL_REGEX = /[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}/g;
const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g;
const TARGET_PAGE_KEYWORDS = [
    'wholesale',
    'b2b',
    'distributor',
    'distribution',
    'trade',
    'bulk',
    'import',
    'export',
    'sourcing',
    'product',
    'catalog',
    'collection',
    'shop',
    'about',
    'company',
    'contact',
    'location',
];
const investigationCache = new Map();
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export function clearFirecrawlCache() {
    investigationCache.clear();
}
function sanitizeFirecrawlError(msg) {
    const key = config.firecrawlApiKey.trim();
    return key ? msg.replaceAll(key, '[REDACTED]') : msg;
}
function isPrivateOrReservedIp(ip) {
    if (net.isIPv4(ip)) {
        const parts = ip.split('.').map(Number);
        const [a, b] = parts;
        if (a === 10)
            return true;
        if (a === 127)
            return true;
        if (a === 0)
            return true;
        if (a === 169 && b === 254)
            return true;
        if (a === 172 && b >= 16 && b <= 31)
            return true;
        if (a === 192 && b === 168)
            return true;
        if (a === 100 && b >= 64 && b <= 127)
            return true;
        return false;
    }
    if (net.isIPv6(ip)) {
        const lower = ip.toLowerCase();
        if (lower === '::1' || lower === '::')
            return true;
        if (lower.startsWith('fc') || lower.startsWith('fd'))
            return true;
        if (lower.startsWith('fe80'))
            return true;
        if (lower.startsWith('::ffff:')) {
            return isPrivateOrReservedIp(lower.replace('::ffff:', ''));
        }
        return false;
    }
    return false;
}
export function validatePublicWebsiteUrl(rawUrl) {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
        return { valid: false, code: 'invalid_url', error: 'Website URL is missing.' };
    }
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let parsed;
    try {
        parsed = new URL(withProto);
    }
    catch {
        return { valid: false, code: 'invalid_url', error: 'Invalid website URL format.' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return {
            valid: false,
            code: 'ssrf_blocked',
            error: 'Only public HTTP and HTTPS URLs are permitted.',
        };
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        host.endsWith('.arpa') ||
        !host.includes('.')) {
        return {
            valid: false,
            code: 'ssrf_blocked',
            error: 'Localhost and internal network hostnames are blocked.',
        };
    }
    if (net.isIP(host) && isPrivateOrReservedIp(host)) {
        return {
            valid: false,
            code: 'ssrf_blocked',
            error: 'Private, loopback, and reserved IP ranges are blocked.',
        };
    }
    return {
        valid: true,
        normalizedUrl: parsed.toString(),
        origin: parsed.origin,
        domain: normalizeDomain(host),
    };
}
export async function testFirecrawlConnection() {
    const now = new Date().toISOString();
    if (!isFirecrawlConfigured()) {
        return {
            provider: 'Firecrawl',
            configured: false,
            status: 'Not configured',
            message: 'Set FIRECRAWL_API_KEY in .env to enable website intelligence.',
            lastCheckedAt: now,
        };
    }
    try {
        const res = await fetch(`${FIRECRAWL_API_BASE}/team/credit-usage`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${config.firecrawlApiKey.trim()}`,
            },
            signal: AbortSignal.timeout(10000),
        });
        const data = (await res.json().catch(() => ({})));
        if (res.status === 401 || res.status === 403) {
            return {
                provider: 'Firecrawl',
                configured: true,
                status: 'Error',
                message: 'Firecrawl authentication failed. Verify FIRECRAWL_API_KEY.',
                lastCheckedAt: now,
            };
        }
        if (res.status === 402 || res.status === 429) {
            return {
                provider: 'Firecrawl',
                configured: true,
                status: 'Error',
                message: res.status === 402
                    ? 'Firecrawl credit quota exhausted.'
                    : 'Firecrawl rate limit reached. Try again shortly.',
                lastCheckedAt: now,
            };
        }
        if (!res.ok) {
            return {
                provider: 'Firecrawl',
                configured: true,
                status: 'Error',
                message: sanitizeFirecrawlError(data.error ?? `Firecrawl HTTP ${res.status}`),
                lastCheckedAt: now,
            };
        }
        const remaining = data.data?.remainingCredits ?? data.data?.remaining_credits;
        const planCredits = data.data?.planCredits ?? data.data?.plan_credits;
        const quotaNote = remaining !== undefined
            ? planCredits !== undefined
                ? `${remaining} / ${planCredits} credits remaining`
                : `${remaining} credits remaining`
            : undefined;
        return {
            provider: 'Firecrawl',
            configured: true,
            status: 'Connected',
            message: quotaNote
                ? `Firecrawl authenticated (${quotaNote}).`
                : 'Firecrawl API authenticated and ready.',
            quotaNote,
            lastCheckedAt: now,
            lastSuccessfulRequest: now,
        };
    }
    catch (err) {
        return {
            provider: 'Firecrawl',
            configured: true,
            status: 'Error',
            message: sanitizeFirecrawlError(err instanceof Error ? err.message : 'Firecrawl connection failed'),
            lastCheckedAt: now,
        };
    }
}
function selectTargetUrls(origin, baseUrl, mappedUrls, maxPages) {
    const baseDomain = normalizeDomain(origin);
    const uniqueSameDomain = new Set([baseUrl]);
    const scored = [];
    for (const raw of mappedUrls) {
        const check = validatePublicWebsiteUrl(raw);
        if (!check.valid || !check.normalizedUrl || check.domain !== baseDomain)
            continue;
        const lowerPath = new URL(check.normalizedUrl).pathname.toLowerCase();
        let score = 0;
        for (const kw of TARGET_PAGE_KEYWORDS) {
            if (lowerPath.includes(kw))
                score += 10;
        }
        if (lowerPath === '/' || lowerPath === '')
            score += 20;
        // Prefer shallow relevant pages over deep blog posts
        if (lowerPath.includes('/blog/') || lowerPath.includes('/news/'))
            score -= 5;
        scored.push({ url: check.normalizedUrl, score });
    }
    scored.sort((a, b) => b.score - a.score);
    for (const item of scored) {
        if (uniqueSameDomain.size >= maxPages)
            break;
        uniqueSameDomain.add(item.url);
    }
    // Fallback paths if /map yielded fewer than maxPages
    if (uniqueSameDomain.size < maxPages) {
        for (const suffix of ['/about', '/wholesale', '/products', '/contact']) {
            if (uniqueSameDomain.size >= maxPages)
                break;
            uniqueSameDomain.add(`${origin}${suffix}`);
        }
    }
    return Array.from(uniqueSameDomain).slice(0, maxPages);
}
function extractSignalsFromPages(pages, domain, targetProduct) {
    const combinedText = pages.map((p) => `${p.title}\n${p.markdown}`).join('\n\n');
    const lines = combinedText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    const companyName = pages[0]?.title?.split(/[|\-–—]/)[0]?.trim() || '';
    const companyDescription = pages
        .map((p) => p.excerpt)
        .find((e) => e.length > 40)
        ?.slice(0, 400) ?? '';
    const emailsMap = new Map();
    for (const page of pages) {
        const matches = page.markdown.match(EMAIL_REGEX) ?? [];
        for (const raw of matches) {
            const lower = raw.toLowerCase();
            if (!isValidPublicBusinessEmail(lower))
                continue;
            if (emailsMap.has(lower))
                continue;
            const emailDomain = lower.split('@')[1] ?? '';
            const domainMatchesWebsite = emailDomain === domain ||
                emailDomain.endsWith(`.${domain}`) ||
                domain.endsWith(`.${emailDomain}`);
            emailsMap.set(lower, {
                email: lower,
                sourceUrl: page.url,
                formatValid: true,
                domainMatchesWebsite,
                providerReported: true,
                independentlyVerified: false,
            });
        }
    }
    const phonesSet = new Set();
    const phoneMatches = combinedText.match(PHONE_REGEX) ?? [];
    for (const p of phoneMatches) {
        const digits = p.replace(/\D/g, '');
        if (digits.length >= 8 && digits.length <= 15) {
            phonesSet.add(p.trim());
        }
        if (phonesSet.size >= 5)
            break;
    }
    const wholesaleEvidence = [];
    const importerEvidence = [];
    const relevantProducts = [];
    const productKeywords = targetProduct
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2);
    for (const line of lines) {
        const lower = line.toLowerCase();
        if (wholesaleEvidence.length < 5 &&
            /\b(wholesale|wholesaler|b2b|distributor|distribution|trade account|bulk order)\b/i.test(lower)) {
            wholesaleEvidence.push(line.slice(0, 220));
        }
        // Explicit import evidence only (exclude generic "international shipping")
        if (importerEvidence.length < 5 &&
            /\b(importer|import from|direct import|customs|bill of lading|container load|fob|cif)\b/i.test(lower) &&
            !lower.includes('international shipping')) {
            importerEvidence.push(line.slice(0, 220));
        }
        if (relevantProducts.length < 6 &&
            productKeywords.length > 0 &&
            productKeywords.every((kw) => lower.includes(kw))) {
            relevantProducts.push(line.slice(0, 180));
        }
    }
    const productCategories = [];
    for (const cat of [
        'Wholesale',
        'Retail',
        'Distributor',
        'Manufacturer',
        'Wellness',
        'Home Decor',
        'Sound Healing',
        'Meditation',
    ]) {
        if (combinedText.toLowerCase().includes(cat.toLowerCase())) {
            productCategories.push(cat);
        }
    }
    // Conservative address extraction from plain text contact lines (ignoring markdown images/links)
    const addressLine = lines
        .filter((l) => !l.startsWith('![') && !l.includes('cdn/shop/'))
        .find((l) => /\b(street|st\.|ave|avenue|blvd|road|rd\.|suite|ste\.|ny\s+\d{5}|tx\s+\d{5}|ca\s+\d{5}|usa|united states)\b/i.test(l)) ?? '';
    return {
        companyName,
        companyDescription,
        productCategories,
        relevantProducts,
        wholesaleEvidence,
        importerEvidence,
        address: addressLine.slice(0, 200),
        country: /\b(united states|usa|u\.s\.a)\b/i.test(combinedText) ? 'United States' : '',
        city: '',
        publicEmails: Array.from(emailsMap.values()).slice(0, 6),
        publicPhones: Array.from(phonesSet),
    };
}
export async function investigateWebsiteWithFirecrawl(params) {
    const now = new Date().toISOString();
    const maxPages = Math.min(8, Math.max(1, params.maxPages ?? 4));
    const urlCheck = validatePublicWebsiteUrl(params.url);
    if (!urlCheck.valid || !urlCheck.normalizedUrl || !urlCheck.origin || !urlCheck.domain) {
        return {
            ok: false,
            fromCache: false,
            websiteDomain: '',
            normalizedUrl: params.url,
            companyName: '',
            companyDescription: '',
            productCategories: [],
            relevantProducts: [],
            wholesaleEvidence: [],
            importerEvidence: [],
            address: '',
            country: '',
            city: '',
            publicEmails: [],
            publicPhones: [],
            sourcePages: [],
            creditsUsed: 0,
            retrievedAt: now,
            error: {
                code: urlCheck.code ?? 'invalid_url',
                message: urlCheck.error ?? 'Invalid website URL.',
            },
        };
    }
    if (!isFirecrawlConfigured()) {
        return {
            ok: false,
            fromCache: false,
            websiteDomain: urlCheck.domain,
            normalizedUrl: urlCheck.normalizedUrl,
            companyName: '',
            companyDescription: '',
            productCategories: [],
            relevantProducts: [],
            wholesaleEvidence: [],
            importerEvidence: [],
            address: '',
            country: '',
            city: '',
            publicEmails: [],
            publicPhones: [],
            sourcePages: [],
            creditsUsed: 0,
            retrievedAt: now,
            error: {
                code: 'not_configured',
                message: 'FIRECRAWL_API_KEY is not configured on the server.',
            },
        };
    }
    const cacheKey = `${urlCheck.domain}::${maxPages}::${(params.targetProduct ?? '').toLowerCase()}`;
    if (!params.forceRefresh) {
        const cached = investigationCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return { ...cached.result, fromCache: true };
        }
    }
    const apiKey = config.firecrawlApiKey.trim();
    try {
        // 1. Map domain URLs (cost-controlled, same domain only)
        let mappedUrls = [];
        const mapRes = await fetch(`${FIRECRAWL_API_BASE}/map`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                url: urlCheck.origin,
                limit: 25,
                includeSubdomains: false,
            }),
            signal: AbortSignal.timeout(12000),
        });
        if (mapRes.status === 401 || mapRes.status === 403) {
            return {
                ok: false,
                fromCache: false,
                websiteDomain: urlCheck.domain,
                normalizedUrl: urlCheck.normalizedUrl,
                companyName: '',
                companyDescription: '',
                productCategories: [],
                relevantProducts: [],
                wholesaleEvidence: [],
                importerEvidence: [],
                address: '',
                country: '',
                city: '',
                publicEmails: [],
                publicPhones: [],
                sourcePages: [],
                creditsUsed: 0,
                retrievedAt: now,
                error: {
                    code: 'auth_error',
                    message: 'Firecrawl API key is invalid or unauthorized.',
                },
            };
        }
        if (mapRes.status === 402 || mapRes.status === 429) {
            return {
                ok: false,
                fromCache: false,
                websiteDomain: urlCheck.domain,
                normalizedUrl: urlCheck.normalizedUrl,
                companyName: '',
                companyDescription: '',
                productCategories: [],
                relevantProducts: [],
                wholesaleEvidence: [],
                importerEvidence: [],
                address: '',
                country: '',
                city: '',
                publicEmails: [],
                publicPhones: [],
                sourcePages: [],
                creditsUsed: 0,
                retrievedAt: now,
                error: {
                    code: mapRes.status === 402 ? 'quota_exceeded' : 'rate_limited',
                    message: mapRes.status === 402
                        ? 'Firecrawl credit quota exhausted.'
                        : 'Firecrawl rate limit reached. Try again shortly.',
                },
            };
        }
        if (mapRes.ok) {
            const mapJson = (await mapRes.json().catch(() => ({})));
            mappedUrls = Array.isArray(mapJson.links)
                ? mapJson.links
                    .map((l) => (typeof l === 'string' ? l : l?.url ?? ''))
                    .filter(Boolean)
                : [];
        }
        const urlsToScrape = selectTargetUrls(urlCheck.origin, urlCheck.normalizedUrl, mappedUrls, maxPages);
        const sourcePages = [];
        let creditsUsed = 0;
        for (const targetUrl of urlsToScrape) {
            const scrapeRes = await fetch(`${FIRECRAWL_API_BASE}/scrape`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    url: targetUrl,
                    formats: ['markdown'],
                    onlyMainContent: true,
                    timeout: 15000,
                }),
                signal: AbortSignal.timeout(20000),
            });
            if (scrapeRes.status === 402 || scrapeRes.status === 429) {
                if (sourcePages.length === 0) {
                    return {
                        ok: false,
                        fromCache: false,
                        websiteDomain: urlCheck.domain,
                        normalizedUrl: urlCheck.normalizedUrl,
                        companyName: '',
                        companyDescription: '',
                        productCategories: [],
                        relevantProducts: [],
                        wholesaleEvidence: [],
                        importerEvidence: [],
                        address: '',
                        country: '',
                        city: '',
                        publicEmails: [],
                        publicPhones: [],
                        sourcePages: [],
                        creditsUsed,
                        retrievedAt: now,
                        error: {
                            code: scrapeRes.status === 402 ? 'quota_exceeded' : 'rate_limited',
                            message: scrapeRes.status === 402
                                ? 'Firecrawl credit quota exhausted.'
                                : 'Firecrawl rate limit reached.',
                        },
                    };
                }
                break;
            }
            if (!scrapeRes.ok)
                continue;
            const scrapeJson = (await scrapeRes.json().catch(() => ({})));
            const md = scrapeJson.data?.markdown?.trim() ?? '';
            creditsUsed += Number(scrapeJson.data?.metadata?.creditsUsed ?? 1);
            if (!md)
                continue;
            const title = scrapeJson.data?.metadata?.title ?? targetUrl;
            const excerpt = scrapeJson.data?.metadata?.description ||
                md.replace(/[#*`>\[\]()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320);
            sourcePages.push({
                url: scrapeJson.data?.metadata?.sourceURL || targetUrl,
                title,
                excerpt,
                markdown: md.slice(0, 6000),
            });
        }
        if (sourcePages.length === 0) {
            return {
                ok: false,
                fromCache: false,
                websiteDomain: urlCheck.domain,
                normalizedUrl: urlCheck.normalizedUrl,
                companyName: '',
                companyDescription: '',
                productCategories: [],
                relevantProducts: [],
                wholesaleEvidence: [],
                importerEvidence: [],
                address: '',
                country: '',
                city: '',
                publicEmails: [],
                publicPhones: [],
                sourcePages: [],
                creditsUsed,
                retrievedAt: now,
                error: {
                    code: 'empty_extraction',
                    message: 'No readable content could be extracted from the target website.',
                },
            };
        }
        const signals = extractSignalsFromPages(sourcePages, urlCheck.domain, params.targetProduct ?? '');
        const finalResult = {
            ok: true,
            fromCache: false,
            websiteDomain: urlCheck.domain,
            normalizedUrl: urlCheck.normalizedUrl,
            ...signals,
            sourcePages,
            creditsUsed,
            retrievedAt: now,
        };
        investigationCache.set(cacheKey, {
            result: finalResult,
            expiresAt: Date.now() + CACHE_TTL_MS,
        });
        return finalResult;
    }
    catch (err) {
        return {
            ok: false,
            fromCache: false,
            websiteDomain: urlCheck.domain,
            normalizedUrl: urlCheck.normalizedUrl,
            companyName: '',
            companyDescription: '',
            productCategories: [],
            relevantProducts: [],
            wholesaleEvidence: [],
            importerEvidence: [],
            address: '',
            country: '',
            city: '',
            publicEmails: [],
            publicPhones: [],
            sourcePages: [],
            creditsUsed: 0,
            retrievedAt: now,
            error: {
                code: 'api_error',
                message: sanitizeFirecrawlError(err instanceof Error ? err.message : 'Firecrawl investigation failed'),
            },
        };
    }
}

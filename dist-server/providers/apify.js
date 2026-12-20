import { config, isApifyConfigured } from '../config.js';
import { normalizeDomain, validateEmailSyntax } from '../utils/normalize.js';
import { isValidPublicBusinessEmail } from './serpapi.js';
const apifySearchCache = new Map();
const APIFY_CACHE_TTL_MS = 10 * 60 * 1000;
export function clearApifyCache() {
    apifySearchCache.clear();
}
function sanitizeApifyError(msg) {
    const token = config.apifyApiToken.trim();
    return token ? msg.replaceAll(token, '[REDACTED]') : msg;
}
function normalizeCountryCode(raw) {
    if (!raw)
        return '';
    const up = raw.trim().toUpperCase();
    if (up === 'US' || up === 'USA')
        return 'United States';
    if (up === 'IN' || up === 'IND')
        return 'India';
    if (up === 'GB' || up === 'UK')
        return 'United Kingdom';
    if (up === 'CA')
        return 'Canada';
    if (up === 'AU')
        return 'Australia';
    if (up === 'DE')
        return 'Germany';
    return raw.trim();
}
export async function searchApify(input, limit) {
    if (!isApifyConfigured()) {
        return {
            provider: 'Apify',
            candidates: [],
            error: {
                provider: 'Apify',
                code: 'not_configured',
                message: 'APIFY_API_TOKEN or APIFY_ACTOR_ID is not configured in server environment variables.',
            },
        };
    }
    const cappedLimit = Math.max(1, Math.min(50, limit));
    const actorId = config.apifyActorId.trim();
    const actorPath = encodeURIComponent(actorId);
    const searchQuery = [input.product, input.keywords, input.category]
        .filter((v) => v && v.trim())
        .join(' ');
    const locationQuery = [input.city, input.state, input.country]
        .filter((v) => v && v.trim())
        .join(', ');
    const cacheKey = JSON.stringify({
        actorId,
        searchQuery: searchQuery.toLowerCase(),
        locationQuery: locationQuery.toLowerCase(),
        limit: cappedLimit,
        allowBroader: input.allowBroaderLocation !== false,
    });
    const cached = apifySearchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.result;
    }
    try {
        const maxChargeUsd = Math.max(0.5, Number(config.apifyMaxRunCostUsd || 0.5));
        const countryIsoMap = {
            'united states': 'us',
            usa: 'us',
            india: 'in',
            'united kingdom': 'gb',
            uk: 'gb',
            canada: 'ca',
            australia: 'au',
            germany: 'de',
        };
        const countryCode = countryIsoMap[input.country.trim().toLowerCase()];
        const actorInput = {
            searchStringsArray: [searchQuery],
            locationQuery,
            maxCrawledPlacesPerSearch: cappedLimit,
            language: 'en',
            skipClosedPlaces: true,
        };
        if (countryCode)
            actorInput.countryCode = countryCode;
        if (input.state?.trim())
            actorInput.state = input.state.trim();
        if (input.city?.trim())
            actorInput.city = input.city.trim();
        const startRes = await fetch(`https://api.apify.com/v2/acts/${actorPath}/runs?waitForFinish=45&maxTotalChargeUsd=${maxChargeUsd}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${config.apifyApiToken.trim()}`,
            },
            body: JSON.stringify(actorInput),
            signal: AbortSignal.timeout(55000),
        });
        const runData = (await startRes.json().catch(() => ({})));
        if (!startRes.ok || !runData.data) {
            const code = startRes.status === 429 || startRes.status === 402
                ? 'quota_exceeded'
                : startRes.status === 401 || startRes.status === 403
                    ? 'auth_error'
                    : 'api_error';
            const fallbackMsg = startRes.status === 401 || startRes.status === 403
                ? 'Apify authentication failed. Verify APIFY_API_TOKEN.'
                : startRes.status === 402
                    ? 'Apify monthly usage limit reached.'
                    : startRes.status === 429
                        ? 'Apify rate limit reached. Try again shortly.'
                        : `Apify HTTP ${startRes.status}`;
            return {
                provider: 'Apify',
                candidates: [],
                error: {
                    provider: 'Apify',
                    code,
                    message: sanitizeApifyError(runData.error?.message ?? fallbackMsg),
                },
            };
        }
        if (runData.data.status !== 'SUCCEEDED' || !runData.data.defaultDatasetId) {
            return {
                provider: 'Apify',
                candidates: [],
                error: {
                    provider: 'Apify',
                    code: 'api_error',
                    message: `Apify actor run did not succeed (status: ${runData.data.status}).`,
                },
            };
        }
        const itemsRes = await fetch(`https://api.apify.com/v2/datasets/${encodeURIComponent(runData.data.defaultDatasetId)}/items?limit=${cappedLimit}&clean=true`, {
            headers: { Authorization: `Bearer ${config.apifyApiToken.trim()}` },
            signal: AbortSignal.timeout(15000),
        });
        if (!itemsRes.ok) {
            return {
                provider: 'Apify',
                candidates: [],
                error: {
                    provider: 'Apify',
                    code: 'api_error',
                    message: `Failed to fetch Apify dataset (HTTP ${itemsRes.status})`,
                },
            };
        }
        const rawItems = await itemsRes.json().catch(() => null);
        if (!Array.isArray(rawItems)) {
            return {
                provider: 'Apify',
                candidates: [],
                error: {
                    provider: 'Apify',
                    code: 'api_error',
                    message: 'Apify returned invalid dataset output format.',
                },
            };
        }
        const now = new Date().toISOString();
        const candidates = [];
        for (const item of rawItems) {
            if (item.permanentlyClosed)
                continue;
            const companyName = (item.title ?? item.companyName ?? item.name ?? '').trim();
            if (!companyName || companyName.length < 2)
                continue;
            const rawWebsite = (item.website ?? '').trim();
            const websiteDomain = normalizeDomain(rawWebsite);
            const rawEmail = (item.email ??
                (Array.isArray(item.emails) ? item.emails[0] : '') ??
                '')
                .trim()
                .toLowerCase();
            const validEmail = rawEmail &&
                validateEmailSyntax(rawEmail) !== 'Invalid email' &&
                isValidPublicBusinessEmail(rawEmail)
                ? rawEmail
                : '';
            const emailDomain = validEmail ? validEmail.split('@')[1] ?? '' : '';
            const emailDomainMismatch = Boolean(validEmail &&
                websiteDomain &&
                emailDomain !== websiteDomain &&
                !emailDomain.endsWith(`.${websiteDomain}`));
            const actualCountry = normalizeCountryCode(item.country ?? item.countryCode ?? '');
            const actualState = (item.state ?? '').trim();
            const actualCity = (item.city ?? '').trim();
            const fullAddress = (item.address ?? item.street ?? '').trim();
            let locationVerificationStatus = 'Unverified';
            let coverageLevel;
            const targetCountry = input.country.trim().toLowerCase();
            const targetState = (input.state ?? '').trim().toLowerCase();
            const targetCity = (input.city ?? '').trim().toLowerCase();
            const countryMatch = !actualCountry || actualCountry.toLowerCase() === targetCountry;
            const stateMatch = !targetState ||
                actualState.toLowerCase() === targetState ||
                fullAddress.toLowerCase().includes(targetState);
            const cityMatch = !targetCity ||
                actualCity.toLowerCase() === targetCity ||
                fullAddress.toLowerCase().includes(targetCity);
            if (actualCountry || actualCity || fullAddress) {
                if (!countryMatch) {
                    locationVerificationStatus = 'Mismatch';
                }
                else if (targetCity && cityMatch) {
                    locationVerificationStatus = 'Verified';
                    coverageLevel = 'city';
                }
                else if (targetCity && !cityMatch) {
                    locationVerificationStatus = 'Mismatch';
                    coverageLevel = stateMatch ? 'state' : 'country';
                }
                else if (targetState && stateMatch) {
                    locationVerificationStatus = 'Verified';
                    coverageLevel = 'state';
                }
                else if (actualCountry) {
                    locationVerificationStatus = 'Verified';
                    coverageLevel = 'country';
                }
            }
            // If user requested an exact city and did NOT allow broader expansion, exclude out-of-city items
            if (targetCity &&
                input.allowBroaderLocation === false &&
                !cityMatch) {
                continue;
            }
            const categoryLabel = input.category?.trim() ||
                item.categoryName?.trim() ||
                (Array.isArray(item.categories) ? item.categories[0] : '') ||
                'Other';
            const phone = (item.phone ?? item.phoneUnformatted ?? '').trim();
            const sourceUrl = (item.url ?? rawWebsite ?? '').trim();
            candidates.push({
                placeId: item.placeId,
                externalId: item.placeId,
                companyName,
                businessCategory: categoryLabel,
                productRelevance: input.product,
                country: actualCountry || input.country,
                state: actualState,
                city: actualCity,
                fullAddress,
                postalCode: (item.postalCode ?? '').trim(),
                latitude: item.location?.lat,
                longitude: item.location?.lng,
                website: rawWebsite,
                email: validEmail,
                emailProviderReported: Boolean(validEmail),
                emailProviderVerified: false,
                phone,
                phoneProviderVerified: false,
                providerSource: `Apify (${actorId})`,
                sourceUrl,
                prospectLabel: 'Potential Prospect – Directory Discovered',
                contactVerificationStatus: validEmail ? 'Unverified' : 'Missing',
                locationVerificationStatus,
                websiteVerificationStatus: rawWebsite ? 'Verified Domain' : 'Review Required',
                emailDomainMismatch,
                coverageLevel,
                searchedLocation: locationQuery,
                matchReason: `Apify actor (${actorId}) matched "${searchQuery}"${fullAddress ? ` at ${fullAddress}` : ''}.`,
                rawPayload: item,
                fieldsProvided: [
                    'companyName',
                    ...(rawWebsite ? ['website'] : []),
                    ...(validEmail ? ['email'] : []),
                    ...(phone ? ['phone'] : []),
                    ...(fullAddress ? ['fullAddress'] : []),
                ],
                retrievedAt: now,
            });
            if (candidates.length >= cappedLimit)
                break;
        }
        const out = { provider: 'Apify', candidates };
        apifySearchCache.set(cacheKey, {
            result: out,
            expiresAt: Date.now() + APIFY_CACHE_TTL_MS,
        });
        return out;
    }
    catch (err) {
        const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.message.toLowerCase().includes('timeout'));
        return {
            provider: 'Apify',
            candidates: [],
            error: {
                provider: 'Apify',
                code: 'api_error',
                message: sanitizeApifyError(isTimeout
                    ? 'Apify actor execution timed out. Try a smaller result limit.'
                    : err instanceof Error
                        ? err.message
                        : 'Apify request failed'),
            },
        };
    }
}
export async function testApifyConnection() {
    const now = new Date().toISOString();
    if (!config.apifyApiToken.trim()) {
        return {
            provider: 'Apify',
            configured: false,
            status: 'Not configured',
            message: 'Set APIFY_API_TOKEN in .env to enable Apify public business discovery.',
            lastCheckedAt: now,
        };
    }
    try {
        const headers = { Authorization: `Bearer ${config.apifyApiToken.trim()}` };
        const res = await fetch('https://api.apify.com/v2/users/me', {
            headers,
            signal: AbortSignal.timeout(10000),
        });
        if (res.status === 401 || res.status === 403) {
            return {
                provider: 'Apify',
                configured: true,
                status: 'Authentication error',
                message: 'Apify authentication failed. Verify APIFY_API_TOKEN.',
                lastCheckedAt: now,
            };
        }
        if (res.status === 429) {
            return {
                provider: 'Apify',
                configured: true,
                status: 'Rate limited',
                message: 'Apify API rate limit reached. Try again shortly.',
                lastCheckedAt: now,
            };
        }
        if (res.status === 402) {
            return {
                provider: 'Apify',
                configured: true,
                status: 'Usage limit reached',
                message: 'Apify account usage limit reached.',
                lastCheckedAt: now,
            };
        }
        if (res.status >= 500) {
            return {
                provider: 'Apify',
                configured: true,
                status: 'Temporary service error',
                message: `Apify temporary service error (HTTP ${res.status}).`,
                lastCheckedAt: now,
            };
        }
        if (!res.ok) {
            return {
                provider: 'Apify',
                configured: true,
                status: 'Error',
                message: `Apify check failed (HTTP ${res.status})`,
                lastCheckedAt: now,
            };
        }
        const meData = (await res.json().catch(() => ({})));
        let quotaNote;
        let usageReached = false;
        try {
            const limRes = await fetch('https://api.apify.com/v2/users/me/limits', {
                headers,
                signal: AbortSignal.timeout(8000),
            });
            if (limRes.ok) {
                const limData = (await limRes.json().catch(() => ({})));
                const used = Number(limData.data?.current?.monthlyUsageUsd ?? 0);
                const max = Number(limData.data?.limits?.maxMonthlyUsageUsd ?? 0);
                if (max > 0) {
                    const remaining = Math.max(0, max - used);
                    quotaNote = `$${remaining.toFixed(2)} / $${max.toFixed(2)} monthly allowance remaining`;
                    if (used >= max)
                        usageReached = true;
                }
            }
        }
        catch {
            // non-fatal limits fetch
        }
        if (usageReached) {
            return {
                provider: 'Apify',
                configured: true,
                status: 'Usage limit reached',
                message: `Apify monthly usage limit reached (${quotaNote}).`,
                quotaNote,
                lastCheckedAt: now,
            };
        }
        return {
            provider: 'Apify',
            configured: true,
            status: 'Connected',
            message: `Apify authenticated (${meData.data?.plan?.id ?? 'Plan'} • Actor: ${config.apifyActorId}).`,
            quotaNote,
            lastCheckedAt: now,
            lastSuccessfulRequest: now,
        };
    }
    catch (err) {
        return {
            provider: 'Apify',
            configured: true,
            status: 'Temporary service error',
            message: sanitizeApifyError(err instanceof Error ? err.message : 'Apify connection failed'),
            lastCheckedAt: now,
        };
    }
}

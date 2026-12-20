import { config } from '../config.js';
// Cache resolved bounding boxes (30 min) and Overpass query results (10 min)
const geocodeCache = new Map();
const overpassQueryCache = new Map();
export const DRESEL_REGIONAL_ENDPOINTS = {
    europe: 'https://ovp.dresel.systems/api/interpreter',
    northAmerica: 'https://ovp.dresel.systems/api-na/interpreter',
    centralAmerica: 'https://ovp.dresel.systems/api-ca/interpreter',
    southAmerica: 'https://ovp.dresel.systems/api-sa/interpreter',
    asia: 'https://ovp.dresel.systems/api-as/interpreter',
    africa: 'https://ovp.dresel.systems/api-af/interpreter',
    oceania: 'https://ovp.dresel.systems/api-oc/interpreter',
};
export function selectRegionalOverpassUrl(country) {
    if (config.overpassApiUrl.trim()) {
        return config.overpassApiUrl.trim();
    }
    const c = country.trim().toLowerCase();
    if (/\b(united states|usa|u\.s\.|canada|mexico)\b/.test(c)) {
        return DRESEL_REGIONAL_ENDPOINTS.northAmerica;
    }
    if (/\b(costa rica|panama|guatemala|honduras|el salvador|nicaragua|belize|cuba|jamaica|dominican republic|puerto rico)\b/.test(c)) {
        return DRESEL_REGIONAL_ENDPOINTS.centralAmerica;
    }
    if (/\b(brazil|argentina|chile|colombia|peru|ecuador|uruguay|paraguay|bolivia|venezuela)\b/.test(c)) {
        return DRESEL_REGIONAL_ENDPOINTS.southAmerica;
    }
    if (/\b(india|japan|china|singapore|thailand|vietnam|indonesia|malaysia|south korea|korea|taiwan|philippines|nepal|sri lanka|bangladesh|pakistan|uae|united arab emirates|saudi arabia|qatar|israel|turkey)\b/.test(c)) {
        return DRESEL_REGIONAL_ENDPOINTS.asia;
    }
    if (/\b(south africa|kenya|nigeria|egypt|morocco|ghana|ethiopia|tanzania|algeria|tunisia)\b/.test(c)) {
        return DRESEL_REGIONAL_ENDPOINTS.africa;
    }
    if (/\b(australia|new zealand|fiji|papua new guinea)\b/.test(c)) {
        return DRESEL_REGIONAL_ENDPOINTS.oceania;
    }
    return DRESEL_REGIONAL_ENDPOINTS.europe;
}
export function clearOsmGeocodeCache() {
    geocodeCache.clear();
    overpassQueryCache.clear();
}
function escapeOverpassRegex(val) {
    return val.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&').trim();
}
function mapOsmTagsToCategory(tags, requestedCategory) {
    if (requestedCategory && requestedCategory.trim()) {
        return requestedCategory.trim();
    }
    const shop = (tags.shop ?? '').toLowerCase();
    const office = (tags.office ?? '').toLowerCase();
    const craft = (tags.craft ?? '').toLowerCase();
    const industrial = (tags.industrial ?? '').toLowerCase();
    const name = (tags.name ?? '').toLowerCase();
    // Mapped category reflects OSM tags/name only; never implies confirmed import/buyer status
    if (shop === 'wholesale' || name.includes('wholesale'))
        return 'Wholesaler';
    if (industrial || tags.man_works || craft)
        return 'Manufacturer';
    if (office === 'company' || office === 'trading')
        return 'Distributor';
    if (shop === 'interior_decoration' || shop === 'furniture') {
        return 'Home decor showroom';
    }
    if (shop === 'health_food' || tags.amenity === 'spa' || name.includes('wellness')) {
        return 'Wellness store';
    }
    if (shop)
        return 'Retailer';
    return 'Other';
}
function getCategoryOsmTagFilters(category) {
    const c = (category ?? '').toLowerCase();
    if (c === 'wholesaler')
        return ['shop"="wholesale', 'office"="company'];
    if (c === 'manufacturer')
        return ['craft', 'industrial'];
    if (c === 'home decor showroom')
        return ['shop"~"interior_decoration|furniture|gift|art'];
    if (c === 'wellness store' || c === 'meditation studio') {
        return ['shop"~"health_food|herbalist|gift|books', 'amenity"="spa'];
    }
    return ['shop', 'craft', 'office'];
}
async function resolveBoundingBox(input) {
    if (input.userLat !== undefined &&
        input.userLng !== undefined &&
        input.radiusKm) {
        const latDelta = input.radiusKm / 111;
        const lonDelta = input.radiusKm /
            (111 * Math.max(0.2, Math.cos((input.userLat * Math.PI) / 180)));
        return {
            bbox: [
                input.userLat - latDelta,
                input.userLng - lonDelta,
                input.userLat + latDelta,
                input.userLng + lonDelta,
            ],
        };
    }
    const locationQuery = [input.city, input.state, input.country]
        .filter((v) => v && v.trim())
        .join(', ');
    if (!locationQuery) {
        return { error: 'Country, state, or city is required for bounded OSM search.' };
    }
    const cacheKey = locationQuery.toLowerCase();
    const cached = geocodeCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
        return { bbox: cached.bbox };
    }
    const url = `${config.nominatimBaseUrl.replace(/\/$/, '')}/search?format=jsonv2&limit=1&q=${encodeURIComponent(locationQuery)}`;
    try {
        const res = await fetch(url, {
            headers: {
                'User-Agent': 'ExportPilot-BuyerIntelligence/1.0 (OpenStreetMap ODbL compliant)',
                Accept: 'application/json',
            },
            signal: AbortSignal.timeout(10000),
        });
        if (res.status === 429) {
            return { error: 'Nominatim geocoding rate limit reached (HTTP 429). Please retry shortly.' };
        }
        if (!res.ok) {
            return { error: `Location resolution failed (Nominatim HTTP ${res.status}).` };
        }
        const items = (await res.json());
        const bb = items[0]?.boundingbox;
        if (!bb || bb.length < 4) {
            return {
                error: `Could not resolve geographic bounds for "${locationQuery}".`,
            };
        }
        let south = Number(bb[0]);
        let north = Number(bb[1]);
        let west = Number(bb[2]);
        let east = Number(bb[3]);
        // Keep bounding box tightly bounded for fast Overpass execution
        const maxSpan = input.city?.trim() ? 0.6 : 1.5;
        if (north - south > maxSpan || east - west > maxSpan) {
            const centerLat = (south + north) / 2;
            const centerLon = (west + east) / 2;
            const half = maxSpan / 2;
            south = centerLat - half;
            north = centerLat + half;
            west = centerLon - half;
            east = centerLon + half;
        }
        const bbox = [south, west, north, east];
        geocodeCache.set(cacheKey, {
            bbox,
            expiresAt: Date.now() + 30 * 60 * 1000,
        });
        return { bbox };
    }
    catch (err) {
        const isTimeout = err instanceof Error &&
            (err.name === 'TimeoutError' || err.name === 'AbortError');
        return {
            error: isTimeout
                ? 'Location geocoding timed out.'
                : err instanceof Error
                    ? err.message
                    : 'Location resolution failed',
        };
    }
}
function classifyHttpError(endpointUrl, status) {
    if (status === 429) {
        return {
            provider: 'OpenStreetMap',
            code: 'quota_exceeded',
            message: `OpenStreetMap Overpass (${endpointUrl}) rate limit reached (HTTP 429). Please retry later.`,
        };
    }
    if (status === 502 || status === 503 || status === 504) {
        return {
            provider: 'OpenStreetMap',
            code: 'api_error',
            message: `OpenStreetMap Overpass (${endpointUrl}) returned HTTP ${status} (upstream busy/unavailable).`,
        };
    }
    return {
        provider: 'OpenStreetMap',
        code: 'api_error',
        message: `OpenStreetMap Overpass (${endpointUrl}) returned HTTP ${status}.`,
    };
}
function sleepWithJitter(baseMs) {
    const jitter = Math.floor(Math.random() * 250);
    return new Promise((resolve) => setTimeout(resolve, baseMs + jitter));
}
async function querySingleOverpassEndpoint(endpointUrl, query, maxRetries = 1) {
    let lastErr;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (attempt > 0) {
            await sleepWithJitter(600 * Math.pow(2, attempt - 1));
        }
        try {
            const response = await fetch(endpointUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'User-Agent': 'ExportPilot-BuyerIntelligence/1.0 (https://github.com/AARTI756/ExportPilot)',
                    Accept: 'application/json',
                },
                body: `data=${encodeURIComponent(query)}`,
                signal: AbortSignal.timeout(15000),
            });
            if (!response.ok) {
                const httpErr = classifyHttpError(endpointUrl, response.status);
                lastErr = httpErr;
                // Never retry 429 rate limits; only retry transient 502/503/504 once
                if (response.status === 429 || (response.status !== 502 && response.status !== 503 && response.status !== 504)) {
                    return { error: httpErr };
                }
                continue;
            }
            const text = await response.text();
            let data;
            try {
                data = JSON.parse(text);
            }
            catch {
                const snippet = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
                return {
                    error: {
                        provider: 'OpenStreetMap',
                        code: 'api_error',
                        message: `OpenStreetMap Overpass (${endpointUrl}) returned invalid JSON: ${snippet || 'Invalid response'}`,
                    },
                };
            }
            if (data.remark && /(timeout|error|runtime|memory)/i.test(data.remark)) {
                lastErr = {
                    provider: 'OpenStreetMap',
                    code: 'api_error',
                    message: `OpenStreetMap Overpass (${endpointUrl}) runtime error: ${data.remark}`,
                };
                continue;
            }
            return { data };
        }
        catch (err) {
            const isTimeout = err instanceof Error &&
                (err.name === 'TimeoutError' || err.name === 'AbortError');
            lastErr = {
                provider: 'OpenStreetMap',
                code: 'api_error',
                message: isTimeout
                    ? `OpenStreetMap Overpass (${endpointUrl}) request timed out.`
                    : `OpenStreetMap Overpass (${endpointUrl}) network error: ${err instanceof Error ? err.message : 'Unknown error'}`,
            };
            if (!isTimeout)
                break;
        }
    }
    return { error: lastErr };
}
export async function searchOsmOverpass(input, limit) {
    const { bbox, error: geoError } = await resolveBoundingBox(input);
    if (geoError || !bbox) {
        return {
            provider: 'OpenStreetMap',
            candidates: [],
            error: {
                provider: 'OpenStreetMap',
                code: geoError?.includes('429') ? 'quota_exceeded' : 'api_error',
                message: geoError ?? 'Failed to resolve search bounding box.',
            },
        };
    }
    const [south, west, north, east] = bbox;
    const bboxStr = `${south.toFixed(5)},${west.toFixed(5)},${north.toFixed(5)},${east.toFixed(5)}`;
    const rawTerms = [input.product, input.keywords]
        .filter((v) => v && v.trim())
        .join(' ')
        .trim();
    const tokens = rawTerms
        .split(/[\s,]+/)
        .map((t) => escapeOverpassRegex(t))
        .filter((t) => t.length >= 2)
        .slice(0, 3);
    const keywordPattern = tokens.length > 0 ? tokens.join('|') : '';
    const safeLimit = Math.min(Math.max(1, limit), 500);
    const cacheKey = `${bboxStr}::${keywordPattern}::${input.category ?? ''}::${safeLimit}`;
    const cachedQuery = overpassQueryCache.get(cacheKey);
    if (cachedQuery && cachedQuery.expiresAt > Date.now()) {
        return {
            provider: 'OpenStreetMap',
            candidates: cachedQuery.candidates,
            endpointUsed: cachedQuery.endpointUsed,
        };
    }
    // Focused Overpass query using standard nwr (node/way/relation)
    const tagFilters = getCategoryOsmTagFilters(input.category);
    const clauses = keywordPattern
        ? [
            ...tagFilters.map((tf) => `  nwr["name"~"${keywordPattern}",i]["${tf}"](${bboxStr});`),
            `  nwr["name"]["shop"~"${keywordPattern}",i](${bboxStr});`,
            `  nwr["name"]["craft"~"${keywordPattern}",i](${bboxStr});`,
        ]
        : tagFilters.map((tf) => `  nwr["name"]["${tf}"](${bboxStr});`);
    const query = `[out:json][timeout:15];
(
${clauses.join('\n')}
);
out center ${safeLimit};`;
    const primaryUrl = selectRegionalOverpassUrl(input.country);
    const secondaryUrl = config.overpassFallbackUrl.trim();
    // 1. Primary endpoint
    const primaryAttempt = await querySingleOverpassEndpoint(primaryUrl, query);
    let activeData = primaryAttempt.data;
    let endpointUsed = primaryUrl;
    const attemptErrors = [];
    if (primaryAttempt.error) {
        attemptErrors.push(primaryAttempt.error);
        // 2. Controlled sequential fallback only if secondary is distinct and primary did not 429
        // (Respect rate limits; if secondary is configured and different, try once sequentially)
        if (secondaryUrl &&
            secondaryUrl !== primaryUrl &&
            primaryAttempt.error.code !== 'quota_exceeded') {
            const secondaryAttempt = await querySingleOverpassEndpoint(secondaryUrl, query);
            if (secondaryAttempt.data) {
                activeData = secondaryAttempt.data;
                endpointUsed = secondaryUrl;
            }
            else if (secondaryAttempt.error) {
                attemptErrors.push(secondaryAttempt.error);
            }
        }
    }
    if (!activeData) {
        const combinedMessage = attemptErrors.length > 1
            ? `All OpenStreetMap Overpass endpoints failed. ${attemptErrors
                .map((e) => e.message)
                .join(' | ')} Please retry later.`
            : attemptErrors[0]?.message ?? 'OpenStreetMap Overpass search failed. Please retry later.';
        return {
            provider: 'OpenStreetMap',
            candidates: [],
            error: {
                provider: 'OpenStreetMap',
                code: attemptErrors.some((e) => e.code === 'quota_exceeded')
                    ? 'quota_exceeded'
                    : 'api_error',
                message: combinedMessage,
            },
        };
    }
    const now = new Date().toISOString();
    const candidates = [];
    for (const el of activeData.elements ?? []) {
        if (candidates.length >= safeLimit)
            break;
        const tags = el.tags ?? {};
        const name = (tags.name ?? '').trim();
        if (!name)
            continue;
        const lat = el.lat ?? el.center?.lat;
        const lon = el.lon ?? el.center?.lon;
        const street = [tags['addr:housenumber'], tags['addr:street']]
            .filter(Boolean)
            .join(' ');
        const city = tags['addr:city'] ?? tags['addr:town'] ?? '';
        const state = tags['addr:state'] ?? '';
        const country = tags['addr:country'] ?? input.country;
        const postalCode = tags['addr:postcode'] ?? '';
        const fullAddress = tags['addr:full'] ||
            [street, city, state, postalCode, country].filter(Boolean).join(', ');
        const website = tags.website ?? tags['contact:website'] ?? tags.url ?? '';
        const email = tags.email ?? tags['contact:email'] ?? '';
        const phone = tags.phone ?? tags['contact:phone'] ?? '';
        const osmId = `${el.type}:${el.id}`;
        const fieldsProvided = ['companyName', 'osmId'];
        if (fullAddress)
            fieldsProvided.push('fullAddress');
        if (website)
            fieldsProvided.push('website');
        if (email)
            fieldsProvided.push('email');
        if (phone)
            fieldsProvided.push('phone');
        candidates.push({
            osmId,
            externalId: osmId,
            companyName: name,
            businessCategory: mapOsmTagsToCategory(tags, input.category),
            productRelevance: input.product,
            country,
            state,
            city,
            fullAddress,
            postalCode,
            latitude: lat,
            longitude: lon,
            website: website.trim(),
            email: email.trim(),
            emailProviderReported: Boolean(email.trim()),
            emailProviderVerified: false,
            phone: phone.trim(),
            phoneProviderVerified: false,
            providerSource: 'OpenStreetMap',
            sourceUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
            rawPayload: { type: el.type, id: el.id, tags, endpointUsed },
            fieldsProvided,
            retrievedAt: now,
        });
    }
    overpassQueryCache.set(cacheKey, {
        candidates,
        endpointUsed,
        expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return { provider: 'OpenStreetMap', candidates, endpointUsed };
}
export async function searchOsmWithAutoExpansion(input, limit, minUsefulThreshold = 5) {
    const safeLimit = Math.min(Math.max(1, limit), 500);
    const targetThreshold = Math.min(minUsefulThreshold, safeLimit);
    const seenKeys = new Set();
    const merged = [];
    const locationsSearched = [];
    const coverageCounts = { city: 0, state: 0, country: 0 };
    const searchedLocationStrings = new Set();
    let lastError;
    let lastEndpointUsed;
    let providerFailed = false;
    const collectFromStep = (level, label, res) => {
        let added = 0;
        for (const c of res.candidates) {
            if (merged.length >= safeLimit)
                break;
            const key = c.osmId ||
                c.website.toLowerCase() ||
                `${c.companyName.toLowerCase()}::${c.city.toLowerCase()}`;
            if (seenKeys.has(key))
                continue;
            seenKeys.add(key);
            c.coverageLevel = level;
            merged.push(c);
            coverageCounts[level] += 1;
            added += 1;
        }
        if (res.endpointUsed)
            lastEndpointUsed = res.endpointUsed;
        if (res.error) {
            lastError = res.error;
            providerFailed = true;
        }
        locationsSearched.push({
            level,
            query: label,
            count: added,
            endpointUsed: res.endpointUsed,
            error: res.error?.message,
        });
    };
    // Step 1: Requested City (if provided)
    if (input.city?.trim()) {
        const cityLabel = [input.city.trim(), input.state?.trim(), input.country.trim()]
            .filter(Boolean)
            .join(', ');
        searchedLocationStrings.add(cityLabel.toLowerCase());
        const res = await searchOsmOverpass(input, safeLimit);
        collectFromStep('city', cityLabel, res);
        // If Overpass itself failed/timed out/rate-limited, stop expanding so we don't stall or hammer endpoints
        if (providerFailed) {
            return {
                provider: 'OpenStreetMap',
                candidates: merged,
                error: res.error,
                endpointUsed: lastEndpointUsed,
                locationsSearched,
                coverageCounts,
            };
        }
    }
    const allowBroader = input.allowBroaderLocation !== false;
    // Step 2: Expand to requested State / Region if below threshold (never substitute unrelated cities)
    if (allowBroader && !providerFailed && merged.length < targetThreshold && input.state?.trim()) {
        const stateLabel = [input.state.trim(), input.country.trim()]
            .filter(Boolean)
            .join(', ');
        if (!searchedLocationStrings.has(stateLabel.toLowerCase())) {
            searchedLocationStrings.add(stateLabel.toLowerCase());
            const stateRes = await searchOsmOverpass({ ...input, city: '' }, safeLimit - merged.length);
            collectFromStep('state', stateLabel, stateRes);
        }
    }
    // Step 3: Expand to requested Country (bounded query on the requested country only; never substitute unrelated cities)
    if (allowBroader && !providerFailed && merged.length < targetThreshold && input.country?.trim()) {
        const countryLabel = input.country.trim();
        if (!searchedLocationStrings.has(countryLabel.toLowerCase())) {
            searchedLocationStrings.add(countryLabel.toLowerCase());
            const countryRes = await searchOsmOverpass({ ...input, city: '', state: '' }, safeLimit - merged.length);
            collectFromStep('country', countryLabel, countryRes);
        }
    }
    return {
        provider: 'OpenStreetMap',
        candidates: merged.slice(0, safeLimit),
        error: merged.length === 0 ? lastError : undefined,
        endpointUsed: lastEndpointUsed,
        locationsSearched,
        coverageCounts,
    };
}
export async function testOsmConnection() {
    const now = new Date().toISOString();
    const primaryUrl = selectRegionalOverpassUrl('Europe');
    const primaryAttempt = await querySingleOverpassEndpoint(primaryUrl, '[out:json][timeout:8];node(1);out ids;', 0);
    if (primaryAttempt.data) {
        return {
            provider: 'OpenStreetMap',
            configured: true,
            status: 'Connected',
            message: `Overpass endpoint reachable (${primaryUrl}). Note: live discovery queries depend on regional Overpass server load (ODbL attribution required).`,
            lastCheckedAt: now,
            lastSuccessfulRequest: now,
        };
    }
    const fallbackUrl = config.overpassFallbackUrl.trim();
    if (fallbackUrl &&
        fallbackUrl !== primaryUrl &&
        primaryAttempt.error?.code !== 'quota_exceeded') {
        const fallbackAttempt = await querySingleOverpassEndpoint(fallbackUrl, '[out:json][timeout:8];node(1);out ids;', 0);
        if (fallbackAttempt.data) {
            return {
                provider: 'OpenStreetMap',
                configured: true,
                status: 'Connected',
                message: `Primary Overpass unavailable; fallback ${fallbackUrl} is reachable (live discovery depends on server load).`,
                lastCheckedAt: now,
                lastSuccessfulRequest: now,
            };
        }
    }
    return {
        provider: 'OpenStreetMap',
        configured: true,
        status: 'Temporarily unavailable',
        message: primaryAttempt.error?.message ?? 'Overpass connection failed',
        lastCheckedAt: now,
    };
}

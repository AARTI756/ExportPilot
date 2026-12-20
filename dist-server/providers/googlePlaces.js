import { config, isGoogleConfigured } from '../config.js';
const SEARCH_FIELD_MASK = [
    'places.id',
    'places.displayName',
    'places.formattedAddress',
    'places.addressComponents',
    'places.websiteUri',
    'places.nationalPhoneNumber',
    'places.internationalPhoneNumber',
    'places.types',
    'places.googleMapsUri',
    'places.businessStatus',
    'nextPageToken',
].join(',');
function extractAddressPart(components, targetTypes) {
    if (!components)
        return '';
    const found = components.find((c) => c.types?.some((t) => targetTypes.includes(t)));
    return found?.longText ?? found?.shortText ?? '';
}
function mapGoogleTypesToCategory(types, requestedCategory) {
    if (requestedCategory && requestedCategory.trim()) {
        return requestedCategory.trim();
    }
    const t = (types ?? []).join(' ').toLowerCase();
    if (t.includes('wholesaler') || t.includes('warehouse'))
        return 'Wholesaler';
    if (t.includes('home_goods_store') || t.includes('furniture_store')) {
        return 'Home decor showroom';
    }
    if (t.includes('spa') || t.includes('health'))
        return 'Wellness store';
    if (t.includes('store') || t.includes('shop'))
        return 'Retailer';
    return 'Other';
}
export async function searchGooglePlaces(input, limit) {
    if (!isGoogleConfigured()) {
        return {
            provider: 'Google Places',
            candidates: [],
            error: {
                provider: 'Google Places',
                code: 'not_configured',
                message: 'GOOGLE_PLACES_API_KEY is not configured in server environment variables.',
            },
        };
    }
    const locationParts = [
        input.city,
        input.state,
        input.postalCode,
        input.country,
    ]
        .filter((v) => v && v.trim())
        .join(', ');
    const queryTerms = [
        input.product,
        input.keywords,
        input.category,
        'in',
        locationParts,
    ]
        .filter((v) => v && v.trim())
        .join(' ');
    const candidates = [];
    let pageToken;
    let pagesFetched = 0;
    try {
        while (candidates.length < limit && pagesFetched < 5) {
            const body = {
                textQuery: queryTerms,
                pageSize: Math.min(20, limit - candidates.length),
            };
            if (input.userLat !== undefined && input.userLng !== undefined && input.radiusKm) {
                body.locationBias = {
                    circle: {
                        center: { latitude: input.userLat, longitude: input.userLng },
                        radius: Math.min(input.radiusKm * 1000, 50000),
                    },
                };
            }
            if (pageToken) {
                body.pageToken = pageToken;
            }
            const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Goog-Api-Key': config.googlePlacesApiKey,
                    'X-Goog-FieldMask': SEARCH_FIELD_MASK,
                },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(15000),
            });
            const data = (await response.json());
            if (!response.ok || data.error) {
                const status = response.status;
                const msg = data.error?.message ?? `Google Places HTTP ${status}`;
                const code = status === 429
                    ? 'quota_exceeded'
                    : status === 401 || status === 403
                        ? 'auth_error'
                        : 'api_error';
                return {
                    provider: 'Google Places',
                    candidates,
                    error: { provider: 'Google Places', code, message: msg },
                };
            }
            const now = new Date().toISOString();
            for (const place of data.places ?? []) {
                if (candidates.length >= limit)
                    break;
                const city = extractAddressPart(place.addressComponents, [
                    'locality',
                    'postal_town',
                    'sublocality',
                ]) ||
                    input.city ||
                    '';
                const state = extractAddressPart(place.addressComponents, [
                    'administrative_area_level_1',
                ]) ||
                    input.state ||
                    '';
                const country = extractAddressPart(place.addressComponents, ['country']) ||
                    input.country;
                const postalCode = extractAddressPart(place.addressComponents, [
                    'postal_code',
                ]);
                const phone = place.internationalPhoneNumber ?? place.nationalPhoneNumber ?? '';
                const website = place.websiteUri ?? '';
                const fieldsProvided = ['companyName', 'fullAddress', 'placeId'];
                if (website)
                    fieldsProvided.push('website');
                if (phone)
                    fieldsProvided.push('phone');
                // Note: Google Places API does NOT provide business email addresses.
                candidates.push({
                    placeId: place.id,
                    externalId: place.id,
                    companyName: place.displayName?.text ?? 'Unnamed Business',
                    businessCategory: mapGoogleTypesToCategory(place.types, input.category),
                    productRelevance: input.product,
                    country,
                    state,
                    city,
                    fullAddress: place.formattedAddress ?? '',
                    postalCode,
                    website,
                    email: '',
                    emailProviderReported: false,
                    emailProviderVerified: false,
                    phone,
                    phoneProviderVerified: false,
                    providerSource: 'Google Places',
                    sourceUrl: place.googleMapsUri ?? '',
                    rawPayload: place,
                    fieldsProvided,
                    retrievedAt: now,
                });
            }
            pagesFetched += 1;
            if (!data.nextPageToken)
                break;
            pageToken = data.nextPageToken;
        }
        return { provider: 'Google Places', candidates };
    }
    catch (err) {
        const isTimeout = err instanceof Error &&
            (err.name === 'TimeoutError' || err.name === 'AbortError');
        return {
            provider: 'Google Places',
            candidates,
            error: {
                provider: 'Google Places',
                code: 'api_error',
                message: isTimeout
                    ? 'Google Places API request timed out.'
                    : err instanceof Error
                        ? err.message
                        : 'Network error calling Google Places API',
            },
        };
    }
}
export async function testGooglePlacesConnection() {
    const now = new Date().toISOString();
    if (!isGoogleConfigured()) {
        return {
            provider: 'Google Places',
            configured: false,
            status: 'Not configured',
            message: 'Set GOOGLE_PLACES_API_KEY in .env to enable Google Places API (New).',
            lastCheckedAt: now,
        };
    }
    try {
        const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Goog-Api-Key': config.googlePlacesApiKey,
                'X-Goog-FieldMask': 'places.id',
            },
            body: JSON.stringify({ textQuery: 'wellness store Austin TX', pageSize: 1 }),
            signal: AbortSignal.timeout(10000),
        });
        const data = (await response.json());
        if (!response.ok || data.error) {
            return {
                provider: 'Google Places',
                configured: true,
                status: 'Error',
                message: data.error?.message ?? `HTTP ${response.status}`,
                lastCheckedAt: now,
            };
        }
        return {
            provider: 'Google Places',
            configured: true,
            status: 'Connected',
            message: 'Google Places API (New) authenticated and responding.',
            lastCheckedAt: now,
            lastSuccessfulRequest: now,
        };
    }
    catch (err) {
        return {
            provider: 'Google Places',
            configured: true,
            status: 'Error',
            message: err instanceof Error ? err.message : 'Connection failed',
            lastCheckedAt: now,
        };
    }
}

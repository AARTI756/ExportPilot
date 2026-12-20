import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { createSqliteDb, setDbForTesting, type DbClient } from '../src/db/index.js';
import {
  clearOsmGeocodeCache,
  DRESEL_REGIONAL_ENDPOINTS,
  searchOsmOverpass,
  searchOsmWithAutoExpansion,
  selectRegionalOverpassUrl,
} from '../src/providers/osmOverpass.js';
import { isValidPublicBusinessEmail, searchSerpApi } from '../src/providers/serpapi.js';
import { searchGooglePlaces } from '../src/providers/googlePlaces.js';
import {
  classifyBuyerRuleBasedFallback,
  classifyBuyerWithGemini,
  clearGeminiCache,
} from '../src/providers/gemini.js';
import { enrichBuyerRecord } from '../src/services/enrichment.js';
import {
  clearProviderCache,
  runDiscoveryAcrossProviders,
} from '../src/providers/providerManager.js';
import { upsertDiscoveredCandidate } from '../src/services/deduplication.js';
import {
  clearApifyCache,
  searchApify,
  testApifyConnection,
} from '../src/providers/apify.js';
import {
  clearFirecrawlCache,
  investigateWebsiteWithFirecrawl,
  testFirecrawlConnection,
  validatePublicWebsiteUrl,
} from '../src/providers/firecrawl.js';
import {
  formatSmtpError,
  resolveSafeAttachmentPath,
  validateAttachmentFile,
} from '../src/services/smtp.js';
import { validateEmailSyntax } from '../src/utils/normalize.js';

let db: DbClient;
let app: ReturnType<typeof createApp>;
let authToken = '';
let userId = '';

beforeAll(async () => {
  db = createSqliteDb(':memory:');
  setDbForTesting(db);
  app = createApp();
});

afterAll(async () => {
  await db.close();
  setDbForTesting(null);
});

describe('ExportPilot Production API & Services', () => {
  it('1. Enforces authentication and isolates protected routes', async () => {
    const unauth = await request(app).get('/api/buyers');
    expect(unauth.status).toBe(401);

    const reg = await request(app).post('/api/auth/register').send({
      email: 'qa-exporter@example.com',
      password: 'SecurePassword123!',
      fullName: 'QA Exporter',
      companyName: 'Test Exports',
    });
    expect(reg.status).toBe(201);
    expect(reg.body.token).toBeTruthy();
    authToken = reg.body.token;
    userId = reg.body.user.id;

    const login = await request(app).post('/api/auth/login').send({
      email: 'qa-exporter@example.com',
      password: 'SecurePassword123!',
    });
    expect(login.status).toBe(200);
    expect(login.body.user.email).toBe('qa-exporter@example.com');
  });

  it('2. Persists buyers via CRUD and enforces database uniqueness', async () => {
    const createRes = await request(app)
      .post('/api/buyers')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        companyName: 'Austin Sound Healing Co.',
        contactName: 'Jordan Lee',
        designation: 'Buyer',
        country: 'United States',
        state: 'Texas',
        city: 'Austin',
        website: 'https://www.austinsoundhealing.example.com',
        email: 'buying@austinsoundhealing.example.com',
        phone: '+1 512-555-0144',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.isNew).toBe(true);
    const buyerId = createRes.body.buyer.id;

    const listRes = await request(app)
      .get('/api/buyers')
      .set('Authorization', `Bearer ${authToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.total).toBe(1);

    const updateRes = await request(app)
      .put(`/api/buyers/${buyerId}`)
      .set('Authorization', `Bearer ${authToken}`)
      .send({ city: 'San Marcos' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.buyer.city).toBe('San Marcos');
  });

  it('3. Prevents duplicate companies across providers & preserves better data', async () => {
    // Same domain as Austin Sound Healing Co. (from Google Places, no email)
    const googleCandidate = await upsertDiscoveredCandidate(
      userId,
      {
        placeId: 'ChIJ_AUSTIN_123',
        companyName: 'Austin Sound Healing',
        businessCategory: 'Wellness store',
        productRelevance: 'Singing Bowls',
        country: 'United States',
        state: 'Texas',
        city: 'Austin',
        fullAddress: '200 South Congress, Austin, TX 78704',
        postalCode: '78704',
        website: 'http://austinsoundhealing.example.com/shop',
        email: '',
        emailProviderReported: false,
        emailProviderVerified: false,
        phone: '+1 512-555-0144',
        phoneProviderVerified: false,
        providerSource: 'Google Places',
        sourceUrl: 'https://maps.google.com/?cid=123',
        fieldsProvided: ['companyName', 'fullAddress', 'website'],
        retrievedAt: new Date().toISOString(),
      },
      null
    );

    expect(googleCandidate.isNew).toBe(false);
    expect(googleCandidate.matchReason).toBe('Website domain match');
    // Must NOT overwrite existing email with empty string
    expect(googleCandidate.row.email).toBe('buying@austinsoundhealing.example.com');
    // Must enrich missing placeId and full_address
    expect(googleCandidate.row.place_id).toBe('ChIJ_AUSTIN_123');
    expect(googleCandidate.row.full_address).toBe('200 South Congress, Austin, TX 78704');
  });

  it('4. Respects maximum result limits across providers and handles new cities', async () => {
    clearProviderCache();
    const out = await runDiscoveryAcrossProviders(
      userId,
      {
        product: 'Singing Bowls',
        country: 'Japan',
        city: 'Kyoto',
        maxResults: 10,
        providers: ['google_places', 'apollo'],
      },
      {
        google_places: async (_input, limit) => ({
          provider: 'Google Places',
          candidates: Array.from({ length: Math.min(6, limit) }, (_, i) => ({
            placeId: `KYOTO_${i}`,
            companyName: `Kyoto Resonance ${i}`,
            businessCategory: 'Wellness store',
            productRelevance: 'Singing Bowls',
            country: 'Japan',
            state: 'Kyoto',
            city: 'Kyoto',
            fullAddress: `${i} Karasuma, Kyoto`,
            postalCode: '600-8001',
            website: `https://kyoto${i}.example.jp`,
            email: '',
            emailProviderReported: false,
            emailProviderVerified: false,
            phone: '',
            phoneProviderVerified: false,
            providerSource: 'Google Places',
            sourceUrl: '',
            fieldsProvided: ['companyName'],
            retrievedAt: new Date().toISOString(),
          })),
        }),
        apollo: async (_input, limit) => ({
          provider: 'Apollo',
          candidates: Array.from({ length: Math.min(10, limit) }, (_, i) => ({
            externalId: `APOLLO_KYOTO_${i}`,
            companyName: `Kyoto Wholesale ${i}`,
            businessCategory: 'Wholesaler',
            productRelevance: 'Singing Bowls',
            country: 'Japan',
            state: 'Kyoto',
            city: 'Kyoto',
            fullAddress: '',
            postalCode: '',
            website: `https://kyotowholesale${i}.example.jp`,
            email: `sales@kyotowholesale${i}.example.jp`,
            emailProviderReported: true,
            emailProviderVerified: false,
            phone: '',
            phoneProviderVerified: false,
            providerSource: 'Apollo',
            sourceUrl: '',
            fieldsProvided: ['companyName', 'email'],
            retrievedAt: new Date().toISOString(),
          })),
        }),
      }
    );

    expect(out.candidates.length).toBe(10);
    expect(out.errors.length).toBe(0);
  });

  it('5. Reports provider failures / missing credentials without fabricating results', async () => {
    const res = await request(app)
      .post('/api/discovery/search')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        product: 'Singing Bowls',
        country: 'United States',
        city: 'Boulder',
        maxResults: 25,
        providers: ['google_places'],
      });

    expect(res.status).toBe(200);
    expect(res.body.summary.totalRaw).toBe(0);
    expect(res.body.providerErrors.length).toBe(1);
    expect(res.body.providerErrors[0].code).toBe('not_configured');
    expect(res.body.expansionSuggestions.canExpandToCountry).toBe(true);

    const history = await request(app)
      .get('/api/discovery/history')
      .set('Authorization', `Bearer ${authToken}`);
    expect(history.status).toBe(200);
    expect(history.body.history.length).toBeGreaterThanOrEqual(1);
  });

  it('6. Validates email statuses accurately', () => {
    expect(validateEmailSyntax('')).toBe('Missing email');
    expect(validateEmailSyntax('invalid@@domain.com')).toBe('Invalid email');
    expect(validateEmailSyntax('no-tld@domain')).toBe('Invalid email');
    expect(validateEmailSyntax('buyer@company.example.com', false, false)).toBe(
      'Format-valid email'
    );
    expect(validateEmailSyntax('buyer@company.example.com', true, false)).toBe(
      'Provider-reported email'
    );
    expect(validateEmailSyntax('buyer@company.example.com', true, true)).toBe(
      'Verified email'
    );
  });

  it('7. Validates attachment file types and sizes', () => {
    expect(
      validateAttachmentFile({
        originalname: 'catalog.pdf',
        mimetype: 'application/pdf',
        size: 1024 * 500,
      }).valid
    ).toBe(true);

    expect(
      validateAttachmentFile({
        originalname: 'product.webp',
        mimetype: 'image/webp',
        size: 50000,
      }).valid
    ).toBe(true);

    expect(
      validateAttachmentFile({
        originalname: 'malware.exe',
        mimetype: 'application/x-msdownload',
        size: 1024,
      }).valid
    ).toBe(false);

    expect(
      validateAttachmentFile({
        originalname: 'huge.pdf',
        mimetype: 'application/pdf',
        size: 50 * 1024 * 1024,
      }).valid
    ).toBe(false);
  });

  it('8. Filters invalid, missing, duplicate, and suppressed recipients in campaigns', async () => {
    // Create an invalid-email buyer and a suppressed buyer
    const invalidBuyer = await request(app)
      .post('/api/buyers')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        companyName: 'Broken Email Corp',
        country: 'United States',
        email: 'broken@@email',
      });
    const suppressedBuyer = await request(app)
      .post('/api/buyers')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        companyName: 'Opted Out Wellness',
        country: 'United States',
        email: 'optout@wellness.example.com',
      });

    await request(app)
      .post('/api/campaigns/suppression')
      .set('Authorization', `Bearer ${authToken}`)
      .send({ email: 'optout@wellness.example.com', reason: 'Unsubscribed' });

    const validBuyerList = await request(app)
      .get('/api/buyers')
      .set('Authorization', `Bearer ${authToken}`);
    const validId = validBuyerList.body.buyers.find(
      (b: { company_name: string }) => b.company_name === 'Austin Sound Healing Co.'
    ).id;

    // Require confirmation
    const unconfirmed = await request(app)
      .post('/api/campaigns')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'Test Bulk Filter',
        subject: 'Hello',
        body: 'Body',
        recipientIds: [validId],
        deliveryMode: 'simulated_test',
        confirmed: false,
      });
    expect(unconfirmed.status).toBe(400);

    // Run simulated test mode with 1 valid, 1 invalid, 1 suppressed
    const campRes = await request(app)
      .post('/api/campaigns')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'Test Bulk Filter',
        productName: 'Singing Bowls',
        subject: 'Hello {{company_name}}',
        body: 'Dear {{contact_name}}',
        recipientIds: [
          validId,
          invalidBuyer.body.buyer.id,
          suppressedBuyer.body.buyer.id,
        ],
        deliveryMode: 'simulated_test',
        confirmed: true,
      });

    expect(campRes.status).toBe(201);
    expect(campRes.body.campaign.accepted_count).toBe(1);
    expect(campRes.body.campaign.invalid_count).toBe(2);

    // SMTP test endpoint should report unconfigured when SMTP_* env vars are absent
    const prevSmtpHost = config.smtp.host;
    config.smtp.host = '';
    try {
      const smtpTest = await request(app)
        .post('/api/settings/providers/smtp/test')
        .set('Authorization', `Bearer ${authToken}`);
      expect(smtpTest.status).toBe(200);
      expect(smtpTest.body.status).toBe('Not configured');
    } finally {
      config.smtp.host = prevSmtpHost;
    }
  });

  it('9. Blocks arbitrary filesystem paths (such as .env) in campaign attachments', async () => {
    expect(resolveSafeAttachmentPath('.env')).toBeNull();
    expect(resolveSafeAttachmentPath('../../.env')).toBeNull();
    expect(resolveSafeAttachmentPath('C:\\Windows\\System32\\drivers\\etc\\hosts')).toBeNull();

    const validBuyerList = await request(app)
      .get('/api/buyers')
      .set('Authorization', `Bearer ${authToken}`);
    const validId = validBuyerList.body.buyers[0].id;

    const attackRes = await request(app)
      .post('/api/campaigns')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'Path Traversal Attempt',
        subject: 'Test',
        body: 'Test',
        recipientIds: [validId],
        deliveryMode: 'simulated_test',
        confirmed: true,
        attachments: [
          {
            id: 'att-1',
            originalName: '.env',
            storedFilename: '../../.env',
            mimeType: 'application/pdf',
            sizeBytes: 120,
          },
        ],
      });

    expect(attackRes.status).toBe(400);
    expect(attackRes.body.error).toContain('Invalid or missing attachment');
  });

  it('10. Google Places API (New): search, pagination, missing fields, errors, deduplication & key secrecy', async () => {
    const prevKey = config.googlePlacesApiKey;
    const prevFetch = globalThis.fetch;

    try {
      config.googlePlacesApiKey = 'test-secret-google-key-12345';
      clearProviderCache();

      // 10a. Successful paginated search (2 pages) with missing fields on 2nd place
      let callCount = 0;
      globalThis.fetch = vi.fn(async (_url, init) => {
        callCount += 1;
        const headers = (init?.headers ?? {}) as Record<string, string>;
        expect(headers['X-Goog-Api-Key']).toBe('test-secret-google-key-12345');
        expect(headers['X-Goog-FieldMask']).toBeTruthy();
        expect(headers['X-Goog-FieldMask']).not.toContain('*');

        if (callCount === 1) {
          return new Response(
            JSON.stringify({
              places: [
                {
                  id: 'ChIJ_GP_1',
                  displayName: { text: 'Austin Zen Bowls' },
                  formattedAddress: '101 Congress Ave, Austin, TX 78701, USA',
                  addressComponents: [
                    { longText: 'Austin', types: ['locality'] },
                    { longText: 'Texas', types: ['administrative_area_level_1'] },
                    { longText: 'United States', types: ['country'] },
                    { longText: '78701', types: ['postal_code'] },
                  ],
                  websiteUri: 'https://austinzenbowls.example.com',
                  internationalPhoneNumber: '+1 512-555-0101',
                  googleMapsUri: 'https://maps.google.com/?cid=101',
                  types: ['spa', 'store'],
                },
              ],
              nextPageToken: 'PAGE_2_TOKEN',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        return new Response(
          JSON.stringify({
            places: [
              {
                id: 'ChIJ_GP_2',
                displayName: { text: 'Hill Country Sound' },
                formattedAddress: '202 South Lamar, Austin, TX 78704, USA',
                addressComponents: [
                  { longText: 'Austin', types: ['locality'] },
                  { longText: 'Texas', types: ['administrative_area_level_1'] },
                  { longText: 'United States', types: ['country'] },
                ],
                // Missing websiteUri & phone
                googleMapsUri: 'https://maps.google.com/?cid=202',
                types: ['store'],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      // Request maxResults = 25, Google returns 2 -> must report 2, not 25
      const firstSearch = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          maxResults: 25,
          providers: ['google_places'],
          autoSave: true,
        });

      expect(firstSearch.status).toBe(200);
      expect(callCount).toBe(2);
      expect(firstSearch.body.requestedLimit).toBe(25);
      expect(firstSearch.body.summary.totalRaw).toBe(2);
      expect(firstSearch.body.summary.newUnique).toBe(2);
      expect(firstSearch.body.results[1].website).toBe('');
      expect(firstSearch.body.results[1].phone).toBe('');
      expect(firstSearch.body.results[1].email).toBe('');
      // Ensure API key is never exposed in response
      expect(JSON.stringify(firstSearch.body)).not.toContain('test-secret-google-key-12345');

      // 10b. Repeated search must NOT create duplicate buyers
      clearProviderCache();
      callCount = 0;
      const repeatSearch = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          maxResults: 25,
          providers: ['google_places'],
          autoSave: true,
        });

      expect(repeatSearch.status).toBe(200);
      expect(repeatSearch.body.summary.newUnique).toBe(0);
      expect(repeatSearch.body.summary.alreadyKnown).toBe(2);

      // 10c. Empty results
      clearProviderCache();
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ places: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      ) as typeof fetch;

      const emptyRes = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Marfa',
          maxResults: 10,
          providers: ['google_places'],
        });
      expect(emptyRes.status).toBe(200);
      expect(emptyRes.body.summary.totalRaw).toBe(0);
      expect(emptyRes.body.expansionSuggestions.canExpandToState).toBe(true);

      // 10d. Quota / API error handling (429) without fake results
      clearProviderCache();
      globalThis.fetch = vi.fn(async () =>
        new Response(
          JSON.stringify({ error: { code: 429, message: 'Quota exceeded' } }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        )
      ) as typeof fetch;

      const quotaRes = await searchGooglePlaces(
        {
          product: 'Singing Bowls',
          country: 'United States',
          city: 'Dallas',
          maxResults: 10,
          providers: ['google_places'],
        },
        10
      );
      expect(quotaRes.candidates.length).toBe(0);
      expect(quotaRes.error?.code).toBe('quota_exceeded');
    } finally {
      config.googlePlacesApiKey = prevKey;
      globalThis.fetch = prevFetch;
      clearProviderCache();
    }
  });

  it('11. OpenStreetMap + Overpass: regional Dresel routing, parsing, empty fields, no results, timeout, 429, fallback & OSM ID dedup', async () => {
    const prevOverpass = config.overpassApiUrl;
    config.overpassApiUrl = '';
    expect(selectRegionalOverpassUrl('India')).toBe(DRESEL_REGIONAL_ENDPOINTS.asia);
    expect(selectRegionalOverpassUrl('United States')).toBe(DRESEL_REGIONAL_ENDPOINTS.northAmerica);
    expect(selectRegionalOverpassUrl('Germany')).toBe(DRESEL_REGIONAL_ENDPOINTS.europe);
    expect(selectRegionalOverpassUrl('Australia')).toBe(DRESEL_REGIONAL_ENDPOINTS.oceania);
    expect(selectRegionalOverpassUrl('Brazil')).toBe(DRESEL_REGIONAL_ENDPOINTS.southAmerica);
    expect(selectRegionalOverpassUrl('South Africa')).toBe(DRESEL_REGIONAL_ENDPOINTS.africa);
    config.overpassApiUrl = prevOverpass;

    const prevFetch = globalThis.fetch;
    try {
      clearOsmGeocodeCache();
      clearProviderCache();

      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('nominatim')) {
          return new Response(
            JSON.stringify([{ boundingbox: ['30.1', '30.5', '-97.9', '-97.5'] }]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            elements: [
              {
                type: 'node',
                id: 9001,
                lat: 30.2672,
                lon: -97.7431,
                tags: {
                  name: 'Austin Singing Bowl Sanctuary',
                  shop: 'wellness',
                  'addr:street': 'Congress Ave',
                  'addr:housenumber': '400',
                  'addr:city': 'Austin',
                  'addr:state': 'Texas',
                  'addr:country': 'United States',
                  website: 'https://austinbowls.example.org',
                  email: 'info@austinbowls.example.org',
                  phone: '+1 512-555-0199',
                },
              },
              {
                type: 'way',
                id: 9002,
                center: { lat: 30.27, lon: -97.75 },
                tags: {
                  name: 'Minimalist Craft Shop',
                  craft: 'metalwork',
                  // Empty optional fields (no email, phone, website)
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch;

      const osmSearch = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          city: 'Austin',
          maxResults: 25,
          providers: ['osm_overpass'],
          autoSave: true,
        });

      expect(osmSearch.status).toBe(200);
      expect(osmSearch.body.summary.totalRaw).toBe(2);
      expect(osmSearch.body.summary.newUnique).toBe(2);
      expect(osmSearch.body.results[0].osmId).toBe('node:9001');
      expect(osmSearch.body.results[0].providerSource).toBe('OpenStreetMap');
      // Never fabricates contact info for Minimalist Craft Shop
      expect(osmSearch.body.results[1].email).toBe('');
      expect(osmSearch.body.results[1].phone).toBe('');
      expect(osmSearch.body.results[1].website).toBe('');

      // Repeat search -> OSM ID deduplication prevents duplicate records
      clearProviderCache();
      const repeatOsm = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          city: 'Austin',
          maxResults: 25,
          providers: ['osm_overpass'],
          autoSave: true,
        });
      expect(repeatOsm.body.summary.newUnique).toBe(0);
      expect(repeatOsm.body.summary.alreadyKnown).toBe(2);

      // No results
      clearProviderCache();
      globalThis.fetch = vi.fn(async (url) => {
        if (String(url).includes('nominatim')) {
          return new Response(
            JSON.stringify([{ boundingbox: ['30.1', '30.5', '-97.9', '-97.5'] }]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ elements: [] }), { status: 200 });
      }) as typeof fetch;

      const emptyOsm = await searchOsmOverpass(
        {
          product: 'Unobtanium',
          country: 'United States',
          city: 'Austin',
          maxResults: 10,
          providers: ['osm_overpass'],
        },
        10
      );
      expect(emptyOsm.candidates.length).toBe(0);
      expect(emptyOsm.error).toBeUndefined();

      // Overpass 429 rate-limit error
      globalThis.fetch = vi.fn(async (url) => {
        if (String(url).includes('nominatim')) {
          return new Response(
            JSON.stringify([{ boundingbox: ['30.1', '30.5', '-97.9', '-97.5'] }]),
            { status: 200 }
          );
        }
        return new Response('Too Many Requests', { status: 429 });
      }) as typeof fetch;

      const rateLimitOsm = await searchOsmOverpass(
        {
          product: 'Singing Bowls',
          country: 'United States',
          city: 'Austin',
          maxResults: 10,
          providers: ['osm_overpass'],
        },
        10
      );
      expect(rateLimitOsm.error?.code).toBe('quota_exceeded');

      // Overpass timeout -> tries secondary sequentially, if both fail returns retry-later error
      globalThis.fetch = vi.fn(async (url) => {
        if (String(url).includes('nominatim')) {
          return new Response(
            JSON.stringify([{ boundingbox: ['30.1', '30.5', '-97.9', '-97.5'] }]),
            { status: 200 }
          );
        }
        const err = new Error('Timeout');
        err.name = 'TimeoutError';
        throw err;
      }) as typeof fetch;

      const timeoutOsm = await searchOsmOverpass(
        {
          product: 'Singing Bowls',
          country: 'United States',
          city: 'Austin',
          maxResults: 10,
          providers: ['osm_overpass'],
        },
        10
      );
      expect(timeoutOsm.error?.code).toBe('api_error');
      expect(timeoutOsm.error?.message).toContain('timed out');

      // Primary 502 -> sequential fallback to secondary succeeds
      clearOsmGeocodeCache();
      let overpassCalls = 0;
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('nominatim')) {
          return new Response(
            JSON.stringify([{ boundingbox: ['30.1', '30.5', '-97.9', '-97.5'] }]),
            { status: 200 }
          );
        }
        overpassCalls += 1;
        if (overpassCalls === 1) {
          return new Response('Bad Gateway', { status: 502 });
        }
        return new Response(
          JSON.stringify({
            elements: [
              {
                type: 'node',
                id: 9099,
                lat: 30.26,
                lon: -97.74,
                tags: { name: 'Fallback Wellness Shop', shop: 'wellness' },
              },
            ],
          }),
          { status: 200 }
        );
      }) as typeof fetch;

      const fallbackOsm = await searchOsmOverpass(
        {
          product: 'Wellness',
          country: 'United States',
          city: 'Austin',
          maxResults: 10,
          providers: ['osm_overpass'],
        },
        10
      );
      expect(overpassCalls).toBe(2);
      expect(fallbackOsm.error).toBeUndefined();
      expect(fallbackOsm.candidates.length).toBe(1);
      expect(fallbackOsm.candidates[0].companyName).toBe('Fallback Wellness Shop');
    } finally {
      globalThis.fetch = prevFetch;
      clearOsmGeocodeCache();
      clearProviderCache();
    }
  });

  it('12. Gemini missing key / quota failure fallback & Apollo missing/failing fallback', async () => {
    const prevGemini = config.geminiApiKey;
    const prevApollo = config.apolloApiKey;
    const prevFetch = globalThis.fetch;

    try {
      clearGeminiCache();
      config.geminiApiKey = '';
      const noKeyRes = await classifyBuyerWithGemini({
        companyName: 'Himalayan Wholesale Imports',
        contactName: '',
        designation: '',
        businessCategory: 'Wholesaler',
        productRelevance: 'Singing Bowls',
        website: 'https://himalayan.example.com',
        fullAddress: 'Austin, TX',
        notes: '',
      });
      expect(noKeyRes.fallbackUsed).toBe(true);
      expect(noKeyRes.result.source).toBe('rule_fallback');
      expect(noKeyRes.result.businessCategory).toBe('Importer');

      // Gemini quota 429 -> fallback
      clearGeminiCache();
      config.geminiApiKey = 'fake-gemini-key';
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), {
          status: 429,
        })
      ) as typeof fetch;

      const quotaRes = await classifyBuyerWithGemini({
        companyName: 'Pacific Distributors LLC',
        contactName: '',
        designation: '',
        businessCategory: 'Distributor',
        productRelevance: 'Singing Bowls',
        website: 'https://pacificdist.example.com',
        fullAddress: 'Portland, OR',
        notes: '',
      });
      expect(quotaRes.fallbackUsed).toBe(true);
      expect(quotaRes.result.source).toBe('rule_fallback');
      expect(quotaRes.result.businessCategory).toBe('Distributor');
      expect(quotaRes.warning).not.toContain('fake-gemini-key');

      // Gemini invalid key (400/401) -> fallback without exposing key
      clearGeminiCache();
      config.geminiApiKey = 'invalid-secret-key-xyz';
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: 'API key not valid' } }), {
          status: 400,
        })
      ) as typeof fetch;

      const invalidKeyRes = await classifyBuyerWithGemini({
        companyName: 'Sedona Holistic Retail',
        contactName: '',
        designation: '',
        businessCategory: 'Retailer',
        productRelevance: 'Singing Bowls',
        website: 'https://sedonaholistic.example.com',
        fullAddress: 'Sedona, AZ',
        notes: '',
      });
      expect(invalidKeyRes.fallbackUsed).toBe(true);
      expect(invalidKeyRes.result.source).toBe('rule_fallback');
      expect(invalidKeyRes.warning).not.toContain('invalid-secret-key-xyz');

      // Gemini timeout -> fallback without exposing key
      clearGeminiCache();
      config.geminiApiKey = 'timeout-secret-key-xyz';
      globalThis.fetch = vi.fn(async () => {
        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        throw err;
      }) as typeof fetch;

      const timeoutRes = await classifyBuyerWithGemini({
        companyName: 'Austin Importers Co',
        contactName: '',
        designation: '',
        businessCategory: 'Importer',
        productRelevance: 'Singing Bowls',
        website: 'https://austinimporters.example.com',
        fullAddress: 'Austin, TX',
        notes: '',
      });
      expect(timeoutRes.fallbackUsed).toBe(true);
      expect(timeoutRes.result.source).toBe('rule_fallback');
      expect(timeoutRes.result.businessCategory).toBe('Importer');
      expect(timeoutRes.warning).not.toContain('timeout-secret-key-xyz');

      // Apollo missing key & failure fallback on enrichment
      const buyerRes = await request(app)
        .post('/api/buyers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          companyName: 'Enrich Fallback Test Co',
          country: 'United States',
          website: 'https://enrichfallback.example.com',
        });
      const bId = buyerRes.body.buyer.id;

      config.apolloApiKey = '';
      const noApollo = await enrichBuyerRecord(userId, bId, {
        useApollo: true,
        useWebsiteResearch: false,
      });
      expect(noApollo.contactsAdded).toBe(0);
      expect(noApollo.notes[0]).toContain('APOLLO_API_KEY');
    } finally {
      config.geminiApiKey = prevGemini;
      config.apolloApiKey = prevApollo;
      globalThis.fetch = prevFetch;
      clearGeminiCache();
    }
  });

  it('13. Pagination beyond 200 records & Draft campaign dispatch', async () => {
    const now = new Date().toISOString();
    // Insert 205 buyers directly for userId to test pagination & analytics beyond 200
    for (let i = 0; i < 205; i += 1) {
      await db.execute(
        `INSERT INTO buyers (
          id, user_id, company_name, normalized_company_name, business_category,
          country, normalized_country, state, city, normalized_city,
          provider_source, data_provenance, email_status, phone_status,
          classification, outreach_status, date_discovered, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,'Retailer','Canada','canada','ON','Toronto','toronto','OpenStreetMap','provider_api','Missing email','Missing','Unclassified','Not contacted',$5,$6,$7)`,
        [
          `bulk-pag-${i}`,
          userId,
          `Pagination Test Co ${i}`,
          `pagination test co ${i}`,
          now,
          now,
          now,
        ]
      );
    }

    const page1 = await request(app)
      .get('/api/buyers?page=1&pageSize=50')
      .set('Authorization', `Bearer ${authToken}`);
    const page5 = await request(app)
      .get('/api/buyers?page=5&pageSize=50')
      .set('Authorization', `Bearer ${authToken}`);

    expect(page1.status).toBe(200);
    expect(page1.body.total).toBeGreaterThan(205);
    expect(page1.body.buyers.length).toBe(50);
    expect(page5.body.buyers.length).toBeGreaterThan(0);

    // Overview analytics reflects all >205 records without 200 cap
    const overview = await request(app)
      .get('/api/settings/analytics/overview')
      .set('Authorization', `Bearer ${authToken}`);
    expect(overview.status).toBe(200);
    expect(overview.body.kpis.totalUniqueCompanies).toBeGreaterThan(205);

    // Save Draft & dispatch via POST /api/campaigns/:id/send (simulated_test)
    const validBuyerId = page1.body.buyers.find(
      (b: { email_status: string }) => b.email_status === 'Format-valid email'
    )?.id;

    if (validBuyerId) {
      const draftRes = await request(app)
        .post('/api/campaigns')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'Resume Draft Test',
          productName: 'Singing Bowls',
          subject: 'Test Subject',
          body: 'Test Body',
          recipientIds: [validBuyerId],
          saveAsDraft: true,
        });
      expect(draftRes.status).toBe(201);
      expect(draftRes.body.campaign.status).toBe('Draft');

      const sendDraft = await request(app)
        .post(`/api/campaigns/${draftRes.body.campaign.id}/send`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ deliveryMode: 'simulated_test', confirmed: true });
      expect(sendDraft.status).toBe(200);
      expect(sendDraft.body.campaign.status).toBe('Simulated Test');
      expect(sendDraft.body.campaign.accepted_count).toBe(1);
    }
  });

  it('14. Safely migrates an older SQLite database without osm_id and preserves existing users and buyers', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'exportpilot-mig-'));
    const legacyDbPath = path.join(tmpDir, 'legacy.db');

    try {
      // Create an older SQLite schema WITHOUT osm_id, latitude, longitude, relevance_score, classification_evidence, classification_missing_info
      const raw = new DatabaseSync(legacyDbPath);
      raw.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          full_name TEXT NOT NULL,
          company_name TEXT DEFAULT '',
          role TEXT NOT NULL DEFAULT 'user',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE buyers (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          place_id TEXT,
          external_id TEXT,
          company_name TEXT NOT NULL,
          normalized_company_name TEXT NOT NULL,
          contact_name TEXT DEFAULT '',
          designation TEXT DEFAULT '',
          business_category TEXT NOT NULL DEFAULT 'Other',
          product_relevance TEXT DEFAULT '',
          country TEXT NOT NULL,
          normalized_country TEXT NOT NULL,
          state TEXT DEFAULT '',
          city TEXT DEFAULT '',
          normalized_city TEXT DEFAULT '',
          full_address TEXT DEFAULT '',
          postal_code TEXT DEFAULT '',
          website TEXT DEFAULT '',
          normalized_domain TEXT DEFAULT '',
          email TEXT DEFAULT '',
          normalized_email TEXT DEFAULT '',
          email_status TEXT NOT NULL DEFAULT 'Missing email',
          phone TEXT DEFAULT '',
          normalized_phone TEXT DEFAULT '',
          phone_status TEXT NOT NULL DEFAULT 'Missing',
          provider_source TEXT NOT NULL DEFAULT 'Manual Entry',
          source_url TEXT DEFAULT '',
          data_provenance TEXT NOT NULL DEFAULT 'manual',
          verification_status TEXT NOT NULL DEFAULT 'Unverified',
          classification TEXT NOT NULL DEFAULT 'Unclassified',
          classification_confidence REAL,
          classification_reasoning TEXT DEFAULT '',
          classification_source TEXT DEFAULT 'unclassified',
          search_id TEXT,
          outreach_status TEXT NOT NULL DEFAULT 'Not contacted',
          notes TEXT DEFAULT '',
          date_discovered TEXT NOT NULL,
          date_last_enriched TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `);
      const now = new Date().toISOString();
      const pwHash = await bcrypt.hash('LegacyPass123!', 10);
      raw.prepare(
        `INSERT INTO users (id, email, password_hash, full_name, company_name, role, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'user', ?, ?)`
      ).run('legacy-user-1', 'legacy@example.com', pwHash, 'Legacy User', 'Legacy Exports', now, now);
      raw.prepare(
        `INSERT INTO buyers (id, user_id, company_name, normalized_company_name, country, normalized_country, date_discovered, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run('legacy-buyer-1', 'legacy-user-1', 'Old Saved Buyer', 'old saved buyer', 'United States', 'united states', now, now, now);
      raw.close();

      // Run createSqliteDb on the legacy database (must not crash!)
      const migratedDb = createSqliteDb(legacyDbPath);
      const prevDb = db;
      setDbForTesting(migratedDb);
      const migratedApp = createApp();

      try {
        // Existing account can still log in
        const loginRes = await request(migratedApp).post('/api/auth/login').send({
          email: 'legacy@example.com',
          password: 'LegacyPass123!',
        });
        expect(loginRes.status).toBe(200);
        const legacyToken = loginRes.body.token;

        // Existing saved buyer is preserved
        const buyersRes = await request(migratedApp)
          .get('/api/buyers')
          .set('Authorization', `Bearer ${legacyToken}`);
        expect(buyersRes.status).toBe(200);
        expect(buyersRes.body.total).toBe(1);
        expect(buyersRes.body.buyers[0].company_name).toBe('Old Saved Buyer');

        // Re-running migration on already-migrated DB is idempotent
        await migratedDb.close();
        const reOpened = createSqliteDb(legacyDbPath);
        const cols = await reOpened.query<{ name: string }>('PRAGMA table_info(buyers)');
        expect(cols.some((c) => c.name === 'osm_id')).toBe(true);
        await reOpened.close();
      } finally {
        setDbForTesting(prevDb);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('15. Automatic City → State → Country expansion & honest classification of non-buyer associations', async () => {
    const prevFetch = globalThis.fetch;
    try {
      clearOsmGeocodeCache();

      // City returns 1, State returns 2, Country subdivision returns 2 -> merged 5
      let step = 0;
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('nominatim')) {
          return new Response(
            JSON.stringify([{ boundingbox: ['40.5', '40.9', '-74.2', '-73.7'] }]),
            { status: 200 }
          );
        }
        step += 1;
        if (step === 1) {
          return new Response(
            JSON.stringify({
              elements: [
                { type: 'node', id: 5001, lat: 40.7, lon: -74.0, tags: { name: 'NYC Singing Bowls', shop: 'wellness' } },
              ],
            }),
            { status: 200 }
          );
        }
        if (step === 2) {
          return new Response(
            JSON.stringify({
              elements: [
                { type: 'node', id: 5001, lat: 40.7, lon: -74.0, tags: { name: 'NYC Singing Bowls', shop: 'wellness' } }, // duplicate
                { type: 'node', id: 5002, lat: 42.6, lon: -73.7, tags: { name: 'Albany Sound Store', shop: 'gift' } },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            elements: [
              { type: 'node', id: 5003, lat: 34.0, lon: -118.2, tags: { name: 'LA Wellness Supply', shop: 'wholesale' } },
              { type: 'node', id: 5004, lat: 41.8, lon: -87.6, tags: { name: 'Chicago Holistic Co', shop: 'health_food' } },
            ],
          }),
          { status: 200 }
        );
      }) as typeof fetch;

      const expanded = await searchOsmWithAutoExpansion(
        {
          product: 'Singing Bowls',
          country: 'United States',
          state: 'New York',
          city: 'New York',
          maxResults: 10,
          providers: ['osm_overpass'],
        },
        10,
        5
      );

      expect(expanded.candidates.length).toBe(4);
      expect(expanded.coverageCounts).toEqual({ city: 1, state: 1, country: 2 });
      expect(expanded.locationsSearched.length).toBeGreaterThanOrEqual(3);

      // Honest classification: association/academy must be Low relevance, not Potential buyer
      const assoc = classifyBuyerRuleBasedFallback({
        companyName: 'Mumbai Music Association',
        businessCategory: 'Other',
      });
      expect(assoc.classification).toBe('Low relevance');
      expect(assoc.relevanceScore).toBeLessThanOrEqual(25);
    } finally {
      globalThis.fetch = prevFetch;
      clearOsmGeocodeCache();
    }
  });

  it('16. SerpApi provider: search, website contact extraction, dedup, error handling & key secrecy', async () => {
    const prevKey = config.serpApiKey;
    const prevFetch = globalThis.fetch;

    try {
      // Missing key
      config.serpApiKey = '';
      const missingRes = await searchSerpApi(
        {
          product: 'Singing Bowls',
          country: 'United States',
          state: 'New York',
          city: 'New York',
          maxResults: 10,
          providers: ['serpapi'],
        },
        10
      );
      expect(missingRes.error?.code).toBe('not_configured');
      expect(missingRes.candidates.length).toBe(0);

      // Successful search + website contact extraction + deduplication
      config.serpApiKey = 'serp-secret-test-key-999';
      clearProviderCache();

      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('serpapi.com/search.json')) {
          return new Response(
            JSON.stringify({
              organic_results: [
                {
                  position: 1,
                  title: 'NY Himalayan Bowls - Wholesale & Imports',
                  link: 'https://nyhimalayanbowls.org/wholesale',
                  snippet: 'Importer and distributor of singing bowls in New York, NY.',
                },
                {
                  position: 2,
                  title: 'Accio AI B2B Sourcing',
                  link: 'https://www.accio.com/singing-bowls',
                  snippet: 'AI sourcing platform',
                },
                {
                  position: 3,
                  title: 'Crystal Singing Bowl Import Data in the USA',
                  link: 'https://www.seair.co.in/',
                  snippet: 'Trade data platform',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (u.includes('nyhimalayanbowls.org')) {
          return new Response(
            '<html><title>NY Himalayan Bowls</title><body>120 Broadway, New York, NY 10271. Placeholder eg.sample@xyz.com or real wholesale@nyhimalayanbowls.org and +1 212-555-0144</body></html>',
            { status: 200, headers: { 'Content-Type': 'text/html' } }
          );
        }
        return new Response('Not Found', { status: 404 });
      }) as typeof fetch;

      expect(isValidPublicBusinessEmail('eg.sample@xyz.com')).toBe(false);
      expect(isValidPublicBusinessEmail('example@example.com')).toBe(false);
      expect(isValidPublicBusinessEmail('wholesale@nyhimalayanbowls.org')).toBe(true);

      const s1 = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          state: 'New York',
          city: 'New York',
          maxResults: 10,
          providers: ['serpapi'],
          autoSave: true,
        });

      expect(s1.status).toBe(200);
      expect(s1.body.summary.totalRaw).toBe(1);
      expect(s1.body.summary.newUnique).toBe(1);
      expect(s1.body.directories.length).toBe(2);
      expect(s1.body.rejectedResults.length).toBe(2);
      expect(s1.body.results[0].companyName).toBe('NY Himalayan Bowls');
      expect(s1.body.results[0].email).toBe('wholesale@nyhimalayanbowls.org');
      expect(s1.body.results[0].emailDomainMismatch).toBe(false);
      expect(s1.body.results[0].locationVerificationStatus).toBe('Verified');
      expect(s1.body.results[0].websiteVerificationStatus).toBe('Verified Domain');
      expect(s1.body.results[0].prospectLabel).toBe('Potential Prospect – Web Discovered');
      expect(s1.body.results[0].prospectClassification).toBe('Potential Wholesaler / Distributor');
      expect(s1.body.results[0].contactVerificationStatus).toBe('Unverified');
      expect(s1.body.results[0].matchReason).toContain('Singing Bowls');
      expect(JSON.stringify(s1.body)).not.toContain('serp-secret-test-key-999');

      // Repeat search -> deduplicated
      clearProviderCache();
      const s2 = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          state: 'New York',
          city: 'New York',
          maxResults: 10,
          providers: ['serpapi'],
          autoSave: true,
        });
      expect(s2.body.summary.newUnique).toBe(0);
      expect(s2.body.summary.alreadyKnown).toBe(1);

      // Invalid key / quota 429 / timeout
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: 'Invalid API key serp-secret-test-key-999' }), {
          status: 401,
        })
      ) as typeof fetch;
      const badKey = await searchSerpApi(
        { product: 'Bowls', country: 'US', maxResults: 5, providers: ['serpapi'] },
        5,
        { skipWebsiteFetch: true }
      );
      expect(badKey.error?.code).toBe('auth_error');
      expect(badKey.error?.message).not.toContain('serp-secret-test-key-999');

      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: 'Rate limit exceeded' }), { status: 429 })
      ) as typeof fetch;
      const quotaErr = await searchSerpApi(
        { product: 'Bowls', country: 'US', maxResults: 5, providers: ['serpapi'] },
        5,
        { skipWebsiteFetch: true }
      );
      expect(quotaErr.error?.code).toBe('quota_exceeded');
    } finally {
      config.serpApiKey = prevKey;
      globalThis.fetch = prevFetch;
      clearProviderCache();
    }
  });

  it('17. Gmail SMTP attachments (.doc/.docx), error sanitization, placeholder exclusion & duplicate-send prevention', async () => {
    // 17a. DOC/DOCX attachment validation & path traversal guard
    expect(
      validateAttachmentFile({
        originalname: 'Catalog.docx',
        mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        size: 1024,
      }).valid
    ).toBe(true);
    expect(
      validateAttachmentFile({
        originalname: 'PriceList.doc',
        mimetype: 'application/msword',
        size: 1024,
      }).valid
    ).toBe(true);
    expect(
      validateAttachmentFile({
        originalname: 'malware.exe',
        mimetype: 'application/x-msdownload',
        size: 1024,
      }).valid
    ).toBe(false);

    const uuid = '11111111-1111-4111-8111-111111111111';
    expect(resolveSafeAttachmentPath(`${uuid}.docx`)).not.toBeNull();
    expect(resolveSafeAttachmentPath(`../.env`)).toBeNull();

    // 17b. Gmail error classification without exposing credentials
    const authErr = formatSmtpError(
      Object.assign(new Error('535-5.7.8 Username and Password not accepted'), {
        code: 'EAUTH',
        responseCode: 535,
      })
    );
    expect(authErr).toContain('authentication failed');
    expect(authErr).toContain('Google App Password');

    const timeoutErr = formatSmtpError(
      Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' })
    );
    expect(timeoutErr).toContain('timed out');

    const limitErr = formatSmtpError(
      Object.assign(new Error('Daily user sending limit exceeded'), { responseCode: 421 })
    );
    expect(limitErr).toContain('sending limit');

    // 17c. Placeholder email exclusion & idempotency duplicate-send prevention
    const bRes = await request(app)
      .post('/api/buyers')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        companyName: 'Placeholder Test Co',
        country: 'United States',
        email: 'example@example.com',
      });
    expect(bRes.status).toBe(201);
    const placeholderBuyerId = bRes.body.buyer.id as string;

    const idempKey = `test-idemp-${Date.now()}`;
    const c1 = await request(app)
      .post('/api/campaigns')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'Idempotency Test Campaign',
        productName: 'Singing Bowls',
        subject: 'Hello {{company_name}}',
        body: 'Test body for {{contact_name}}',
        recipientIds: [placeholderBuyerId],
        deliveryMode: 'simulated_test',
        confirmed: true,
        idempotencyKey: idempKey,
      });
    expect(c1.status).toBe(201);
    expect(c1.body.campaign.invalid_count).toBe(1);
    expect(c1.body.campaign.accepted_count).toBe(0);

    const c2 = await request(app)
      .post('/api/campaigns')
      .set('Authorization', `Bearer ${authToken}`)
      .send({
        name: 'Idempotency Test Campaign',
        productName: 'Singing Bowls',
        subject: 'Hello {{company_name}}',
        body: 'Test body for {{contact_name}}',
        recipientIds: [placeholderBuyerId],
        deliveryMode: 'simulated_test',
        confirmed: true,
        idempotencyKey: idempKey,
      });
    expect(c2.status).toBe(200);
    expect(c2.body.deduplicated).toBe(true);
    expect(c2.body.campaign.id).toBe(c1.body.campaign.id);
  });

  it('18. API Health Monitoring (Test All, missing keys, Gemini quota, SMTP failure, DB) & Buyer Verification Labels', async () => {
    const prevFetch = globalThis.fetch;
    const prevGemini = config.geminiApiKey;
    const prevSerp = config.serpApiKey;
    const prevSmtpHost = config.smtp.host;
    const prevSmtpPass = config.smtp.password;

    try {
      // 18a. Missing API keys -> Not configured (no secrets exposed)
      config.geminiApiKey = '';
      config.serpApiKey = '';
      config.smtp.host = '';
      config.smtp.password = '';

      const p1 = await request(app)
        .get('/api/settings/providers')
        .set('Authorization', `Bearer ${authToken}`);
      expect(p1.status).toBe(200);
      const serpItem = p1.body.providers.find((x: { key: string }) => x.key === 'serpapi');
      const geminiItem = p1.body.providers.find((x: { key: string }) => x.key === 'gemini');
      const smtpItem = p1.body.providers.find((x: { key: string }) => x.key === 'smtp');
      const dbItem = p1.body.providers.find((x: { key: string }) => x.key === 'database');
      expect(serpItem.status).toBe('Not configured');
      expect(geminiItem.status).toBe('Not configured');
      expect(smtpItem.status).toBe('Not configured');
      expect(dbItem.status).toBe('Connected');

      // 18b. Configured Gemini quota 429 & SerpApi success & SMTP connection failure via test-all
      config.geminiApiKey = 'fake-gemini-secret-xyz';
      config.serpApiKey = 'fake-serp-secret-xyz';
      config.smtp.host = '127.0.0.1';
      config.smtp.port = 1; // guaranteed unreachable connection failure without sending email
      config.smtp.user = 'test@example.com';
      config.smtp.password = 'super-secret-smtp-pass-xyz';

      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('serpapi.com/account.json')) {
          return new Response(
            JSON.stringify({ plan_name: 'Free', total_searches_left: 99 }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (u.includes('generativelanguage.googleapis.com')) {
          return new Response(
            JSON.stringify({ error: { message: 'Quota exceeded for fake-gemini-secret-xyz' } }),
            { status: 429, headers: { 'Content-Type': 'application/json' } }
          );
        }
        // Overpass / Nominatim
        return new Response(JSON.stringify({ elements: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const testAllRes = await request(app)
        .post('/api/settings/providers/test-all')
        .set('Authorization', `Bearer ${authToken}`);
      expect(testAllRes.status).toBe(200);
      const rawJson = JSON.stringify(testAllRes.body);
      expect(rawJson).not.toContain('fake-gemini-secret-xyz');
      expect(rawJson).not.toContain('fake-serp-secret-xyz');
      expect(rawJson).not.toContain('super-secret-smtp-pass-xyz');

      const results = testAllRes.body.results as { key: string; status: string; quotaNote?: string }[];
      expect(results.find((r) => r.key === 'database')?.status).toBe('Connected');
      expect(results.find((r) => r.key === 'serpapi')?.status).toBe('Connected');
      expect(results.find((r) => r.key === 'serpapi')?.quotaNote).toContain('99 searches left');
      expect(results.find((r) => r.key === 'gemini')?.status).toBe('Error');
      expect(results.find((r) => r.key === 'smtp')?.status).toBe('Error');

      // 18c. Verification labels on Buyer Database (format-valid is NOT verified; no import evidence => Unverified Prospect)
      const uniqueTag = Date.now();
      const created = await request(app)
        .post('/api/buyers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          companyName: `Verification Studio ${uniqueTag}`,
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          businessCategory: 'Wellness store',
          website: `https://verifstudio-${uniqueTag}.example.org`,
          email: `hello@verifstudio-${uniqueTag}.example.org`,
          phone: '+1 512-555-9876',
        });
      expect(created.status).toBe(201);

      const listRes = await request(app)
        .get(`/api/buyers?search=Verification%20Studio%20${uniqueTag}`)
        .set('Authorization', `Bearer ${authToken}`);
      expect(listRes.status).toBe(200);
      const row = listRes.body.buyers[0];
      expect(row.buyer_classification).toBe('Potential Retail Buyer');
      expect(row.email_verification_status).toBe('Format-valid (Unverified)');
      expect(row.phone_verification_status).toBe('Source-provided');
      expect(row.importer_verification_status).toBe('Unverified Prospect');
      expect(row.location_verification_status).toBe('Unverified');
      expect(row.website_verification_status).toBe('Unverified');
    } finally {
      globalThis.fetch = prevFetch;
      config.geminiApiKey = prevGemini;
      config.serpApiKey = prevSerp;
      config.smtp.host = prevSmtpHost;
      config.smtp.password = prevSmtpPass;
      config.smtp.port = Number(process.env.SMTP_PORT ?? 587);
    }
  });

  it('19. Firecrawl Website Intelligence: SSRF, missing/invalid key, quota/rate-limit, cache, Gemini analysis, evidence persistence & user isolation', async () => {
    const prevFetch = globalThis.fetch;
    const prevFirecrawl = config.firecrawlApiKey;
    const prevGemini = config.geminiApiKey;

    try {
      clearFirecrawlCache();

      // 19a. SSRF & URL validation
      expect(validatePublicWebsiteUrl('http://localhost:4000').code).toBe('ssrf_blocked');
      expect(validatePublicWebsiteUrl('http://127.0.0.1/admin').code).toBe('ssrf_blocked');
      expect(validatePublicWebsiteUrl('http://192.168.1.10').code).toBe('ssrf_blocked');
      expect(validatePublicWebsiteUrl('http://169.254.169.254/latest/meta-data').code).toBe('ssrf_blocked');
      expect(validatePublicWebsiteUrl('ftp://example.com').code).toBe('ssrf_blocked');
      expect(validatePublicWebsiteUrl('').code).toBe('invalid_url');
      expect(validatePublicWebsiteUrl('https://himalayanbowls.example.org').valid).toBe(true);

      // 19b. Missing key
      config.firecrawlApiKey = '';
      const missingConn = await testFirecrawlConnection();
      expect(missingConn.status).toBe('Not configured');

      const missingInv = await investigateWebsiteWithFirecrawl({
        url: 'https://himalayanbowls.example.org',
      });
      expect(missingInv.ok).toBe(false);
      expect(missingInv.error?.code).toBe('not_configured');

      // 19c. Invalid key + secret redaction
      config.firecrawlApiKey = 'fc-secret-test-999';
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: 'Invalid key fc-secret-test-999' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      ) as typeof fetch;

      const badConn = await testFirecrawlConnection();
      expect(badConn.status).toBe('Error');
      expect(badConn.message).not.toContain('fc-secret-test-999');

      // 19d. Quota exhaustion (402) & Rate limit (429)
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: 'Payment required' }), { status: 402 })
      ) as typeof fetch;
      const quotaInv = await investigateWebsiteWithFirecrawl({
        url: 'https://himalayanbowls.example.org',
      });
      expect(quotaInv.ok).toBe(false);
      expect(quotaInv.error?.code).toBe('quota_exceeded');

      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: 'Too many requests' }), { status: 429 })
      ) as typeof fetch;
      const rateInv = await investigateWebsiteWithFirecrawl({
        url: 'https://himalayanbowls.example.org',
      });
      expect(rateInv.ok).toBe(false);
      expect(rateInv.error?.code).toBe('rate_limited');

      // 19e. Empty extraction
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('/v2/map')) {
          return new Response(JSON.stringify({ links: ['https://emptybowls.example.org'] }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ success: true, data: { markdown: '' } }), {
          status: 200,
        });
      }) as typeof fetch;
      const emptyInv = await investigateWebsiteWithFirecrawl({
        url: 'https://emptybowls.example.org',
      });
      expect(emptyInv.ok).toBe(false);
      expect(emptyInv.error?.code).toBe('empty_extraction');

      // 19f. Full investigation + Gemini analysis + Cache + Persistence + User isolation
      const uniqueTag = Date.now();
      const buyerRes = await request(app)
        .post('/api/buyers')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          companyName: `Firecrawl Bowls Co ${uniqueTag}`,
          country: 'United States',
          state: 'New York',
          city: 'New York',
          productRelevance: 'Singing Bowls',
          website: `https://fcbowls-${uniqueTag}.example.org`,
        });
      expect(buyerRes.status).toBe(201);
      const buyerId = buyerRes.body.buyer.id as string;

      config.geminiApiKey = 'fake-gemini-key';
      let scrapeCalls = 0;
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('/v2/team/credit-usage')) {
          return new Response(
            JSON.stringify({ success: true, data: { remainingCredits: 450, planCredits: 500 } }),
            { status: 200 }
          );
        }
        if (u.includes('/v2/map')) {
          return new Response(
            JSON.stringify({
              links: [
                `https://fcbowls-${uniqueTag}.example.org/`,
                `https://fcbowls-${uniqueTag}.example.org/wholesale`,
              ],
            }),
            { status: 200 }
          );
        }
        if (u.includes('/v2/scrape')) {
          scrapeCalls += 1;
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                markdown: `# Firecrawl Bowls Co ${uniqueTag}\nWholesale Tibetan Singing Bowls in New York, USA. B2B bulk orders available. Contact: sales@fcbowls-${uniqueTag}.example.org. We offer international shipping.`,
                metadata: {
                  title: `Firecrawl Bowls Co ${uniqueTag} | Wholesale Singing Bowls`,
                  sourceURL: u,
                  creditsUsed: 1,
                },
              },
            }),
            { status: 200 }
          );
        }
        if (u.includes('generativelanguage.googleapis.com')) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: JSON.stringify({
                          companyStatus: 'Website identity supported',
                          locationStatus: 'Verified by website evidence',
                          productRelevance: 'Strong match',
                          businessType: 'Wholesaler',
                          importerEvidence: 'No import evidence',
                          detectedCountry: 'United States',
                          detectedCity: 'New York',
                          detectedAddress: 'New York, USA',
                          explanation: 'Website confirms wholesale Singing Bowls in New York; international shipping alone is not import evidence.',
                          supportingUrls: [`https://fcbowls-${uniqueTag}.example.org/`],
                          confidence: 88,
                        }),
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response('{}', { status: 404 });
      }) as typeof fetch;

      const connOk = await testFirecrawlConnection();
      expect(connOk.status).toBe('Connected');
      expect(connOk.quotaNote).toContain('450');

      const invRes = await request(app)
        .post(`/api/buyers/${buyerId}/investigate`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ maxPages: 2 });
      expect(invRes.status).toBe(200);
      expect(invRes.body.fromCache).toBe(false);
      expect(invRes.body.analysis.productRelevance).toBe('Strong match');
      expect(invRes.body.analysis.importerEvidence).toBe('No import evidence');
      expect(invRes.body.buyer.email).toBe(`sales@fcbowls-${uniqueTag}.example.org`);
      expect(invRes.body.buyer.email_status).toBe('Format-valid email');

      // Evidence persisted
      const evRes = await request(app)
        .get(`/api/buyers/${buyerId}/evidence`)
        .set('Authorization', `Bearer ${authToken}`);
      expect(evRes.status).toBe(200);
      expect(evRes.body.evidence.length).toBeGreaterThanOrEqual(5);

      // Second call uses cache (no extra Firecrawl scrape calls)
      const callsBefore = scrapeCalls;
      const cachedInv = await request(app)
        .post(`/api/buyers/${buyerId}/investigate`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ maxPages: 2 });
      expect(cachedInv.status).toBe(200);
      expect(cachedInv.body.fromCache).toBe(true);
      expect(scrapeCalls).toBe(callsBefore);

      // Batch requires confirmation
      const unconfirmedBatch = await request(app)
        .post('/api/buyers/investigate-batch')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ buyerIds: [buyerId], confirmed: false });
      expect(unconfirmedBatch.status).toBe(400);

      // User isolation: second user cannot investigate or read evidence
      const user2 = await request(app).post('/api/auth/register').send({
        fullName: 'Second User',
        email: `user2-${uniqueTag}@example.org`,
        password: 'Password123!',
      });
      const user2Token = user2.body.token as string;
      const isoEv = await request(app)
        .get(`/api/buyers/${buyerId}/evidence`)
        .set('Authorization', `Bearer ${user2Token}`);
      expect(isoEv.status).toBe(404);
      const isoInv = await request(app)
        .post(`/api/buyers/${buyerId}/investigate`)
        .set('Authorization', `Bearer ${user2Token}`)
        .send({ maxPages: 2 });
      expect(isoInv.status).toBe(404);
    } finally {
      globalThis.fetch = prevFetch;
      config.firecrawlApiKey = prevFirecrawl;
      config.geminiApiKey = prevGemini;
      clearFirecrawlCache();
    }
  });

  it('20. Apify Integration, Unified Provider Resilience, Cross-Provider Dedup & Manual Email Recipients', async () => {
    const prevFetch = globalThis.fetch;
    const prevToken = config.apifyApiToken;
    const prevActor = config.apifyActorId;

    try {
      clearApifyCache();
      clearProviderCache();

      // 20a. Missing Apify token
      config.apifyApiToken = '';
      const missingConn = await testApifyConnection();
      expect(missingConn.status).toBe('Not configured');
      const missingSearch = await searchApify(
        { product: 'Singing Bowls', country: 'United States', maxResults: 5, providers: ['apify'] },
        5
      );
      expect(missingSearch.error?.code).toBe('not_configured');

      // 20b. Invalid Apify token -> Authentication error + secret redaction
      config.apifyApiToken = 'apify-secret-xyz-123';
      config.apifyActorId = 'compass~crawler-google-places';
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: 'Unauthorized apify-secret-xyz-123' } }), {
          status: 401,
        })
      ) as typeof fetch;
      const badConn = await testApifyConnection();
      expect(badConn.status).toBe('Authentication error');
      expect(badConn.message).not.toContain('apify-secret-xyz-123');

      // 20c. Usage limit exhaustion (402) & Actor execution failure & timeout & invalid output
      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: 'Usage limit reached' } }), { status: 402 })
      ) as typeof fetch;
      const limitConn = await testApifyConnection();
      expect(limitConn.status).toBe('Usage limit reached');

      globalThis.fetch = vi.fn(async () =>
        new Response(JSON.stringify({ data: { id: 'run1', status: 'FAILED' } }), { status: 200 })
      ) as typeof fetch;
      const failRun = await searchApify(
        { product: 'Singing Bowls', country: 'United States', maxResults: 5, providers: ['apify'] },
        5
      );
      expect(failRun.error?.code).toBe('api_error');

      globalThis.fetch = vi.fn(async () => {
        const err = new Error('The operation timed out');
        err.name = 'TimeoutError';
        throw err;
      }) as typeof fetch;
      clearApifyCache();
      const timeoutRun = await searchApify(
        { product: 'Singing Bowls', country: 'United States', maxResults: 5, providers: ['apify'] },
        5
      );
      expect(timeoutRun.error?.message).toContain('timed out');

      // Invalid output & empty results
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('/runs')) {
          return new Response(
            JSON.stringify({ data: { id: 'run2', status: 'SUCCEEDED', defaultDatasetId: 'ds2' } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ notAnArray: true }), { status: 200 });
      }) as typeof fetch;
      clearApifyCache();
      const badOut = await searchApify(
        { product: 'Singing Bowls', country: 'United States', maxResults: 5, providers: ['apify'] },
        5
      );
      expect(badOut.error?.message).toContain('invalid dataset');

      // 20d. Valid Apify search: placeholder email rejected, mismatched country flagged, and provider resilience with OSM
      const uniqueTag = Date.now();
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('/v2/users/me/limits')) {
          return new Response(
            JSON.stringify({ data: { current: { monthlyUsageUsd: 0.1 }, limits: { maxMonthlyUsageUsd: 5 } } }),
            { status: 200 }
          );
        }
        if (u.includes('/v2/users/me')) {
          return new Response(
            JSON.stringify({ data: { username: 'test_user', plan: { id: 'FREE' } } }),
            { status: 200 }
          );
        }
        if (u.includes('/runs')) {
          return new Response(
            JSON.stringify({ data: { id: 'run3', status: 'SUCCEEDED', defaultDatasetId: 'ds3' } }),
            { status: 200 }
          );
        }
        if (u.includes('/datasets/ds3/items')) {
          return new Response(
            JSON.stringify([
              {
                title: `Brooklyn Bowls Studio ${uniqueTag}`,
                placeId: `apify-place-${uniqueTag}`,
                city: 'Brooklyn',
                state: 'New York',
                countryCode: 'US',
                address: '123 Bedford Ave, Brooklyn, NY',
                website: `https://brooklynbowls-${uniqueTag}.example.org`,
                email: 'example@example.com', // placeholder -> must be rejected!
                phone: '+1 718-555-0100',
                categoryName: 'Wellness store',
              },
              {
                title: `London Bowls Ltd ${uniqueTag}`,
                placeId: `apify-uk-${uniqueTag}`,
                city: 'London',
                countryCode: 'GB',
                address: '10 Oxford St, London',
                website: `https://londonbowls-${uniqueTag}.example.org`,
              },
            ]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ elements: [] }), { status: 200 });
      }) as typeof fetch;

      clearApifyCache();
      const okConn = await testApifyConnection();
      expect(okConn.status).toBe('Connected');
      expect(okConn.quotaNote).toContain('$4.90');

      const apifyRes = await searchApify(
        {
          product: 'Singing Bowls',
          country: 'United States',
          state: 'New York',
          city: 'Brooklyn',
          maxResults: 10,
          providers: ['apify'],
        },
        10
      );
      expect(apifyRes.candidates.length).toBe(2);
      expect(apifyRes.candidates[0].email).toBe(''); // placeholder rejected
      expect(apifyRes.candidates[0].locationVerificationStatus).toBe('Verified');
      expect(apifyRes.candidates[1].locationVerificationStatus).toBe('Mismatch');

      // 20e. Cross-provider resilience + deduplication + source provenance preservation
      const existingUser = await db.queryOne<{ id: string }>('SELECT id FROM users LIMIT 1');
      const multi = await runDiscoveryAcrossProviders(
        existingUser!.id,
        {
          product: 'Singing Bowls',
          country: 'United States',
          city: 'Brooklyn',
          maxResults: 10,
          providers: ['osm_overpass', 'apify'],
        },
        {
          osm_overpass: async () => ({
            provider: 'OpenStreetMap',
            candidates: [],
            error: { provider: 'OpenStreetMap', code: 'api_error', message: 'Simulated OSM error' },
          }),
          apify: async () => apifyRes,
        }
      );
      expect(multi.candidates.length).toBe(2);
      expect(multi.errors.length).toBe(1);
      expect(multi.providerStats.length).toBe(2);

      // 20f. Manual email recipients (no existing buyer required, deduplicated, CC/BCC validated, no fabricated buyer row)
      const countBefore = (await db.query('SELECT id FROM buyers')).length;
      const manualCamp = await request(app)
        .post('/api/campaigns')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          name: 'Manual Recipient Test Campaign',
          productName: 'Singing Bowls',
          subject: 'Manual Outreach Test',
          body: 'Hello, checking wholesale interest in {{product_name}}.',
          recipientIds: [],
          manualRecipients: [
            `buyer-${uniqueTag}@gmail.com`,
            `buyer-${uniqueTag}@gmail.com`, // duplicate -> excluded
            'invalid-email', // invalid -> excluded
          ],
          cc: [`cc-${uniqueTag}@gmail.com`],
          bcc: [`bcc-${uniqueTag}@gmail.com`],
          deliveryMode: 'simulated_test',
          confirmed: true,
        });
      expect(manualCamp.status).toBe(201);
      expect(manualCamp.body.campaign.accepted_count).toBe(1);
      expect(manualCamp.body.campaign.invalid_count).toBe(2);
      const countAfter = (await db.query('SELECT id FROM buyers')).length;
      expect(countAfter).toBe(countBefore); // No fabricated buyer row created
    } finally {
      globalThis.fetch = prevFetch;
      config.apifyApiToken = prevToken;
      config.apifyActorId = prevActor;
      clearApifyCache();
      clearProviderCache();
    }
  });

  it('21. OSM Reliability (timeout, 503, fallback, all-fail, 429, invalid JSON, cache), Expansion without unrelated cities, Apify city filter & partial failure persistence', async () => {
    const prevFetch = globalThis.fetch;
    const prevToken = config.apifyApiToken;
    const prevActor = config.apifyActorId;
    const prevSerp = config.serpApiKey;

    try {
      clearOsmGeocodeCache();
      clearApifyCache();
      clearProviderCache();

      const nominatimOk = () =>
        new Response(
          JSON.stringify([{ boundingbox: ['30.1', '30.5', '-97.9', '-97.5'] }]),
          { status: 200 }
        );

      // 21a. Primary timeout -> fallback success
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('nominatim')) return nominatimOk();
        if (u.includes('dresel.systems')) {
          const err = new Error('Timed out');
          err.name = 'TimeoutError';
          throw err;
        }
        return new Response(
          JSON.stringify({
            elements: [
              {
                type: 'node',
                id: 7701,
                lat: 30.26,
                lon: -97.74,
                tags: { name: 'Austin Sound Shop', shop: 'wellness' }, // no addr:city tag!
              },
            ],
          }),
          { status: 200 }
        );
      }) as typeof fetch;

      const fbRes = await searchOsmOverpass(
        { product: 'Singing Bowls', country: 'United States', state: 'Texas', city: 'Austin', maxResults: 5, providers: ['osm_overpass'] },
        5
      );
      expect(fbRes.error).toBeUndefined();
      expect(fbRes.candidates.length).toBe(1);
      // Actual location preservation: must NOT fabricate city='Austin' when OSM tag lacked addr:city
      expect(fbRes.candidates[0].city).toBe('');

      // 21b. Cached OSM results (0 extra fetches on repeat)
      const prevFn = globalThis.fetch;
      let extraFetch = 0;
      globalThis.fetch = vi.fn(async () => {
        extraFetch += 1;
        return new Response('{}', { status: 500 });
      }) as typeof fetch;
      const cachedRes = await searchOsmOverpass(
        { product: 'Singing Bowls', country: 'United States', state: 'Texas', city: 'Austin', maxResults: 5, providers: ['osm_overpass'] },
        5
      );
      expect(cachedRes.candidates.length).toBe(1);
      expect(extraFetch).toBe(0);
      globalThis.fetch = prevFn;

      // 21c. Primary 503 & all Overpass endpoints unavailable
      clearOsmGeocodeCache();
      globalThis.fetch = vi.fn(async (url) => {
        if (String(url).includes('nominatim')) return nominatimOk();
        return new Response('Service Unavailable', { status: 503 });
      }) as typeof fetch;
      const allFail503 = await searchOsmOverpass(
        { product: 'Singing Bowls', country: 'United States', state: 'Texas', city: 'Austin', maxResults: 5, providers: ['osm_overpass'] },
        5
      );
      expect(allFail503.error).toBeDefined();
      expect(allFail503.error?.message).toContain('503');

      // 21d. Rate limiting (429) & invalid JSON
      clearOsmGeocodeCache();
      globalThis.fetch = vi.fn(async (url) => {
        if (String(url).includes('nominatim')) return nominatimOk();
        return new Response('Too Many Requests', { status: 429 });
      }) as typeof fetch;
      const rateErr = await searchOsmOverpass(
        { product: 'Singing Bowls', country: 'United States', state: 'Texas', city: 'Austin', maxResults: 5, providers: ['osm_overpass'] },
        5
      );
      expect(rateErr.error?.code).toBe('quota_exceeded');

      clearOsmGeocodeCache();
      globalThis.fetch = vi.fn(async (url) => {
        if (String(url).includes('nominatim')) return nominatimOk();
        return new Response('<html>502 Bad Gateway</html>', { status: 200 });
      }) as typeof fetch;
      const jsonErr = await searchOsmOverpass(
        { product: 'Singing Bowls', country: 'United States', state: 'Texas', city: 'Austin', maxResults: 5, providers: ['osm_overpass'] },
        5
      );
      expect(jsonErr.error?.message).toContain('invalid JSON');

      // 21e. City -> State -> Country expansion NEVER substitutes unrelated cities (Los Angeles, New York, Chicago)
      clearOsmGeocodeCache();
      const queriedLocations: string[] = [];
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('nominatim')) {
          const qParam = new URL(u).searchParams.get('q') ?? '';
          queriedLocations.push(qParam);
          return nominatimOk();
        }
        return new Response(JSON.stringify({ elements: [] }), { status: 200 });
      }) as typeof fetch;

      const exp = await searchOsmWithAutoExpansion(
        {
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          maxResults: 10,
          providers: ['osm_overpass'],
          allowBroaderLocation: true,
        },
        10,
        5
      );
      expect(exp.locationsSearched.map((l) => l.level)).toEqual(['city', 'state', 'country']);
      expect(exp.locationsSearched[0].query).toBe('Austin, Texas, United States');
      expect(exp.locationsSearched[1].query).toBe('Texas, United States');
      expect(exp.locationsSearched[2].query).toBe('United States');
      expect(queriedLocations.join(' ')).not.toContain('Los Angeles');
      expect(queriedLocations.join(' ')).not.toContain('Chicago');

      // 21f. Apify out-of-city filtering when allowBroaderLocation=false vs true
      config.apifyApiToken = 'apify-test-key';
      config.apifyActorId = 'compass~crawler-google-places';
      const uniqueTag = Date.now();
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('/runs')) {
          return new Response(
            JSON.stringify({ data: { id: 'run-austin', status: 'SUCCEEDED', defaultDatasetId: 'ds-austin' } }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify([
            {
              title: `Austin Exact Bowls ${uniqueTag}`,
              placeId: `apify-atx-${uniqueTag}`,
              city: 'Austin',
              state: 'Texas',
              countryCode: 'US',
              address: '500 Congress Ave, Austin, TX',
              website: `https://atxbowls-${uniqueTag}.example.org`,
            },
            {
              title: `Dallas OutOfCity Bowls ${uniqueTag}`,
              placeId: `apify-dfw-${uniqueTag}`,
              city: 'Dallas',
              state: 'Texas',
              countryCode: 'US',
              address: '900 Elm St, Dallas, TX',
              website: `https://dfwbowls-${uniqueTag}.example.org`,
            },
          ]),
          { status: 200 }
        );
      }) as typeof fetch;

      clearApifyCache();
      const strictCity = await searchApify(
        {
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          maxResults: 10,
          providers: ['apify'],
          allowBroaderLocation: false,
        },
        10
      );
      expect(strictCity.candidates.length).toBe(1);
      expect(strictCity.candidates[0].city).toBe('Austin');

      clearApifyCache();
      const broadCity = await searchApify(
        {
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          maxResults: 10,
          providers: ['apify'],
          allowBroaderLocation: true,
        },
        10
      );
      expect(broadCity.candidates.length).toBe(2);
      expect(broadCity.candidates[1].city).toBe('Dallas');
      expect(broadCity.candidates[1].locationVerificationStatus).toBe('Mismatch');

      // 21g. Provider failure isolation + DB persistence when OSM fails (503) while Apify succeeds
      clearOsmGeocodeCache();
      clearApifyCache();
      clearProviderCache();
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('nominatim')) return nominatimOk();
        if (u.includes('overpass') || u.includes('dresel')) {
          return new Response('Service Unavailable', { status: 503 });
        }
        if (u.includes('/runs')) {
          return new Response(
            JSON.stringify({ data: { id: 'run-partial', status: 'SUCCEEDED', defaultDatasetId: 'ds-partial' } }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify([
            {
              title: `Austin Partial Persist ${uniqueTag}`,
              placeId: `apify-persist-${uniqueTag}`,
              city: 'Austin',
              state: 'Texas',
              countryCode: 'US',
              address: '101 Barton Springs Rd, Austin, TX',
              website: `https://atxpersist-${uniqueTag}.example.org`,
            },
          ]),
          { status: 200 }
        );
      }) as typeof fetch;

      const partialRes = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          maxResults: 10,
          providers: ['osm_overpass', 'apify'],
          autoSave: true,
        });
      expect(partialRes.status).toBe(200);
      expect(partialRes.body.summary.newUnique).toBe(1);
      expect(partialRes.body.providerErrors.length).toBe(1);
      expect(partialRes.body.providerStats.find((s: { key: string }) => s.key === 'osm_overpass')?.status).toBe(
        'Temporarily unavailable'
      );
      expect(partialRes.body.providerStats.find((s: { key: string }) => s.key === 'apify')?.status).toBe(
        'Success'
      );

      // Verify saved in DB
      const dbCheck = await request(app)
        .get(`/api/buyers?search=Austin%20Partial%20Persist%20${uniqueTag}`)
        .set('Authorization', `Bearer ${authToken}`);
      expect(dbCheck.status).toBe(200);
      expect(dbCheck.body.total).toBe(1);
    } finally {
      globalThis.fetch = prevFetch;
      config.apifyApiToken = prevToken;
      config.apifyActorId = prevActor;
      config.serpApiKey = prevSerp;
      clearOsmGeocodeCache();
      clearApifyCache();
      clearProviderCache();
    }
  });

  it('22. Default Discovery uses SerpApi + Apify (0 OSM requests), saves & deduplicates, and tolerates single-provider failure', async () => {
    const prevFetch = globalThis.fetch;
    const prevSerp = config.serpApiKey;
    const prevApify = config.apifyApiToken;
    const prevActor = config.apifyActorId;

    try {
      clearApifyCache();
      clearProviderCache();
      config.serpApiKey = 'serp-default-key';
      config.apifyApiToken = 'apify-default-key';
      config.apifyActorId = 'compass~crawler-google-places';

      const uniqueTag = Date.now();
      let osmCalls = 0;

      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('overpass') || u.includes('dresel') || u.includes('nominatim')) {
          osmCalls += 1;
          return new Response('{}', { status: 500 });
        }
        if (u.includes('serpapi.com/search.json')) {
          return new Response(
            JSON.stringify({
              organic_results: [
                {
                  position: 1,
                  title: `Austin Sound Sanctuary ${uniqueTag} - Singing Bowls Wholesale`,
                  link: `https://austinsanctuary-${uniqueTag}.example.org/`,
                  snippet: `Wholesale singing bowls in Austin, Texas, United States.`,
                },
              ],
            }),
            { status: 200 }
          );
        }
        if (u.includes('/runs')) {
          return new Response(
            JSON.stringify({ data: { id: 'run-def', status: 'SUCCEEDED', defaultDatasetId: 'ds-def' } }),
            { status: 200 }
          );
        }
        if (u.includes('/datasets/ds-def/items')) {
          return new Response(
            JSON.stringify([
              {
                title: `Texas Singing Bowls Co ${uniqueTag}`,
                placeId: `apify-def-${uniqueTag}`,
                city: 'Austin',
                state: 'Texas',
                countryCode: 'US',
                address: '200 Guadalupe St, Austin, TX',
                website: `https://texasbowls-${uniqueTag}.example.org`,
              },
            ]),
            { status: 200 }
          );
        }
        // Candidate website fetch
        return new Response(
          `<html><title>Austin Sound Sanctuary ${uniqueTag}</title><body>Austin, TX, USA. Email: info@austinsanctuary-${uniqueTag}.example.org</body></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }) as typeof fetch;

      // Omit `providers` -> defaults to ['serpapi', 'apify'], zero OSM calls
      const r1 = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          maxResults: 10,
          autoSave: true,
        });

      expect(r1.status).toBe(200);
      expect(osmCalls).toBe(0);
      expect(r1.body.providersAttempted).toEqual(['serpapi', 'apify']);
      expect(r1.body.summary.newUnique).toBe(2);

      // Repeat search -> deduplicated, 0 new saved
      clearProviderCache();
      clearApifyCache();
      const r2 = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          maxResults: 10,
          autoSave: true,
        });

      expect(r2.status).toBe(200);
      expect(osmCalls).toBe(0);
      expect(r2.body.summary.newUnique).toBe(0);
      expect(r2.body.summary.alreadyKnown).toBe(2);

      // Single provider failure (SerpApi fails 500) -> Apify still succeeds
      clearProviderCache();
      clearApifyCache();
      const uniqueTag2 = uniqueTag + 1;
      globalThis.fetch = vi.fn(async (url) => {
        const u = String(url);
        if (u.includes('overpass') || u.includes('dresel') || u.includes('nominatim')) {
          osmCalls += 1;
          return new Response('{}', { status: 500 });
        }
        if (u.includes('serpapi.com/search.json')) {
          return new Response('Server Error', { status: 500 });
        }
        if (u.includes('/runs')) {
          return new Response(
            JSON.stringify({ data: { id: 'run-def2', status: 'SUCCEEDED', defaultDatasetId: 'ds-def2' } }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify([
            {
              title: `Austin Backup Bowls ${uniqueTag2}`,
              placeId: `apify-def2-${uniqueTag2}`,
              city: 'Austin',
              state: 'Texas',
              countryCode: 'US',
              address: '300 Lamar Blvd, Austin, TX',
              website: `https://atxbackup-${uniqueTag2}.example.org`,
            },
          ]),
          { status: 200 }
        );
      }) as typeof fetch;

      const r3 = await request(app)
        .post('/api/discovery/search')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          product: 'Singing Bowls',
          country: 'United States',
          state: 'Texas',
          city: 'Austin',
          maxResults: 10,
          autoSave: true,
        });
      expect(r3.status).toBe(200);
      expect(osmCalls).toBe(0);
      expect(r3.body.summary.newUnique).toBe(1);
      expect(r3.body.providerStats.find((s: { key: string }) => s.key === 'serpapi')?.status).toBe('Failed');
      expect(r3.body.providerStats.find((s: { key: string }) => s.key === 'apify')?.status).toBe('Success');
    } finally {
      globalThis.fetch = prevFetch;
      config.serpApiKey = prevSerp;
      config.apifyApiToken = prevApify;
      config.apifyActorId = prevActor;
      clearApifyCache();
      clearProviderCache();
    }
  });
});

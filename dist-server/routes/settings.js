import { Router } from 'express';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { testSerpApiConnection } from '../providers/serpapi.js';
import { testOsmConnection } from '../providers/osmOverpass.js';
import { testGooglePlacesConnection } from '../providers/googlePlaces.js';
import { testApolloConnection } from '../providers/apollo.js';
import { testApifyConnection } from '../providers/apify.js';
import { testGeminiConnection } from '../providers/gemini.js';
import { testFirecrawlConnection } from '../providers/firecrawl.js';
import { sendEmailViaSmtp, testSmtpConnection } from '../services/smtp.js';
import { validateEmailSyntax } from '../utils/normalize.js';
export const settingsRouter = Router();
settingsRouter.use(requireAuth);
const PROVIDER_LOG_KEYS = {
    serpapi: 'SerpApi',
    osm_overpass: 'OpenStreetMap',
    gemini: 'Gemini AI',
    firecrawl: 'Firecrawl',
    apollo: 'Apollo',
    apify: 'Apify',
    google_places: 'Google Places',
    smtp: 'SMTP',
    database: 'Database',
};
function sanitizeErrorMessage(msg) {
    if (!msg)
        return '';
    let out = msg;
    for (const secret of [
        config.serpApiKey,
        config.geminiApiKey,
        config.firecrawlApiKey,
        config.apolloApiKey,
        config.apifyApiToken,
        config.googlePlacesApiKey,
        config.smtp.password,
        config.jwtSecret,
        config.databaseUrl,
    ]) {
        if (secret && secret.trim().length > 3) {
            out = out.replaceAll(secret.trim(), '[REDACTED]');
        }
    }
    return out;
}
async function recordProviderLog(userId, providerName, status, message) {
    try {
        const db = getDb();
        await db.execute(`INSERT INTO provider_logs (id, user_id, provider, endpoint, status, error_message, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
            crypto.randomUUID(),
            userId,
            providerName,
            'health_check',
            status,
            sanitizeErrorMessage(message),
            new Date().toISOString(),
        ]);
    }
    catch {
        // non-fatal logging failure
    }
}
async function runSingleProviderTest(provider, userId) {
    let result;
    switch (provider) {
        case 'serpapi':
            result = await testSerpApiConnection();
            break;
        case 'osm_overpass':
            result = await testOsmConnection();
            break;
        case 'google_places':
            result = await testGooglePlacesConnection();
            break;
        case 'apollo':
            result = await testApolloConnection();
            break;
        case 'apify':
            result = await testApifyConnection();
            break;
        case 'gemini':
            result = await testGeminiConnection();
            break;
        case 'firecrawl':
            result = await testFirecrawlConnection();
            break;
        case 'smtp':
            result = await testSmtpConnection();
            break;
        case 'database': {
            const health = await getDb().healthCheck();
            result = {
                provider: 'Database',
                configured: true,
                status: (health.ok ? 'Connected' : 'Error'),
                message: health.ok
                    ? `Database connected (${health.dialect})`
                    : health.error ?? 'Database error',
                lastCheckedAt: new Date().toISOString(),
                lastSuccessfulRequest: health.ok ? new Date().toISOString() : undefined,
            };
            break;
        }
        default:
            return null;
    }
    const sanitizedMsg = sanitizeErrorMessage(result.message);
    const logName = PROVIDER_LOG_KEYS[provider] ?? result.provider;
    if (result.configured) {
        await recordProviderLog(userId, logName, result.status === 'Connected' ? 'success' : 'error', sanitizedMsg);
    }
    return {
        ...result,
        key: provider,
        message: sanitizedMsg,
    };
}
settingsRouter.get('/providers', async (req, res) => {
    const db = getDb();
    const dbHealth = await db.healthCheck();
    const lastLogs = await db.query('SELECT provider, status, created_at, error_message FROM provider_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [req.user.id]);
    const findLastLog = (name) => lastLogs.find((l) => l.provider === name);
    const findLastSuccess = (name) => lastLogs.find((l) => l.provider === name && l.status === 'success')?.created_at;
    const resolveStatus = (configured, logName, notConfiguredMsg) => {
        if (!configured) {
            return { status: 'Not configured', message: notConfiguredMsg };
        }
        const last = findLastLog(logName);
        const lastOk = findLastSuccess(logName);
        if (!last) {
            return {
                status: 'Configured (untested)',
                message: 'Credentials configured. Run Test Connection to verify live connectivity.',
            };
        }
        return {
            status: last.status === 'success' ? 'Connected' : 'Error',
            message: sanitizeErrorMessage(last.error_message) ||
                (last.status === 'success' ? 'Last health check succeeded.' : 'Last health check failed.'),
            lastCheckedAt: last.created_at,
            lastSuccessfulRequest: lastOk,
        };
    };
    const osmStatus = resolveStatus(true, 'OpenStreetMap', 'OpenStreetMap Overpass endpoint is ready to test.');
    const serpStatus = resolveStatus(Boolean(config.serpApiKey), 'SerpApi', 'SERPAPI_API_KEY is not configured.');
    const geminiStatus = resolveStatus(Boolean(config.geminiApiKey), 'Gemini AI', 'GEMINI_API_KEY is not configured (rule-based fallback active).');
    const firecrawlStatus = resolveStatus(Boolean(config.firecrawlApiKey), 'Firecrawl', 'FIRECRAWL_API_KEY is not configured.');
    const smtpConfigured = Boolean(config.smtp.host && config.smtp.user && config.smtp.password);
    const smtpStatus = resolveStatus(smtpConfigured, 'SMTP', 'SMTP_HOST, SMTP_USER, or SMTP_PASS is not configured.');
    const apolloStatus = resolveStatus(Boolean(config.apolloApiKey), 'Apollo', 'APOLLO_API_KEY is not configured.');
    const apifyStatus = resolveStatus(Boolean(config.apifyApiToken.trim()), 'Apify', 'APIFY_API_TOKEN is not configured.');
    const googleStatus = resolveStatus(Boolean(config.googlePlacesApiKey), 'Google Places', 'GOOGLE_PLACES_API_KEY is not configured.');
    const now = new Date().toISOString();
    const providers = [
        {
            key: 'osm_overpass',
            name: 'OpenStreetMap / Overpass',
            configured: true,
            optional: false,
            ...osmStatus,
            docsUrl: 'https://wiki.openstreetmap.org/wiki/Overpass_API',
            envVars: ['OVERPASS_API_URL', 'NOMINATIM_BASE_URL'],
        },
        {
            key: 'serpapi',
            name: 'SerpApi',
            configured: Boolean(config.serpApiKey),
            optional: true,
            ...serpStatus,
            docsUrl: 'https://serpapi.com/search-api',
            envVars: ['SERPAPI_API_KEY'],
        },
        {
            key: 'gemini',
            name: 'Gemini API',
            configured: Boolean(config.geminiApiKey),
            optional: true,
            ...geminiStatus,
            docsUrl: 'https://ai.google.dev/gemini-api/docs',
            envVars: ['GEMINI_API_KEY', 'GEMINI_MODEL'],
        },
        {
            key: 'firecrawl',
            name: 'Firecrawl Website Intelligence',
            configured: Boolean(config.firecrawlApiKey),
            optional: true,
            ...firecrawlStatus,
            docsUrl: 'https://docs.firecrawl.dev/',
            envVars: ['FIRECRAWL_API_KEY'],
        },
        {
            key: 'smtp',
            name: 'Gmail SMTP',
            configured: smtpConfigured,
            optional: true,
            ...smtpStatus,
            docsUrl: 'https://nodemailer.com/smtp/',
            envVars: [
                'SMTP_HOST',
                'SMTP_PORT',
                'SMTP_SECURE',
                'SMTP_USER',
                'SMTP_PASS',
                'SMTP_FROM_NAME',
                'SMTP_FROM_EMAIL',
                'SMTP_DAILY_LIMIT',
            ],
        },
        {
            key: 'database',
            name: `Database (${dbHealth.dialect === 'postgres' ? 'PostgreSQL / Supabase' : 'SQLite'})`,
            configured: true,
            optional: false,
            status: dbHealth.ok ? 'Connected' : 'Error',
            message: dbHealth.error ?? `Connected via ${dbHealth.dialect}`,
            lastCheckedAt: now,
            lastSuccessfulRequest: dbHealth.ok ? now : findLastSuccess('Database'),
            docsUrl: 'https://supabase.com/docs/guides/database/overview',
            envVars: ['DATABASE_URL'],
        },
        {
            key: 'apify',
            name: 'Apify (Optional Directory / Actor Discovery)',
            configured: Boolean(config.apifyApiToken.trim()),
            optional: true,
            ...apifyStatus,
            docsUrl: 'https://docs.apify.com/api/v2',
            envVars: ['APIFY_API_TOKEN', 'APIFY_ACTOR_ID', 'APIFY_MAX_RUN_COST_USD'],
        },
        {
            key: 'apollo',
            name: 'Apollo.io API (Optional Enrichment)',
            configured: Boolean(config.apolloApiKey),
            optional: true,
            ...apolloStatus,
            docsUrl: 'https://docs.apollo.io/',
            envVars: ['APOLLO_API_KEY'],
        },
        {
            key: 'google_places',
            name: 'Google Places API (Optional)',
            configured: Boolean(config.googlePlacesApiKey),
            optional: true,
            ...googleStatus,
            docsUrl: 'https://developers.google.com/maps/documentation/places/web-service/op-overview',
            envVars: ['GOOGLE_PLACES_API_KEY'],
        },
    ];
    res.json({ providers, recentLogs: lastLogs.slice(0, 10) });
});
settingsRouter.post('/providers/test-all', async (req, res) => {
    const coreProviders = ['database', 'osm_overpass', 'serpapi', 'apify', 'gemini', 'firecrawl', 'smtp'];
    const results = [];
    for (const key of coreProviders) {
        const tested = await runSingleProviderTest(key, req.user.id);
        if (tested)
            results.push(tested);
    }
    res.json({
        testedAt: new Date().toISOString(),
        results,
    });
});
settingsRouter.post('/providers/:provider/test', async (req, res) => {
    const tested = await runSingleProviderTest(req.params.provider, req.user.id);
    if (!tested) {
        res.status(404).json({ error: 'Unknown provider' });
        return;
    }
    res.json(tested);
});
settingsRouter.post('/smtp/test-email', async (req, res) => {
    const to = String(req.body?.to ?? req.user?.email ?? '').trim();
    if (!to || validateEmailSyntax(to) === 'Invalid email') {
        res.status(400).json({ error: 'Valid recipient email address is required' });
        return;
    }
    const db = getDb();
    const profile = await db.queryOne('SELECT sender_name, sender_email FROM sender_profiles WHERE user_id = $1', [req.user.id]);
    const out = await sendEmailViaSmtp({
        to,
        subject: 'ExportPilot SMTP Connection Test',
        text: `This is a live SMTP configuration test sent from ExportPilot at ${new Date().toISOString()}.`,
        fromName: profile?.sender_name || config.smtp.fromName,
        fromEmail: profile?.sender_email || config.smtp.fromEmail,
    });
    if (!out.accepted) {
        res.status(400).json({ error: out.error ?? 'Test email failed' });
        return;
    }
    res.json({ accepted: true, messageId: out.messageId });
});
settingsRouter.get('/analytics/overview', async (req, res) => {
    const db = getDb();
    const userId = req.user.id;
    const countryFilter = String(req.query.country ?? '').trim();
    const productFilter = String(req.query.product ?? '').trim().toLowerCase();
    const providerFilter = String(req.query.provider ?? '').trim();
    const allBuyers = await db.query('SELECT * FROM buyers WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
    const buyers = allBuyers.filter((b) => {
        if (countryFilter && b.country !== countryFilter)
            return false;
        if (productFilter &&
            !b.product_relevance.toLowerCase().includes(productFilter)) {
            return false;
        }
        if (providerFilter && b.provider_source !== providerFilter)
            return false;
        return true;
    });
    const campaigns = await db.query('SELECT * FROM campaigns WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
    const searches = await db.query('SELECT duplicates_removed, new_unique, contacts_enriched FROM search_history WHERE user_id = $1', [
        userId,
    ]);
    const activities = await db.query('SELECT * FROM activity_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [userId]);
    const contactsCountRow = await db.queryOne('SELECT COUNT(*) as cnt FROM buyer_contacts WHERE user_id = $1', [userId]);
    const duplicatesPrevented = searches.reduce((sum, s) => sum + Number(s.duplicates_removed ?? 0), 0);
    const kpis = {
        totalUniqueCompanies: buyers.length,
        newlyDiscovered: buyers.filter((b) => b.data_provenance === 'provider_api').length,
        emailsAvailable: buyers.filter((b) => Boolean(b.normalized_email)).length,
        validFormatEmails: buyers.filter((b) => ['Verified email', 'Provider-reported email', 'Format-valid email'].includes(b.email_status)).length,
        providerVerifiedEmails: buyers.filter((b) => b.email_status === 'Verified email').length,
        missingEmails: buyers.filter((b) => b.email_status === 'Missing email')
            .length,
        invalidEmails: buyers.filter((b) => b.email_status === 'Invalid email')
            .length,
        duplicatesPrevented,
        contactsEnriched: Number(contactsCountRow?.cnt ?? 0),
        outreachCampaigns: campaigns.length,
        smtpAccepted: campaigns
            .filter((c) => c.delivery_mode === 'smtp')
            .reduce((s, c) => s + Number(c.accepted_count ?? 0), 0),
        failedMessages: campaigns.reduce((s, c) => s + Number(c.failed_count ?? 0), 0),
    };
    const countBy = (items, getter) => {
        const map = new Map();
        for (const b of items) {
            const k = getter(b) || 'Unknown';
            map.set(k, (map.get(k) ?? 0) + 1);
        }
        return Array.from(map.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count);
    };
    const aggregations = {
        byCountry: countBy(buyers, (b) => b.country),
        byCategory: countBy(buyers, (b) => b.business_category),
        byProvider: countBy(buyers, (b) => b.provider_source),
        byCity: countBy(buyers, (b) => b.city ? `${b.city}, ${b.state || b.country}` : b.country).slice(0, 10),
        byEmailStatus: countBy(buyers, (b) => b.email_status),
        byClassification: countBy(buyers, (b) => b.classification),
        filterOptions: {
            countries: Array.from(new Set(allBuyers.map((b) => b.country).filter(Boolean))).sort(),
            providers: Array.from(new Set(allBuyers.map((b) => b.provider_source).filter(Boolean))).sort(),
        },
    };
    res.json({
        kpis,
        aggregations,
        buyers: buyers.slice(0, 10),
        campaigns,
        activities,
    });
});
// Development-only seed endpoint — strictly disabled in production
settingsRouter.post('/dev/seed', async (req, res) => {
    if (!config.allowDevSeed) {
        res.status(403).json({
            error: 'Development seed endpoint is disabled. Set ALLOW_DEV_SEED=true in non-production environments only.',
        });
        return;
    }
    const db = getDb();
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await db.execute(`INSERT INTO buyers (
      id, user_id, company_name, normalized_company_name, contact_name, designation,
      business_category, product_relevance, country, normalized_country, state, city, normalized_city,
      full_address, website, normalized_domain, email, normalized_email, email_status,
      phone, normalized_phone, phone_status, provider_source, data_provenance,
      classification, outreach_status, date_discovered, created_at, updated_at
    ) VALUES (
      $1, $2, 'Dev Test Sound Imports LLC', 'dev test sound imports', 'Test Buyer', 'Procurement',
      'Importer', 'Singing Bowls', 'United States', 'united states', 'Texas', 'Austin', 'austin',
      '100 Congress Ave, Austin, TX 78701', 'https://devsoundimports.example.com', 'devsoundimports.example.com',
      'buyer@devsoundimports.example.com', 'buyer@devsoundimports.example.com', 'Format-valid email',
      '+1 512-555-0100', '15125550100', 'Source-provided', 'Dev Seed', 'dev_seed',
      'Potential buyer', 'Not contacted', $3, $4, $5
    )`, [id, req.user.id, now, now, now]);
    res.status(201).json({ seededId: id });
});

import dotenv from 'dotenv';
import path from 'node:path';
dotenv.config();
export const config = {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 4000),
    corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    jwtSecret: process.env.JWT_SECRET ||
        (process.env.NODE_ENV === 'production'
            ? ''
            : 'dev-only-insecure-secret-change-in-production'),
    allowDevSeed: process.env.ALLOW_DEV_SEED === 'true' && process.env.NODE_ENV !== 'production',
    databaseUrl: process.env.DATABASE_URL ?? '',
    sqlitePath: process.env.SQLITE_PATH ?? path.resolve(process.cwd(), 'data', 'exportpilot.db'),
    overpassApiUrl: process.env.OVERPASS_API_URL ?? '',
    overpassFallbackUrl: process.env.OVERPASS_FALLBACK_URL ?? 'https://overpass.private.coffee/api/interpreter',
    nominatimBaseUrl: process.env.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org',
    serpApiKey: process.env.SERPAPI_API_KEY ?? '',
    googlePlacesApiKey: process.env.GOOGLE_PLACES_API_KEY ?? '',
    apolloApiKey: process.env.APOLLO_API_KEY ?? '',
    apifyApiToken: process.env.APIFY_API_TOKEN ?? '',
    apifyActorId: process.env.APIFY_ACTOR_ID || 'compass~crawler-google-places',
    apifyMaxRunCostUsd: Number(process.env.APIFY_MAX_RUN_COST_USD ?? 0.5),
    geminiApiKey: process.env.GEMINI_API_KEY ?? '',
    geminiModel: process.env.GEMINI_MODEL ?? 'gemini-2.5-flash',
    firecrawlApiKey: process.env.FIRECRAWL_API_KEY ?? '',
    smtp: {
        host: process.env.SMTP_HOST ?? '',
        port: Number(process.env.SMTP_PORT ?? 587),
        secure: process.env.SMTP_SECURE === 'true',
        user: process.env.SMTP_USER ?? '',
        password: process.env.SMTP_PASS || process.env.SMTP_PASSWORD || '',
        fromName: process.env.SMTP_FROM_NAME ?? '',
        fromEmail: process.env.SMTP_FROM_EMAIL ?? '',
        maxBatchSize: Number(process.env.SMTP_MAX_BATCH_SIZE ?? 25),
        rateDelayMs: Number(process.env.SMTP_RATE_DELAY_MS ?? 500),
        dailyLimit: Number(process.env.SMTP_DAILY_LIMIT ?? 50),
    },
    maxAttachmentSizeBytes: Number(process.env.MAX_ATTACHMENT_SIZE_MB ?? 10) * 1024 * 1024,
    uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? 'uploads'),
};
export function isSerpApiConfigured() {
    return Boolean(config.serpApiKey.trim());
}
export function isGoogleConfigured() {
    return Boolean(config.googlePlacesApiKey.trim());
}
export function isApolloConfigured() {
    return Boolean(config.apolloApiKey.trim());
}
export function isApifyConfigured() {
    return Boolean(config.apifyApiToken.trim() && config.apifyActorId.trim());
}
export function isFirecrawlConfigured() {
    return Boolean(config.firecrawlApiKey.trim());
}
export function isGeminiConfigured() {
    return Boolean(config.geminiApiKey.trim());
}
export function isSmtpConfigured() {
    return Boolean(config.smtp.host.trim() &&
        config.smtp.user.trim() &&
        config.smtp.password.trim());
}

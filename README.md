# ExportPilot – International Buyer Intelligence & Export CRM

**ExportPilot** is a full-stack B2B international buyer discovery, enrichment, deduplication, AI classification, and SMTP email outreach platform built for export businesses.

## Architecture Overview

- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS + Recharts + Lucide React + PapaParse
- **Backend API**: Node.js + Express + TypeScript (`server/src/`)
- **Database**: PostgreSQL / Supabase (`supabase/migrations/001_initial_schema.sql`) with automatic local SQLite (`node:sqlite`) fallback when `DATABASE_URL` is not set
- **Security**: JWT authentication, bcryptjs password hashing, Helmet security headers, CORS, rate limiting, Zod request validation, Multer file-type/size validation, and server-only API keys/SMTP credentials

---

## Implemented Modules & Provider Adapters

1. **Authentication & Sender Profiles (`/api/auth`)**
   - Account registration, login, session verification, and per-user configurable SMTP sender identity (no hardcoded fictional defaults).
2. **Real International Buyer Discovery (`/api/discovery`)**
   - Modular provider adapters in `server/src/providers/`:
     - **Google Places API (New)** (`googlePlaces.ts`): Text Search with field masks, Place ID, full address, city/state/country, website, phone, and Google Maps link.
     - **Apollo.io API** (`apollo.ts`): Organization search, company enrichment, and B2B contact/email discovery.
     - **Apify API** (`apify.ts`): Authorized actor run execution, status checks, and dataset retrieval.
     - **Provider Manager** (`providerManager.ts`): Multi-provider orchestration, short-lived request caching, quota/error handling, and `provider_logs` auditing.
   - Supports flexible location search (city → state → country expansion suggestions without silently changing the user's location) and optional browser geolocation bias.
   - **Maximum Results Selector**: `10`, `25`, `50`, `100`, `250`, `500` enforced across providers.
3. **Cross-Provider Deduplication & Search History (`/api/buyers`, `server/src/services/deduplication.ts`)**
   - Database-level unique indexes and server-side matching priority:
     1. Google Place ID / stable external ID
     2. Normalized website domain
     3. Normalized business email
     4. Normalized company name + country + city
     5. Normalized phone digits
   - Preserves source provenance (`buyer_sources`) and multiple contacts per company (`buyer_contacts`) without overwriting higher-quality existing data.
   - Permanent `search_history` tracking raw results, unique results, already-known companies, new unique buyers, and duplicates removed.
4. **Contact Enrichment & Email Validation (`server/src/services/enrichment.ts`)**
   - Apollo contact enrichment and optional robots-respecting business website contact-page research (never guesses emails).
   - Distinguishes `Verified email`, `Provider-reported email`, `Format-valid email`, `Unverified email`, `Invalid email`, and `Missing email`.
5. **Gemini AI Buyer Classification (`server/src/providers/gemini.ts`)**
   - Classifies existing sourced companies into business categories (`Importer`, `Wholesaler`, `Retailer`, `Distributor`, `Manufacturer`, `Wellness store`, `Meditation studio`, `Home decor showroom`, `Other`) and relevance tiers (`Relevant buyer`, `Potential buyer`, `Low relevance`, `Individual`, `Unclassified`) with confidence and reasoning, plus manual override.
6. **Real SMTP Outreach Studio & Attachments (`/api/campaigns`, `server/src/services/smtp.ts`)**
   - Real individual & bulk SMTP email delivery via Nodemailer (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`).
   - Validates recipients, excludes invalid/missing/duplicate/suppressed emails, enforces batch limits, and requires explicit user confirmation before dispatch.
   - Supports real file uploads (`PDF`, `PNG`, `JPG`, `JPEG`, `WEBP`) with MIME/extension/size validation.
   - Includes an explicit **Simulated Test Mode** for testing without sending real emails.
7. **Reports, Overview & Integration Settings (`/api/settings`)**
   - All KPIs and Recharts visualizations are computed directly from database records (no hardcoded statistics or dummy seed buyers in production).
   - Provider health cards with live **Test Connection** endpoints and **Send Live SMTP Test Email**.

---

## Setup Instructions

### 1. Prerequisites
- Node.js 22+ and npm
- Optional: PostgreSQL or Supabase project (`DATABASE_URL`)
- Optional: API keys for Google Places, Apollo, Apify, Gemini, and SMTP credentials

### 2. Environment Configuration
Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

See `.env.example` for all supported variables (`JWT_SECRET`, `DATABASE_URL`, `GOOGLE_PLACES_API_KEY`, `APOLLO_API_KEY`, `APIFY_API_TOKEN`, `APIFY_ACTOR_ID`, `GEMINI_API_KEY`, `SMTP_*`). Never expose secrets in `VITE_*` variables.

### 3. Database Migration (PostgreSQL / Supabase)
If using PostgreSQL or Supabase, run the migration file in your database:

```bash
psql "$DATABASE_URL" -f supabase/migrations/001_initial_schema.sql
```

*(If `DATABASE_URL` is omitted in local development, ExportPilot automatically initializes a local SQLite database at `data/exportpilot.db`.)*

### 4. Local Development

```bash
npm install
npm run dev:all
```

- Frontend: `http://localhost:5173` (proxies `/api` to `http://localhost:4000`)
- Backend API: `http://localhost:4000`

### 5. Production Build & Tests

```bash
# Run automated backend & service tests
npm test

# Build frontend (dist/) and backend (dist-server/)
npm run build
npm run build:server

# Start compiled backend server
npm run start:server
```

---

## Integration Status

- **Working without external credentials**: Authentication & JWT sessions, PostgreSQL/SQLite persistence, Buyer Database CRUD, CSV import/export, cross-provider deduplication, duplicate merging, email syntax validation, suppression list, attachment validation, campaign history, and Simulated Test Mode.
- **Awaiting credentials (`.env`) for live external execution**:
  - Google Places API (`GOOGLE_PLACES_API_KEY`)
  - Apollo.io API (`APOLLO_API_KEY`)
  - Apify API (`APIFY_API_TOKEN`, `APIFY_ACTOR_ID`)
  - Gemini AI (`GEMINI_API_KEY`)
  - SMTP Email Delivery (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`)

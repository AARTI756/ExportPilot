-- ExportPilot Production PostgreSQL / Supabase Migration
-- 001_initial_schema.sql

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users & Authentication
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  company_name TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Sender Profiles (configurable per user, no hardcoded fictional defaults)
CREATE TABLE IF NOT EXISTS sender_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL DEFAULT '',
  sender_email TEXT NOT NULL DEFAULT '',
  company_name TEXT NOT NULL DEFAULT '',
  reply_to TEXT DEFAULT '',
  signature TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id)
);

-- 3. Search History
CREATE TABLE IF NOT EXISTS search_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product TEXT NOT NULL,
  keywords TEXT DEFAULT '',
  country TEXT NOT NULL,
  state TEXT DEFAULT '',
  city TEXT DEFAULT '',
  postal_code TEXT DEFAULT '',
  category TEXT DEFAULT '',
  radius_km INTEGER,
  max_results INTEGER NOT NULL DEFAULT 25,
  providers_used JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_raw INTEGER NOT NULL DEFAULT 0,
  unique_found INTEGER NOT NULL DEFAULT 0,
  already_known INTEGER NOT NULL DEFAULT 0,
  new_unique INTEGER NOT NULL DEFAULT 0,
  duplicates_removed INTEGER NOT NULL DEFAULT 0,
  failed_saves INTEGER NOT NULL DEFAULT 0,
  locations_searched JSONB NOT NULL DEFAULT '[]'::jsonb,
  contacts_enriched INTEGER NOT NULL DEFAULT 0,
  no_email_count INTEGER NOT NULL DEFAULT 0,
  provider_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Companies / Buyers (Database-level uniqueness for deduplication)
CREATE TABLE IF NOT EXISTS buyers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id TEXT,
  osm_id TEXT,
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
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  website TEXT DEFAULT '',
  normalized_domain TEXT DEFAULT '',
  email TEXT DEFAULT '',
  normalized_email TEXT DEFAULT '',
  email_status TEXT NOT NULL DEFAULT 'Missing email'
    CHECK (email_status IN ('Verified email', 'Provider-reported email', 'Format-valid email', 'Unverified email', 'Invalid email', 'Missing email')),
  phone TEXT DEFAULT '',
  normalized_phone TEXT DEFAULT '',
  phone_status TEXT NOT NULL DEFAULT 'Missing'
    CHECK (phone_status IN ('Independently verified', 'Source-provided', 'Missing')),
  provider_source TEXT NOT NULL DEFAULT 'Manual Entry',
  source_url TEXT DEFAULT '',
  data_provenance TEXT NOT NULL DEFAULT 'manual',
  verification_status TEXT NOT NULL DEFAULT 'Unverified',
  location_verification_status TEXT NOT NULL DEFAULT 'Unverified',
  website_verification_status TEXT NOT NULL DEFAULT 'Unverified',
  classification TEXT NOT NULL DEFAULT 'Unclassified',
  classification_confidence REAL,
  relevance_score INTEGER,
  classification_reasoning TEXT DEFAULT '',
  classification_evidence TEXT DEFAULT '',
  classification_missing_info TEXT DEFAULT '',
  classification_source TEXT DEFAULT 'unclassified',
  search_id UUID REFERENCES search_history(id) ON DELETE SET NULL,
  outreach_status TEXT NOT NULL DEFAULT 'Not contacted',
  notes TEXT DEFAULT '',
  date_discovered TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  date_last_enriched TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_buyers_user_place_id
  ON buyers (user_id, place_id) WHERE place_id IS NOT NULL AND place_id <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_buyers_user_osm_id
  ON buyers (user_id, osm_id) WHERE osm_id IS NOT NULL AND osm_id <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_buyers_user_domain
  ON buyers (user_id, normalized_domain) WHERE normalized_domain IS NOT NULL AND normalized_domain <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_buyers_user_email
  ON buyers (user_id, normalized_email) WHERE normalized_email IS NOT NULL AND normalized_email <> '';

CREATE INDEX IF NOT EXISTS idx_buyers_company_loc
  ON buyers (user_id, normalized_company_name, normalized_country, normalized_city);

-- 5. Multiple Contacts per Company
CREATE TABLE IF NOT EXISTS buyer_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_name TEXT NOT NULL DEFAULT '',
  designation TEXT DEFAULT '',
  email TEXT DEFAULT '',
  normalized_email TEXT DEFAULT '',
  email_status TEXT NOT NULL DEFAULT 'Missing email',
  phone TEXT DEFAULT '',
  phone_status TEXT NOT NULL DEFAULT 'Missing',
  provider_source TEXT NOT NULL DEFAULT 'Manual Entry',
  source_url TEXT DEFAULT '',
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE
);

-- 6. Source & Enrichment Provenance History
CREATE TABLE IF NOT EXISTS buyer_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id UUID NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  external_id TEXT DEFAULT '',
  source_url TEXT DEFAULT '',
  raw_payload JSONB,
  fields_provided JSONB NOT NULL DEFAULT '[]'::jsonb,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Duplicate Review Groups
CREATE TABLE IF NOT EXISTS duplicate_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_type TEXT NOT NULL,
  match_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  buyer_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Merged', 'Dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Email Suppression / Unsubscribe List
CREATE TABLE IF NOT EXISTS suppression_list (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  normalized_email TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'Unsubscribed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, normalized_email)
);

-- 9. Campaigns & Recipients
CREATE TABLE IF NOT EXISTS campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  product_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  sender_name TEXT DEFAULT '',
  sender_email TEXT DEFAULT '',
  delivery_mode TEXT NOT NULL DEFAULT 'smtp' CHECK (delivery_mode IN ('smtp', 'simulated_test')),
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Sending', 'Completed', 'Failed', 'Simulated Test')),
  recipient_count INTEGER NOT NULL DEFAULT 0,
  accepted_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  invalid_count INTEGER NOT NULL DEFAULT 0,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS campaign_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  buyer_id UUID REFERENCES buyers(id) ON DELETE SET NULL,
  company_name TEXT NOT NULL,
  contact_name TEXT DEFAULT '',
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'SMTP Accepted', 'Failed', 'Invalid / Excluded', 'Suppressed', 'Simulated Test')),
  message_id TEXT DEFAULT '',
  error_message TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Provider Request Logs (quota & diagnostics)
CREATE TABLE IF NOT EXISTS provider_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('success', 'error', 'quota_exceeded', 'not_configured')),
  latency_ms INTEGER DEFAULT 0,
  error_message TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Activity Logs
CREATE TABLE IF NOT EXISTS activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

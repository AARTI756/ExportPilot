-- Migration 002: Website intelligence evidence & buyer verification fields
ALTER TABLE buyers
  ADD COLUMN IF NOT EXISTS website_investigation_status TEXT NOT NULL DEFAULT 'Not investigated',
  ADD COLUMN IF NOT EXISTS product_relevance_label TEXT NOT NULL DEFAULT 'Unverified',
  ADD COLUMN IF NOT EXISTS importer_evidence_label TEXT NOT NULL DEFAULT 'Unverified',
  ADD COLUMN IF NOT EXISTS last_investigated_at TEXT;

CREATE TABLE IF NOT EXISTS buyer_evidence (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  evidence_type TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  provider_name TEXT NOT NULL DEFAULT 'Firecrawl',
  confidence DOUBLE PRECISION,
  verification_status TEXT NOT NULL DEFAULT 'Unverified',
  raw_excerpt TEXT DEFAULT '',
  retrieved_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_buyer_evidence_buyer_user
  ON buyer_evidence (buyer_id, user_id);

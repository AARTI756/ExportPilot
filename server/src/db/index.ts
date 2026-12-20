import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import { config } from '../config.js';

export interface DbClient {
  dialect: 'postgres' | 'sqlite';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<{ rowCount: number }>;
  healthCheck(): Promise<{ ok: boolean; dialect: string; error?: string }>;
  close(): Promise<void>;
}

const SQLITE_SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  company_name TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sender_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  sender_name TEXT NOT NULL DEFAULT '',
  sender_email TEXT NOT NULL DEFAULT '',
  company_name TEXT NOT NULL DEFAULT '',
  reply_to TEXT DEFAULT '',
  signature TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS search_history (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product TEXT NOT NULL,
  keywords TEXT DEFAULT '',
  country TEXT NOT NULL,
  state TEXT DEFAULT '',
  city TEXT DEFAULT '',
  postal_code TEXT DEFAULT '',
  category TEXT DEFAULT '',
  radius_km INTEGER,
  max_results INTEGER NOT NULL DEFAULT 25,
  providers_used TEXT NOT NULL DEFAULT '[]',
  total_raw INTEGER NOT NULL DEFAULT 0,
  unique_found INTEGER NOT NULL DEFAULT 0,
  already_known INTEGER NOT NULL DEFAULT 0,
  new_unique INTEGER NOT NULL DEFAULT 0,
  duplicates_removed INTEGER NOT NULL DEFAULT 0,
  failed_saves INTEGER NOT NULL DEFAULT 0,
  locations_searched TEXT NOT NULL DEFAULT '[]',
  contacts_enriched INTEGER NOT NULL DEFAULT 0,
  no_email_count INTEGER NOT NULL DEFAULT 0,
  provider_errors TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS buyers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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
  latitude REAL,
  longitude REAL,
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
  location_verification_status TEXT NOT NULL DEFAULT 'Unverified',
  website_verification_status TEXT NOT NULL DEFAULT 'Unverified',
  classification TEXT NOT NULL DEFAULT 'Unclassified',
  classification_confidence REAL,
  relevance_score INTEGER,
  classification_reasoning TEXT DEFAULT '',
  classification_evidence TEXT DEFAULT '',
  classification_missing_info TEXT DEFAULT '',
  classification_source TEXT DEFAULT 'unclassified',
  search_id TEXT REFERENCES search_history(id) ON DELETE SET NULL,
  outreach_status TEXT NOT NULL DEFAULT 'Not contacted',
  notes TEXT DEFAULT '',
  date_discovered TEXT NOT NULL,
  date_last_enriched TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS buyer_contacts (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_name TEXT NOT NULL DEFAULT '',
  designation TEXT DEFAULT '',
  email TEXT DEFAULT '',
  normalized_email TEXT DEFAULT '',
  email_status TEXT NOT NULL DEFAULT 'Missing email',
  phone TEXT DEFAULT '',
  phone_status TEXT NOT NULL DEFAULT 'Missing',
  provider_source TEXT NOT NULL DEFAULT 'Manual Entry',
  source_url TEXT DEFAULT '',
  retrieved_at TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS buyer_sources (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  external_id TEXT DEFAULT '',
  source_url TEXT DEFAULT '',
  raw_payload TEXT,
  fields_provided TEXT NOT NULL DEFAULT '[]',
  retrieved_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS duplicate_groups (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_type TEXT NOT NULL,
  match_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  buyer_ids TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'Pending',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppression_list (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  normalized_email TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'Unsubscribed',
  created_at TEXT NOT NULL,
  UNIQUE(user_id, normalized_email)
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  product_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  sender_name TEXT DEFAULT '',
  sender_email TEXT DEFAULT '',
  delivery_mode TEXT NOT NULL DEFAULT 'smtp',
  status TEXT NOT NULL DEFAULT 'Draft',
  recipient_count INTEGER NOT NULL DEFAULT 0,
  accepted_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  invalid_count INTEGER NOT NULL DEFAULT 0,
  attachments TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  sent_at TEXT
);

CREATE TABLE IF NOT EXISTS campaign_recipients (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  buyer_id TEXT REFERENCES buyers(id) ON DELETE SET NULL,
  company_name TEXT NOT NULL,
  contact_name TEXT DEFAULT '',
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  message_id TEXT DEFAULT '',
  error_message TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  provider TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  status TEXT NOT NULL,
  latency_ms INTEGER DEFAULT 0,
  error_message TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS buyer_evidence (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL REFERENCES buyers(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  evidence_type TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  source_url TEXT NOT NULL DEFAULT '',
  provider_name TEXT NOT NULL DEFAULT 'Firecrawl',
  confidence REAL,
  verification_status TEXT NOT NULL DEFAULT 'Unverified',
  raw_excerpt TEXT DEFAULT '',
  retrieved_at TEXT NOT NULL
);
`;

function convertPgPlaceholdersToSqlite(sql: string): string {
  return sql.replace(/\$\d+/g, '?');
}

function normalizeSqliteParams(params: unknown[] = []): (string | number | null | Uint8Array)[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (p instanceof Date) return p.toISOString();
    if (typeof p === 'object' && p !== null && !(p instanceof Uint8Array)) {
      return JSON.stringify(p);
    }
    return p as string | number | null | Uint8Array;
  });
}

let cachedDb: DbClient | null = null;

function runSqliteMigrations(sqlite: DatabaseSync): void {
  // 1. Ensure all tables exist
  sqlite.exec(SQLITE_SCHEMA);

  // 2. Safely add any missing columns to existing tables BEFORE creating indexes
  const existingBuyerCols = new Set(
    (sqlite.prepare('PRAGMA table_info(buyers)').all() as { name: string }[]).map(
      (c) => c.name
    )
  );

  const buyerColumnMigrations: [string, string][] = [
    ['place_id', 'ALTER TABLE buyers ADD COLUMN place_id TEXT'],
    ['osm_id', 'ALTER TABLE buyers ADD COLUMN osm_id TEXT'],
    ['external_id', 'ALTER TABLE buyers ADD COLUMN external_id TEXT'],
    ['latitude', 'ALTER TABLE buyers ADD COLUMN latitude REAL'],
    ['longitude', 'ALTER TABLE buyers ADD COLUMN longitude REAL'],
    ['relevance_score', 'ALTER TABLE buyers ADD COLUMN relevance_score INTEGER'],
    ['classification_evidence', "ALTER TABLE buyers ADD COLUMN classification_evidence TEXT DEFAULT ''"],
    ['classification_missing_info', "ALTER TABLE buyers ADD COLUMN classification_missing_info TEXT DEFAULT ''"],
    ['location_verification_status', "ALTER TABLE buyers ADD COLUMN location_verification_status TEXT NOT NULL DEFAULT 'Unverified'"],
    ['website_verification_status', "ALTER TABLE buyers ADD COLUMN website_verification_status TEXT NOT NULL DEFAULT 'Unverified'"],
    ['website_investigation_status', "ALTER TABLE buyers ADD COLUMN website_investigation_status TEXT NOT NULL DEFAULT 'Not investigated'"],
    ['product_relevance_label', "ALTER TABLE buyers ADD COLUMN product_relevance_label TEXT NOT NULL DEFAULT 'Unverified'"],
    ['importer_evidence_label', "ALTER TABLE buyers ADD COLUMN importer_evidence_label TEXT NOT NULL DEFAULT 'Unverified'"],
    ['last_investigated_at', 'ALTER TABLE buyers ADD COLUMN last_investigated_at TEXT'],
  ];

  for (const [col, ddl] of buyerColumnMigrations) {
    if (!existingBuyerCols.has(col)) {
      sqlite.exec(ddl);
    }
  }

  const existingHistoryCols = new Set(
    (sqlite.prepare('PRAGMA table_info(search_history)').all() as { name: string }[]).map(
      (c) => c.name
    )
  );
  if (!existingHistoryCols.has('failed_saves')) {
    sqlite.exec('ALTER TABLE search_history ADD COLUMN failed_saves INTEGER NOT NULL DEFAULT 0');
  }
  if (!existingHistoryCols.has('locations_searched')) {
    sqlite.exec("ALTER TABLE search_history ADD COLUMN locations_searched TEXT NOT NULL DEFAULT '[]'");
  }

  // 3. Create indexes AFTER all columns are guaranteed to exist
  sqlite.exec(`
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
    CREATE INDEX IF NOT EXISTS idx_buyer_evidence_buyer_user
      ON buyer_evidence (buyer_id, user_id);
  `);
}

export function createSqliteDb(sqliteFilePath: string): DbClient {
  if (sqliteFilePath !== ':memory:') {
    fs.mkdirSync(path.dirname(sqliteFilePath), { recursive: true });
  }
  const sqlite = new DatabaseSync(sqliteFilePath);
  runSqliteMigrations(sqlite);

  return {
    dialect: 'sqlite',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = sqlite.prepare(convertPgPlaceholdersToSqlite(sql));
      const rows = stmt.all(...normalizeSqliteParams(params));
      return rows as T[];
    },
    async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
      const stmt = sqlite.prepare(convertPgPlaceholdersToSqlite(sql));
      const row = stmt.get(...normalizeSqliteParams(params));
      return (row as T | undefined) ?? null;
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ rowCount: number }> {
      const stmt = sqlite.prepare(convertPgPlaceholdersToSqlite(sql));
      const res = stmt.run(...normalizeSqliteParams(params));
      return { rowCount: Number(res.changes ?? 0) };
    },
    async healthCheck() {
      try {
        sqlite.prepare('SELECT 1').get();
        return { ok: true, dialect: 'sqlite' };
      } catch (err) {
        return {
          ok: false,
          dialect: 'sqlite',
          error: err instanceof Error ? err.message : 'SQLite error',
        };
      }
    },
    async close() {
      sqlite.close();
    },
  };
}

export function createPostgresDb(databaseUrl: string): DbClient {
  const pool = new Pool({ connectionString: databaseUrl });

  return {
    dialect: 'postgres',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await pool.query(sql, params);
      return res.rows as T[];
    },
    async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
      const res = await pool.query(sql, params);
      return (res.rows[0] as T | undefined) ?? null;
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ rowCount: number }> {
      const res = await pool.query(sql, params);
      return { rowCount: res.rowCount ?? 0 };
    },
    async healthCheck() {
      try {
        await pool.query('SELECT 1');
        return { ok: true, dialect: 'postgres' };
      } catch (err) {
        return {
          ok: false,
          dialect: 'postgres',
          error: err instanceof Error ? err.message : 'Postgres connection error',
        };
      }
    },
    async close() {
      await pool.end();
    },
  };
}

export function getDb(): DbClient {
  if (cachedDb) return cachedDb;
  if (config.databaseUrl) {
    cachedDb = createPostgresDb(config.databaseUrl);
  } else {
    cachedDb = createSqliteDb(config.sqlitePath);
  }
  return cachedDb;
}

export function setDbForTesting(db: DbClient | null): void {
  cachedDb = db;
}

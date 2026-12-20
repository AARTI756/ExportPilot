import crypto from 'node:crypto';
import { getDb } from '../db/index.js';
import { searchSerpApi } from './serpapi.js';
import { searchOsmWithAutoExpansion, type OsmExpansionStep } from './osmOverpass.js';
import { searchGooglePlaces } from './googlePlaces.js';
import { searchApollo } from './apollo.js';
import { searchApify } from './apify.js';
import type {
  DirectoryListingItem,
  DiscoveredCompanyCandidate,
  ProviderName,
  ProviderSearchError,
  ProviderSearchResult,
  RejectedDiscoveryItem,
  SearchQueryInput,
} from './types.js';

export type ProviderExecutor = (
  input: SearchQueryInput,
  limit: number
) => Promise<
  ProviderSearchResult & {
    locationsSearched?: OsmExpansionStep[];
    coverageCounts?: { city: number; state: number; country: number };
  }
>;

const DEFAULT_EXECUTORS: Record<string, ProviderExecutor> = {
  serpapi: searchSerpApi,
  osm_overpass: (input, limit) => searchOsmWithAutoExpansion(input, limit, 5),
  google_places: searchGooglePlaces,
  apollo: searchApollo,
  apify: searchApify,
};

// Simple short-lived request cache to avoid repeating identical API calls unnecessarily
const requestCache = new Map<
  string,
  { timestamp: number; candidates: DiscoveredCompanyCandidate[]; errors: ProviderSearchError[] }
>();
const CACHE_TTL_MS = 5 * 60 * 1000;

export function clearProviderCache(): void {
  requestCache.clear();
}

export interface ProviderExecutionStat {
  key: string;
  provider: string;
  status:
    | 'Success'
    | 'Partial success'
    | 'Temporarily unavailable'
    | 'Rate limited'
    | 'Failed'
    | 'Empty';
  candidatesFound: number;
  executionTimeMs: number;
  fromCache?: boolean;
  error?: string;
}

export async function runDiscoveryAcrossProviders(
  userId: string,
  input: SearchQueryInput,
  executors: Record<string, ProviderExecutor> = DEFAULT_EXECUTORS
): Promise<{
  candidates: DiscoveredCompanyCandidate[];
  directories: DirectoryListingItem[];
  rejectedResults: RejectedDiscoveryItem[];
  errors: ProviderSearchError[];
  providersAttempted: string[];
  providerStats: ProviderExecutionStat[];
  locationsSearched: OsmExpansionStep[];
  coverageCounts: { city: number; state: number; country: number };
  fromCache: boolean;
}> {
  const maxResults = Math.max(1, Math.min(500, input.maxResults));
  const selectedProviders = (
    input.providers.length > 0 ? input.providers : (['serpapi', 'apify'] as ProviderName[])
  ).filter((p) => p in executors);

  const cacheKey = JSON.stringify({
    product: input.product.trim().toLowerCase(),
    keywords: (input.keywords ?? '').trim().toLowerCase(),
    country: input.country.trim().toLowerCase(),
    state: (input.state ?? '').trim().toLowerCase(),
    city: (input.city ?? '').trim().toLowerCase(),
    postalCode: (input.postalCode ?? '').trim().toLowerCase(),
    category: (input.category ?? '').trim().toLowerCase(),
    maxResults,
    providers: [...selectedProviders].sort(),
    allowBroader: input.allowBroaderLocation !== false,
  });

  const cached = requestCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return {
      candidates: cached.candidates,
      directories: [],
      rejectedResults: [],
      errors: cached.errors,
      providersAttempted: selectedProviders,
      providerStats: selectedProviders.map((k) => ({
        key: k,
        provider: k,
        status: 'Success' as const,
        candidatesFound: cached.candidates.length,
        executionTimeMs: 0,
        fromCache: true,
      })),
      locationsSearched: [],
      coverageCounts: { city: 0, state: 0, country: 0 },
      fromCache: true,
    };
  }

  const db = getDb();
  const allCandidates: DiscoveredCompanyCandidate[] = [];
  const directories: DirectoryListingItem[] = [];
  const rejectedResults: RejectedDiscoveryItem[] = [];
  const errors: ProviderSearchError[] = [];
  const providerStats: ProviderExecutionStat[] = [];
  const locationsSearched: OsmExpansionStep[] = [];
  const coverageCounts = { city: 0, state: 0, country: 0 };

  for (const providerKey of selectedProviders) {
    const remaining = maxResults - allCandidates.length;
    if (remaining <= 0) break;

    const startedAt = Date.now();
    const executor = executors[providerKey];
    let result: ProviderSearchResult & {
      locationsSearched?: OsmExpansionStep[];
      coverageCounts?: { city: number; state: number; country: number };
    };
    try {
      result = await executor(input, remaining);
    } catch (err) {
      result = {
        provider: providerKey,
        candidates: [],
        error: {
          provider: providerKey,
          code: 'api_error',
          message: err instanceof Error ? err.message : 'Provider execution failed',
        },
      };
    }
    const latency = Date.now() - startedAt;

    let mappedStatus: ProviderExecutionStat['status'] = 'Empty';
    if (result.error) {
      if (result.candidates.length > 0) {
        mappedStatus = 'Partial success';
      } else if (result.error.code === 'quota_exceeded') {
        mappedStatus = 'Rate limited';
      } else if (
        /timed out|unavailable|502|503|504|network/i.test(result.error.message)
      ) {
        mappedStatus = 'Temporarily unavailable';
      } else {
        mappedStatus = 'Failed';
      }
    } else if (result.candidates.length > 0) {
      mappedStatus = 'Success';
    }

    providerStats.push({
      key: providerKey,
      provider: result.provider,
      status: mappedStatus,
      candidatesFound: result.candidates.length,
      executionTimeMs: latency,
      fromCache: false,
      error: result.error?.message,
    });

    if (result.directories) {
      directories.push(...result.directories);
    }
    if (result.rejectedResults) {
      rejectedResults.push(...result.rejectedResults);
    }

    if (result.locationsSearched) {
      locationsSearched.push(...result.locationsSearched);
    }
    if (result.coverageCounts) {
      coverageCounts.city += result.coverageCounts.city;
      coverageCounts.state += result.coverageCounts.state;
      coverageCounts.country += result.coverageCounts.country;
    }

    if (result.error) {
      errors.push(result.error);
      await db.execute(
        `INSERT INTO provider_logs (id, user_id, provider, endpoint, status, latency_ms, error_message, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          crypto.randomUUID(),
          userId,
          result.provider,
          'discovery_search',
          result.error.code === 'quota_exceeded'
            ? 'quota_exceeded'
            : result.error.code === 'not_configured'
            ? 'not_configured'
            : 'error',
          latency,
          result.error.message,
          new Date().toISOString(),
        ]
      );
    } else {
      await db.execute(
        `INSERT INTO provider_logs (id, user_id, provider, endpoint, status, latency_ms, error_message, created_at)
         VALUES ($1, $2, $3, $4, 'success', $5, '', $6)`,
        [
          crypto.randomUUID(),
          userId,
          result.provider,
          'discovery_search',
          latency,
          new Date().toISOString(),
        ]
      );
    }

    for (const candidate of result.candidates) {
      if (allCandidates.length >= maxResults) break;
      allCandidates.push(candidate);
    }
  }

  if (errors.length === 0 && allCandidates.length > 0) {
    requestCache.set(cacheKey, {
      timestamp: Date.now(),
      candidates: allCandidates,
      errors,
    });
  }

  return {
    candidates: allCandidates.slice(0, maxResults),
    directories,
    rejectedResults,
    errors,
    providersAttempted: selectedProviders,
    providerStats,
    locationsSearched,
    coverageCounts,
    fromCache: false,
  };
}

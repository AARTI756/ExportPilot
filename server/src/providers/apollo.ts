import { config, isApolloConfigured } from '../config.js';
import type {
  DiscoveredCompanyCandidate,
  ProviderHealthStatus,
  ProviderSearchResult,
  SearchQueryInput,
} from './types.js';

interface ApolloOrg {
  id?: string;
  name?: string;
  website_url?: string;
  primary_domain?: string;
  phone?: string;
  city?: string;
  state?: string;
  country?: string;
  street_address?: string;
  postal_code?: string;
  industry?: string;
  linkedin_url?: string;
}

interface ApolloPerson {
  id?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  title?: string;
  email?: string;
  email_status?: string;
  organization?: ApolloOrg;
  phone_numbers?: { raw_number?: string; sanitized_number?: string }[];
}

interface ApolloSearchResponse {
  organizations?: ApolloOrg[];
  accounts?: ApolloOrg[];
  people?: ApolloPerson[];
  error?: string;
  message?: string;
}

export async function searchApollo(
  input: SearchQueryInput,
  limit: number
): Promise<ProviderSearchResult> {
  if (!isApolloConfigured()) {
    return {
      provider: 'Apollo',
      candidates: [],
      error: {
        provider: 'Apollo',
        code: 'not_configured',
        message:
          'APOLLO_API_KEY is not configured in server environment variables.',
      },
    };
  }

  const locationString = [input.city, input.state, input.country]
    .filter((v) => v && v.trim())
    .join(', ');
  const keywordTags = [input.product, input.keywords, input.category]
    .filter((v) => v && v.trim());

  const candidates: DiscoveredCompanyCandidate[] = [];
  let page = 1;

  try {
    while (candidates.length < limit && page <= 5) {
      const perPage = Math.min(25, limit - candidates.length);
      const response = await fetch(
        'https://api.apollo.io/api/v1/mixed_companies/search',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': config.apolloApiKey,
          },
          body: JSON.stringify({
            q_organization_keyword_tags: keywordTags,
            organization_locations: locationString ? [locationString] : undefined,
            page,
            per_page: perPage,
          }),
        }
      );

      const data = (await response.json()) as ApolloSearchResponse;
      if (!response.ok) {
        const msg = data.message ?? data.error ?? `Apollo HTTP ${response.status}`;
        const code =
          response.status === 429
            ? 'quota_exceeded'
            : response.status === 401 || response.status === 403
            ? 'auth_error'
            : 'api_error';
        return {
          provider: 'Apollo',
          candidates,
          error: { provider: 'Apollo', code, message: msg },
        };
      }

      const orgs = data.organizations ?? data.accounts ?? [];
      if (orgs.length === 0) break;

      const now = new Date().toISOString();
      for (const org of orgs) {
        if (candidates.length >= limit) break;
        const website =
          org.website_url ||
          (org.primary_domain ? `https://${org.primary_domain}` : '');
        const address = [org.street_address, org.city, org.state, org.country]
          .filter(Boolean)
          .join(', ');
        candidates.push({
          externalId: org.id,
          companyName: org.name ?? 'Unnamed Organization',
          businessCategory: input.category || org.industry || 'Other',
          productRelevance: input.product,
          country: org.country ?? input.country,
          state: org.state ?? input.state ?? '',
          city: org.city ?? input.city ?? '',
          fullAddress: address,
          postalCode: org.postal_code ?? '',
          website,
          email: '',
          emailProviderReported: false,
          emailProviderVerified: false,
          phone: org.phone ?? '',
          phoneProviderVerified: false,
          providerSource: 'Apollo',
          sourceUrl: org.linkedin_url ?? website,
          rawPayload: org,
          fieldsProvided: ['companyName', ...(website ? ['website'] : []), ...(org.phone ? ['phone'] : [])],
          retrievedAt: now,
        });
      }

      if (orgs.length < perPage) break;
      page += 1;
    }

    return { provider: 'Apollo', candidates };
  } catch (err) {
    return {
      provider: 'Apollo',
      candidates,
      error: {
        provider: 'Apollo',
        code: 'api_error',
        message:
          err instanceof Error ? err.message : 'Network error calling Apollo API',
      },
    };
  }
}

const apolloEnrichCache = new Map<
  string,
  {
    contacts: {
      contactName: string;
      designation: string;
      email: string;
      emailVerified: boolean;
      phone: string;
      sourceUrl: string;
    }[];
    expiresAt: number;
  }
>();

export function clearApolloEnrichCache(): void {
  apolloEnrichCache.clear();
}

export async function enrichCompanyWithApollo(domain: string, companyName: string): Promise<{
  contacts: {
    contactName: string;
    designation: string;
    email: string;
    emailVerified: boolean;
    phone: string;
    sourceUrl: string;
  }[];
  error?: string;
}> {
  if (!isApolloConfigured()) {
    return { contacts: [], error: 'APOLLO_API_KEY is not configured' };
  }

  const cacheKey = `${domain.toLowerCase()}::${companyName.toLowerCase()}`;
  const cached = apolloEnrichCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { contacts: cached.contacts };
  }

  try {
    const response = await fetch(
      'https://api.apollo.io/api/v1/mixed_people/search',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apolloApiKey,
        },
        body: JSON.stringify({
          q_organization_domains: domain ? [domain] : undefined,
          q_keywords: domain ? undefined : companyName,
          person_titles: [
            'buyer',
            'purchasing',
            'procurement',
            'merchandising',
            'import',
            'owner',
            'director',
            'founder',
          ],
          per_page: 5,
        }),
        signal: AbortSignal.timeout(12000),
      }
    );

    const data = (await response.json().catch(() => ({}))) as ApolloSearchResponse;
    if (!response.ok) {
      const msg =
        response.status === 403
          ? 'Apollo API access or work-email entitlement restricted on current plan.'
          : response.status === 429
          ? 'Apollo free credit or rate limit reached.'
          : data.message ?? data.error ?? `Apollo HTTP ${response.status}`;
      return {
        contacts: [],
        error: msg,
      };
    }

    const contacts = (data.people ?? []).map((p) => ({
      contactName:
        p.name || [p.first_name, p.last_name].filter(Boolean).join(' ') || '',
      designation: p.title ?? '',
      email: p.email ?? '',
      emailVerified: p.email_status === 'verified',
      phone: p.phone_numbers?.[0]?.sanitized_number ?? p.phone_numbers?.[0]?.raw_number ?? '',
      sourceUrl: 'https://app.apollo.io',
    }));

    apolloEnrichCache.set(cacheKey, {
      contacts,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });

    return { contacts };
  } catch (err) {
    return {
      contacts: [],
      error: err instanceof Error ? err.message : 'Apollo enrichment failed',
    };
  }
}

export async function testApolloConnection(): Promise<ProviderHealthStatus> {
  const now = new Date().toISOString();
  if (!isApolloConfigured()) {
    return {
      provider: 'Apollo',
      configured: false,
      status: 'Not configured',
      message: 'Set APOLLO_API_KEY in .env to enable Apollo enrichment and contact discovery.',
      lastCheckedAt: now,
    };
  }

  try {
    const response = await fetch('https://api.apollo.io/api/v1/auth/health', {
      headers: { 'x-api-key': config.apolloApiKey },
    });
    if (!response.ok) {
      return {
        provider: 'Apollo',
        configured: true,
        status: 'Error',
        message: `Apollo authentication failed (HTTP ${response.status})`,
        lastCheckedAt: now,
      };
    }
    return {
      provider: 'Apollo',
      configured: true,
      status: 'Connected',
      message: 'Apollo API authenticated and ready.',
      lastCheckedAt: now,
      lastSuccessfulRequest: now,
    };
  } catch (err) {
    return {
      provider: 'Apollo',
      configured: true,
      status: 'Error',
      message: err instanceof Error ? err.message : 'Connection failed',
      lastCheckedAt: now,
    };
  }
}

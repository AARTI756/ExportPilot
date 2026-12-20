export type ProviderName =
  | 'serpapi'
  | 'osm_overpass'
  | 'google_places'
  | 'apollo'
  | 'apify'
  | 'manual'
  | 'csv'
  | 'website_research';

export interface SearchQueryInput {
  product: string;
  keywords?: string;
  country: string;
  state?: string;
  city?: string;
  postalCode?: string;
  category?: string;
  radiusKm?: number;
  maxResults: number;
  providers: ProviderName[];
  includePreviouslyDiscovered?: boolean;
  allowBroaderLocation?: boolean;
  userLat?: number;
  userLng?: number;
}

export interface DiscoveredCompanyCandidate {
  placeId?: string;
  osmId?: string;
  externalId?: string;
  companyName: string;
  contactName?: string;
  designation?: string;
  businessCategory: string;
  productRelevance: string;
  country: string;
  state: string;
  city: string;
  fullAddress: string;
  postalCode: string;
  latitude?: number;
  longitude?: number;
  website: string;
  email: string;
  emailProviderReported: boolean;
  emailProviderVerified: boolean;
  phone: string;
  phoneProviderVerified: boolean;
  providerSource: string;
  sourceUrl: string;
  prospectLabel?: string;
  prospectClassification?:
    | 'Potential Retail Buyer'
    | 'Potential Wholesaler / Distributor'
    | 'Verified Importer'
    | 'Directory / Marketplace'
    | 'Irrelevant';
  contactVerificationStatus?: 'Found' | 'Unverified' | 'Invalid' | 'Missing' | 'Review Required';
  locationVerificationStatus?: 'Verified' | 'Unverified' | 'Mismatch';
  websiteVerificationStatus?: 'Verified Domain' | 'Review Required' | 'Third-Party / Directory';
  emailDomainMismatch?: boolean;
  searchedLocation?: string;
  matchReason?: string;
  searchSnippet?: string;
  coverageLevel?: 'city' | 'state' | 'country';
  rawPayload?: unknown;
  fieldsProvided: string[];
  retrievedAt: string;
}

export interface ProviderSearchError {
  provider: string;
  code: 'not_configured' | 'quota_exceeded' | 'auth_error' | 'api_error';
  message: string;
}

export interface RejectedDiscoveryItem {
  title: string;
  url: string;
  domain: string;
  reason: string;
}

export interface DirectoryListingItem {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  category: 'Directory / Marketplace';
}

export interface ProviderSearchResult {
  provider: string;
  candidates: DiscoveredCompanyCandidate[];
  directories?: DirectoryListingItem[];
  rejectedResults?: RejectedDiscoveryItem[];
  error?: ProviderSearchError;
}

export interface ProviderHealthStatus {
  provider: string;
  configured: boolean;
  status:
    | 'Connected'
    | 'Not configured'
    | 'Error'
    | 'Authentication error'
    | 'Rate limited'
    | 'Usage limit reached'
    | 'Temporarily unavailable'
    | 'Temporary service error';
  message: string;
  lastCheckedAt: string;
  lastSuccessfulRequest?: string;
  quotaNote?: string;
}

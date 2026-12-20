export type BusinessCategory =
  | 'Importer'
  | 'Wholesaler'
  | 'Retailer'
  | 'Distributor'
  | 'Manufacturer'
  | 'Wellness store'
  | 'Meditation studio'
  | 'Home decor showroom'
  | 'Other';

export type EmailValidationStatus =
  | 'Verified email'
  | 'Provider-reported email'
  | 'Format-valid email'
  | 'Unverified email'
  | 'Invalid email'
  | 'Missing email';

export type ClassificationType =
  | 'Relevant buyer'
  | 'Potential buyer'
  | 'Low relevance'
  | 'Individual'
  | 'Unclassified';

export interface Buyer {
  id: string;
  place_id?: string | null;
  osm_id?: string | null;
  company_name: string;
  contact_name: string;
  designation: string;
  business_category: string;
  product_relevance: string;
  country: string;
  state: string;
  city: string;
  full_address: string;
  postal_code: string;
  latitude?: number | null;
  longitude?: number | null;
  website: string;
  email: string;
  email_status: EmailValidationStatus;
  phone: string;
  phone_status: string;
  provider_source: string;
  source_url: string;
  data_provenance: string;
  verification_status: string;
  buyer_classification?: string;
  website_verification_status?: string;
  location_verification_status?: string;
  email_verification_status?: string;
  phone_verification_status?: string;
  importer_verification_status?: string;
  website_investigation_status?: string;
  product_relevance_label?: string;
  importer_evidence_label?: string;
  last_investigated_at?: string | null;
  classification: ClassificationType;
  classification_confidence?: number | null;
  relevance_score?: number | null;
  classification_reasoning?: string;
  classification_evidence?: string;
  classification_missing_info?: string;
  classification_source?: string;
  search_id?: string | null;
  outreach_status: string;
  notes: string;
  date_discovered: string;
  date_last_enriched?: string | null;
  created_at: string;
}

export interface BuyerContact {
  id: string;
  buyer_id: string;
  contact_name: string;
  designation: string;
  email: string;
  email_status: string;
  phone: string;
  phone_status: string;
  provider_source: string;
  source_url: string;
  retrieved_at: string;
  is_primary: boolean | number;
}

export interface BuyerSource {
  id: string;
  provider: string;
  external_id: string;
  source_url: string;
  fields_provided: string | string[];
  retrieved_at: string;
}

export interface BuyerEvidence {
  id: string;
  buyer_id: string;
  evidence_type: string;
  summary: string;
  source_url: string;
  provider_name: string;
  confidence?: number | null;
  verification_status: string;
  raw_excerpt?: string;
  retrieved_at: string;
}

export interface SearchHistoryItem {
  id: string;
  product: string;
  keywords: string;
  country: string;
  state: string;
  city: string;
  postal_code: string;
  category: string;
  max_results: number;
  providers_used: string[];
  total_raw: number;
  unique_found: number;
  already_known: number;
  new_unique: number;
  duplicates_removed: number;
  failed_saves?: number;
  contacts_enriched: number;
  no_email_count: number;
  provider_errors: { provider: string; code: string; message: string }[];
  created_at: string;
}

export interface StoredAttachment {
  id: string;
  originalName: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
}

export interface Campaign {
  id: string;
  name: string;
  product_name: string;
  subject: string;
  body: string;
  sender_name: string;
  sender_email: string;
  delivery_mode: 'smtp' | 'simulated_test';
  status: string;
  recipient_count: number;
  accepted_count: number;
  failed_count: number;
  invalid_count: number;
  attachments: StoredAttachment[];
  created_at: string;
  sent_at?: string | null;
}

export interface CampaignRecipient {
  id: string;
  campaign_id: string;
  buyer_id: string | null;
  company_name: string;
  contact_name: string;
  email: string;
  status: string;
  message_id: string;
  error_message: string;
  updated_at: string;
}

export interface ActivityItem {
  id: string;
  type: string;
  title: string;
  description: string;
  created_at: string;
}

export interface DuplicateGroup {
  id: string;
  matchType: string;
  matchKey: string;
  reason: string;
  records: Buyer[];
}

export interface ProviderInfo {
  key: string;
  name: string;
  configured: boolean;
  optional?: boolean;
  status: string;
  message?: string;
  lastCheckedAt?: string;
  lastSuccessfulRequest?: string;
  quotaNote?: string;
  docsUrl: string;
  envVars: string[];
}

export interface SenderProfile {
  senderName: string;
  senderEmail: string;
  companyName: string;
  replyTo: string;
  signature: string;
}

export interface UserLocation {
  city: string;
  state: string;
  country: string;
  formattedAddress?: string;
  lat?: number;
  lng?: number;
  source: 'manual' | 'geolocation';
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  companyName?: string;
  role: string;
}

export type NavSection =
  | 'overview'
  | 'discovery'
  | 'database'
  | 'validation'
  | 'classification'
  | 'duplicates'
  | 'outreach'
  | 'campaigns'
  | 'reports'
  | 'settings';

export type ToastType = 'success' | 'warning' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

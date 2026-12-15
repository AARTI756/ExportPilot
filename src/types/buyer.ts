export type BuyerCategory =
  | 'Importer'
  | 'Wholesaler'
  | 'Retailer'
  | 'Distributor'
  | 'Wellness store'
  | 'Home decor showroom'
  | 'Other';

export type LeadSource =
  | 'Google Search'
  | 'Google Maps'
  | 'LinkedIn'
  | 'Business Directory'
  | 'Trade Show Directory'
  | 'ImportYeti'
  | 'ThomasNet'
  | 'Manual Entry';

export type EmailValidationStatus =
  | 'Valid format'
  | 'Invalid format'
  | 'Missing email';

export type BuyerType = 'B2B' | 'Individual' | 'Unclassified';

export type OutreachStatus =
  | 'Not contacted'
  | 'Drafted'
  | 'Simulated sent'
  | 'Failed / Invalid';

export interface Buyer {
  id: string;
  companyName: string;
  contactPerson: string;
  designation: string;
  country: string;
  state: string;
  city: string;
  productCategory: string;
  buyerType: BuyerType;
  buyerCategory: BuyerCategory;
  website: string;
  email: string;
  phone: string;
  leadSource: LeadSource;
  emailStatus: EmailValidationStatus;
  classificationStatus: BuyerType;
  classificationReason?: string;
  outreachStatus: OutreachStatus;
  dateAdded: string;
  notes?: string;
  isDemo?: boolean;
}

export interface DiscoveryLead {
  id: string;
  companyName: string;
  contactPerson: string;
  designation: string;
  country: string;
  state: string;
  city: string;
  productCategory: string;
  buyerCategory: BuyerCategory;
  website: string;
  email: string;
  phone: string;
  leadSource: LeadSource;
  matchScore: number;
  snippet: string;
  isDemo: boolean;
}

export interface CampaignRecipientResult {
  buyerId: string;
  companyName: string;
  contactPerson: string;
  email: string;
  status: 'Simulated sent' | 'Failed / Invalid';
  reason?: string;
}

export interface Campaign {
  id: string;
  name: string;
  productName: string;
  subject: string;
  body: string;
  attachmentName?: string;
  recipientIds: string[];
  recipientCount: number;
  simulatedSentCount: number;
  failedCount: number;
  status: 'Draft' | 'Simulated Sent';
  createdAt: string;
  sentAt?: string;
  results: CampaignRecipientResult[];
}

export interface ActivityItem {
  id: string;
  type:
    | 'discovery'
    | 'database'
    | 'validation'
    | 'classification'
    | 'duplicate'
    | 'outreach'
    | 'system';
  title: string;
  description: string;
  timestamp: string;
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

export interface DuplicateGroup {
  id: string;
  reason: string;
  matchType: 'Email' | 'Website Domain' | 'Company & Country';
  matchKey: string;
  records: Buyer[];
}

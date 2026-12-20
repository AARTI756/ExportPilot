export const BUSINESS_CATEGORIES = [
  'Importer',
  'Distributor',
  'Wholesaler',
  'Retailer',
  'Manufacturer',
  'Trading company',
  'Wellness store',
  'Meditation studio',
  'Home decor showroom',
  'Other',
  'Unknown',
] as const;

export const LEAD_SOURCES = [
  'OpenStreetMap',
  'Apollo',
  'Google Places',
  'Apify',
  'CSV Import',
  'Manual Entry',
  'Website Contact Page',
] as const;

export const MAX_RESULTS_OPTIONS = [10, 25, 50, 100, 250, 500] as const;

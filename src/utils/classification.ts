import type { Buyer, BuyerCategory, BuyerType } from '../types/buyer';

export interface ClassificationResult {
  buyerType: BuyerType;
  buyerCategory: BuyerCategory;
  reason: string;
}

const B2B_COMPANY_KEYWORDS = [
  'llc',
  'inc',
  'ltd',
  'co.',
  'corp',
  'imports',
  'import',
  'wholesale',
  'wholesaler',
  'distribution',
  'distributors',
  'supply',
  'showroom',
  'gallery',
  'interiors',
  'decor',
  'wellness',
  'store',
  'collective',
  'group',
  'trading',
  'emporium',
];

const B2B_DESIGNATIONS = [
  'buyer',
  'procurement',
  'sourcing',
  'merchandising',
  'merchandiser',
  'director',
  'vp',
  'vice president',
  'manager',
  'owner',
  'founder',
  'import',
  'vendor',
  'head of',
];

const CATEGORY_RULES: { category: BuyerCategory; keywords: string[] }[] = [
  { category: 'Importer', keywords: ['import', 'imports', 'importer'] },
  { category: 'Wholesaler', keywords: ['wholesale', 'wholesaler'] },
  { category: 'Distributor', keywords: ['distribution', 'distributor', 'distributors', 'supply chain'] },
  { category: 'Home decor showroom', keywords: ['showroom', 'gallery', 'interiors', 'decor'] },
  { category: 'Wellness store', keywords: ['wellness', 'sound bath', 'holistic', 'sanctuary', 'botanicals', 'yoga', 'meditation'] },
  { category: 'Retailer', keywords: ['retail', 'store', 'boutique', 'shop', 'living'] },
];

export function classifyBuyerRuleBased(buyer: Buyer): ClassificationResult {
  const companyLower = buyer.companyName.trim().toLowerCase();
  const contactLower = buyer.contactPerson.trim().toLowerCase();
  const designationLower = buyer.designation.trim().toLowerCase();
  const websiteLower = buyer.website.trim().toLowerCase();
  const combinedText = `${companyLower} ${designationLower} ${buyer.productCategory.toLowerCase()}`;

  const matchedSignals: string[] = [];

  // Check if individual (personal name as company, no corporate website, individual/practitioner role)
  const isPersonalNameCompany =
    companyLower.length > 0 &&
    contactLower.length > 0 &&
    companyLower === contactLower;
  const hasIndividualRole =
    designationLower.includes('practitioner') ||
    designationLower.includes('individual') ||
    designationLower.includes('personal') ||
    designationLower.includes('hobbyist');

  if ((isPersonalNameCompany && !websiteLower) || hasIndividualRole) {
    return {
      buyerType: 'Individual',
      buyerCategory: 'Other',
      reason:
        'Rule match: Personal name used as company or individual practitioner role without corporate domain.',
    };
  }

  const companyMatch = B2B_COMPANY_KEYWORDS.find((kw) => companyLower.includes(kw));
  if (companyMatch) {
    matchedSignals.push(`company keyword "${companyMatch}"`);
  }

  const titleMatch = B2B_DESIGNATIONS.find((kw) => designationLower.includes(kw));
  if (titleMatch) {
    matchedSignals.push(`designation "${titleMatch}"`);
  }

  if (websiteLower && !websiteLower.includes('gmail.') && !websiteLower.includes('yahoo.')) {
    matchedSignals.push('commercial website domain');
  }

  // Determine category
  let inferredCategory: BuyerCategory = buyer.buyerCategory || 'Other';
  if (inferredCategory === 'Other' || !inferredCategory) {
    for (const rule of CATEGORY_RULES) {
      if (rule.keywords.some((kw) => combinedText.includes(kw))) {
        inferredCategory = rule.category;
        break;
      }
    }
  }

  if (matchedSignals.length >= 2 || companyMatch || titleMatch) {
    return {
      buyerType: 'B2B',
      buyerCategory: inferredCategory,
      reason: `Rule match: Detected ${matchedSignals.join(', ')}.`,
    };
  }

  return {
    buyerType: 'Unclassified',
    buyerCategory: inferredCategory,
    reason: 'Insufficient B2B or individual signals; manual review recommended.',
  };
}

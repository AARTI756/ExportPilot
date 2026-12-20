import { config, isGeminiConfigured } from '../config.js';
import type { ProviderHealthStatus } from '../providers/types.js';

export const ALLOWED_CATEGORIES = [
  'Importer',
  'Distributor',
  'Wholesaler',
  'Retailer',
  'Manufacturer',
  'Trading company',
  'Other',
  'Unknown',
] as const;

export const ALLOWED_CLASSIFICATIONS = [
  'Relevant buyer',
  'Potential buyer',
  'Low relevance',
  'Individual',
  'Unclassified',
] as const;

export interface GeminiClassificationOutput {
  businessCategory: (typeof ALLOWED_CATEGORIES)[number];
  classification: (typeof ALLOWED_CLASSIFICATIONS)[number];
  relevanceScore: number;
  confidence: number;
  evidence: string;
  reasoning: string;
  missingInformation: string;
  source: 'gemini' | 'rule_fallback';
}

const classificationCache = new Map<
  string,
  { output: GeminiClassificationOutput; expiresAt: number }
>();

export function clearGeminiCache(): void {
  classificationCache.clear();
}

export function classifyBuyerRuleBasedFallback(buyer: {
  companyName: string;
  contactName?: string;
  designation?: string;
  businessCategory?: string;
  productRelevance?: string;
  website?: string;
  email?: string;
  phone?: string;
  fullAddress?: string;
  notes?: string;
}): GeminiClassificationOutput {
  const text = `${buyer.companyName} ${buyer.businessCategory ?? ''} ${buyer.designation ?? ''} ${buyer.notes ?? ''}`.toLowerCase();
  const missing: string[] = [];
  if (!buyer.email?.trim()) missing.push('business email');
  if (!buyer.website?.trim()) missing.push('website');
  if (!buyer.phone?.trim()) missing.push('phone');
  if (!buyer.contactName?.trim()) missing.push('decision-maker contact');

  let businessCategory: (typeof ALLOWED_CATEGORIES)[number] = 'Unknown';
  if (text.includes('import')) businessCategory = 'Importer';
  else if (text.includes('wholesal')) businessCategory = 'Wholesaler';
  else if (text.includes('distribut')) businessCategory = 'Distributor';
  else if (text.includes('trading')) businessCategory = 'Trading company';
  else if (text.includes('manufactur') || text.includes('craft') || text.includes('industrial')) {
    businessCategory = 'Manufacturer';
  } else if (text.includes('retail') || text.includes('store') || text.includes('shop') || text.includes('wellness') || text.includes('decor')) {
    businessCategory = 'Retailer';
  } else if (buyer.businessCategory && ALLOWED_CATEGORIES.includes(buyer.businessCategory as (typeof ALLOWED_CATEGORIES)[number])) {
    businessCategory = buyer.businessCategory as (typeof ALLOWED_CATEGORIES)[number];
  }

  let classification: (typeof ALLOWED_CLASSIFICATIONS)[number] = 'Unclassified';
  let relevanceScore = 30;
  const evidenceParts: string[] = [];

  const nonBuyerPattern =
    /\b(association|society|academy|school|college|university|club|museum|repair|labs|band|orchestra|church|foundation|institute|conservatory)\b/i;

  if (nonBuyerPattern.test(buyer.companyName)) {
    classification = 'Low relevance';
    relevanceScore = 20;
    evidenceParts.push(
      'Name indicates an association, educational, or non-commercial/service organization rather than a commercial buyer'
    );
  } else if (['Importer', 'Wholesaler', 'Distributor', 'Trading company'].includes(businessCategory)) {
    classification = 'Potential buyer';
    relevanceScore = 62;
    evidenceParts.push(`Sourced profile/tags explicitly indicate ${businessCategory}`);
  } else if (businessCategory === 'Retailer') {
    classification = 'Potential buyer';
    relevanceScore = 50;
    evidenceParts.push('Mapped as a storefront/retail prospect (unconfirmed buyer)');
  } else if (businessCategory === 'Manufacturer') {
    classification = 'Low relevance';
    relevanceScore = 25;
    evidenceParts.push('Appears to be a manufacturer rather than a buyer');
  } else {
    classification = 'Unclassified';
    relevanceScore = 30;
    evidenceParts.push('Insufficient commercial buyer evidence in sourced fields');
  }

  if (buyer.website?.trim() && classification === 'Potential buyer') {
    relevanceScore = Math.min(70, relevanceScore + 5);
    evidenceParts.push('Public website available');
  }

  return {
    businessCategory,
    classification,
    relevanceScore,
    confidence: 0.45,
    evidence: evidenceParts.join('; '),
    reasoning:
      'Rule-based prospect estimate only — mapped business is not a confirmed importer, wholesaler, or buyer without verified purchasing evidence.',
    missingInformation: missing.length > 0 ? `Missing: ${missing.join(', ')}` : 'None noted',
    source: 'rule_fallback',
  };
}

async function fetchGeminiWithRetry(
  endpoint: string,
  body: unknown
): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; errorMessage?: string }> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      if (response.status === 429 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      const errObj = data.error as { message?: string } | undefined;
      return {
        ok: response.ok && !errObj,
        status: response.status,
        data,
        errorMessage: errObj?.message,
      };
    } catch (err) {
      if (attempt === 0) continue;
      return {
        ok: false,
        status: 0,
        data: {},
        errorMessage: err instanceof Error ? err.message : 'Gemini request failed',
      };
    }
  }
  return { ok: false, status: 429, data: {}, errorMessage: 'Gemini rate limit exceeded' };
}

export async function classifyBuyerWithGemini(buyer: {
  companyName: string;
  contactName: string;
  designation: string;
  businessCategory: string;
  productRelevance: string;
  website: string;
  email?: string;
  phone?: string;
  fullAddress: string;
  notes: string;
}): Promise<{
  result: GeminiClassificationOutput;
  fallbackUsed: boolean;
  warning?: string;
}> {
  const cacheKey = `${buyer.companyName.toLowerCase()}::${buyer.productRelevance.toLowerCase()}::${buyer.website.toLowerCase()}`;
  const cached = classificationCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { result: cached.output, fallbackUsed: cached.output.source === 'rule_fallback' };
  }

  if (!isGeminiConfigured()) {
    const fallback = classifyBuyerRuleBasedFallback(buyer);
    return {
      result: fallback,
      fallbackUsed: true,
      warning: 'GEMINI_API_KEY is not configured; used rule-based fallback classification.',
    };
  }

  const prompt = `You are a B2B export trade analyst. Analyze ONLY the supplied sourced company metadata.
IMPORTANT:
- A mapped business is a discovered prospect, NOT a confirmed buyer.
- Do NOT invent company details, emails, or contacts.
- Do NOT infer importing, purchasing, or wholesale activity without explicit evidence.
- Do NOT give a high relevance score merely because the business name contains the search keyword.
- Classify associations, schools, academies, studios, or non-commercial groups as "Low relevance".

Company Record:
- Name: ${buyer.companyName}
- Contact: ${buyer.contactName || 'N/A'}
- Designation: ${buyer.designation || 'N/A'}
- Current Category: ${buyer.businessCategory || 'N/A'}
- Target Product: ${buyer.productRelevance || 'Export goods'}
- Website: ${buyer.website || 'N/A'}
- Address: ${buyer.fullAddress || 'N/A'}
- Notes: ${buyer.notes || 'N/A'}

Return strict JSON with keys:
- "businessCategory": one of ${JSON.stringify(ALLOWED_CATEGORIES)}
- "classification": one of ${JSON.stringify(ALLOWED_CLASSIFICATIONS)}
- "relevanceScore": integer 0-100
- "confidence": number 0-1
- "evidence": concise factual evidence from supplied fields
- "reasoning": concise 1-2 sentence explanation
- "missingInformation": what key buyer/contact info is missing`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const res = await fetchGeminiWithRetry(endpoint, {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.1,
    },
  });

  if (!res.ok) {
    const fallback = classifyBuyerRuleBasedFallback(buyer);
    return {
      result: fallback,
      fallbackUsed: true,
      warning: `Gemini unavailable (${res.errorMessage ?? `HTTP ${res.status}`}); used rule-based fallback.`,
    };
  }

  try {
    const candidates = res.data.candidates as
      | { content?: { parts?: { text?: string }[] } }[]
      | undefined;
    const rawText = candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const parsed = JSON.parse(rawText) as Partial<GeminiClassificationOutput>;

    const businessCategory = ALLOWED_CATEGORIES.includes(
      parsed.businessCategory as (typeof ALLOWED_CATEGORIES)[number]
    )
      ? (parsed.businessCategory as (typeof ALLOWED_CATEGORIES)[number])
      : 'Unknown';

    const classification = ALLOWED_CLASSIFICATIONS.includes(
      parsed.classification as (typeof ALLOWED_CLASSIFICATIONS)[number]
    )
      ? (parsed.classification as (typeof ALLOWED_CLASSIFICATIONS)[number])
      : 'Unclassified';

    const output: GeminiClassificationOutput = {
      businessCategory,
      classification,
      relevanceScore:
        typeof parsed.relevanceScore === 'number'
          ? Math.max(0, Math.min(100, Math.round(parsed.relevanceScore)))
          : 60,
      confidence:
        typeof parsed.confidence === 'number'
          ? Math.max(0, Math.min(1, parsed.confidence))
          : 0.65,
      evidence:
        typeof parsed.evidence === 'string' && parsed.evidence.trim()
          ? parsed.evidence.trim()
          : 'Based on supplied company name and category.',
      reasoning:
        typeof parsed.reasoning === 'string' && parsed.reasoning.trim()
          ? parsed.reasoning.trim()
          : 'Classified by Gemini from sourced company metadata.',
      missingInformation:
        typeof parsed.missingInformation === 'string' && parsed.missingInformation.trim()
          ? parsed.missingInformation.trim()
          : 'Verify purchasing contact and import volume.',
      source: 'gemini',
    };

    classificationCache.set(cacheKey, {
      output,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    return { result: output, fallbackUsed: false };
  } catch {
    const fallback = classifyBuyerRuleBasedFallback(buyer);
    return {
      result: fallback,
      fallbackUsed: true,
      warning: 'Gemini returned unparseable JSON; used rule-based fallback.',
    };
  }
}

export async function generateOutreachDraftWithGemini(params: {
  productName: string;
  companyName?: string;
  country?: string;
}): Promise<{ subject: string; body: string; source: 'gemini' | 'template' }> {
  const fallback = {
    subject: `Wholesale Inquiry: ${params.productName || '{{product_name}}'} Supply for {{company_name}}`,
    body: `Dear {{contact_name}},

I am reaching out regarding our export range of ${params.productName || '{{product_name}}'} for B2B partners in {{country}}.

Given {{company_name}}'s market focus, I would be glad to share our product specifications, wholesale pricing tiers, and sample availability.

Would you be open to a brief introductory call next week?

Best regards,`,
    source: 'template' as const,
  };

  if (!isGeminiConfigured()) return fallback;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const res = await fetchGeminiWithRetry(endpoint, {
    contents: [
      {
        parts: [
          {
            text: `Write a concise, professional B2B export outreach email template for "${params.productName || 'export products'}". Keep placeholders {{contact_name}}, {{company_name}}, {{product_name}}, and {{country}}. Return strict JSON: {"subject": "...", "body": "..."}.`,
          },
        ],
      },
    ],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
  });

  if (!res.ok) return fallback;

  try {
    const candidates = res.data.candidates as
      | { content?: { parts?: { text?: string }[] } }[]
      | undefined;
    const rawText = candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const parsed = JSON.parse(rawText) as { subject?: string; body?: string };
    if (parsed.subject && parsed.body) {
      return { subject: parsed.subject, body: parsed.body, source: 'gemini' };
    }
  } catch {
    // fallback
  }
  return fallback;
}

export async function suggestSearchKeywordsWithGemini(
  product: string,
  category?: string
): Promise<{ keywords: string[]; error?: string }> {
  if (!isGeminiConfigured()) {
    return {
      keywords: [],
      error: 'GEMINI_API_KEY is not configured in server environment variables.',
    };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const res = await fetchGeminiWithRetry(endpoint, {
    contents: [
      {
        parts: [
          {
            text: `Suggest 6 concise B2B search keywords for finding international wholesale buyers, importers, or specialty stores for "${product}"${
              category ? ` (category: ${category})` : ''
            }. Return strict JSON: {"keywords": ["..."]}.`,
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.3,
    },
  });

  if (!res.ok) {
    return {
      keywords: [],
      error: res.errorMessage ?? `Gemini HTTP ${res.status}`,
    };
  }

  try {
    const candidates = res.data.candidates as
      | { content?: { parts?: { text?: string }[] } }[]
      | undefined;
    const rawText = candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
    const parsed = JSON.parse(rawText) as { keywords?: unknown };
    const keywords = Array.isArray(parsed.keywords)
      ? parsed.keywords.filter((k): k is string => typeof k === 'string').slice(0, 8)
      : [];
    return { keywords };
  } catch {
    return { keywords: [], error: 'Failed to parse Gemini keyword suggestions' };
  }
}

export async function testGeminiConnection(): Promise<ProviderHealthStatus> {
  const now = new Date().toISOString();
  if (!isGeminiConfigured()) {
    return {
      provider: 'Gemini AI',
      configured: false,
      status: 'Not configured',
      message: 'Optional: Set GEMINI_API_KEY in .env to enable Gemini AI (rule-based fallback is active).',
      lastCheckedAt: now,
    };
  }

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      config.geminiModel
    )}?key=${encodeURIComponent(config.geminiApiKey)}`;
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(10000) });
    if (res.status === 429) {
      return {
        provider: 'Gemini AI',
        configured: true,
        status: 'Error',
        message: 'Gemini quota exceeded (HTTP 429). Rule-based fallback remains active.',
        lastCheckedAt: now,
      };
    }
    if (!res.ok) {
      return {
        provider: 'Gemini AI',
        configured: true,
        status: 'Error',
        message: `Gemini API check failed (HTTP ${res.status})`,
        lastCheckedAt: now,
      };
    }
    return {
      provider: 'Gemini AI',
      configured: true,
      status: 'Connected',
      message: `Gemini (${config.geminiModel}) authenticated and ready.`,
      lastCheckedAt: now,
      lastSuccessfulRequest: now,
    };
  } catch (err) {
    return {
      provider: 'Gemini AI',
      configured: true,
      status: 'Error',
      message: err instanceof Error ? err.message : 'Connection failed',
      lastCheckedAt: now,
    };
  }
}

export interface WebsiteEvidenceAnalysis {
  companyStatus: 'Website identity supported' | 'Review required' | 'Website unavailable';
  locationStatus: 'Verified by website evidence' | 'Unverified' | 'Conflicting location evidence';
  productRelevance: 'Strong match' | 'Possible match' | 'Low relevance' | 'Irrelevant';
  businessType:
    | 'Retailer'
    | 'Wholesaler'
    | 'Distributor'
    | 'Manufacturer'
    | 'Importer'
    | 'Other'
    | 'Unknown';
  importerEvidence:
    | 'Explicit import claim'
    | 'No import evidence'
    | 'Conflicting evidence'
    | 'Unverified';
  detectedCountry: string;
  detectedCity: string;
  detectedAddress: string;
  explanation: string;
  supportingUrls: string[];
  confidence: number;
  source: 'gemini' | 'rule_fallback';
}

export function analyzeWebsiteEvidenceFallback(input: {
  companyName: string;
  targetProduct: string;
  targetCountry: string;
  targetCity?: string;
  websiteDomain: string;
  extractedCompanyName: string;
  companyDescription: string;
  relevantProducts: string[];
  wholesaleEvidence: string[];
  importerEvidence: string[];
  address: string;
  country: string;
  city: string;
  sourcePages: { url: string; title: string; excerpt: string }[];
}): WebsiteEvidenceAnalysis {
  const combined = `${input.extractedCompanyName} ${input.companyDescription} ${input.sourcePages
    .map((p) => `${p.title} ${p.excerpt}`)
    .join(' ')}`.toLowerCase();

  const companyNameToken = input.companyName
    .toLowerCase()
    .split(/\s+/)
    .find((w) => w.length > 3);
  const companyStatus: WebsiteEvidenceAnalysis['companyStatus'] =
    input.sourcePages.length === 0
      ? 'Website unavailable'
      : companyNameToken && (combined.includes(companyNameToken) || input.websiteDomain.includes(companyNameToken))
      ? 'Website identity supported'
      : 'Review required';

  let locationStatus: WebsiteEvidenceAnalysis['locationStatus'] = 'Unverified';
  if (input.targetCity && combined.includes(input.targetCity.toLowerCase())) {
    locationStatus = 'Verified by website evidence';
  } else if (input.targetCountry && combined.includes(input.targetCountry.toLowerCase())) {
    locationStatus = 'Verified by website evidence';
  } else if (input.country && input.targetCountry && input.country.toLowerCase() !== input.targetCountry.toLowerCase()) {
    locationStatus = 'Conflicting location evidence';
  }

  let productRelevance: WebsiteEvidenceAnalysis['productRelevance'] = 'Low relevance';
  if (input.relevantProducts.length >= 2) productRelevance = 'Strong match';
  else if (input.relevantProducts.length === 1 || (input.targetProduct && combined.includes(input.targetProduct.toLowerCase()))) {
    productRelevance = 'Possible match';
  }

  let businessType: WebsiteEvidenceAnalysis['businessType'] = 'Unknown';
  if (input.importerEvidence.length > 0) businessType = 'Importer';
  else if (input.wholesaleEvidence.length > 0 && combined.includes('distribut')) businessType = 'Distributor';
  else if (input.wholesaleEvidence.length > 0) businessType = 'Wholesaler';
  else if (/\b(shop|store|cart|add to cart|checkout|retail)\b/i.test(combined)) businessType = 'Retailer';
  else if (/\b(manufacturer|factory|crafting)\b/i.test(combined)) businessType = 'Manufacturer';

  const importerEvidence: WebsiteEvidenceAnalysis['importerEvidence'] =
    input.importerEvidence.length > 0 ? 'Explicit import claim' : 'No import evidence';

  return {
    companyStatus,
    locationStatus,
    productRelevance,
    businessType,
    importerEvidence,
    detectedCountry: input.country,
    detectedCity: input.city,
    detectedAddress: input.address,
    explanation: `Rule-based analysis of ${input.sourcePages.length} scraped page(s): ${productRelevance}, ${businessType}, ${importerEvidence}.`,
    supportingUrls: input.sourcePages.slice(0, 3).map((p) => p.url),
    confidence: input.sourcePages.length > 0 ? 60 : 20,
    source: 'rule_fallback',
  };
}

export async function analyzeWebsiteEvidenceWithGemini(input: {
  companyName: string;
  targetProduct: string;
  targetCountry: string;
  targetCity?: string;
  websiteDomain: string;
  extractedCompanyName: string;
  companyDescription: string;
  relevantProducts: string[];
  wholesaleEvidence: string[];
  importerEvidence: string[];
  address: string;
  country: string;
  city: string;
  sourcePages: { url: string; title: string; excerpt: string; markdown: string }[];
}): Promise<{ analysis: WebsiteEvidenceAnalysis; warning?: string }> {
  const fallback = analyzeWebsiteEvidenceFallback(input);
  if (!isGeminiConfigured() || input.sourcePages.length === 0) {
    return {
      analysis: fallback,
      warning: !isGeminiConfigured()
        ? 'GEMINI_API_KEY not configured; used rule-based website evidence fallback.'
        : undefined,
    };
  }

  const pageSummaries = input.sourcePages
    .slice(0, 4)
    .map(
      (p) =>
        `URL: ${p.url}\nTitle: ${p.title}\nContent Excerpt:\n${p.markdown.slice(0, 1800)}`
    )
    .join('\n\n---\n\n');

  const prompt = `You are a strict B2B export intelligence verifier. Analyze ONLY the supplied scraped website pages. Do NOT invent company details, addresses, or URLs.

Target Search:
- Product: ${input.targetProduct || 'Not specified'}
- Target Country: ${input.targetCountry || 'Not specified'}
- Target City: ${input.targetCity || 'Not specified'}
- Buyer Record Company Name: ${input.companyName}
- Website Domain: ${input.websiteDomain}

Supplied Website Pages:
${pageSummaries}

Strict rules:
1. Do NOT mark importerEvidence as "Explicit import claim" merely because the site mentions international shipping or shipping worldwide. Only use "Explicit import claim" if the site explicitly states it imports goods, sources internationally, or acts as an importer.
2. Return ONLY valid JSON with exact keys:
{
  "companyStatus": "Website identity supported" | "Review required" | "Website unavailable",
  "locationStatus": "Verified by website evidence" | "Unverified" | "Conflicting location evidence",
  "productRelevance": "Strong match" | "Possible match" | "Low relevance" | "Irrelevant",
  "businessType": "Retailer" | "Wholesaler" | "Distributor" | "Manufacturer" | "Importer" | "Other" | "Unknown",
  "importerEvidence": "Explicit import claim" | "No import evidence" | "Conflicting evidence" | "Unverified",
  "detectedCountry": "string",
  "detectedCity": "string",
  "detectedAddress": "string",
  "explanation": "1-2 sentence explanation citing supporting URLs",
  "supportingUrls": ["url1"],
  "confidence": 0-100
}`;

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      config.geminiModel
    )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      return {
        analysis: fallback,
        warning: `Gemini HTTP ${res.status}; retained Firecrawl evidence with rule-based fallback.`,
      };
    }

    const data = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const parsed = JSON.parse(rawText) as Partial<WebsiteEvidenceAnalysis>;

    return {
      analysis: {
        companyStatus: parsed.companyStatus ?? fallback.companyStatus,
        locationStatus: parsed.locationStatus ?? fallback.locationStatus,
        productRelevance: parsed.productRelevance ?? fallback.productRelevance,
        businessType: parsed.businessType ?? fallback.businessType,
        importerEvidence: parsed.importerEvidence ?? fallback.importerEvidence,
        detectedCountry: String(parsed.detectedCountry ?? input.country ?? ''),
        detectedCity: String(parsed.detectedCity ?? input.city ?? ''),
        detectedAddress: String(parsed.detectedAddress ?? input.address ?? ''),
        explanation: String(parsed.explanation ?? fallback.explanation),
        supportingUrls: Array.isArray(parsed.supportingUrls)
          ? parsed.supportingUrls.map(String).slice(0, 5)
          : fallback.supportingUrls,
        confidence: Number(parsed.confidence ?? fallback.confidence),
        source: 'gemini',
      },
    };
  } catch {
    return {
      analysis: fallback,
      warning: 'Gemini analysis failed or timed out; retained Firecrawl evidence with rule-based fallback.',
    };
  }
}

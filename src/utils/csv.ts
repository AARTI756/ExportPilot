import Papa from 'papaparse';
import type { Buyer, Campaign } from '../types/buyer';
import { BUSINESS_CATEGORIES } from '../data/sampleData';

export function exportBuyersToCSV(
  buyers: Buyer[],
  filename = 'exportpilot-buyers.csv'
): void {
  const rows = buyers.map((b) => ({
    ID: b.id,
    'Company Name': b.company_name,
    'Contact Name': b.contact_name,
    Designation: b.designation,
    'Business Category': b.business_category,
    'Product Relevance': b.product_relevance,
    Country: b.country,
    State: b.state,
    City: b.city,
    'Full Address': b.full_address,
    'Postal Code': b.postal_code,
    Website: b.website,
    Email: b.email,
    'Email Status': b.email_status,
    Phone: b.phone,
    'Phone Status': b.phone_status,
    'Provider Source': b.provider_source,
    'Source URL': b.source_url,
    Classification: b.classification,
    'Outreach Status': b.outreach_status,
    'Date Discovered': b.date_discovered,
    Notes: b.notes,
  }));

  const csv = Papa.unparse(rows);
  triggerCSVDownload(csv, filename);
}

export function exportReportToCSV(buyers: Buyer[], campaigns: Campaign[]): void {
  const summaryRows = [
    { Metric: 'Total Unique Companies', Value: buyers.length },
    {
      Metric: 'Emails Available',
      Value: buyers.filter((b) => Boolean(b.email?.trim())).length,
    },
    {
      Metric: 'Provider-Verified Emails',
      Value: buyers.filter((b) => b.email_status === 'Verified email').length,
    },
    {
      Metric: 'Format-Valid Emails',
      Value: buyers.filter((b) =>
        ['Verified email', 'Provider-reported email', 'Format-valid email'].includes(
          b.email_status
        )
      ).length,
    },
    {
      Metric: 'Invalid Emails',
      Value: buyers.filter((b) => b.email_status === 'Invalid email').length,
    },
    {
      Metric: 'Missing Emails',
      Value: buyers.filter((b) => b.email_status === 'Missing email').length,
    },
    {
      Metric: 'Relevant Buyers',
      Value: buyers.filter((b) => b.classification === 'Relevant buyer').length,
    },
    { Metric: 'Total Campaigns', Value: campaigns.length },
    {
      Metric: 'SMTP Accepted Messages',
      Value: campaigns
        .filter((c) => c.delivery_mode === 'smtp')
        .reduce((acc, c) => acc + Number(c.accepted_count ?? 0), 0),
    },
  ];

  const csv = Papa.unparse(summaryRows);
  triggerCSVDownload(csv, 'exportpilot-summary-report.csv');
}

function triggerCSVDownload(csvContent: string, filename: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export interface ParsedCsvBuyerInput {
  companyName: string;
  contactName: string;
  designation: string;
  businessCategory: string;
  productRelevance: string;
  country: string;
  state: string;
  city: string;
  fullAddress: string;
  postalCode: string;
  website: string;
  email: string;
  phone: string;
  providerSource: string;
  notes: string;
}

export interface CSVImportResult {
  buyers: ParsedCsvBuyerInput[];
  warnings: string[];
  error?: string;
}

function pickField(row: Record<string, string>, candidates: string[]): string {
  const lowerMap = new Map<string, string>();
  Object.entries(row).forEach(([k, v]) => {
    lowerMap.set(k.trim().toLowerCase(), (v ?? '').trim());
  });
  for (const key of candidates) {
    const val = lowerMap.get(key.toLowerCase());
    if (val !== undefined && val !== '') return val;
  }
  return '';
}

function normalizeCategory(raw: string): string {
  const match = BUSINESS_CATEGORIES.find(
    (c) => c.toLowerCase() === raw.trim().toLowerCase()
  );
  return match ?? 'Other';
}

export function parseBuyersFromCSV(file: File): Promise<CSVImportResult> {
  return new Promise((resolve) => {
    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      resolve({
        buyers: [],
        warnings: [],
        error: 'Invalid file type. Please upload a .csv file.',
      });
      return;
    }

    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        if (results.errors.length > 0 && results.data.length === 0) {
          resolve({
            buyers: [],
            warnings: [],
            error: `Failed to parse CSV: ${results.errors[0].message}`,
          });
          return;
        }

        if (!results.data || results.data.length === 0) {
          resolve({
            buyers: [],
            warnings: [],
            error: 'The CSV file is empty or contains no data rows.',
          });
          return;
        }

        const headers = (results.meta.fields ?? []).map((h) => h.trim().toLowerCase());
        const hasAnyRecognizedHeader = headers.some((h) =>
          [
            'company',
            'company name',
            'companyname',
            'email',
            'contact',
            'contact name',
            'contact person',
            'website',
            'country',
          ].includes(h)
        );

        if (!hasAnyRecognizedHeader) {
          resolve({
            buyers: [],
            warnings: [],
            error:
              'Unrecognized CSV columns. Expected headers like "Company Name", "Email", "Country", or "Website".',
          });
          return;
        }

        const warnings: string[] = [];
        const imported: ParsedCsvBuyerInput[] = [];

        results.data.forEach((row, idx) => {
          const companyName = pickField(row, [
            'Company Name',
            'companyName',
            'company',
            'business',
          ]);
          const contactName = pickField(row, [
            'Contact Name',
            'Contact Person',
            'contactName',
            'contact',
          ]);
          const email = pickField(row, ['Email', 'email', 'email address']);

          if (!companyName && !contactName && !email) {
            warnings.push(`Row ${idx + 2}: Skipped empty row.`);
            return;
          }

          imported.push({
            companyName: companyName || contactName || `Imported Lead #${idx + 1}`,
            contactName,
            designation: pickField(row, ['Designation', 'Job Designation', 'title']),
            businessCategory: normalizeCategory(
              pickField(row, ['Business Category', 'Buyer Category', 'category'])
            ),
            productRelevance: pickField(row, [
              'Product Relevance',
              'Product Category',
              'product',
            ]),
            country: pickField(row, ['Country', 'country']) || 'United States',
            state: pickField(row, ['State', 'state', 'region']),
            city: pickField(row, ['City', 'city']),
            fullAddress: pickField(row, ['Full Address', 'Address', 'address']),
            postalCode: pickField(row, ['Postal Code', 'Zip', 'postalCode']),
            website: pickField(row, ['Website', 'website', 'url', 'domain']),
            email,
            phone: pickField(row, ['Phone', 'phone', 'telephone']),
            providerSource: 'CSV Import',
            notes: pickField(row, ['Notes', 'notes']),
          });
        });

        if (imported.length === 0) {
          resolve({
            buyers: [],
            warnings,
            error: 'No valid buyer rows could be extracted from the CSV file.',
          });
          return;
        }

        resolve({ buyers: imported, warnings });
      },
      error: (err) => {
        resolve({
          buyers: [],
          warnings: [],
          error: `CSV read error: ${err.message}`,
        });
      },
    });
  });
}

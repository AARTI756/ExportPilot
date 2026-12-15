import Papa from 'papaparse';
import type { Buyer, BuyerCategory, BuyerType, Campaign, LeadSource } from '../types/buyer';
import { BUYER_CATEGORIES, LEAD_SOURCES } from '../data/sampleData';
import { validateEmailFormat } from './validation';

export function exportBuyersToCSV(buyers: Buyer[], filename = 'exportpilot-buyers.csv'): void {
  const rows = buyers.map((b) => ({
    ID: b.id,
    'Company Name': b.companyName,
    'Contact Person': b.contactPerson,
    Designation: b.designation,
    Country: b.country,
    State: b.state,
    City: b.city,
    'Product Category': b.productCategory,
    'Buyer Type': b.buyerType,
    'Buyer Category': b.buyerCategory,
    Website: b.website,
    Email: b.email,
    Phone: b.phone,
    'Lead Source': b.leadSource,
    'Email Validation': b.emailStatus,
    Classification: b.classificationStatus,
    'Outreach Status': b.outreachStatus,
    'Date Added': b.dateAdded,
    Notes: b.notes ?? '',
  }));

  const csv = Papa.unparse(rows);
  triggerCSVDownload(csv, filename);
}

export function exportReportToCSV(buyers: Buyer[], campaigns: Campaign[]): void {
  const total = buyers.length;
  const validEmails = buyers.filter((b) => b.emailStatus === 'Valid format').length;
  const invalidEmails = buyers.filter((b) => b.emailStatus === 'Invalid format').length;
  const missingEmails = buyers.filter((b) => b.emailStatus === 'Missing email').length;
  const b2bCount = buyers.filter((b) => b.classificationStatus === 'B2B').length;
  const indivCount = buyers.filter((b) => b.classificationStatus === 'Individual').length;
  const unclassifiedCount = buyers.filter((b) => b.classificationStatus === 'Unclassified').length;
  const simulatedSent = campaigns.reduce((acc, c) => acc + c.simulatedSentCount, 0);

  const summaryRows = [
    { Metric: 'Total Buyers', Value: total },
    { Metric: 'Valid Email Format', Value: validEmails },
    { Metric: 'Invalid Email Format', Value: invalidEmails },
    { Metric: 'Missing Email', Value: missingEmails },
    { Metric: 'B2B Prospects', Value: b2bCount },
    { Metric: 'Individual Buyers', Value: indivCount },
    { Metric: 'Unclassified Buyers', Value: unclassifiedCount },
    { Metric: 'Total Campaigns', Value: campaigns.length },
    { Metric: 'Simulated Emails Sent', Value: simulatedSent },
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

export interface CSVImportResult {
  buyers: Buyer[];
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

function normalizeCategory(raw: string): BuyerCategory {
  const match = BUYER_CATEGORIES.find(
    (c) => c.toLowerCase() === raw.trim().toLowerCase()
  );
  return match ?? 'Other';
}

function normalizeSource(raw: string): LeadSource {
  const match = LEAD_SOURCES.find(
    (s) => s.toLowerCase() === raw.trim().toLowerCase()
  );
  return match ?? 'Manual Entry';
}

function normalizeBuyerType(raw: string): BuyerType {
  const lower = raw.trim().toLowerCase();
  if (lower === 'b2b' || lower === 'business buyer') return 'B2B';
  if (lower === 'individual' || lower === 'individual buyer') return 'Individual';
  return 'Unclassified';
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
        const today = new Date().toISOString().slice(0, 10);
        const imported: Buyer[] = [];

        results.data.forEach((row, idx) => {
          const companyName = pickField(row, ['Company Name', 'companyName', 'company', 'business']);
          const contactPerson = pickField(row, ['Contact Person', 'contactPerson', 'contact', 'name']);
          const email = pickField(row, ['Email', 'email', 'email address']);

          if (!companyName && !contactPerson && !email) {
            warnings.push(`Row ${idx + 2}: Skipped empty row without company, contact, or email.`);
            return;
          }

          const buyerType = normalizeBuyerType(
            pickField(row, ['Buyer Type', 'buyerType', 'classification', 'type'])
          );

          imported.push({
            id: `IMP-${Date.now().toString().slice(-4)}-${idx + 1}`,
            companyName: companyName || contactPerson || `Imported Lead #${idx + 1}`,
            contactPerson: contactPerson || 'Unassigned Contact',
            designation: pickField(row, ['Designation', 'Job Designation', 'title', 'role']) || 'Buyer',
            country: pickField(row, ['Country', 'country']) || 'United States',
            state: pickField(row, ['State', 'state', 'region']) || '',
            city: pickField(row, ['City', 'city']) || '',
            productCategory:
              pickField(row, ['Product Category', 'productCategory', 'product']) || 'Singing Bowls',
            buyerType,
            buyerCategory: normalizeCategory(
              pickField(row, ['Buyer Category', 'buyerCategory', 'category'])
            ),
            website: pickField(row, ['Website', 'website', 'url', 'domain']),
            email,
            phone: pickField(row, ['Phone', 'phone', 'telephone']),
            leadSource: normalizeSource(
              pickField(row, ['Lead Source', 'leadSource', 'source'])
            ),
            emailStatus: validateEmailFormat(email),
            classificationStatus: buyerType,
            outreachStatus: 'Not contacted',
            dateAdded: pickField(row, ['Date Added', 'dateAdded']) || today,
            notes: pickField(row, ['Notes', 'notes']),
            isDemo: false,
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

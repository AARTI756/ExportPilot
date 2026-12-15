# ExportPilot – International Buyer Intelligence Dashboard

**ExportPilot** is a front-end B2B SaaS prototype designed to help Indian export businesses discover international buyers, maintain a structured buyer database, validate contact syntax, classify B2B prospects, detect duplicate records, and manage personalized outreach campaigns.

The application demonstrates an end-to-end export intelligence workflow using the **India → United States (Singing Bowls)** scenario—targeting US importers, wholesalers, retailers, distributors, wellness stores, and home decor showrooms.

> **Prototype & Simulation Notice:** Buyer discovery, rule-based "AI" classification, and Gmail outreach sending are **simulated prototype functionality**. No real emails are sent, no live web scraping is performed, and no external APIs (Google Search/Maps, LinkedIn, Gemini AI, Gmail, ImportYeti) are connected.

---

## Problem Statement

Finding qualified international buyers for Indian export products (such as handcrafted singing bowls) is slow and fragmented when buyer contact details are scattered across Google Search, Google Maps, LinkedIn, customs/shipment databases like ImportYeti, trade show exhibitor lists, and B2B directories such as ThomasNet. Without a centralized workflow, exporters struggle with malformed emails, duplicate entries across sources, unqualified individual inquiries mixed with B2B leads, and disorganized cold email outreach.

## Objectives

- Centralize international buyer records from multiple discovery channels into a single searchable database.
- Demonstrate a structured workflow from lead discovery to validation, classification, deduplication, and outreach.
- Provide transparent, rule-based B2B vs. Individual classification and email syntax verification before outreach.
- Prevent duplicate outreach across overlapping directory and search imports.
- Persist workspace state locally in the browser with a one-click demo reset.

## Features and Modules

1. **Executive Overview (`OverviewPage`)**
   - Live KPI cards (Total Buyers, Valid Emails, Invalid Emails, B2B Prospects, Duplicate Groups, Outreach Simulated) computed directly from stored records.
   - Interactive Recharts visualizations: Buyers by Country, Buyer Categories, Lead Sources, and Email Validation Breakdown.
   - Recent Activity feed and Recent Buyer Records table.
2. **Buyer Discovery (`DiscoveryPage`)**
   - Filterable demo catalog across product keyword, target country, state/region, city, buyer category, and source platform (`Google Search`, `Google Maps`, `LinkedIn`, `Business Directory`, `Trade Show Directory`, `ImportYeti`, `ThomasNet`, `Manual Entry`).
   - One-click **Add to Database** with duplicate awareness.
3. **Buyer Database (`DatabasePage`)**
   - Full CRUD table with 18+ structured buyer fields, search, multi-faceted filtering, column sorting, pagination, detail inspection modal, confirmation-protected delete, and **PapaParse** CSV import/export.
4. **Email Validation (`ValidationPage`)**
   - Front-end RFC-style email syntax verification (`Valid format`, `Invalid format`, `Missing email`), diagnostic explanations, and inline email editing with `Enter`/`Escape` support.
5. **AI Classification (`ClassificationPage`)**
   - Transparent rule-based classification (`B2B`, `Individual`, `Unclassified`) inspecting company suffixes, job titles, and website domains, labeled **"Demo classification – AI integration not connected"**.
6. **Duplicate Detection (`DuplicatesPage`)**
   - Flags duplicate clusters by normalized email, normalized website domain, and company name + country, allowing manual review and selection of which record to retain.
7. **Outreach Studio (`OutreachPage`)**
   - Campaign composer with personalization placeholders (`{{contact_name}}`, `{{company_name}}`, `{{product_name}}`, `{{country}}`), live recipient preview, recipient validation summary, PDF attachment toggle, draft saving, and simulated sending.
8. **Campaign History (`CampaignsPage`)**
   - Tracks saved drafts and simulated campaigns, with a details modal showing per-recipient delivery breakdown and the ability to simulate sending a saved draft.
9. **Reports (`ReportsPage`)**
   - Analytics across country distribution, buyer categories, lead source performance, email validity, B2B vs. individual split, and campaign activity, plus CSV report export.
10. **Settings & Integration Readiness (`SettingsPage`)**
    - Displays integration readiness cards for Google Search/Maps, LinkedIn, Gemini AI, Gmail, ImportYeti, and Business Directories (all marked **"Not connected – prototype"**), plus `localStorage` reset controls.

## Technology Stack

- **Frontend Framework**: React 19 + TypeScript + Vite 8
- **Styling**: Tailwind CSS v4
- **Charts**: Recharts
- **Icons**: Lucide React
- **CSV Processing**: PapaParse
- **Persistence**: Browser `localStorage`

## System Workflow

```text
Buyer Discovery (Demo Catalog) / CSV Import / Manual Entry
        │
        ▼
  Buyer Database (Centralized CRUD Store in localStorage)
        │
        ├──▶ Email Validation (Syntax Check & Inline Fix)
        ├──▶ AI Classification (Rule-Based B2B / Individual Tagging)
        └──▶ Duplicate Detection (Email / Domain / Company+Country Review)
                │
                ▼
         Outreach Studio (Merge Tags, Live Preview, Simulate Send)
                │
                ▼
    Campaign History & Reports (Simulated Logs & Analytics)
```

## Sample Data Explanation

- The workspace initializes with **16 fictional buyer records** (marked with a `Demo` badge) and **8 discovery catalog leads** centered on the **India → United States Singing Bowls** export scenario.
- All sample email addresses and websites use reserved documentation domains (`example.com`, `example.org`, `example.net`). No real personal contact details are included.
- Deliberate data quality issues are seeded for demonstration:
  - **2 invalid email formats** (`sales@sedonaspirit` missing TLD, `orders@@zenhomegallery.example.net` double `@`)
  - **2 missing email addresses**
  - **2 unclassified records**
  - **4 duplicate clusters** across shared emails, shared domains, and matching company + country pairs
  - **1 pre-populated simulated campaign** in Campaign History

## Installation and Local Execution

Prerequisites: Node.js 20+ and npm.

```bash
# 1. Install dependencies
npm install

# 2. Start the development server
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

## Production Build Instructions

```bash
# Type-check with TypeScript and build production bundle into dist/
npm run build

# Optional: preview the production build locally
npm run preview
```

## Prototype Limitations

- **No Live Discovery or Scraping**: Buyer Discovery filters a local static demo catalog; it does not query Google, LinkedIn, or ImportYeti.
- **Syntax-Only Email Validation**: Email validation checks format/syntax rules only; it does not perform DNS/MX lookups or SMTP mailbox verification.
- **Rule-Based Classification**: AI Classification uses deterministic keyword/domain rules rather than a live Gemini AI API call.
- **Simulated Email Sending**: Outreach Studio updates local campaign logs and buyer statuses without connecting to Gmail or sending real emails.
- **Browser-Local Persistence**: Data is stored in `localStorage` (`exportpilot_buyers_v1`, `exportpilot_campaigns_v1`, `exportpilot_activities_v1`) and is scoped to the current browser.

## Future Enhancements & API Integration Roadmap

1. **Backend & Authentication**: Node.js/FastAPI backend with PostgreSQL/Supabase and role-based user authentication.
2. **Authorized Discovery APIs**: Server-side integrations with Google Places API, Custom Search JSON API, ImportYeti commercial feeds, and licensed B2B directory APIs.
3. **Gemini AI Enrichment**: Server-side Gemini API integration for nuanced B2B intent scoring and personalized email drafting (keeping API keys out of client-side code).
4. **Gmail OAuth 2.0 & Deliverability**: Google OAuth 2.0 consent flow for real email dispatch, MX/SMTP verification, and bounce/reply tracking.


## Live Demo

**Dashboard:** https://export-pilot.vercel.app/

**GitHub Repository:** https://github.com/AARTI756/ExportPilot

The application is deployed on Vercel. It is a frontend prototype demonstrating international buyer discovery, buyer database management, email validation, classification, duplicate detection, outreach simulation and reporting.
# Assignment Report: ExportPilot – International Buyer Intelligence Dashboard

## A. Introduction and Understanding of the Video

The assignment video demonstrates a practical, real-world workflow for Indian exporters seeking international B2B buyers. Rather than relying on ad-hoc spreadsheets or guesswork, the video outlines a structured pipeline: selecting an exportable Indian product (**Singing Bowls**), targeting a high-demand market (**United States**), sourcing buyer leads across multiple online channels, verifying and organizing contact details, and conducting disciplined B2B outreach.

**ExportPilot** translates this operational workflow into a clean, single-page B2B SaaS prototype dashboard. Every stage shown in the video—discovery, database management, email hygiene, buyer classification, deduplication, outreach composition, campaign tracking, and reporting—is represented as an interactive front-end module.

---

## B. Problem Statement

Finding international buyers for Indian export products is time-consuming and error-prone when prospect information is scattered across multiple platforms. Exporters typically gather company names, websites, phone numbers, and emails from search engines, maps, professional networks, customs records, and trade directories. Without a unified system:

- Duplicate leads are imported from overlapping directories.
- Malformed or missing email addresses cause outreach failures.
- Individual hobbyists/practitioners get mixed with high-volume B2B importers and wholesalers.
- Cold outreach lacks personalization, attachment tracking, and campaign history.

---

## C. Video Summary

The assignment video covers the following core concepts and channels:

- **Export Basics and Product Selection**: Starting with a clear export corridor (India as the manufacturing/exporting country) and selecting a niche product with strong international demand.
- **Singing Bowls as the Example Product**: Handcrafted Indian singing bowls serve as the concrete example, appealing to wellness, meditation, sound therapy, and artisan home decor buyers.
- **US Buyer Identification**: Focusing on the United States as the target market and segmenting potential buyers into importers, wholesalers, retailers, distributors, wellness stores, and home decor showrooms.
- **Dashboard Workflow**: Consolidating discovered leads into a structured pipeline—tracking company, contact person, designation, location, category, source, validation status, and outreach status.
- **LinkedIn Research**: Identifying decision-makers (such as Procurement Heads, Merchandising Directors, Wholesale Buyers, and Store Owners) at target companies.
- **Google Search and Google Maps**: Using targeted keyword and location queries (e.g., wellness stores, sound bath studios, and home decor showrooms by US city/state) to uncover local and regional buyers.
- **ImportYeti**: Leveraging customs bill-of-lading data to identify active US importers already sourcing similar brassware or singing bowls from India.
- **Trade Show and Exhibitor Directories**: Reviewing exhibitor and buyer lists from gift, home, and wellness trade shows to find vetted B2B merchandisers.
- **ThomasNet, Alibaba, IndiaMART, Yelp, and Business Directories**: Cross-referencing industrial/wholesale directories and local business listings to expand coverage and enrich missing contact details.
- **Cold Calling and Cold Email Outreach**: Reaching out to qualified B2B contacts with tailored value propositions, MOQ/wholesale details, and product catalog attachments.

---

## D. Proposed Solution and Architecture

ExportPilot is architected as a modular React + TypeScript front-end application backed by browser `localStorage`:

- **Presentation Layer**: Responsive layout with a collapsible sidebar (`Sidebar.tsx`), contextual top bar (`Topbar.tsx`), reusable KPI cards (`KpiCard.tsx`), status badges (`StatusBadge.tsx`), modals (`Modal.tsx`), empty states (`EmptyState.tsx`), and toast notifications (`ToastContainer.tsx`).
- **State & Persistence Layer**: `AppContext.tsx` manages buyers, campaigns, and activity logs, automatically syncing changes to `localStorage` (`exportpilot_buyers_v1`, `exportpilot_campaigns_v1`, `exportpilot_activities_v1`) and computing live duplicate groups via `useMemo`.
- **Domain Utilities**:
  - `validation.ts`: RFC-style email syntax checking and human-readable diagnostic messages.
  - `classification.ts`: Deterministic rule-based B2B vs. Individual classification with transparent rule explanations.
  - `duplicates.ts`: Multi-key duplicate detection (normalized email, normalized website domain, and normalized company + country).
  - `csv.ts`: PapaParse-based CSV import (with graceful missing-column handling) and CSV export for both buyer records and summary reports.

---

## E. Description of All Implemented Modules

1. **Overview (`OverviewPage.tsx`)**: Displays 6 dynamic KPI cards, 4 Recharts charts (Buyers by Country, Buyer Categories, Lead Sources, Email Validation Breakdown), Recent Activity log, and Recent Buyer Records table.
2. **Buyer Discovery (`DiscoveryPage.tsx`)**: Provides filters for product keyword, target country, state/region, city, buyer category, and source platform against a local demo catalog of 8 fictional US leads, with one-click import into the Buyer Database.
3. **Buyer Database (`DatabasePage.tsx`)**: Full CRUD table with search, country/category/email/type filters, column sorting, pagination, detail view modal, add/edit forms, confirmation-protected delete, and CSV import/export.
4. **Email Validation (`ValidationPage.tsx`)**: Runs front-end syntax checks (`Valid format`, `Invalid format`, `Missing email`), shows diagnostic reasons, and supports inline email editing with `Enter`/`Escape` keyboard shortcuts.
5. **AI Classification (`ClassificationPage.tsx`)**: Categorizes records into `B2B`, `Individual`, or `Unclassified` using transparent local rules (company suffixes, job designations, commercial domain) and clearly states `"Demo classification – AI integration not connected"`.
6. **Duplicate Detection (`DuplicatesPage.tsx`)**: Groups potential duplicates by normalized email, website domain, or company + country, allowing the user to select which record to retain and remove others with confirmation.
7. **Outreach Studio (`OutreachPage.tsx`)**: Email campaign composer with `{{contact_name}}`, `{{company_name}}`, `{{product_name}}`, and `{{country}}` merge tags, live recipient preview, validation summary, PDF attachment toggle, draft saving, and simulated sending (`"Demo mode – Gmail API is not connected. No email has been sent."`).
8. **Campaign History (`CampaignsPage.tsx`)**: Lists saved drafts and simulated campaigns with recipient counts, simulated sent/failed counts, a campaign details modal, and **Simulate Send Now** support for drafts.
9. **Reports (`ReportsPage.tsx`)**: Visualizes country distribution, buyer categories, lead source performance, email validity, B2B vs. individual split, and campaign activity, with CSV summary export.
10. **Settings (`SettingsPage.tsx`)**: Displays 6 integration readiness cards (Google Search/Maps, LinkedIn, Gemini AI, Gmail, ImportYeti, Business Directories) marked `"Not connected – prototype"` alongside `localStorage` reset controls.

---

## F. Testing Performed and Actual Verification Results

### 1. Build & TypeScript Verification
- Ran `npm run build` (`tsc && vite build`): **Passed** with exit code `0` (`847ms`), producing `dist/index.html`, `dist/assets/index-DN91KCZo.css`, and `dist/assets/index-BaRBTqw5.js`.

### 2. Browser QA Verification
Tested on local Vite dev servers with **zero console errors or uncaught exceptions**:
- **Navigation & Charts**: Verified all 10 sidebar sections render cleanly and all Recharts visualizations render with live data.
- **Buyer Discovery**: Tested adding a demo lead (`Golden Gate Holistic Imports`) and verified the state updated to `In Database` and incremented the Buyer Database count (`16 → 17`).
- **Buyer Database CRUD & Search**: Tested adding `"QA Test Imports"`, verifying it appeared on page 1, searching, and deleting it with modal confirmation.
- **Email Validation**: Filtered `Invalid format`, edited `Sedona Sound & Spirit` (`sales@sedonaspirit` → `sales@sedonaspirit.example.com`) using `Enter`, and verified counts updated (`12 → 13` valid, `2 → 1` invalid).
- **AI Classification**: Ran rule-based classification and verified unclassified records were categorized with rule explanations (`16 B2B, 1 Individual, 0 Unclassified` during the 17-record test).
- **Duplicate Detection**: Resolved a duplicate cluster (`EXP-1001` vs. `EXP-1013`), reducing duplicate groups from `4` to `3` and total buyers from `16` to `15`.
- **Outreach Studio & Campaign History**: Saved a draft campaign, opened **View**, clicked **Simulate Send Now**, and verified transition to `Simulated Sent` with a 4-recipient delivery breakdown.
- **`localStorage` Persistence & Reset**: Reloaded the browser page (`page.reload()`) and confirmed changes persisted; clicked **Reset Demo Data** and confirmed restoration to 16 buyers, 4 duplicate groups, and 1 campaign.
- **CSV Import/Export**: Verified via code inspection of `src/utils/csv.ts` and `src/components/pages/DatabasePage.tsx` and TypeScript/Vite build integration (not directly browser-tested with file upload/download dialogs).

---

## G. Prototype Limitations

- **No Live External APIs or Scraping**: Buyer discovery filters a static local demo catalog; no live queries are sent to Google, LinkedIn, or ImportYeti.
- **Syntax-Only Email Validation**: Checks email format only; does not verify DNS/MX records or mailbox deliverability.
- **Rule-Based Classification**: Uses deterministic local rules rather than a live Gemini AI model.
- **Simulated Outreach**: Updates local state and campaign history only; no emails are transmitted via Gmail or SMTP.
- **Client-Side Storage**: Data persists in browser `localStorage` without multi-user sync or server-side backup.

---

## H. Future Scope

- **Authorized Search & Trade APIs**: Integrate Google Places API, Custom Search JSON API, ImportYeti commercial feeds, and licensed B2B directory APIs via a secure backend.
- **Gmail OAuth 2.0**: Implement Google OAuth 2.0 consent and rate-limited campaign sending with bounce and reply webhooks.
- **Gemini AI Integration**: Connect server-side Gemini API endpoints for automated company enrichment, B2B qualification, and tailored outreach copy generation.
- **Email Deliverability Verification**: Add MX record lookup and SMTP/third-party verification before campaign dispatch.
- **Backend Database & Authentication**: Migrate from `localStorage` to PostgreSQL/Supabase with JWT/OAuth user authentication and workspace isolation.

---

## I. Conclusion

ExportPilot demonstrates how a fragmented, manual export lead-generation workflow can be unified into a structured, reliable B2B intelligence pipeline. By combining discovery filtering, centralized contact management, syntax validation, transparent classification, duplicate resolution, and personalized outreach simulation, the prototype provides a clear blueprint for a production international buyer intelligence platform.

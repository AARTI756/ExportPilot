import React from 'react';
import { Menu, RefreshCw, LogOut } from 'lucide-react';
import type { NavSection } from '../../types/buyer';
import { useApp } from '../../context/AppContext';
import { ApiStatusPanel } from './ApiStatusPanel';

interface TopbarProps {
  onOpenMobile: () => void;
}

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  overview: {
    title: 'Executive Overview',
    subtitle: 'Live metrics computed from your persistent buyer database.',
  },
  discovery: {
    title: 'Buyer Discovery',
    subtitle: 'Search international businesses via authorized external data providers.',
  },
  database: {
    title: 'Buyer Database',
    subtitle: 'Persistent international buyer CRM with provenance, contacts, and CSV import/export.',
  },
  validation: {
    title: 'Email Validation',
    subtitle: 'Distinguish verified, provider-reported, format-valid, invalid, and missing emails.',
  },
  classification: {
    title: 'AI Classification',
    subtitle: 'Gemini-powered buyer relevance & category classification with manual override.',
  },
  duplicates: {
    title: 'Duplicate Detection',
    subtitle: 'Cross-provider deduplication by Place ID, domain, email, company, and phone.',
  },
  outreach: {
    title: 'Outreach Studio',
    subtitle: 'Compose personalized campaigns with real SMTP delivery and attachments.',
  },
  campaigns: {
    title: 'Campaign History',
    subtitle: 'Track SMTP acceptances, failures, excluded recipients, and retries.',
  },
  reports: {
    title: 'Intelligence Reports',
    subtitle: 'Real-time analytics across countries, categories, providers, and outreach.',
  },
  settings: {
    title: 'Settings & API Providers',
    subtitle: 'Manage sender identity, test API/SMTP connections, and view diagnostics.',
  },
};

export const Topbar: React.FC<TopbarProps> = ({ onOpenMobile }) => {
  const { activeSection, refreshAll, dataLoading, logout } = useApp();
  const meta = SECTION_META[activeSection];

  return (
    <header className="sticky top-0 z-20 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
          aria-label="Open navigation"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
            {meta.title}
          </h1>
          <p className="hidden sm:block text-xs text-slate-500 truncate">
            {meta.subtitle}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <ApiStatusPanel />
        <button
          type="button"
          onClick={() => refreshAll()}
          disabled={dataLoading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
          title="Refresh workspace data"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-slate-500 ${dataLoading ? 'animate-spin' : ''}`}
          />
          <span className="hidden sm:inline">Refresh</span>
        </button>
        <button
          type="button"
          onClick={logout}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
          title="Sign out"
        >
          <LogOut className="w-3.5 h-3.5 text-slate-500" />
          <span className="hidden sm:inline">Sign Out</span>
        </button>
      </div>
    </header>
  );
};

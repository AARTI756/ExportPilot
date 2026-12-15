import React from 'react';
import { Menu, RotateCcw } from 'lucide-react';
import type { NavSection } from '../../types/buyer';
import { useApp } from '../../context/AppContext';

interface TopbarProps {
  onOpenMobile: () => void;
}

const SECTION_META: Record<
  NavSection,
  { title: string; subtitle: string }
> = {
  overview: {
    title: 'Executive Overview',
    subtitle: 'Live metrics derived from your stored international buyer pipeline.',
  },
  discovery: {
    title: 'Buyer Discovery',
    subtitle: 'Filter curated demo buyer leads by product, geography, category, and source.',
  },
  database: {
    title: 'Buyer Database',
    subtitle: 'Manage international prospects, import/export CSVs, and inspect contact records.',
  },
  validation: {
    title: 'Email Validation',
    subtitle: 'Verify email syntax and identify missing or malformed contact addresses.',
  },
  classification: {
    title: 'AI Classification',
    subtitle: 'Transparent rule-based B2B vs. Individual buyer categorization (demo mode).',
  },
  duplicates: {
    title: 'Duplicate Detection',
    subtitle: 'Review overlapping records by email, domain, or company + country.',
  },
  outreach: {
    title: 'Outreach Studio',
    subtitle: 'Compose personalized export outreach campaigns and simulate delivery.',
  },
  campaigns: {
    title: 'Campaign History',
    subtitle: 'Inspect saved drafts, simulated sends, and per-recipient delivery logs.',
  },
  reports: {
    title: 'Intelligence Reports',
    subtitle: 'Visual analytics across markets, categories, sources, and outreach.',
  },
  settings: {
    title: 'Workspace Settings & Integrations',
    subtitle: 'Integration readiness status and prototype data management.',
  },
};

export const Topbar: React.FC<TopbarProps> = ({ onOpenMobile }) => {
  const { activeSection, resetDemoData } = useApp();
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

      <div className="flex items-center gap-2.5 shrink-0">
        <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200">
          Demo Prototype
        </span>
        <button
          type="button"
          onClick={resetDemoData}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 transition-colors"
          title="Reset all buyers, campaigns, and logs to initial sample data"
        >
          <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
          <span className="hidden sm:inline">Reset Demo Data</span>
        </button>
      </div>
    </header>
  );
};

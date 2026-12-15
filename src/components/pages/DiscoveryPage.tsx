import React, { useMemo, useState } from 'react';
import {
  Search,
  Info,
  Plus,
  CheckCircle2,
  Globe,
  MapPin,
  Building2,
  RotateCcw,
} from 'lucide-react';
import {
  BUYER_CATEGORIES,
  DISCOVERY_CATALOG,
  LEAD_SOURCES,
} from '../../data/sampleData';
import type { DiscoveryLead } from '../../types/buyer';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { validateEmailFormat } from '../../utils/validation';

export const DiscoveryPage: React.FC = () => {
  const { buyers, addBuyer, addToast } = useApp();

  const [keyword, setKeyword] = useState('Singing Bowls');
  const [country, setCountry] = useState('United States');
  const [stateFilter, setStateFilter] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [isSearching, setIsSearching] = useState(false);

  const filteredLeads = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const ctry = country.trim().toLowerCase();
    const st = stateFilter.trim().toLowerCase();
    const ct = cityFilter.trim().toLowerCase();

    return DISCOVERY_CATALOG.filter((lead) => {
      if (
        kw &&
        !`${lead.productCategory} ${lead.companyName} ${lead.snippet}`
          .toLowerCase()
          .includes(kw)
      ) {
        return false;
      }
      if (ctry && !lead.country.toLowerCase().includes(ctry)) return false;
      if (st && !lead.state.toLowerCase().includes(st)) return false;
      if (ct && !lead.city.toLowerCase().includes(ct)) return false;
      if (categoryFilter && lead.buyerCategory !== categoryFilter) return false;
      if (sourceFilter && lead.leadSource !== sourceFilter) return false;
      return true;
    });
  }, [keyword, country, stateFilter, cityFilter, categoryFilter, sourceFilter]);

  const isLeadInDatabase = (lead: DiscoveryLead) => {
    const emailLower = lead.email.trim().toLowerCase();
    const compLower = lead.companyName.trim().toLowerCase();
    return buyers.some(
      (b) =>
        (emailLower && b.email.trim().toLowerCase() === emailLower) ||
        (b.companyName.trim().toLowerCase() === compLower &&
          b.country.toLowerCase() === lead.country.toLowerCase())
    );
  };

  const handleRunDemoSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSearching(true);
    setTimeout(() => {
      setIsSearching(false);
    }, 300);
  };

  const handleResetFilters = () => {
    setKeyword('Singing Bowls');
    setCountry('United States');
    setStateFilter('');
    setCityFilter('');
    setCategoryFilter('');
    setSourceFilter('');
  };

  const handleImportLead = (lead: DiscoveryLead) => {
    if (isLeadInDatabase(lead)) {
      addToast(
        'warning',
        'Already in Buyer Database',
        `${lead.companyName} matches an existing record.`
      );
      return;
    }

    addBuyer({
      companyName: lead.companyName,
      contactPerson: lead.contactPerson,
      designation: lead.designation,
      country: lead.country,
      state: lead.state,
      city: lead.city,
      productCategory: lead.productCategory,
      buyerType: 'B2B',
      buyerCategory: lead.buyerCategory,
      website: lead.website,
      email: lead.email,
      phone: lead.phone,
      leadSource: lead.leadSource,
      classificationStatus: 'B2B',
      classificationReason: 'Imported from Buyer Discovery demo catalog.',
      outreachStatus: 'Not contacted',
      notes: lead.snippet,
      isDemo: true,
    });

    addToast(
      'success',
      'Lead added to database',
      `${lead.companyName} (${validateEmailFormat(lead.email)}) is now in your Buyer Database.`
    );
  };

  return (
    <div className="space-y-5">
      {/* Transparency Banner */}
      <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-4 flex items-start gap-3">
        <Info className="w-4.5 h-4.5 text-blue-600 shrink-0 mt-0.5" />
        <div className="text-xs text-blue-900 leading-relaxed">
          <span className="font-semibold">Demo Discovery Experience:</span> This prototype
          filters a curated local sample catalog of fictional US singing bowl buyers. Live
          automated discovery requires authorized API integrations (Google Places, ImportYeti,
          LinkedIn, or trade directory feeds) or manual research—no live web scraping is
          performed.
        </div>
      </div>

      {/* Search Filters */}
      <form
        onSubmit={handleRunDemoSearch}
        className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Product Keyword
            </label>
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="e.g. Singing Bowls, Brassware"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Target Country
            </label>
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="e.g. United States"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              State / Region
            </label>
            <input
              type="text"
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              placeholder="e.g. California, New York, Oregon"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              City
            </label>
            <input
              type="text"
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              placeholder="e.g. Oakland, Denver"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Buyer Category
            </label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            >
              <option value="">All Categories</option>
              {BUYER_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Source Platform
            </label>
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            >
              <option value="">All Sources</option>
              {LEAD_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-xs text-slate-500">
            Showing <span className="font-semibold text-slate-800">{filteredLeads.length}</span>{' '}
            matching demo lead{filteredLeads.length === 1 ? '' : 's'}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear Filters
            </button>
            <button
              type="submit"
              disabled={isSearching}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-60"
            >
              <Search className="w-3.5 h-3.5" />
              {isSearching ? 'Filtering...' : 'Search Demo Catalog'}
            </button>
          </div>
        </div>
      </form>

      {/* Results */}
      {filteredLeads.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching demo leads found"
          description="Try broadening your product keyword, clearing the state/city filter, or selecting All Categories."
          action={
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
            >
              Reset Discovery Filters
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredLeads.map((lead) => {
            const alreadyAdded = isLeadInDatabase(lead);
            return (
              <div
                key={lead.id}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {lead.companyName}
                        </h3>
                        <StatusBadge variant="demo">Demo Lead</StatusBadge>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lead.contactPerson} • {lead.designation}
                      </p>
                    </div>
                    <span className="px-2 py-1 rounded-md bg-blue-50 text-blue-700 text-xs font-semibold shrink-0">
                      {lead.matchScore}% match
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {lead.snippet}
                  </p>

                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-500 pt-1">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      {lead.city}, {lead.state}, {lead.country}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      {lead.buyerCategory}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Globe className="w-3.5 h-3.5 text-slate-400" />
                      {lead.leadSource}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 truncate">{lead.email}</span>
                  {alreadyAdded ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      In Database
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleImportLead(lead)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add to Database
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

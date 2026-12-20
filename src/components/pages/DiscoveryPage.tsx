import React, { useState } from 'react';
import {
  Search,
  AlertTriangle,
  MapPin,
  ExternalLink,
  History,
  Sparkles,
  Navigation,
  CheckCircle2,
  Eye,
  Globe,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { BUSINESS_CATEGORIES, MAX_RESULTS_OPTIONS } from '../../data/sampleData';
import { StatusBadge } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';

interface DiscoveryResultItem {
  buyerId?: string;
  placeId?: string;
  osmId?: string;
  status: 'new' | 'already_known' | 'duplicate_in_batch' | 'save_failed';
  coverageLevel?: 'city' | 'state' | 'country';
  matchReason?: string;
  companyName: string;
  contactName?: string;
  designation?: string;
  country: string;
  state: string;
  city: string;
  fullAddress: string;
  postalCode?: string;
  latitude?: number;
  longitude?: number;
  businessCategory: string;
  prospectType?: string;
  relevanceScore?: number;
  aiEvidence?: string;
  aiSource?: string;
  website: string;
  email: string;
  phone: string;
  providerSource: string;
  sourceUrl: string;
  prospectLabel?: string;
  prospectClassification?: string;
  contactVerificationStatus?: string;
  locationVerificationStatus?: string;
  websiteVerificationStatus?: string;
  emailDomainMismatch?: boolean;
  buyer_classification?: string;
  website_verification_status?: string;
  location_verification_status?: string;
  email_verification_status?: string;
  phone_verification_status?: string;
  importer_verification_status?: string;
  retrievedAt?: string;
}

interface RejectedDiscoveryItem {
  title: string;
  url: string;
  domain: string;
  reason: string;
}

interface DirectoryListingItem {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  category: string;
}

interface SearchResponse {
  searchId: string;
  requestedLimit: number;
  fromCache: boolean;
  locationsSearched?: {
    level: 'city' | 'state' | 'country';
    query: string;
    count: number;
    endpointUsed?: string;
    error?: string;
  }[];
  coverageCounts?: { city: number; state: number; country: number };
  summary: {
    totalRaw: number;
    uniqueFound: number;
    alreadyKnown: number;
    newUnique: number;
    duplicatesRemoved: number;
    failedSaves?: number;
    contactsEnriched: number;
    noEmailCount: number;
    irrelevantRejected?: number;
    potentialBuyers?: number;
    verifiedImporters?: number;
    providerBreakdown?: Record<string, number>;
  };
  providersAttempted: string[];
  providerStats?: {
    key: string;
    provider: string;
    status:
      | 'Success'
      | 'Partial success'
      | 'Temporarily unavailable'
      | 'Rate limited'
      | 'Failed'
      | 'Empty';
    candidatesFound: number;
    executionTimeMs: number;
    fromCache?: boolean;
    error?: string;
  }[];
  providerErrors: { provider: string; code: string; message: string }[];
  expansionSuggestions: {
    canExpandToState: boolean;
    canExpandToCountry: boolean;
    relatedKeywords: string[];
  } | null;
  results: DiscoveryResultItem[];
  directories?: DirectoryListingItem[];
  rejectedResults?: RejectedDiscoveryItem[];
}

function getContactCompleteness(r: DiscoveryResultItem): {
  label: string;
  variant: 'success' | 'info' | 'warning';
} {
  const score = [r.email, r.phone, r.website, r.fullAddress].filter((v) =>
    Boolean(v?.trim())
  ).length;
  if (score >= 3) return { label: `${score}/4 fields`, variant: 'success' };
  if (score >= 2) return { label: `${score}/4 fields`, variant: 'info' };
  return { label: `${score}/4 fields`, variant: 'warning' };
}

function buildGoogleMapsUrl(r: DiscoveryResultItem): string {
  if (r.latitude !== undefined && r.longitude !== undefined) {
    return `https://www.google.com/maps/search/?api=1&query=${r.latitude},${r.longitude}`;
  }
  const q = [r.companyName, r.fullAddress || `${r.city}, ${r.state}, ${r.country}`]
    .filter(Boolean)
    .join(' ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export const DiscoveryPage: React.FC = () => {
  const {
    searchHistory,
    providers: providerInfos,
    userLocation,
    setUserLocation,
    refreshAll,
    addToast,
  } = useApp();

  const [tab, setTab] = useState<'search' | 'history'>('search');
  const [product, setProduct] = useState('');
  const [keywords, setKeywords] = useState('');
  const [country, setCountry] = useState('United States');
  const [state, setState] = useState('');
  const [city, setCity] = useState('');
  const [category, setCategory] = useState('');
  const [maxResults, setMaxResults] = useState<number>(25);
  const [selectedProspectIds, setSelectedProspectIds] = useState<string[]>([]);
  const [investigateConfirmOpen, setInvestigateConfirmOpen] = useState(false);
  const [investigatingBatch, setInvestigatingBatch] = useState(false);
  const [investigationSummary, setInvestigationSummary] = useState<
    { buyerId: string; companyName: string; ok: boolean; reason: string }[]
  >([]);
  const [selectedProviders, setSelectedProviders] = useState<string[]>([
    'serpapi',
    'apify',
  ]);
  const [providerInitDone, setProviderInitDone] = useState(false);

  React.useEffect(() => {
    if (providerInitDone || providerInfos.length === 0) return;
    const configuredPrimary = ['serpapi', 'apify'].filter((k) =>
      providerInfos.find((p) => p.key === k)?.configured
    );
    if (configuredPrimary.length > 0) {
      setSelectedProviders(configuredPrimary);
    }
    setProviderInitDone(true);
  }, [providerInfos, providerInitDone]);

  const [enrichWithApollo, setEnrichWithApollo] = useState(false);
  const [classifyWithAi, setClassifyWithAi] = useState(true);
  const [includePreviouslyDiscovered, setIncludePreviouslyDiscovered] =
    useState(false);
  const [allowBroaderLocation, setAllowBroaderLocation] = useState(true);

  const [isSearching, setIsSearching] = useState(false);
  const [searchResponse, setSearchResponse] = useState<SearchResponse | null>(
    null
  );
  const [savingRowIdx, setSavingRowIdx] = useState<number | null>(null);
  const [detailItem, setDetailItem] = useState<DiscoveryResultItem | null>(null);
  const [locating, setLocating] = useState(false);

  const handleRequestGeolocation = () => {
    if (!navigator.geolocation) {
      addToast('error', 'Geolocation unavailable', 'Browser does not support geolocation.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setUserLocation({
          city: city || '',
          state: state || '',
          country: country || '',
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          formattedAddress: `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`,
          source: 'geolocation',
        });
        addToast('success', 'Coordinates captured', 'Ready for nearby OSM search.');
      },
      (err) => {
        setLocating(false);
        addToast('warning', 'Location permission declined', err.message);
      }
    );
  };

  const executeSearch = async (override?: {
    state?: string;
    city?: string;
    keywords?: string;
  }) => {
    if (!product.trim() || !country.trim()) {
      addToast('error', 'Required fields', 'Enter both Product Keyword and Country.');
      return;
    }

    const nextState = override?.state !== undefined ? override.state : state;
    const nextCity = override?.city !== undefined ? override.city : city;
    const nextKeywords =
      override?.keywords !== undefined ? override.keywords : keywords;

    if (override?.state !== undefined) setState(override.state);
    if (override?.city !== undefined) setCity(override.city);
    if (override?.keywords !== undefined) setKeywords(override.keywords);

    setIsSearching(true);
    try {
      const res = await apiRequest<SearchResponse>('/api/discovery/search', {
        method: 'POST',
        body: JSON.stringify({
          product: product.trim(),
          keywords: nextKeywords.trim(),
          country: country.trim(),
          state: nextState.trim(),
          city: nextCity.trim(),
          category,
          maxResults,
          providers: selectedProviders.length > 0 ? selectedProviders : ['serpapi', 'apify'],
          enrichWithApollo,
          classifyWithAi,
          includePreviouslyDiscovered,
          allowBroaderLocation,
          autoSave: true,
          userLat: userLocation?.lat,
          userLng: userLocation?.lng,
        }),
      });
      setSearchResponse(res);
      await refreshAll();

      if (res.providerErrors.length > 0 && res.summary.totalRaw === 0) {
        addToast('warning', 'Provider notice', res.providerErrors[0].message);
      } else {
        addToast(
          'success',
          'Discovery & auto-save completed',
          `${res.summary.newUnique} newly saved, ${res.summary.alreadyKnown} already existing${
            res.summary.failedSaves ? `, ${res.summary.failedSaves} failed` : ''
          }.`
        );
      }
    } catch (err) {
      addToast(
        'error',
        'Search failed',
        err instanceof Error ? err.message : 'Unable to execute search'
      );
    } finally {
      setIsSearching(false);
    }
  };

  const saveProspectItem = async (item: DiscoveryResultItem, idx: number) => {
    const res = await apiRequest<{ buyer: { id: string }; isNew: boolean }>(
      '/api/buyers',
      {
        method: 'POST',
        body: JSON.stringify({
          placeId: item.placeId,
          osmId: item.osmId,
          latitude: item.latitude,
          longitude: item.longitude,
          companyName: item.companyName,
          contactName: item.contactName ?? '',
          designation: item.designation ?? '',
          businessCategory: item.businessCategory,
          productRelevance: product.trim(),
          country: item.country,
          state: item.state,
          city: item.city,
          fullAddress: item.fullAddress,
          postalCode: item.postalCode ?? '',
          website: item.website,
          email: item.email,
          phone: item.phone,
          providerSource: item.providerSource,
          sourceUrl: item.sourceUrl,
          classification:
            item.prospectType &&
            ['Relevant buyer', 'Potential buyer', 'Low relevance', 'Individual', 'Unclassified'].includes(
              item.prospectType
            )
              ? item.prospectType
              : 'Unclassified',
        }),
      }
    );

    setSearchResponse((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        results: prev.results.map((r, i) =>
          i === idx
            ? {
                ...r,
                buyerId: res.buyer.id,
                status: res.isNew ? ('new' as const) : ('already_known' as const),
              }
            : r
        ),
      };
    });
    return res.isNew;
  };

  const handleSaveOne = async (item: DiscoveryResultItem, idx: number) => {
    setSavingRowIdx(idx);
    try {
      const isNew = await saveProspectItem(item, idx);
      await refreshAll();
      addToast(
        'success',
        isNew ? 'Prospect saved' : 'Merged with existing record',
        `${item.companyName} saved to Buyer Database.`
      );
    } catch (err) {
      addToast('error', 'Failed to save prospect', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingRowIdx(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg bg-white border border-slate-200 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab('search')}
            className={`px-3 py-1.5 rounded-md transition-colors ${
              tab === 'search' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            International Buyer Discovery via SerpApi and Apify
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors ${
              tab === 'history' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Search History ({searchHistory.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {userLocation ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Navigation className="w-3.5 h-3.5" />
              Origin: {userLocation.formattedAddress}
              <button type="button" onClick={() => setUserLocation(null)} className="ml-1 underline">
                Clear
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={handleRequestGeolocation}
              disabled={locating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <Navigation className="w-3.5 h-3.5 text-slate-500" />
              {locating ? 'Detecting...' : 'Use My Location (Optional)'}
            </button>
          )}
        </div>
      </div>

      {tab === 'history' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          {searchHistory.length === 0 ? (
            <EmptyState
              icon={History}
              title="No searches recorded yet"
              description="Run a search to build a permanent audit trail of fetched, unique, existing, and new records."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Location</th>
                    <th className="py-3 px-4">Providers</th>
                    <th className="py-3 px-4">Raw / Unique</th>
                    <th className="py-3 px-4">New / Known</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {searchHistory.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                        {new Date(h.created_at).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{h.product}</td>
                      <td className="py-3 px-4 text-slate-700">
                        {[h.city, h.state, h.country].filter(Boolean).join(', ')}
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {(h.providers_used ?? []).join(', ')}
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {h.total_raw} raw • {h.unique_found} unique
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-semibold text-emerald-700">{h.new_unique} new</span> •{' '}
                        <span className="text-slate-500">{h.already_known} known</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executeSearch();
            }}
            className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Product Keyword *</label>
                <input
                  type="text"
                  required
                  value={product}
                  onChange={(e) => setProduct(e.target.value)}
                  placeholder="e.g. Singing Bowls, Handicrafts, Wellness"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Country *</label>
                <input
                  type="text"
                  required
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="e.g. United States"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">State / Region</label>
                <input
                  type="text"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder="e.g. Texas"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Austin"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Business Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white"
                >
                  <option value="">Any Category</option>
                  {BUSINESS_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Maximum Result Limit</label>
                <select
                  value={maxResults}
                  onChange={(e) => setMaxResults(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 bg-white"
                >
                  {MAX_RESULTS_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="bg-blue-50/70 border border-blue-200 rounded-lg px-3 py-2 text-xs text-blue-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                <strong>International Buyer Discovery via SerpApi and Apify</strong> — Auto-save is
                enabled for new unique prospects, with strict City → State → Country expansion when
                allowed. OpenStreetMap is optional and disabled by default.
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="flex flex-wrap items-center gap-4">
                <span className="font-medium text-slate-700">Providers:</span>
                {[
                  { key: 'serpapi', label: 'SerpApi (Web Discovery)' },
                  { key: 'apify', label: 'Apify (Directory Actor)' },
                  { key: 'osm_overpass', label: 'OpenStreetMap (Optional)' },
                ].map((p) => {
                  const info = providerInfos.find((pi) => pi.key === p.key);
                  const unconfigured = info && !info.configured;
                  return (
                    <label key={p.key} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedProviders.includes(p.key)}
                        onChange={() =>
                          setSelectedProviders((prev) =>
                            prev.includes(p.key)
                              ? prev.filter((x) => x !== p.key)
                              : [...prev, p.key]
                          )
                        }
                        className="rounded text-blue-600"
                      />
                      <span className="text-slate-700">
                        {p.label}
                        {unconfigured && (
                          <span className="ml-1 text-[10px] text-amber-700">(Not configured)</span>
                        )}
                      </span>
                    </label>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setSelectedProviders(['serpapi', 'apify', 'osm_overpass'])}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium"
                >
                  All Providers
                </button>

                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enrichWithApollo}
                    onChange={(e) => setEnrichWithApollo(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span className="text-slate-700">Optional Apollo Enrichment</span>
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={classifyWithAi}
                    onChange={(e) => setClassifyWithAi(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span className="inline-flex items-center gap-1 text-slate-700">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                    Optional Gemini / Rule Classification
                  </span>
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includePreviouslyDiscovered}
                    onChange={(e) => setIncludePreviouslyDiscovered(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span className="text-slate-600">Include already-known</span>
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowBroaderLocation}
                    onChange={(e) => setAllowBroaderLocation(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span className="text-slate-600">Allow State/Country expansion</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={isSearching}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60"
              >
                <Search className="w-3.5 h-3.5" />
                {isSearching ? 'Querying OpenStreetMap...' : 'Search Prospects'}
              </button>
            </div>
          </form>

          {searchResponse && (
            <div className="space-y-4">
              <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4">
                    <span>
                      <strong className="text-slate-900">{searchResponse.summary.totalRaw}</strong> Total fetched
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-emerald-700">
                      <strong>{searchResponse.summary.newUnique}</strong> Newly saved
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      <strong className="text-slate-700">{searchResponse.summary.alreadyKnown}</strong> Already existing
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-amber-700">
                      <strong>{searchResponse.summary.duplicatesRemoved}</strong> Duplicates excluded
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-rose-700">
                      <strong>{searchResponse.summary.irrelevantRejected ?? 0}</strong> Irrelevant rejected
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-blue-700">
                      <strong>{searchResponse.summary.potentialBuyers ?? 0}</strong> Potential buyers
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-emerald-700">
                      <strong>{searchResponse.summary.verifiedImporters ?? 0}</strong> Verified importers
                    </span>
                    {(searchResponse.summary.failedSaves ?? 0) > 0 && (
                      <>
                        <span className="text-slate-300">|</span>
                        <span className="text-rose-700">
                          <strong>{searchResponse.summary.failedSaves}</strong> Failed saves
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                    {searchResponse.coverageCounts && (
                      <span>
                        Coverage: City ({searchResponse.coverageCounts.city}) • State (
                        {searchResponse.coverageCounts.state}) • Country (
                        {searchResponse.coverageCounts.country})
                      </span>
                    )}
                    {searchResponse.summary.providerBreakdown &&
                      Object.keys(searchResponse.summary.providerBreakdown).length > 0 && (
                        <span>
                          Provider contribution (unique):{' '}
                          {Object.entries(searchResponse.summary.providerBreakdown)
                            .map(([p, cnt]) => `${p} (${cnt})`)
                            .join(' • ')}
                        </span>
                      )}
                  </div>
                </div>

                  {searchResponse.locationsSearched &&
                    searchResponse.locationsSearched.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                        <span className="font-medium text-slate-700">Locations searched:</span>
                        {searchResponse.locationsSearched.map((loc, idx) => (
                          <span
                            key={idx}
                            className={`px-2 py-0.5 rounded border ${
                              loc.error
                                ? 'bg-rose-50 border-rose-200 text-rose-700'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            {loc.level.toUpperCase()}: {loc.query} ({loc.count}
                            {loc.error ? ' - error' : ''})
                          </span>
                        ))}
                      </div>
                    )}
                  {searchResponse.providerStats && searchResponse.providerStats.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <div className="text-[11px] font-medium text-slate-700 mb-1.5">
                        Provider Execution Summary
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {searchResponse.providerStats.map((ps) => (
                          <div
                            key={ps.key}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] space-y-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-800">{ps.provider}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                  ps.status === 'Success'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : ps.status === 'Partial success'
                                    ? 'bg-amber-100 text-amber-800'
                                    : ps.status === 'Empty'
                                    ? 'bg-slate-200 text-slate-700'
                                    : 'bg-rose-100 text-rose-800'
                                }`}
                              >
                                {ps.status}
                              </span>
                            </div>
                            <div className="text-slate-600">
                              Found: <strong>{ps.candidatesFound}</strong> • Time:{' '}
                              <strong>{ps.executionTimeMs}ms</strong>
                              {(ps.fromCache || searchResponse.fromCache) && (
                                <span className="ml-1 text-blue-700">(cached)</span>
                              )}
                            </div>
                            {ps.error && (
                              <div className="text-rose-700 truncate" title={ps.error}>
                                {ps.error}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

              {searchResponse.providerErrors.map((err, i) => (
                <div
                  key={i}
                  className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-900 flex items-start gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">{err.provider}:</span> {err.message}
                  </div>
                </div>
              ))}

              {searchResponse.results.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200 p-6 text-center space-y-3">
                  <MapPin className="w-6 h-6 text-slate-400 mx-auto" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    {searchResponse.providerErrors.length > 0
                      ? 'Discovery provider error — no results could be retrieved'
                      : `No new matching mapped businesses found across ${
                          searchResponse.locationsSearched?.length ?? 1
                        } searched area(s)`}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-lg mx-auto">
                    OpenStreetMap contains community-mapped businesses and may not list every store
                    or product inventory. You can expand your search below:
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {searchResponse.expansionSuggestions?.canExpandToState && (
                      <button
                        type="button"
                        onClick={() => executeSearch({ city: '' })}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100"
                      >
                        Expand to State ({state})
                      </button>
                    )}
                    {searchResponse.expansionSuggestions?.canExpandToCountry && (
                      <button
                        type="button"
                        onClick={() => executeSearch({ city: '', state: '' })}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100"
                      >
                        Expand to Country ({country})
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <div className="flex flex-wrap items-center gap-3">
                      <span>
                        Discovered businesses are <strong>potential prospects</strong>, not confirmed buyers.
                      </span>
                      {selectedProspectIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setInvestigateConfirmOpen(true)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700"
                        >
                          <Globe className="w-3 h-3" />
                          Investigate Selected Websites ({Math.min(10, selectedProspectIds.length)})
                        </button>
                      )}
                    </div>
                    <span>
                      Map data ©{' '}
                      <a
                        href="https://www.openstreetmap.org/copyright"
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 hover:underline"
                      >
                        OpenStreetMap contributors (ODbL)
                      </a>
                    </span>
                  </div>
                  {investigationSummary.length > 0 && (
                    <div className="px-4 py-2.5 bg-blue-50/60 border-b border-blue-100 text-xs space-y-1">
                      <div className="font-semibold text-blue-900">
                        Firecrawl Website Investigation Results
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {investigationSummary.map((item) => (
                          <span
                            key={item.buyerId}
                            className={`px-2 py-0.5 rounded border text-[11px] ${
                              item.ok
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-rose-50 border-rose-200 text-rose-800'
                            }`}
                          >
                            <strong>{item.companyName}:</strong> {item.reason}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                          <th className="py-3 px-3 w-8">Sel</th>
                          <th className="py-3 px-4">Company & Address</th>
                          <th className="py-3 px-4">Category & Prospect Type</th>
                          <th className="py-3 px-4">Contact Info</th>
                          <th className="py-3 px-4">Completeness / AI</th>
                          <th className="py-3 px-4">Links & Source</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {searchResponse.results.map((r, idx) => {
                          const completeness = getContactCompleteness(r);
                          return (
                            <tr key={idx} className="hover:bg-slate-50/70">
                              <td className="py-3 px-3">
                                {r.buyerId && r.website ? (
                                  <input
                                    type="checkbox"
                                    checked={selectedProspectIds.includes(r.buyerId)}
                                    onChange={() =>
                                      setSelectedProspectIds((prev) =>
                                        prev.includes(r.buyerId!)
                                          ? prev.filter((id) => id !== r.buyerId)
                                          : [...prev, r.buyerId!]
                                      )
                                    }
                                    title="Select for Firecrawl website investigation"
                                  />
                                ) : null}
                              </td>
                              <td className="py-3 px-4 max-w-[230px]">
                                <div className="font-semibold text-slate-900">{r.companyName}</div>
                                <div className="text-[11px] text-slate-500">
                                  {[r.city, r.state, r.country].filter(Boolean).join(', ')}
                                </div>
                                {r.fullAddress && (
                                  <div className="text-[11px] text-slate-400 truncate">
                                    {r.fullAddress}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4">
                                <div className="font-medium text-slate-800">
                                  {r.prospectClassification || r.businessCategory}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {r.prospectLabel || r.prospectType || 'Unclassified'}
                                </div>
                                {r.matchReason && (
                                  <div className="text-[11px] text-slate-400 mt-0.5 max-w-[220px]">
                                    {r.matchReason}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 space-y-0.5 max-w-[200px]">
                                <div className="truncate font-mono text-slate-700">
                                  {r.email || <span className="text-amber-700 font-sans">No public email</span>}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {r.phone || 'No public phone'}
                                  {r.contactVerificationStatus && (
                                    <span className="ml-1.5 text-slate-400">
                                      ({r.contactVerificationStatus})
                                    </span>
                                  )}
                                </div>
                                {r.emailDomainMismatch && (
                                  <div className="text-[11px] text-amber-700 font-medium">
                                    Email domain mismatch — review
                                  </div>
                                )}
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {(r.location_verification_status || r.locationVerificationStatus) && (
                                    <StatusBadge
                                      variant={
                                        (r.location_verification_status || r.locationVerificationStatus) === 'Verified'
                                          ? 'success'
                                          : 'warning'
                                      }
                                    >
                                      Loc: {r.location_verification_status || r.locationVerificationStatus}
                                    </StatusBadge>
                                  )}
                                  {(r.website_verification_status || r.websiteVerificationStatus) && (
                                    <StatusBadge
                                      variant={
                                        (r.website_verification_status || r.websiteVerificationStatus) === 'Verified Domain'
                                          ? 'info'
                                          : 'warning'
                                      }
                                    >
                                      Web: {r.website_verification_status || r.websiteVerificationStatus}
                                    </StatusBadge>
                                  )}
                                  {r.email_verification_status && (
                                    <StatusBadge
                                      variant={
                                        r.email_verification_status === 'Verified'
                                          ? 'success'
                                          : r.email_verification_status === 'Invalid' || r.email_verification_status === 'Missing'
                                          ? 'neutral'
                                          : 'warning'
                                      }
                                    >
                                      Email: {r.email_verification_status}
                                    </StatusBadge>
                                  )}
                                  {r.importer_verification_status && (
                                    <StatusBadge
                                      variant={
                                        r.importer_verification_status === 'Verified Importer'
                                          ? 'success'
                                          : 'neutral'
                                      }
                                    >
                                      {r.importer_verification_status}
                                    </StatusBadge>
                                  )}
                                </div>
                              </td>
                              <td className="py-3 px-4 space-y-1">
                                <StatusBadge variant={completeness.variant}>
                                  {completeness.label}
                                </StatusBadge>
                                {r.relevanceScore !== undefined && (
                                  <div className="text-[11px] text-slate-600">
                                    AI Score: <strong>{r.relevanceScore}/100</strong>
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 space-y-1">
                                <div className="text-slate-700 font-medium">{r.providerSource}</div>
                                {r.retrievedAt && (
                                  <div className="text-[10px] text-slate-500">
                                    {new Date(r.retrievedAt).toLocaleDateString()}
                                  </div>
                                )}
                                <div className="flex flex-wrap gap-2 text-[11px]">
                                  {r.sourceUrl && (
                                    <a
                                      href={r.sourceUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-0.5 text-slate-600 hover:underline"
                                    >
                                      Source <ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                  )}
                                  {r.website && (
                                    <a
                                      href={
                                        /^https?:\/\//i.test(r.website)
                                          ? r.website
                                          : `https://${r.website}`
                                      }
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-0.5 text-blue-600 hover:underline"
                                    >
                                      Website <ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                  )}
                                  <a
                                    href={buildGoogleMapsUrl(r)}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-0.5 text-blue-600 hover:underline"
                                  >
                                    Maps <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setDetailItem(r)}
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                                    title="View full prospect details"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
                                  {r.coverageLevel && (
                                    <StatusBadge variant="neutral">
                                      {r.coverageLevel}
                                    </StatusBadge>
                                  )}
                                  {r.status === 'save_failed' ? (
                                    <StatusBadge variant="error" dot>
                                      Save Failed
                                    </StatusBadge>
                                  ) : r.buyerId ? (
                                    <StatusBadge
                                      variant={r.status === 'new' ? 'success' : 'neutral'}
                                      dot
                                    >
                                      {r.status === 'new' ? 'Auto-Saved' : 'Already in DB'}
                                    </StatusBadge>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={savingRowIdx === idx}
                                      onClick={() => handleSaveOne(r, idx)}
                                      className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-medium disabled:opacity-50"
                                    >
                                      {savingRowIdx === idx ? 'Saving...' : 'Save'}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {searchResponse.directories && searchResponse.directories.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-slate-800">
                      Directories / Marketplaces ({searchResponse.directories.length} excluded from Buyer Database)
                    </h3>
                    <span className="text-[11px] text-slate-500">Not saved as direct buyers</span>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {searchResponse.directories.map((d, i) => (
                      <div key={i} className="py-2 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-800 truncate">{d.title}</div>
                          <div className="text-[11px] text-slate-500 truncate">{d.domain}</div>
                        </div>
                        <a
                          href={d.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline shrink-0"
                        >
                          Open <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {searchResponse.rejectedResults && searchResponse.rejectedResults.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-2">
                  <h3 className="text-xs font-semibold text-slate-800">
                    Rejected / Excluded Results ({searchResponse.rejectedResults.length})
                  </h3>
                  <div className="divide-y divide-slate-100 text-xs max-h-48 overflow-y-auto">
                    {searchResponse.rejectedResults.map((rej, i) => (
                      <div key={i} className="py-1.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium text-slate-800 truncate">{rej.title}</div>
                          <div className="text-[11px] text-rose-700">{rej.reason}</div>
                        </div>
                        <span className="text-[11px] text-slate-400 shrink-0">{rej.domain}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {!searchResponse && (
            <EmptyState
              icon={CheckCircle2}
              title="Free-First Discovery via OpenStreetMap"
              description="Search mapped international businesses by product keyword, country, state, or city with zero paid API fees. Discovered businesses are potential prospects for your review."
            />
          )}
        </>
      )}

      <Modal
        open={!!detailItem}
        onClose={() => setDetailItem(null)}
        title={detailItem?.companyName ?? ''}
        subtitle={
          detailItem
            ? `Source: ${detailItem.providerSource} • Discovered: ${new Date(
                detailItem.retrievedAt ?? Date.now()
              ).toLocaleString()}`
            : ''
        }
        maxWidth="lg"
        footer={
          <button
            type="button"
            onClick={() => setDetailItem(null)}
            className="px-3.5 py-2 rounded-lg text-xs border border-slate-200 text-slate-700"
          >
            Close
          </button>
        }
      >
        {detailItem && (
          <div className="space-y-3 text-xs">
            <div>
              <span className="text-slate-400 block">Address</span>
              <span className="font-medium text-slate-900">
                {detailItem.fullAddress ||
                  [detailItem.city, detailItem.state, detailItem.country]
                    .filter(Boolean)
                    .join(', ')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="text-slate-400 block">Email</span>
                <span className="font-medium text-slate-900">
                  {detailItem.email || 'Not available'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Phone</span>
                <span className="font-medium text-slate-900">
                  {detailItem.phone || 'Not available'}
                </span>
              </div>
            </div>
            {detailItem.aiEvidence && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <span className="font-semibold text-slate-800 block">
                  AI Relevance Evidence ({detailItem.relevanceScore ?? 'N/A'}/100)
                </span>
                <p className="text-slate-600 mt-0.5">{detailItem.aiEvidence}</p>
              </div>
            )}
            <div className="flex gap-3 pt-1">
              {detailItem.sourceUrl && (
                <a
                  href={detailItem.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 hover:underline inline-flex items-center gap-1"
                >
                  Open in OpenStreetMap <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <a
                href={buildGoogleMapsUrl(detailItem)}
                target="_blank"
                rel="noreferrer"
                className="text-blue-600 hover:underline inline-flex items-center gap-1"
              >
                Open in Google Maps <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={investigateConfirmOpen}
        onClose={() => setInvestigateConfirmOpen(false)}
        title="Confirm Firecrawl Website Investigation"
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setInvestigateConfirmOpen(false)}
              className="px-3.5 py-2 rounded-lg text-xs border border-slate-200 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={investigatingBatch}
              onClick={async () => {
                setInvestigatingBatch(true);
                try {
                  const res = await apiRequest<{
                    results: {
                      buyerId: string;
                      ok: boolean;
                      error?: string;
                      analysis?: {
                        productRelevance: string;
                        businessType: string;
                        importerEvidence: string;
                      };
                    }[];
                    totalCreditsUsed: number;
                  }>('/api/buyers/investigate-batch', {
                    method: 'POST',
                    body: JSON.stringify({
                      buyerIds: selectedProspectIds.slice(0, 10),
                      maxPagesPerSite: 4,
                      targetProduct: product.trim(),
                      confirmed: true,
                    }),
                  });

                  const mapped = res.results.map((item) => {
                    const match = searchResponse?.results.find((r) => r.buyerId === item.buyerId);
                    return {
                      buyerId: item.buyerId,
                      companyName: match?.companyName ?? item.buyerId,
                      ok: item.ok,
                      reason: item.ok && item.analysis
                        ? `${item.analysis.productRelevance} • ${item.analysis.businessType} • ${item.analysis.importerEvidence}`
                        : item.error ?? 'Investigation failed',
                    };
                  });
                  setInvestigationSummary(mapped);
                  setInvestigateConfirmOpen(false);
                  await refreshAll();
                  addToast(
                    'success',
                    'Website Investigation Complete',
                    `Investigated ${res.results.filter((r) => r.ok).length}/${res.results.length} website(s) (${res.totalCreditsUsed} credits).`
                  );
                } catch (err) {
                  addToast(
                    'error',
                    'Batch investigation failed',
                    err instanceof Error ? err.message : undefined
                  );
                } finally {
                  setInvestigatingBatch(false);
                }
              }}
              className="px-3.5 py-2 rounded-lg text-xs bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {investigatingBatch ? 'Investigating...' : 'Confirm & Investigate'}
            </button>
          </>
        }
      >
        <p className="text-xs text-slate-600 leading-relaxed">
          Investigate up to <strong>{Math.min(10, selectedProspectIds.length)}</strong> selected
          prospect website(s) using Firecrawl (max 4 pages per site). Cached websites will not
          consume additional Firecrawl credits.
        </p>
      </Modal>
    </div>
  );
};

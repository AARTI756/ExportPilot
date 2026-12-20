import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Upload,
  Download,
  Eye,
  Pencil,
  Trash2,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Database,
  ExternalLink,
  Globe,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useApp } from '../../context/AppContext';
import type {
  Buyer,
  BuyerContact,
  BuyerEvidence,
  BuyerSource,
  ClassificationType,
} from '../../types/buyer';
import { BUSINESS_CATEGORIES } from '../../data/sampleData';
import {
  StatusBadge,
  classificationVariant,
  emailStatusVariant,
  outreachVariant,
} from '../ui/StatusBadge';
import { Modal } from '../ui/Modal';
import { EmptyState } from '../ui/EmptyState';
import { exportBuyersToCSV, parseBuyersFromCSV } from '../../utils/csv';

type SortField = 'created_at' | 'company_name' | 'country' | 'email_status';

const EMPTY_FORM = {
  companyName: '',
  contactName: '',
  designation: '',
  businessCategory: 'Importer',
  productRelevance: '',
  country: 'United States',
  state: '',
  city: '',
  fullAddress: '',
  postalCode: '',
  website: '',
  email: '',
  phone: '',
  classification: 'Unclassified' as ClassificationType,
  notes: '',
};

export const DatabasePage: React.FC = () => {
  const { refreshAll, addToast } = useApp();

  const [pagedBuyers, setPagedBuyers] = useState<Buyer[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [countries, setCountries] = useState<string[]>([]);
  const [sources, setSources] = useState<string[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [emailFilter, setEmailFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [verificationFilter, setVerificationFilter] = useState('');
  const [relevanceFilter, setRelevanceFilter] = useState('');
  const [importerFilter, setImporterFilter] = useState('');
  const [sortField, setSortField] = useState<SortField>('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [viewDetail, setViewDetail] = useState<{
    buyer: Buyer;
    contacts: BuyerContact[];
    sources: BuyerSource[];
    evidence: BuyerEvidence[];
  } | null>(null);
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  const [investigatingId, setInvestigatingId] = useState<string | null>(null);
  const [batchInvestigateOpen, setBatchInvestigateOpen] = useState(false);
  const [batchMaxPages, setBatchMaxPages] = useState(4);
  const [batchRunning, setBatchRunning] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingBuyer, setEditingBuyer] = useState<Buyer | null>(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<Buyer | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchPagedBuyers = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        sortField,
        sortDir,
      });
      if (search.trim()) params.set('search', search.trim());
      if (countryFilter) params.set('country', countryFilter);
      if (categoryFilter) params.set('category', categoryFilter);
      if (emailFilter) params.set('emailStatus', emailFilter);
      if (classFilter) params.set('classification', classFilter);
      if (providerFilter) params.set('provider', providerFilter);
      if (verificationFilter) params.set('verificationStatus', verificationFilter);
      if (relevanceFilter) params.set('productRelevance', relevanceFilter);
      if (importerFilter) params.set('importerEvidence', importerFilter);

      const res = await apiRequest<{
        buyers: Buyer[];
        total: number;
        page: number;
        totalPages: number;
        filterOptions: { countries: string[]; sources?: string[] };
      }>(`/api/buyers?${params.toString()}`);

      setPagedBuyers(res.buyers);
      setTotalRecords(res.total);
      setTotalPages(res.totalPages);
      setCountries(res.filterOptions?.countries ?? []);
      setSources(res.filterOptions?.sources ?? []);
    } catch (err) {
      addToast('error', 'Failed to load buyers', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingList(false);
    }
  }, [
    page,
    pageSize,
    sortField,
    sortDir,
    search,
    countryFilter,
    categoryFilter,
    emailFilter,
    classFilter,
    providerFilter,
    verificationFilter,
    relevanceFilter,
    importerFilter,
    addToast,
  ]);

  useEffect(() => {
    fetchPagedBuyers();
  }, [fetchPagedBuyers]);

  const safePage = Math.min(page, totalPages);

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const openDetails = async (b: Buyer) => {
    try {
      const [res, evRes] = await Promise.all([
        apiRequest<{
          buyer: Buyer;
          contacts: BuyerContact[];
          sources: BuyerSource[];
        }>(`/api/buyers/${b.id}`),
        apiRequest<{ evidence: BuyerEvidence[] }>(`/api/buyers/${b.id}/evidence`).catch(() => ({
          evidence: [],
        })),
      ]);
      setViewDetail({ ...res, evidence: evRes.evidence ?? [] });
    } catch (err) {
      addToast('error', 'Failed to load buyer details', err instanceof Error ? err.message : undefined);
    }
  };

  const handleInvestigateWebsite = async (buyerId: string, maxPages = 4) => {
    setInvestigatingId(buyerId);
    try {
      const res = await apiRequest<{
        buyer: Buyer;
        evidence: BuyerEvidence[];
        creditsUsed: number;
        fromCache: boolean;
        pagesScraped: number;
        warning?: string;
      }>(`/api/buyers/${buyerId}/investigate`, {
        method: 'POST',
        body: JSON.stringify({ maxPages }),
      });
      await fetchPagedBuyers();
      await refreshAll();
      if (viewDetail && viewDetail.buyer.id === buyerId) {
        setViewDetail((prev) =>
          prev
            ? {
                ...prev,
                buyer: res.buyer ?? prev.buyer,
                evidence: res.evidence ?? prev.evidence,
              }
            : null
        );
      }
      addToast(
        'success',
        'Website Investigated',
        `${res.pagesScraped} page(s) analyzed (${res.creditsUsed} credit(s)${res.fromCache ? ', cached' : ''}).${res.warning ? ` ${res.warning}` : ''}`
      );
    } catch (err) {
      addToast(
        'error',
        'Website investigation failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setInvestigatingId(null);
    }
  };

  const handleBatchInvestigate = async () => {
    setBatchRunning(true);
    try {
      const res = await apiRequest<{
        results: { buyerId: string; ok: boolean; error?: string }[];
        totalCreditsUsed: number;
      }>('/api/buyers/investigate-batch', {
        method: 'POST',
        body: JSON.stringify({
          buyerIds: selectedIds.slice(0, 10),
          maxPagesPerSite: batchMaxPages,
          confirmed: true,
        }),
      });
      setBatchInvestigateOpen(false);
      await fetchPagedBuyers();
      await refreshAll();
      const okCount = res.results.filter((r) => r.ok).length;
      addToast(
        okCount > 0 ? 'success' : 'warning',
        'Batch Website Investigation Complete',
        `${okCount}/${res.results.length} succeeded (${res.totalCreditsUsed} total credits used).`
      );
    } catch (err) {
      addToast(
        'error',
        'Batch investigation failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setBatchRunning(false);
    }
  };

  const handleEnrich = async (buyerId: string, useWebsiteResearch = false) => {
    setEnrichingId(buyerId);
    try {
      const res = await apiRequest<{
        buyer: Buyer;
        contactsAdded: number;
        providersUsed: string[];
        notes: string[];
      }>(`/api/buyers/${buyerId}/enrich`, {
        method: 'POST',
        body: JSON.stringify({ useApollo: true, useWebsiteResearch }),
      });
      await refreshAll();
      if (viewDetail?.buyer.id === buyerId) {
        await openDetails(res.buyer);
      }
      addToast(
        res.contactsAdded > 0 ? 'success' : 'info',
        'Enrichment completed',
        res.contactsAdded > 0
          ? `Added ${res.contactsAdded} contact(s) via ${res.providersUsed.join(', ')}.`
          : res.notes[0] ?? 'No new contact details found.'
      );
    } catch (err) {
      addToast('error', 'Enrichment failed', err instanceof Error ? err.message : undefined);
    } finally {
      setEnrichingId(null);
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingBuyer) {
        await apiRequest(`/api/buyers/${editingBuyer.id}`, {
          method: 'PUT',
          body: JSON.stringify(formData),
        });
        addToast('success', 'Buyer updated', `${formData.companyName} saved.`);
      } else {
        const res = await apiRequest<{ isNew: boolean; mergedReason?: string }>('/api/buyers', {
          method: 'POST',
          body: JSON.stringify(formData),
        });
        setPage(1);
        addToast(
          res.isNew ? 'success' : 'info',
          res.isNew ? 'Buyer added' : 'Merged with existing company',
          res.isNew
            ? `${formData.companyName} saved to database.`
            : `Matched existing record (${res.mergedReason}).`
        );
      }
      setFormOpen(false);
      await Promise.all([refreshAll(), fetchPagedBuyers()]);
    } catch (err) {
      addToast('error', 'Save failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiRequest(`/api/buyers/${deleteTarget.id}`, { method: 'DELETE' });
      addToast('info', 'Buyer deleted', `${deleteTarget.company_name} removed.`);
      setDeleteTarget(null);
      await Promise.all([refreshAll(), fetchPagedBuyers()]);
    } catch (err) {
      addToast('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    try {
      const res = await apiRequest<{ deleted: number }>('/api/buyers/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds }),
      });
      setSelectedIds([]);
      await Promise.all([refreshAll(), fetchPagedBuyers()]);
      addToast('info', 'Bulk delete completed', `Removed ${res.deleted} buyer(s).`);
    } catch (err) {
      addToast('error', 'Bulk delete failed', err instanceof Error ? err.message : undefined);
    }
  };

  const handleCSVUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const parsed = await parseBuyersFromCSV(file);
    if (parsed.error) {
      addToast('error', 'CSV Import Failed', parsed.error);
      return;
    }

    try {
      const res = await apiRequest<{ created: number; merged: number; errors: string[] }>(
        '/api/buyers/import',
        {
          method: 'POST',
          body: JSON.stringify({ buyers: parsed.buyers }),
        }
      );
      setPage(1);
      await Promise.all([refreshAll(), fetchPagedBuyers()]);
      addToast(
        'success',
        'CSV Import Completed',
        `Created ${res.created} new and merged ${res.merged} duplicate record(s).`
      );
    } catch (err) {
      addToast('error', 'CSV Import Failed', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search company, contact, email, address, city..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setBatchInvestigateOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100"
                >
                  <Globe className="w-3.5 h-3.5" />
                  Investigate Selected ({Math.min(10, selectedIds.length)})
                </button>
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Selected ({selectedIds.length})
                </button>
              </>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleCSVUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>
            <button
              type="button"
              onClick={() => {
                if (pagedBuyers.length === 0) {
                  addToast('warning', 'Nothing to export');
                  return;
                }
                exportBuyersToCSV(pagedBuyers);
                addToast('success', 'CSV Exported', `Exported ${pagedBuyers.length} record(s).`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingBuyer(null);
                setFormData(EMPTY_FORM);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Buyer
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <select
            value={countryFilter}
            onChange={(e) => {
              setCountryFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Countries</option>
            {countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Categories</option>
            {BUSINESS_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={emailFilter}
            onChange={(e) => {
              setEmailFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Email Statuses</option>
            <option value="Verified email">Verified email</option>
            <option value="Provider-reported email">Provider-reported email</option>
            <option value="Format-valid email">Format-valid email</option>
            <option value="Invalid email">Invalid email</option>
            <option value="Missing email">Missing email</option>
          </select>

          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Classifications</option>
            <option value="Relevant buyer">Relevant buyer</option>
            <option value="Potential buyer">Potential buyer</option>
            <option value="Low relevance">Low relevance</option>
            <option value="Individual">Individual</option>
            <option value="Unclassified">Unclassified</option>
          </select>

          <select
            value={providerFilter}
            onChange={(e) => {
              setProviderFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Providers</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={verificationFilter}
            onChange={(e) => {
              setVerificationFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Verification Statuses</option>
            <option value="Verified Domain">Verified Domain</option>
            <option value="Verified">Location Verified</option>
            <option value="Review Required">Review Required</option>
            <option value="Unverified">Unverified</option>
          </select>

          <select
            value={relevanceFilter}
            onChange={(e) => {
              setRelevanceFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Product Relevance</option>
            <option value="Strong match">Strong match</option>
            <option value="Possible match">Possible match</option>
            <option value="Low relevance">Low relevance</option>
            <option value="Irrelevant">Irrelevant</option>
            <option value="Unverified">Unverified</option>
          </select>

          <select
            value={importerFilter}
            onChange={(e) => {
              setImporterFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Importer Evidence</option>
            <option value="Explicit import claim">Explicit import claim</option>
            <option value="No import evidence">No import evidence</option>
            <option value="Conflicting evidence">Conflicting evidence</option>
            <option value="Unverified">Unverified</option>
          </select>
        </div>
      </div>

      {loadingList && pagedBuyers.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-xs text-slate-500">
          Loading buyer records...
        </div>
      ) : pagedBuyers.length === 0 ? (
        <EmptyState
          icon={Database}
          title="No buyers found"
          description="Use Buyer Discovery, Add Buyer, or Import CSV to populate your persistent buyer database."
        />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  <th className="py-3 px-3">
                    <input
                      type="checkbox"
                      checked={
                        pagedBuyers.length > 0 &&
                        pagedBuyers.every((b) => selectedIds.includes(b.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedIds(pagedBuyers.map((b) => b.id));
                        } else {
                          setSelectedIds([]);
                        }
                      }}
                    />
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('company_name')}
                      className="inline-flex items-center gap-1"
                    >
                      Company / Contact <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('country')}
                      className="inline-flex items-center gap-1"
                    >
                      Location <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">Category & Classification</th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('email_status')}
                      className="inline-flex items-center gap-1"
                    >
                      Email <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">Outreach</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {pagedBuyers.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(b.id)}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(b.id)
                              ? prev.filter((x) => x !== b.id)
                              : [...prev, b.id]
                          )
                        }
                      />
                    </td>
                    <td className="py-3 px-4 max-w-[220px]">
                      <div className="font-semibold text-slate-900 truncate">
                        {b.company_name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {b.contact_name || 'No primary contact'}
                        {b.designation ? ` • ${b.designation}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      <div>{[b.city, b.state].filter(Boolean).join(', ')}</div>
                      <div className="text-[11px] text-slate-400">{b.country}</div>
                      {b.location_verification_status && (
                        <div className="mt-1">
                          <StatusBadge
                            variant={
                              b.location_verification_status === 'Verified'
                                ? 'success'
                                : b.location_verification_status === 'Mismatch'
                                ? 'error'
                                : 'warning'
                            }
                          >
                            Loc: {b.location_verification_status}
                          </StatusBadge>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 space-y-1">
                      <div className="font-medium text-slate-800">{b.business_category}</div>
                      <div className="flex flex-wrap gap-1">
                        <StatusBadge variant={classificationVariant(b.classification)}>
                          {b.buyer_classification || b.classification}
                        </StatusBadge>
                        {b.importer_verification_status && (
                          <StatusBadge
                            variant={
                              b.importer_verification_status === 'Verified Importer'
                                ? 'success'
                                : 'neutral'
                            }
                          >
                            {b.importer_verification_status}
                          </StatusBadge>
                        )}
                      </div>
                      {b.website_verification_status && (
                        <div>
                          <StatusBadge
                            variant={
                              b.website_verification_status === 'Verified Domain'
                                ? 'info'
                                : b.website_verification_status === 'Missing'
                                ? 'neutral'
                                : 'warning'
                            }
                          >
                            Web: {b.website_verification_status}
                          </StatusBadge>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-[210px]">
                      <div className="truncate text-slate-700">
                        {b.email || <span className="text-slate-400 italic">No email</span>}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        <StatusBadge variant={emailStatusVariant(b.email_status)} dot>
                          {b.email_verification_status || b.email_status}
                        </StatusBadge>
                        {b.phone_verification_status && b.phone_verification_status !== 'Missing' && (
                          <StatusBadge variant="neutral">
                            Phone: {b.phone_verification_status}
                          </StatusBadge>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 space-y-0.5">
                      <div className="font-medium text-slate-700">{b.provider_source}</div>
                      <div className="text-[10px] text-slate-400">
                        {b.date_discovered ? `Disc: ${new Date(b.date_discovered).toLocaleDateString()}` : ''}
                      </div>
                      {b.last_investigated_at && (
                        <div className="text-[10px] text-emerald-700">
                          Inv: {new Date(b.last_investigated_at).toLocaleDateString()}
                        </div>
                      )}
                      {b.source_url && (
                        <a
                          href={b.source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[11px] text-blue-600 hover:underline"
                        >
                          Source <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge variant={outreachVariant(b.outreach_status)}>
                        {b.outreach_status}
                      </StatusBadge>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDetails(b)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50"
                          title="View details & provenance"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={enrichingId === b.id}
                          onClick={() => handleEnrich(b.id, true)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-40"
                          title="Enrich contact via Apollo / Website"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                        </button>
                        {b.website && (
                          <button
                            type="button"
                            disabled={investigatingId === b.id}
                            onClick={() => void handleInvestigateWebsite(b.id)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 disabled:opacity-40"
                            title="Investigate Website via Firecrawl"
                          >
                            <Globe
                              className={`w-3.5 h-3.5 ${
                                investigatingId === b.id ? 'animate-spin' : ''
                              }`}
                            />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBuyer(b);
                            setFormData({
                              companyName: b.company_name,
                              contactName: b.contact_name,
                              designation: b.designation,
                              businessCategory: b.business_category,
                              productRelevance: b.product_relevance,
                              country: b.country,
                              state: b.state,
                              city: b.city,
                              fullAddress: b.full_address,
                              postalCode: b.postal_code,
                              website: b.website,
                              email: b.email,
                              phone: b.phone,
                              classification: b.classification,
                              notes: b.notes,
                            });
                            setFormOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                          title="Edit buyer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(b)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                          title="Delete buyer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
            <span>
              Showing {(safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, totalRecords)} of {totalRecords}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-medium">
                Page {safePage} of {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Details Modal with Contacts & Source Provenance */}
      <Modal
        open={!!viewDetail}
        onClose={() => setViewDetail(null)}
        title={viewDetail?.buyer.company_name ?? ''}
        subtitle={`Source: ${viewDetail?.buyer.provider_source ?? ''} • Discovered: ${
          viewDetail ? new Date(viewDetail.buyer.date_discovered).toLocaleDateString() : ''
        }`}
        maxWidth="2xl"
        footer={
          <div className="flex items-center gap-2">
            {viewDetail && (
              <button
                type="button"
                disabled={enrichingId === viewDetail.buyer.id}
                onClick={() => handleEnrich(viewDetail.buyer.id, true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Enrich Contacts
              </button>
            )}
            <button
              type="button"
              onClick={() => setViewDetail(null)}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200"
            >
              Close
            </button>
          </div>
        }
      >
        {viewDetail && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="text-slate-400 block">Full Business Address</span>
                <span className="font-medium text-slate-900">
                  {viewDetail.buyer.full_address ||
                    [viewDetail.buyer.city, viewDetail.buyer.state, viewDetail.buyer.country]
                      .filter(Boolean)
                      .join(', ')}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Website</span>
                {viewDetail.buyer.website ? (
                  <a
                    href={
                      /^https?:\/\//i.test(viewDetail.buyer.website)
                        ? viewDetail.buyer.website
                        : `https://${viewDetail.buyer.website}`
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                  >
                    {viewDetail.buyer.website} <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  '—'
                )}
              </div>
              <div>
                <span className="text-slate-400 block">Primary Email</span>
                <span className="font-medium text-slate-900">
                  {viewDetail.buyer.email || '—'}
                </span>
                <div className="mt-1">
                  <StatusBadge variant={emailStatusVariant(viewDetail.buyer.email_status)} dot>
                    {viewDetail.buyer.email_status}
                  </StatusBadge>
                </div>
              </div>
              <div>
                <span className="text-slate-400 block">Phone ({viewDetail.buyer.phone_status})</span>
                <span className="font-medium text-slate-900">
                  {viewDetail.buyer.phone || '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Website Investigation</span>
                <span className="font-medium text-slate-900">
                  {viewDetail.buyer.website_investigation_status || 'Not investigated'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Product Relevance</span>
                <span className="font-medium text-slate-900">
                  {viewDetail.buyer.product_relevance_label || 'Unverified'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Importer Evidence</span>
                <span className="font-medium text-slate-900">
                  {viewDetail.buyer.importer_evidence_label || 'Unverified'}
                </span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <h4 className="font-semibold text-slate-900">
                  Website Intelligence Evidence ({viewDetail.evidence.length})
                </h4>
                {viewDetail.buyer.website && (
                  <button
                    type="button"
                    disabled={investigatingId === viewDetail.buyer.id}
                    onClick={() => void handleInvestigateWebsite(viewDetail.buyer.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-medium hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Globe className="w-3 h-3" />
                    {investigatingId === viewDetail.buyer.id
                      ? 'Investigating...'
                      : 'Investigate Website'}
                  </button>
                )}
              </div>
              {viewDetail.evidence.length === 0 ? (
                <p className="text-slate-500">
                  No Firecrawl website evidence saved yet. Click Investigate Website to inspect up to 4 key pages.
                </p>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {viewDetail.evidence.map((ev) => (
                    <div key={ev.id} className="px-3 py-2 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900">{ev.evidence_type}</span>
                        <StatusBadge
                          variant={
                            ev.verification_status.includes('Strong') ||
                            ev.verification_status.includes('supported') ||
                            ev.verification_status.includes('Verified')
                              ? 'success'
                              : ev.verification_status.includes('Conflicting') ||
                                ev.verification_status.includes('Irrelevant')
                              ? 'error'
                              : 'warning'
                          }
                        >
                          {ev.verification_status}
                        </StatusBadge>
                      </div>
                      <p className="text-slate-600">{ev.summary}</p>
                      <div className="flex items-center justify-between text-[10px] text-slate-400">
                        <span>
                          {ev.provider_name} • {new Date(ev.retrieved_at).toLocaleString()}
                        </span>
                        {ev.source_url && (
                          <a
                            href={ev.source_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 text-blue-600 hover:underline"
                          >
                            Source Page <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-semibold text-slate-900 mb-1.5">
                Contacts ({viewDetail.contacts.length})
              </h4>
              {viewDetail.contacts.length === 0 ? (
                <p className="text-slate-500">No contacts linked yet.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                  {viewDetail.contacts.map((c) => (
                    <div key={c.id} className="px-3 py-2 flex items-center justify-between">
                      <div>
                        <div className="font-medium text-slate-900">
                          {c.contact_name || 'Unnamed Contact'}{' '}
                          {c.designation && `• ${c.designation}`}
                        </div>
                        <div className="text-slate-500">
                          {c.email || 'No email'} • {c.phone || 'No phone'} ({c.provider_source})
                        </div>
                      </div>
                      <StatusBadge variant={emailStatusVariant(c.email_status)}>
                        {c.email_status}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="font-semibold text-slate-900 mb-1.5">
                Source Provenance History ({viewDetail.sources.length})
              </h4>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100">
                {viewDetail.sources.map((s) => (
                  <div key={s.id} className="px-3 py-2 flex items-center justify-between">
                    <div>
                      <span className="font-medium text-slate-900">{s.provider}</span>
                      {s.source_url && (
                        <a
                          href={s.source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-2 text-blue-600 hover:underline"
                        >
                          View Source
                        </a>
                      )}
                    </div>
                    <span className="text-slate-400">
                      {new Date(s.retrieved_at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingBuyer ? 'Edit Buyer Record' : 'Add Buyer Manually'}
        maxWidth="2xl"
      >
        <form onSubmit={handleSaveForm} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Company Name *</label>
              <input
                type="text"
                required
                value={formData.companyName}
                onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Contact Name</label>
              <input
                type="text"
                value={formData.contactName}
                onChange={(e) => setFormData({ ...formData, contactName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Designation</label>
              <input
                type="text"
                value={formData.designation}
                onChange={(e) => setFormData({ ...formData, designation: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Email</label>
              <input
                type="text"
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Country *</label>
              <input
                type="text"
                required
                value={formData.country}
                onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">State</label>
                <input
                  type="text"
                  value={formData.state}
                  onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">City</label>
                <input
                  type="text"
                  value={formData.city}
                  onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Website</label>
              <input
                type="text"
                value={formData.website}
                onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Business Category</label>
              <select
                value={formData.businessCategory}
                onChange={(e) => setFormData({ ...formData, businessCategory: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
              >
                {BUSINESS_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Product Relevance</label>
              <input
                type="text"
                value={formData.productRelevance}
                onChange={(e) => setFormData({ ...formData, productRelevance: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-200 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            >
              {editingBuyer ? 'Save Changes' : 'Create Buyer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation */}
      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Confirm Buyer Deletion"
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="px-3.5 py-2 rounded-lg text-xs border border-slate-200 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDelete}
              className="px-3.5 py-2 rounded-lg text-xs bg-rose-600 text-white hover:bg-rose-700"
            >
              Delete Record
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Delete <strong>{deleteTarget?.company_name}</strong> permanently from the database?
        </p>
      </Modal>

      <Modal
        open={batchInvestigateOpen}
        onClose={() => setBatchInvestigateOpen(false)}
        title="Confirm Batch Website Investigation (Firecrawl)"
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setBatchInvestigateOpen(false)}
              className="px-3.5 py-2 rounded-lg text-xs border border-slate-200 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={batchRunning}
              onClick={() => void handleBatchInvestigate()}
              className="px-3.5 py-2 rounded-lg text-xs bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {batchRunning ? 'Investigating...' : 'Confirm & Investigate'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs text-slate-600">
          <p>
            You are about to investigate up to <strong>{Math.min(10, selectedIds.length)}</strong>{' '}
            selected buyer website(s) using Firecrawl. Cached websites will not consume new credits.
          </p>
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Max Pages per Website (Credit Control)
            </label>
            <select
              value={batchMaxPages}
              onChange={(e) => setBatchMaxPages(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value={2}>2 pages (Homepage + Contact/About)</option>
              <option value={4}>4 pages (Recommended)</option>
              <option value={6}>6 pages (Deep wholesale/import check)</option>
            </select>
          </div>
        </div>
      </Modal>
    </div>
  );
};

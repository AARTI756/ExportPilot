import React, { useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type {
  Buyer,
  BuyerCategory,
  BuyerType,
  LeadSource,
} from '../../types/buyer';
import { BUYER_CATEGORIES, LEAD_SOURCES } from '../../data/sampleData';
import {
  StatusBadge,
  classificationVariant,
  emailStatusVariant,
  outreachVariant,
} from '../ui/StatusBadge';
import { Modal } from '../ui/Modal';
import { EmptyState } from '../ui/EmptyState';
import { exportBuyersToCSV, parseBuyersFromCSV } from '../../utils/csv';

type SortField = 'dateAdded' | 'companyName' | 'country' | 'emailStatus';

const EMPTY_FORM: Omit<Buyer, 'id' | 'dateAdded' | 'emailStatus'> = {
  companyName: '',
  contactPerson: '',
  designation: '',
  country: 'United States',
  state: '',
  city: '',
  productCategory: 'Singing Bowls',
  buyerType: 'B2B',
  buyerCategory: 'Importer',
  website: '',
  email: '',
  phone: '',
  leadSource: 'Manual Entry',
  classificationStatus: 'B2B',
  outreachStatus: 'Not contacted',
  notes: '',
  isDemo: false,
};

export const DatabasePage: React.FC = () => {
  const { buyers, addBuyer, addBuyersBulk, updateBuyer, deleteBuyer, addToast } =
    useApp();

  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [emailFilter, setEmailFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [sortField, setSortField] = useState<SortField>('dateAdded');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [viewBuyer, setViewBuyer] = useState<Buyer | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingBuyer, setEditingBuyer] = useState<Buyer | null>(null);
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState<Buyer | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const countries = useMemo(
    () => Array.from(new Set(buyers.map((b) => b.country))).sort(),
    [buyers]
  );

  const filteredBuyers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = buyers.filter((b) => {
      if (q) {
        const hay =
          `${b.id} ${b.companyName} ${b.contactPerson} ${b.email} ${b.city} ${b.state} ${b.country} ${b.productCategory}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (countryFilter && b.country !== countryFilter) return false;
      if (categoryFilter && b.buyerCategory !== categoryFilter) return false;
      if (emailFilter && b.emailStatus !== emailFilter) return false;
      if (typeFilter && b.classificationStatus !== typeFilter) return false;
      return true;
    });

    list.sort((a, b) => {
      const valA = (a[sortField] ?? '').toLowerCase();
      const valB = (b[sortField] ?? '').toLowerCase();
      if (valA < valB) return sortDir === 'asc' ? -1 : 1;
      if (valA > valB) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }, [
    buyers,
    search,
    countryFilter,
    categoryFilter,
    emailFilter,
    typeFilter,
    sortField,
    sortDir,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredBuyers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedBuyers = filteredBuyers.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const openAddModal = () => {
    setEditingBuyer(null);
    setFormData(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEditModal = (buyer: Buyer) => {
    setEditingBuyer(buyer);
    setFormData({
      companyName: buyer.companyName,
      contactPerson: buyer.contactPerson,
      designation: buyer.designation,
      country: buyer.country,
      state: buyer.state,
      city: buyer.city,
      productCategory: buyer.productCategory,
      buyerType: buyer.buyerType,
      buyerCategory: buyer.buyerCategory,
      website: buyer.website,
      email: buyer.email,
      phone: buyer.phone,
      leadSource: buyer.leadSource,
      classificationStatus: buyer.classificationStatus,
      outreachStatus: buyer.outreachStatus,
      notes: buyer.notes ?? '',
      isDemo: buyer.isDemo,
    });
    setFormOpen(true);
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.companyName.trim()) {
      addToast('error', 'Company name required', 'Please enter a company or buyer name.');
      return;
    }

    if (editingBuyer) {
      updateBuyer({
        ...editingBuyer,
        ...formData,
        classificationStatus: formData.buyerType,
      });
      addToast('success', 'Buyer updated', `${formData.companyName} has been saved.`);
    } else {
      addBuyer({
        ...formData,
        classificationStatus: formData.buyerType,
      });
      setPage(1);
      addToast('success', 'Buyer added', `${formData.companyName} added to database.`);
    }
    setFormOpen(false);
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    deleteBuyer(deleteTarget.id);
    addToast('info', 'Buyer deleted', `${deleteTarget.companyName} was removed.`);
    setDeleteTarget(null);
  };

  const handleCSVUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const result = await parseBuyersFromCSV(file);
    if (result.error) {
      addToast('error', 'CSV Import Failed', result.error);
      return;
    }

    addBuyersBulk(result.buyers, 'CSV Import');
    setPage(1);
    if (result.warnings.length > 0) {
      addToast(
        'warning',
        `Imported ${result.buyers.length} buyer(s) with warnings`,
        result.warnings[0]
      );
    } else {
      addToast(
        'success',
        'CSV Import Successful',
        `Added ${result.buyers.length} buyer record(s) from ${file.name}.`
      );
    }
  };

  const handleExportCSV = () => {
    if (filteredBuyers.length === 0) {
      addToast('warning', 'Nothing to export', 'No buyer records match the current filters.');
      return;
    }
    exportBuyersToCSV(filteredBuyers);
    addToast(
      'success',
      'CSV Exported',
      `Downloaded ${filteredBuyers.length} buyer record(s).`
    );
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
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
              placeholder="Search company, contact, email, city, or ID..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Buyer
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
          <select
            value={countryFilter}
            onChange={(e) => {
              setCountryFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-700"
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
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <option value="">All Categories</option>
            {BUYER_CATEGORIES.map((c) => (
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
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <option value="">All Email Statuses</option>
            <option value="Valid format">Valid format</option>
            <option value="Invalid format">Invalid format</option>
            <option value="Missing email">Missing email</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <option value="">All Buyer Types</option>
            <option value="B2B">B2B</option>
            <option value="Individual">Individual</option>
            <option value="Unclassified">Unclassified</option>
          </select>
        </div>
      </div>

      {/* Table */}
      {filteredBuyers.length === 0 ? (
        <EmptyState
          icon={Database}
          title="No buyers match your filters"
          description="Adjust your search query or filter criteria, or add a new buyer record."
          action={
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCountryFilter('');
                setCategoryFilter('');
                setEmailFilter('');
                setTypeFilter('');
              }}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
            >
              Clear All Filters
            </button>
          }
        />
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('companyName')}
                      className="inline-flex items-center gap-1 hover:text-slate-800"
                    >
                      Company / Contact <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('country')}
                      className="inline-flex items-center gap-1 hover:text-slate-800"
                    >
                      Location <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">Category & Type</th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('emailStatus')}
                      className="inline-flex items-center gap-1 hover:text-slate-800"
                    >
                      Email <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">Outreach</th>
                  <th className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleSort('dateAdded')}
                      className="inline-flex items-center gap-1 hover:text-slate-800"
                    >
                      Added <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {pagedBuyers.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {b.id}
                      {b.isDemo && (
                        <div className="mt-0.5">
                          <StatusBadge variant="demo">Demo</StatusBadge>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 max-w-[220px]">
                      <div className="font-semibold text-slate-900 truncate">
                        {b.companyName}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {b.contactPerson} • {b.designation}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      <div>
                        {b.city}
                        {b.city && b.state ? ', ' : ''}
                        {b.state}
                      </div>
                      <div className="text-[11px] text-slate-400">{b.country}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="text-slate-800 font-medium">{b.buyerCategory}</div>
                      <div className="mt-0.5">
                        <StatusBadge variant={classificationVariant(b.classificationStatus)}>
                          {b.classificationStatus}
                        </StatusBadge>
                      </div>
                    </td>
                    <td className="py-3 px-4 max-w-[210px]">
                      <div className="text-slate-700 truncate">
                        {b.email || <span className="text-slate-400 italic">No email</span>}
                      </div>
                      <div className="mt-0.5">
                        <StatusBadge variant={emailStatusVariant(b.emailStatus)} dot>
                          {b.emailStatus}
                        </StatusBadge>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                      {b.leadSource}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusBadge variant={outreachVariant(b.outreachStatus)}>
                        {b.outreachStatus}
                      </StatusBadge>
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                      {b.dateAdded}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewBuyer(b)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50"
                          title="View details"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(b)}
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

          {/* Pagination */}
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
            <span>
              Showing {(safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, filteredBuyers.length)} of{' '}
              {filteredBuyers.length} records
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50"
                aria-label="Previous page"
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
                className="p-1.5 rounded-lg border border-slate-200 bg-white disabled:opacity-40 hover:bg-slate-50"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Details Modal */}
      <Modal
        open={!!viewBuyer}
        onClose={() => setViewBuyer(null)}
        title={viewBuyer?.companyName ?? ''}
        subtitle={`${viewBuyer?.id ?? ''} • Added ${viewBuyer?.dateAdded ?? ''}`}
        maxWidth="xl"
        footer={
          <button
            type="button"
            onClick={() => setViewBuyer(null)}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
          >
            Close
          </button>
        }
      >
        {viewBuyer && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <span className="text-slate-400 block">Contact Person</span>
              <span className="font-medium text-slate-900">
                {viewBuyer.contactPerson} ({viewBuyer.designation})
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Location</span>
              <span className="font-medium text-slate-900">
                {[viewBuyer.city, viewBuyer.state, viewBuyer.country]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Email</span>
              <span className="font-medium text-slate-900">
                {viewBuyer.email || '—'}
              </span>
              <div className="mt-1">
                <StatusBadge variant={emailStatusVariant(viewBuyer.emailStatus)} dot>
                  {viewBuyer.emailStatus}
                </StatusBadge>
              </div>
            </div>
            <div>
              <span className="text-slate-400 block">Phone</span>
              <span className="font-medium text-slate-900">
                {viewBuyer.phone || '—'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Website</span>
              {viewBuyer.website ? (
                <a
                  href={
                    /^https?:\/\//i.test(viewBuyer.website)
                      ? viewBuyer.website
                      : `https://${viewBuyer.website}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                >
                  {viewBuyer.website} <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-slate-500">—</span>
              )}
            </div>
            <div>
              <span className="text-slate-400 block">Product Category</span>
              <span className="font-medium text-slate-900">
                {viewBuyer.productCategory}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">Buyer Classification</span>
              <div className="flex items-center gap-2 mt-0.5">
                <StatusBadge variant={classificationVariant(viewBuyer.classificationStatus)}>
                  {viewBuyer.classificationStatus}
                </StatusBadge>
                <span className="text-slate-700 font-medium">
                  {viewBuyer.buyerCategory}
                </span>
              </div>
            </div>
            <div>
              <span className="text-slate-400 block">Lead Source & Outreach</span>
              <span className="font-medium text-slate-900">
                {viewBuyer.leadSource} • {viewBuyer.outreachStatus}
              </span>
            </div>
            {viewBuyer.notes && (
              <div className="sm:col-span-2 bg-slate-50 p-3 rounded-lg border border-slate-200">
                <span className="text-slate-400 block mb-0.5">Notes</span>
                <p className="text-slate-700">{viewBuyer.notes}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingBuyer ? 'Edit Buyer Record' : 'Add New Buyer'}
        subtitle="Email syntax will be automatically checked on save."
        maxWidth="2xl"
      >
        <form onSubmit={handleSaveForm} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Company Name *
              </label>
              <input
                type="text"
                required
                value={formData.companyName}
                onChange={(e) =>
                  setFormData({ ...formData, companyName: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Contact Person
              </label>
              <input
                type="text"
                value={formData.contactPerson}
                onChange={(e) =>
                  setFormData({ ...formData, contactPerson: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Job Designation
              </label>
              <input
                type="text"
                value={formData.designation}
                onChange={(e) =>
                  setFormData({ ...formData, designation: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Email Address
              </label>
              <input
                type="text"
                value={formData.email}
                onChange={(e) =>
                  setFormData({ ...formData, email: e.target.value })
                }
                placeholder="buyer@company.example.com"
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Country
              </label>
              <input
                type="text"
                value={formData.country}
                onChange={(e) =>
                  setFormData({ ...formData, country: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  State
                </label>
                <input
                  type="text"
                  value={formData.state}
                  onChange={(e) =>
                    setFormData({ ...formData, state: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  City
                </label>
                <input
                  type="text"
                  value={formData.city}
                  onChange={(e) =>
                    setFormData({ ...formData, city: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Buyer Type
              </label>
              <select
                value={formData.buyerType}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    buyerType: e.target.value as BuyerType,
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
              >
                <option value="B2B">B2B</option>
                <option value="Individual">Individual</option>
                <option value="Unclassified">Unclassified</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Buyer Category
              </label>
              <select
                value={formData.buyerCategory}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    buyerCategory: e.target.value as BuyerCategory,
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
              >
                {BUYER_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Website
              </label>
              <input
                type="text"
                value={formData.website}
                onChange={(e) =>
                  setFormData({ ...formData, website: e.target.value })
                }
                placeholder="https://example.com"
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Phone
              </label>
              <input
                type="text"
                value={formData.phone}
                onChange={(e) =>
                  setFormData({ ...formData, phone: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Product Category
              </label>
              <input
                type="text"
                value={formData.productCategory}
                onChange={(e) =>
                  setFormData({ ...formData, productCategory: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Lead Source
              </label>
              <select
                value={formData.leadSource}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    leadSource: e.target.value as LeadSource,
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
              >
                {LEAD_SOURCES.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">
                Notes
              </label>
              <textarea
                rows={2}
                value={formData.notes}
                onChange={(e) =>
                  setFormData({ ...formData, notes: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
            >
              {editingBuyer ? 'Save Changes' : 'Create Buyer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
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
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-rose-600 hover:bg-rose-700"
            >
              Delete Record
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Are you sure you want to remove{' '}
          <span className="font-semibold text-slate-900">
            {deleteTarget?.companyName}
          </span>{' '}
          ({deleteTarget?.id})? This action updates your local database.
        </p>
      </Modal>
    </div>
  );
};

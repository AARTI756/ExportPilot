import React, { useMemo, useState } from 'react';
import {
  MailCheck,
  MailX,
  AlertCircle,
  Info,
  Check,
  Pencil,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { KpiCard } from '../ui/KpiCard';
import { StatusBadge, emailStatusVariant } from '../ui/StatusBadge';
import { getEmailValidationDetail } from '../../utils/validation';
import type { EmailValidationStatus } from '../../types/buyer';

export const ValidationPage: React.FC = () => {
  const { buyers, refreshAll, addToast } = useApp();
  const [filter, setFilter] = useState<'All' | EmailValidationStatus>('All');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftEmail, setDraftEmail] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [checkMx, setCheckMx] = useState(true);
  const [mxByDomain, setMxByDomain] = useState<Record<string, boolean>>({});

  const counts = useMemo(() => {
    const verified = buyers.filter((b) => b.email_status === 'Verified email').length;
    const providerReported = buyers.filter(
      (b) => b.email_status === 'Provider-reported email'
    ).length;
    const formatValid = buyers.filter((b) => b.email_status === 'Format-valid email').length;
    const invalid = buyers.filter((b) => b.email_status === 'Invalid email').length;
    const missing = buyers.filter((b) => b.email_status === 'Missing email').length;
    return { verified, providerReported, formatValid, invalid, missing };
  }, [buyers]);

  const filtered = useMemo(() => {
    if (filter === 'All') return buyers;
    return buyers.filter((b) => b.email_status === filter);
  }, [buyers, filter]);

  const handleValidateAll = async () => {
    setIsRunning(true);
    try {
      const res = await apiRequest<{
        summary: {
          total: number;
          verified: number;
          providerReported: number;
          formatValid: number;
          invalid: number;
          missing: number;
          mxCheckedDomains?: number;
          domainsWithMx?: number;
        };
        mxByDomain?: Record<string, boolean>;
      }>('/api/buyers/validate-emails', {
        method: 'POST',
        body: JSON.stringify({ checkMx }),
      });
      if (res.mxByDomain) setMxByDomain(res.mxByDomain);
      await refreshAll();
      addToast(
        'success',
        'Email validation complete',
        `Checked ${res.summary.total}: ${res.summary.verified} verified, ${res.summary.formatValid} syntax-valid, ${res.summary.invalid} invalid, ${res.summary.missing} missing.${
          checkMx ? ` (${res.summary.domainsWithMx ?? 0}/${res.summary.mxCheckedDomains ?? 0} domains have MX records)` : ''
        }`
      );
    } catch (err) {
      addToast('error', 'Validation failed', err instanceof Error ? err.message : undefined);
    } finally {
      setIsRunning(false);
    }
  };

  const saveEdit = async (id: string) => {
    try {
      await apiRequest(`/api/buyers/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ email: draftEmail.trim() }),
      });
      setEditingId(null);
      await refreshAll();
      addToast('success', 'Email updated', 'Saved to database and re-validated syntax.');
    } catch (err) {
      addToast('error', 'Update failed', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
        <Info className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-950 leading-relaxed">
          <span className="font-semibold">Syntax vs. Mailbox Verification:</span>{' '}
          Format-valid syntax does <strong>not</strong> prove a mailbox exists. Emails
          marked <em>Verified email</em> were explicitly verified by an authorized
          enrichment provider (e.g. Apollo).
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Provider-Verified"
          value={counts.verified}
          subtitle={`${counts.providerReported} provider-reported`}
          icon={MailCheck}
          tone="emerald"
          onClick={() => setFilter('Verified email')}
        />
        <KpiCard
          title="Format-Valid Only"
          value={counts.formatValid}
          subtitle="Syntax checked"
          icon={MailCheck}
          tone="blue"
          onClick={() => setFilter('Format-valid email')}
        />
        <KpiCard
          title="Invalid Email"
          value={counts.invalid}
          subtitle="Excluded from outreach"
          icon={MailX}
          tone="rose"
          onClick={() => setFilter('Invalid email')}
        />
        <KpiCard
          title="Missing Email"
          value={counts.missing}
          subtitle="Needs enrichment"
          icon={AlertCircle}
          tone="amber"
          onClick={() => setFilter('Missing email')}
        />
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              'All',
              'Verified email',
              'Provider-reported email',
              'Format-valid email',
              'Invalid email',
              'Missing email',
            ] as const
          ).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                filter === tab
                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                  : 'text-slate-600 hover:bg-slate-100 border border-transparent'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={checkMx}
              onChange={(e) => setCheckMx(e.target.checked)}
              className="rounded text-blue-600"
            />
            Check Domain MX Records
          </label>
          <button
            type="button"
            onClick={handleValidateAll}
            disabled={isRunning}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
            {isRunning ? 'Validating...' : 'Validate All Records'}
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <th className="py-3 px-4">Company</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Diagnostic</th>
                <th className="py-3 px-4 text-right">Quick Fix</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((b) => {
                const isEditing = editingId === b.id;
                return (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{b.company_name}</div>
                      <div className="text-[11px] text-slate-500">{b.contact_name || b.country}</div>
                    </td>
                    <td className="py-3 px-4">
                      {isEditing ? (
                        <input
                          type="text"
                          value={draftEmail}
                          onChange={(e) => setDraftEmail(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveEdit(b.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-full max-w-xs px-2.5 py-1.5 rounded-lg border border-blue-400 text-xs"
                          autoFocus
                        />
                      ) : (
                        <span className={b.email ? 'font-mono text-slate-700' : 'text-slate-400 italic'}>
                          {b.email || 'Missing email'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <StatusBadge variant={emailStatusVariant(b.email_status)} dot>
                        {b.email_status}
                      </StatusBadge>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      <div>{getEmailValidationDetail(b.email, b.email_status)}</div>
                      {(() => {
                        const dom = b.email?.split('@')[1]?.toLowerCase();
                        if (!dom || mxByDomain[dom] === undefined) return null;
                        return (
                          <div
                            className={`text-[11px] font-medium ${
                              mxByDomain[dom] ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {mxByDomain[dom]
                              ? 'Domain has mail records (MX)'
                              : 'No MX records found for domain'}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => saveEdit(b.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 text-white"
                          >
                            <Check className="w-3 h-3" /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-600"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(b.id);
                            setDraftEmail(b.email);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50"
                        >
                          <Pencil className="w-3 h-3" /> Edit Email
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

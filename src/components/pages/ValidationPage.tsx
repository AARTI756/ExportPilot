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
import { useApp } from '../../context/AppContext';
import { KpiCard } from '../ui/KpiCard';
import { StatusBadge, emailStatusVariant } from '../ui/StatusBadge';
import { getEmailValidationDetail } from '../../utils/validation';
import type { EmailValidationStatus } from '../../types/buyer';

export const ValidationPage: React.FC = () => {
  const { buyers, validateAllEmails, updateBuyer, addToast } = useApp();
  const [filter, setFilter] = useState<'All' | EmailValidationStatus>('All');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftEmail, setDraftEmail] = useState('');
  const [isRunning, setIsRunning] = useState(false);

  const counts = useMemo(() => {
    const valid = buyers.filter((b) => b.emailStatus === 'Valid format').length;
    const invalid = buyers.filter((b) => b.emailStatus === 'Invalid format').length;
    const missing = buyers.filter((b) => b.emailStatus === 'Missing email').length;
    return { total: buyers.length, valid, invalid, missing };
  }, [buyers]);

  const filtered = useMemo(() => {
    if (filter === 'All') return buyers;
    return buyers.filter((b) => b.emailStatus === filter);
  }, [buyers, filter]);

  const handleValidateAll = () => {
    setIsRunning(true);
    setTimeout(() => {
      const res = validateAllEmails();
      setIsRunning(false);
      addToast(
        'success',
        'Email format validation complete',
        `${res.valid} valid, ${res.invalid} invalid, ${res.missing} missing.`
      );
    }, 250);
  };

  const startEdit = (id: string, currentEmail: string) => {
    setEditingId(id);
    setDraftEmail(currentEmail);
  };

  const saveEdit = (id: string) => {
    const buyer = buyers.find((b) => b.id === id);
    if (!buyer) return;
    updateBuyer({ ...buyer, email: draftEmail.trim() });
    setEditingId(null);
    addToast('success', 'Email updated', `Updated email for ${buyer.companyName}.`);
  };

  return (
    <div className="space-y-5">
      {/* Honest Disclaimer */}
      <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
        <Info className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-900 leading-relaxed">
          <span className="font-semibold">Syntax Validation Only:</span> This tool
          checks email format against standard syntax rules (presence of `@`, domain,
          and TLD). It does <span className="font-semibold">not</span> perform live
          MX/SMTP checks or verify mailbox existence and deliverability.
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Total Records"
          value={counts.total}
          icon={MailCheck}
          tone="slate"
          onClick={() => setFilter('All')}
        />
        <KpiCard
          title="Valid Format"
          value={counts.valid}
          subtitle="Ready for outreach simulation"
          icon={MailCheck}
          tone="emerald"
          onClick={() => setFilter('Valid format')}
        />
        <KpiCard
          title="Invalid Format"
          value={counts.invalid}
          subtitle="Requires syntax correction"
          icon={MailX}
          tone="rose"
          onClick={() => setFilter('Invalid format')}
        />
        <KpiCard
          title="Missing Email"
          value={counts.missing}
          subtitle="Needs contact enrichment"
          icon={AlertCircle}
          tone="amber"
          onClick={() => setFilter('Missing email')}
        />
      </div>

      {/* Action Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['All', 'Valid format', 'Invalid format', 'Missing email'] as const).map(
            (tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  filter === tab
                    ? 'bg-blue-50 text-blue-700 border border-blue-200'
                    : 'text-slate-600 hover:bg-slate-100 border border-transparent'
                }`}
              >
                {tab}
              </button>
            )
          )}
        </div>

        <button
          type="button"
          onClick={handleValidateAll}
          disabled={isRunning}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
          {isRunning ? 'Validating...' : 'Validate All Records'}
        </button>
      </div>

      {/* Validation Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <th className="py-3 px-4">Company</th>
                <th className="py-3 px-4">Email Address</th>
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
                      <div className="font-semibold text-slate-900">{b.companyName}</div>
                      <div className="text-[11px] text-slate-500">{b.contactPerson}</div>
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
                          className="w-full max-w-xs px-2.5 py-1.5 rounded-lg border border-blue-400 text-xs focus:outline-none"
                          placeholder="name@company.example.com"
                          autoFocus
                        />
                      ) : (
                        <span
                          className={
                            b.email
                              ? 'font-mono text-slate-700'
                              : 'text-slate-400 italic'
                          }
                        >
                          {b.email || 'Missing email'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusBadge variant={emailStatusVariant(b.emailStatus)} dot>
                        {b.emailStatus}
                      </StatusBadge>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {getEmailValidationDetail(b.email)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => saveEdit(b.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 text-white hover:bg-emerald-700"
                          >
                            <Check className="w-3 h-3" /> Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startEdit(b.id, b.email)}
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

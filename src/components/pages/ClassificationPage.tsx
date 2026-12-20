import React, { useMemo, useState } from 'react';
import { Sparkles, Building2, HelpCircle, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { KpiCard } from '../ui/KpiCard';
import { StatusBadge, classificationVariant } from '../ui/StatusBadge';
import type { ClassificationType } from '../../types/buyer';
import { BUSINESS_CATEGORIES } from '../../data/sampleData';

export const ClassificationPage: React.FC = () => {
  const { buyers, providers, refreshAll, addToast, setActiveSection } = useApp();
  const [filter, setFilter] = useState<'All' | ClassificationType>('All');
  const [isRunning, setIsRunning] = useState(false);

  const geminiProvider = providers.find((p) => p.key === 'gemini');

  const counts = useMemo(() => {
    const relevant = buyers.filter((b) => b.classification === 'Relevant buyer').length;
    const potential = buyers.filter((b) => b.classification === 'Potential buyer').length;
    const unclassified = buyers.filter((b) => b.classification === 'Unclassified').length;
    return { relevant, potential, unclassified };
  }, [buyers]);

  const filtered = useMemo(() => {
    if (filter === 'All') return buyers;
    return buyers.filter((b) => b.classification === filter);
  }, [buyers, filter]);

  const handleClassifyWithGemini = async (onlyUnclassified: boolean) => {
    setIsRunning(true);
    try {
      const res = await apiRequest<{
        classifiedCount: number;
        fallbackCount?: number;
        warnings?: string[];
      }>('/api/buyers/classify', {
        method: 'POST',
        body: JSON.stringify({ onlyUnclassified }),
      });
      await refreshAll();
      addToast(
        res.fallbackCount ? 'info' : 'success',
        'Classification completed',
        res.fallbackCount
          ? `Classified ${res.classifiedCount} record(s) (${res.fallbackCount} via rule-based fallback).`
          : `Classified ${res.classifiedCount} record(s) via Gemini AI.`
      );
    } catch (err) {
      addToast(
        'warning',
        'Gemini classification unavailable',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setIsRunning(false);
    }
  };

  const handleManualOverride = async (
    buyerId: string,
    classification: ClassificationType,
    businessCategory: string
  ) => {
    try {
      await apiRequest(`/api/buyers/${buyerId}`, {
        method: 'PUT',
        body: JSON.stringify({ classification, businessCategory }),
      });
      await refreshAll();
      addToast('success', 'Classification updated', 'Manual correction saved.');
    } catch (err) {
      addToast('error', 'Update failed', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-5">
      {!geminiProvider?.configured && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Gemini API Not Configured:</span> Set{' '}
              <code>GEMINI_API_KEY</code> in your server <code>.env</code> to run live AI
              classification. You can still manually classify records in the table below.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('settings')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-100 text-amber-900 shrink-0"
          >
            Settings
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          title="Relevant Buyers"
          value={counts.relevant}
          icon={Building2}
          tone="emerald"
          onClick={() => setFilter('Relevant buyer')}
        />
        <KpiCard
          title="Potential Buyers"
          value={counts.potential}
          icon={Sparkles}
          tone="blue"
          onClick={() => setFilter('Potential buyer')}
        />
        <KpiCard
          title="Unclassified"
          value={counts.unclassified}
          icon={HelpCircle}
          tone="amber"
          onClick={() => setFilter('Unclassified')}
        />
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              'All',
              'Relevant buyer',
              'Potential buyer',
              'Low relevance',
              'Individual',
              'Unclassified',
            ] as const
          ).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                filter === tab
                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isRunning || counts.unclassified === 0}
            onClick={() => handleClassifyWithGemini(true)}
            className="px-3 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
          >
            Classify Unclassified ({counts.unclassified})
          </button>
          <button
            type="button"
            disabled={isRunning || buyers.length === 0}
            onClick={() => handleClassifyWithGemini(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {isRunning ? 'Classifying via Gemini...' : 'Classify with Gemini AI'}
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <th className="py-3 px-4">Company</th>
                <th className="py-3 px-4">Classification (Manual Override)</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Score / Confidence</th>
                <th className="py-3 px-4">Evidence, Reasoning & Missing Info</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{b.company_name}</div>
                    <div className="text-[11px] text-slate-500">
                      {b.website || b.full_address || b.country}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <StatusBadge variant={classificationVariant(b.classification)}>
                        {b.classification}
                      </StatusBadge>
                      <select
                        value={b.classification}
                        onChange={(e) =>
                          handleManualOverride(
                            b.id,
                            e.target.value as ClassificationType,
                            b.business_category
                          )
                        }
                        className="text-[11px] px-2 py-1 rounded border border-slate-200 bg-white"
                      >
                        <option value="Relevant buyer">Relevant buyer</option>
                        <option value="Potential buyer">Potential buyer</option>
                        <option value="Low relevance">Low relevance</option>
                        <option value="Individual">Individual</option>
                        <option value="Unclassified">Unclassified</option>
                      </select>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={b.business_category}
                      onChange={(e) =>
                        handleManualOverride(b.id, b.classification, e.target.value)
                      }
                      className="text-xs px-2 py-1 rounded border border-slate-200 bg-white"
                    >
                      {BUSINESS_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                    <div>
                      Score:{' '}
                      <strong>
                        {b.relevance_score != null ? `${b.relevance_score}/100` : '—'}
                      </strong>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Conf:{' '}
                      {b.classification_confidence != null
                        ? `${Math.round(b.classification_confidence * 100)}%`
                        : '—'}
                      {b.classification_source && b.classification_source !== 'unclassified'
                        ? ` (${b.classification_source})`
                        : ''}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-600 max-w-md space-y-0.5">
                    {b.classification_evidence && (
                      <div className="text-slate-800 font-medium">
                        Evidence: {b.classification_evidence}
                      </div>
                    )}
                    <div>{b.classification_reasoning || 'Not yet analyzed.'}</div>
                    {b.classification_missing_info && (
                      <div className="text-[11px] text-amber-700">
                        {b.classification_missing_info}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

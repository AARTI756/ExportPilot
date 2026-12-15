import React, { useMemo, useState } from 'react';
import { Sparkles, Building2, User, HelpCircle, Info } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { KpiCard } from '../ui/KpiCard';
import { StatusBadge, classificationVariant } from '../ui/StatusBadge';
import type { BuyerType } from '../../types/buyer';

export const ClassificationPage: React.FC = () => {
  const { buyers, classifyAllBuyers, addToast } = useApp();
  const [filter, setFilter] = useState<'All' | BuyerType>('All');
  const [isRunning, setIsRunning] = useState(false);

  const counts = useMemo(() => {
    const b2b = buyers.filter((b) => b.classificationStatus === 'B2B').length;
    const individual = buyers.filter(
      (b) => b.classificationStatus === 'Individual'
    ).length;
    const unclassified = buyers.filter(
      (b) => b.classificationStatus === 'Unclassified'
    ).length;
    return { b2b, individual, unclassified };
  }, [buyers]);

  const filtered = useMemo(() => {
    if (filter === 'All') return buyers;
    return buyers.filter((b) => b.classificationStatus === filter);
  }, [buyers, filter]);

  const handleClassify = (onlyUnclassified: boolean) => {
    setIsRunning(true);
    setTimeout(() => {
      const res = classifyAllBuyers(onlyUnclassified);
      setIsRunning(false);
      addToast(
        'success',
        'Rule-based classification complete',
        `Processed ${res.updatedCount} record(s): ${res.b2b} B2B, ${res.individual} Individual, ${res.unclassified} Unclassified.`
      );
    }, 250);
  };

  return (
    <div className="space-y-5">
      {/* Demo Notice */}
      <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-4 flex items-start gap-3">
        <Info className="w-4.5 h-4.5 text-indigo-600 shrink-0 mt-0.5" />
        <div className="text-xs text-indigo-950 leading-relaxed">
          <span className="font-semibold">
            Demo classification – AI integration not connected.
          </span>{' '}
          Records are categorized using transparent deterministic rules inspecting
          company suffixes (LLC, Inc, Wholesale, Imports), buyer job titles,
          commercial website domains, and product keywords. Live Gemini AI
          classification can be wired in a future backend release.
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          title="Business Buyers (B2B)"
          value={counts.b2b}
          subtitle="Importers, wholesalers, showrooms"
          icon={Building2}
          tone="blue"
          onClick={() => setFilter('B2B')}
        />
        <KpiCard
          title="Individual Buyers"
          value={counts.individual}
          subtitle="Personal / practitioner leads"
          icon={User}
          tone="slate"
          onClick={() => setFilter('Individual')}
        />
        <KpiCard
          title="Unclassified"
          value={counts.unclassified}
          subtitle="Pending rule evaluation"
          icon={HelpCircle}
          tone="amber"
          onClick={() => setFilter('Unclassified')}
        />
      </div>

      {/* Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['All', 'B2B', 'Individual', 'Unclassified'] as const).map((tab) => (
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
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isRunning || counts.unclassified === 0}
            onClick={() => handleClassify(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
          >
            Classify Unclassified ({counts.unclassified})
          </button>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => handleClassify(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-60"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {isRunning ? 'Classifying...' : 'Run Rule-Based Classification'}
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <th className="py-3 px-4">Company & Contact</th>
                <th className="py-3 px-4">Designation</th>
                <th className="py-3 px-4">Classification</th>
                <th className="py-3 px-4">Assigned Category</th>
                <th className="py-3 px-4">Rule Explanation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{b.companyName}</div>
                    <div className="text-[11px] text-slate-500">
                      {b.website || 'No website'}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{b.designation}</td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <StatusBadge variant={classificationVariant(b.classificationStatus)}>
                      {b.classificationStatus === 'B2B'
                        ? 'Business buyer (B2B)'
                        : b.classificationStatus === 'Individual'
                        ? 'Individual buyer'
                        : 'Unclassified'}
                    </StatusBadge>
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                    {b.buyerCategory}
                  </td>
                  <td className="py-3 px-4 text-slate-600 max-w-md">
                    {b.classificationReason ?? 'Not yet evaluated by rule engine.'}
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

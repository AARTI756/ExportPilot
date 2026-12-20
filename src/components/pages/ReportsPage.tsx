import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { useApp } from '../../context/AppContext';
import { exportReportToCSV } from '../../utils/csv';

export const ReportsPage: React.FC = () => {
  const { buyers, campaigns, aggregations, addToast } = useApp();
  const [countryFilter, setCountryFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');

  const filteredBuyers = useMemo(() => {
    return buyers.filter((b) => {
      if (countryFilter && b.country !== countryFilter) return false;
      if (providerFilter && b.provider_source !== providerFilter) return false;
      return true;
    });
  }, [buyers, countryFilter, providerFilter]);

  const countries = aggregations.filterOptions.countries;
  const sources = aggregations.filterOptions.providers;

  const cityData = useMemo(() => {
    if (!countryFilter && !providerFilter && aggregations.byCity.length > 0) {
      return aggregations.byCity;
    }
    const map = new Map<string, number>();
    filteredBuyers.forEach((b) => {
      const label = b.city ? `${b.city}, ${b.state || b.country}` : b.country;
      map.set(label, (map.get(label) ?? 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);
  }, [filteredBuyers, countryFilter, providerFilter, aggregations.byCity]);

  const categoryData = useMemo(() => {
    if (!countryFilter && !providerFilter && aggregations.byCategory.length > 0) {
      return aggregations.byCategory;
    }
    const map = new Map<string, number>();
    filteredBuyers.forEach((b) =>
      map.set(b.business_category, (map.get(b.business_category) ?? 0) + 1)
    );
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [filteredBuyers, countryFilter, providerFilter, aggregations.byCategory]);

  const campaignData = useMemo(
    () =>
      campaigns.map((c) => ({
        name: c.name.length > 20 ? `${c.name.slice(0, 20)}...` : c.name,
        accepted: c.accepted_count,
        failed: c.failed_count,
      })),
    [campaigns]
  );

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Countries</option>
            {countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
          >
            <option value="">All Providers</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            exportReportToCSV(filteredBuyers, campaigns);
            addToast('success', 'Report exported', 'Downloaded database summary CSV.');
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
        >
          <Download className="w-3.5 h-3.5" />
          Export Report CSV
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Companies by City / State
          </h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cityData} layout="vertical" margin={{ left: 32 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Companies" fill="#2563eb" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Businesses by Category
          </h3>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryData} layout="vertical" margin={{ left: 32 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Businesses" fill="#0ea5e9" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Outreach Campaign Performance (Accepted vs. Failed)
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={campaignData} margin={{ left: -16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="accepted" name="Accepted" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="failed" name="Failed" fill="#f43f5e" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};

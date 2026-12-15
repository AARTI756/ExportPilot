import React, { useMemo } from 'react';
import { Download } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
} from 'recharts';
import { useApp } from '../../context/AppContext';
import { exportReportToCSV } from '../../utils/csv';

export const ReportsPage: React.FC = () => {
  const { buyers, campaigns, addToast } = useApp();

  const countryData = useMemo(() => {
    const map = new Map<string, number>();
    buyers.forEach((b) => map.set(b.country, (map.get(b.country) ?? 0) + 1));
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [buyers]);

  const categoryData = useMemo(() => {
    const map = new Map<string, number>();
    buyers.forEach((b) =>
      map.set(b.buyerCategory, (map.get(b.buyerCategory) ?? 0) + 1)
    );
    return Array.from(map.entries()).map(([name, count]) => ({ name, count }));
  }, [buyers]);

  const sourceData = useMemo(() => {
    const map = new Map<string, { total: number; valid: number }>();
    buyers.forEach((b) => {
      const cur = map.get(b.leadSource) ?? { total: 0, valid: 0 };
      cur.total += 1;
      if (b.emailStatus === 'Valid format') cur.valid += 1;
      map.set(b.leadSource, cur);
    });
    return Array.from(map.entries()).map(([name, v]) => ({
      name,
      total: v.total,
      valid: v.valid,
    }));
  }, [buyers]);

  const emailData = useMemo(
    () => [
      {
        name: 'Valid format',
        value: buyers.filter((b) => b.emailStatus === 'Valid format').length,
        color: '#10b981',
      },
      {
        name: 'Invalid format',
        value: buyers.filter((b) => b.emailStatus === 'Invalid format').length,
        color: '#f43f5e',
      },
      {
        name: 'Missing email',
        value: buyers.filter((b) => b.emailStatus === 'Missing email').length,
        color: '#f59e0b',
      },
    ],
    [buyers]
  );

  const classificationData = useMemo(
    () => [
      {
        name: 'B2B',
        value: buyers.filter((b) => b.classificationStatus === 'B2B').length,
        color: '#2563eb',
      },
      {
        name: 'Individual',
        value: buyers.filter((b) => b.classificationStatus === 'Individual')
          .length,
        color: '#64748b',
      },
      {
        name: 'Unclassified',
        value: buyers.filter((b) => b.classificationStatus === 'Unclassified')
          .length,
        color: '#f59e0b',
      },
    ],
    [buyers]
  );

  const campaignData = useMemo(
    () =>
      campaigns.map((c) => ({
        name: c.name.length > 22 ? `${c.name.slice(0, 22)}...` : c.name,
        sent: c.simulatedSentCount,
        failed: c.failedCount,
      })),
    [campaigns]
  );

  const handleExportReport = () => {
    exportReportToCSV(buyers, campaigns);
    addToast('success', 'Report exported', 'Downloaded summary metrics CSV.');
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Export Intelligence Analytics
          </h2>
          <p className="text-xs text-slate-500">
            All charts reflect live records currently stored in your workspace.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportReport}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
        >
          <Download className="w-3.5 h-3.5" />
          Export Report CSV
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Country */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Buyer Distribution by Country
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={countryData} margin={{ left: -16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" name="Buyers" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Categories */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Buyer Categories
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryData} layout="vertical" margin={{ left: 32 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" name="Buyers" fill="#0ea5e9" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Lead Source Performance */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Lead Source Performance (Total vs. Valid Emails)
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sourceData} margin={{ left: -16, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 10 }}
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                  height={44}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="total" name="Total Leads" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="valid" name="Valid Emails" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Email Validity & B2B Split */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">
              Email Validity
            </h3>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={emailData.filter((d) => d.value > 0)}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={36}
                    outerRadius={58}
                  >
                    {emailData
                      .filter((d) => d.value > 0)
                      .map((e, i) => (
                        <Cell key={i} fill={e.color} />
                      ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-1 text-xs">
              {emailData.map((d) => (
                <div key={d.name} className="flex justify-between">
                  <span className="text-slate-600">{d.name}</span>
                  <span className="font-semibold text-slate-900">{d.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900 mb-2">
              B2B vs. Individual
            </h3>
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={classificationData.filter((d) => d.value > 0)}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={36}
                    outerRadius={58}
                  >
                    {classificationData
                      .filter((d) => d.value > 0)
                      .map((e, i) => (
                        <Cell key={i} fill={e.color} />
                      ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-1 text-xs">
              {classificationData.map((d) => (
                <div key={d.name} className="flex justify-between">
                  <span className="text-slate-600">{d.name}</span>
                  <span className="font-semibold text-slate-900">{d.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Campaign Activity */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <h3 className="text-sm font-semibold text-slate-900 mb-3">
            Campaign Activity (Simulated Sent vs. Failed)
          </h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={campaignData} margin={{ left: -16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="sent" name="Simulated Sent" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="failed" name="Failed / Invalid" fill="#f43f5e" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
};

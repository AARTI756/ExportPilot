import React, { useMemo } from 'react';
import {
  Users,
  MailCheck,
  MailX,
  Building2,
  CopyCheck,
  Send,
  ArrowRight,
  Clock,
} from 'lucide-react';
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
import { KpiCard } from '../ui/KpiCard';
import {
  StatusBadge,
  classificationVariant,
  emailStatusVariant,
  outreachVariant,
} from '../ui/StatusBadge';

const CHART_COLORS = ['#2563eb', '#0ea5e9', '#10b981', '#f59e0b', '#6366f1', '#64748b', '#ec4899'];

export const OverviewPage: React.FC = () => {
  const { buyers, campaigns, activities, duplicateGroups, setActiveSection } = useApp();

  const metrics = useMemo(() => {
    const validEmails = buyers.filter((b) => b.emailStatus === 'Valid format').length;
    const invalidEmails = buyers.filter((b) => b.emailStatus === 'Invalid format').length;
    const missingEmails = buyers.filter((b) => b.emailStatus === 'Missing email').length;
    const b2bProspects = buyers.filter((b) => b.classificationStatus === 'B2B').length;
    const simulatedSent = campaigns.reduce((sum, c) => sum + c.simulatedSentCount, 0);

    return {
      total: buyers.length,
      validEmails,
      invalidEmails,
      missingEmails,
      b2bProspects,
      duplicateGroupsCount: duplicateGroups.length,
      simulatedSent,
    };
  }, [buyers, campaigns, duplicateGroups]);

  const countryData = useMemo(() => {
    const map = new Map<string, number>();
    buyers.forEach((b) => map.set(b.country, (map.get(b.country) ?? 0) + 1));
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [buyers]);

  const categoryData = useMemo(() => {
    const map = new Map<string, number>();
    buyers.forEach((b) => map.set(b.buyerCategory, (map.get(b.buyerCategory) ?? 0) + 1));
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [buyers]);

  const sourceData = useMemo(() => {
    const map = new Map<string, number>();
    buyers.forEach((b) => map.set(b.leadSource, (map.get(b.leadSource) ?? 0) + 1));
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [buyers]);

  const emailBreakdownData = useMemo(() => {
    return [
      { name: 'Valid format', value: metrics.validEmails, color: '#10b981' },
      { name: 'Invalid format', value: metrics.invalidEmails, color: '#f43f5e' },
      { name: 'Missing email', value: metrics.missingEmails, color: '#f59e0b' },
    ].filter((d) => d.value > 0);
  }, [metrics]);

  const recentBuyers = useMemo(() => {
    return [...buyers]
      .sort((a, b) => b.dateAdded.localeCompare(a.dateAdded))
      .slice(0, 6);
  }, [buyers]);

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-4">
        <KpiCard
          title="Total Buyers"
          value={metrics.total}
          subtitle="Stored in database"
          icon={Users}
          tone="blue"
          onClick={() => setActiveSection('database')}
        />
        <KpiCard
          title="Valid Emails"
          value={metrics.validEmails}
          subtitle={`${metrics.missingEmails} missing address`}
          icon={MailCheck}
          tone="emerald"
          onClick={() => setActiveSection('validation')}
        />
        <KpiCard
          title="Invalid Emails"
          value={metrics.invalidEmails}
          subtitle="Syntax errors flagged"
          icon={MailX}
          tone="rose"
          onClick={() => setActiveSection('validation')}
        />
        <KpiCard
          title="B2B Prospects"
          value={metrics.b2bProspects}
          subtitle="Qualified business leads"
          icon={Building2}
          tone="blue"
          onClick={() => setActiveSection('classification')}
        />
        <KpiCard
          title="Duplicate Groups"
          value={metrics.duplicateGroupsCount}
          subtitle="Pending review"
          icon={CopyCheck}
          tone="amber"
          onClick={() => setActiveSection('duplicates')}
        />
        <KpiCard
          title="Outreach Simulated"
          value={metrics.simulatedSent}
          subtitle={`${campaigns.length} campaign(s)`}
          icon={Send}
          tone="slate"
          onClick={() => setActiveSection('campaigns')}
        />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Buyers by Country */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Buyers by Country</h2>
              <p className="text-xs text-slate-500">Distribution of stored international buyers</p>
            </div>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={countryData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    borderColor: '#e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Buyers" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Buyer Categories */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Buyer Categories</h2>
              <p className="text-xs text-slate-500">Importers, wholesalers, wellness & retail mix</p>
            </div>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 32, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={125}
                  tick={{ fontSize: 11, fill: '#334155' }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    borderColor: '#e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Buyers" fill="#0ea5e9" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Lead Sources */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Lead Sources</h2>
              <p className="text-xs text-slate-500">Where buyer records originated</p>
            </div>
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sourceData} margin={{ top: 8, right: 12, left: -16, bottom: 24 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 10, fill: '#475569' }}
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                  height={48}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '8px',
                    borderColor: '#e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Leads" radius={[6, 6, 0, 0]}>
                  {sourceData.map((_, idx) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Email Validation Breakdown */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Email Validation Breakdown</h2>
              <p className="text-xs text-slate-500">Format readiness for outreach campaigns</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('validation')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
            >
              Validate <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-60 flex flex-col sm:flex-row items-center">
            <div className="w-full sm:w-1/2 h-48 sm:h-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={emailBreakdownData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={74}
                    paddingAngle={3}
                  >
                    {emailBreakdownData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: '8px',
                      borderColor: '#e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="w-full sm:w-1/2 space-y-2.5 pl-0 sm:pl-4">
              {emailBreakdownData.map((item) => (
                <div key={item.name} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-slate-700 font-medium">{item.name}</span>
                  </div>
                  <span className="font-semibold text-slate-900">
                    {item.value}{' '}
                    <span className="text-slate-400 font-normal">
                      ({metrics.total ? Math.round((item.value / metrics.total) * 100) : 0}%)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Grid: Recent Activity + Recent Buyers */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Recent Activity */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Recent Activity</h2>
            <Clock className="w-4 h-4 text-slate-400" />
          </div>
          <div className="space-y-3.5">
            {activities.slice(0, 5).map((act) => (
              <div
                key={act.id}
                className="pb-3 border-b border-slate-100 last:border-0 last:pb-0"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800">{act.title}</p>
                  <span className="text-[11px] text-slate-400 whitespace-nowrap">
                    {new Date(act.timestamp).toLocaleDateString()}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  {act.description}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Recent Buyer Records */}
        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Recent Buyer Records</h2>
              <p className="text-xs text-slate-500">Latest prospects added to the pipeline</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection('database')}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  <th className="py-2.5 px-4">Company</th>
                  <th className="py-2.5 px-4">Location</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Email Status</th>
                  <th className="py-2.5 px-4">Outreach</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {recentBuyers.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{b.companyName}</div>
                      <div className="text-[11px] text-slate-500">{b.contactPerson}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      {b.city ? `${b.city}, ` : ''}
                      {b.country}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{b.buyerCategory}</td>
                    <td className="py-2.5 px-4">
                      <StatusBadge variant={classificationVariant(b.classificationStatus)}>
                        {b.classificationStatus}
                      </StatusBadge>
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusBadge variant={emailStatusVariant(b.emailStatus)} dot>
                        {b.emailStatus}
                      </StatusBadge>
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusBadge variant={outreachVariant(b.outreachStatus)}>
                        {b.outreachStatus}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

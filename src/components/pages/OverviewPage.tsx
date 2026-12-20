import React, { useMemo } from 'react';
import {
  Users,
  MailCheck,
  MailX,
  CopyCheck,
  Send,
  Sparkles,
  ArrowRight,
  Clock,
  Database,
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
import { EmptyState } from '../ui/EmptyState';
import {
  StatusBadge,
  classificationVariant,
  emailStatusVariant,
  outreachVariant,
} from '../ui/StatusBadge';

const CHART_COLORS = ['#2563eb', '#0ea5e9', '#10b981', '#f59e0b', '#6366f1', '#64748b'];

export const OverviewPage: React.FC = () => {
  const { buyers, kpis, aggregations, activities, duplicateGroups, setActiveSection } =
    useApp();

  const countryData = useMemo(
    () => aggregations.byCountry.slice(0, 8),
    [aggregations.byCountry]
  );

  const categoryData = useMemo(
    () => aggregations.byCategory,
    [aggregations.byCategory]
  );

  const sourceData = useMemo(
    () => aggregations.byProvider,
    [aggregations.byProvider]
  );

  const emailBreakdownData = useMemo(
    () =>
      [
        { name: 'Verified', value: kpis.providerVerifiedEmails, color: '#10b981' },
        {
          name: 'Format / Provider',
          value: Math.max(0, kpis.validFormatEmails - kpis.providerVerifiedEmails),
          color: '#2563eb',
        },
        { name: 'Invalid', value: kpis.invalidEmails, color: '#f43f5e' },
        { name: 'Missing', value: kpis.missingEmails, color: '#f59e0b' },
      ].filter((d) => d.value > 0),
    [kpis]
  );

  return (
    <div className="space-y-6">
      {/* KPI Row - 100% derived from database */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-4">
        <KpiCard
          title="Total Unique Companies"
          value={kpis.totalUniqueCompanies}
          subtitle={`${kpis.newlyDiscovered} via API discovery`}
          icon={Users}
          tone="blue"
          onClick={() => setActiveSection('database')}
        />
        <KpiCard
          title="Emails Available"
          value={kpis.emailsAvailable}
          subtitle={`${kpis.providerVerifiedEmails} provider-verified`}
          icon={MailCheck}
          tone="emerald"
          onClick={() => setActiveSection('validation')}
        />
        <KpiCard
          title="Missing / Invalid"
          value={kpis.missingEmails + kpis.invalidEmails}
          subtitle={`${kpis.invalidEmails} invalid, ${kpis.missingEmails} missing`}
          icon={MailX}
          tone="rose"
          onClick={() => setActiveSection('validation')}
        />
        <KpiCard
          title="Duplicates Prevented"
          value={kpis.duplicatesPrevented}
          subtitle={`${duplicateGroups.length} review group(s)`}
          icon={CopyCheck}
          tone="amber"
          onClick={() => setActiveSection('duplicates')}
        />
        <KpiCard
          title="Contacts Enriched"
          value={kpis.contactsEnriched}
          subtitle="Across stored companies"
          icon={Sparkles}
          tone="blue"
          onClick={() => setActiveSection('database')}
        />
        <KpiCard
          title="SMTP Accepted"
          value={kpis.smtpAccepted}
          subtitle={`${kpis.outreachCampaigns} campaign(s), ${kpis.failedMessages} failed`}
          icon={Send}
          tone="slate"
          onClick={() => setActiveSection('campaigns')}
        />
      </div>

      {buyers.length === 0 ? (
        <EmptyState
          icon={Database}
          title="Your Buyer Database is Empty"
          description="Start by searching real international businesses in Buyer Discovery, adding a buyer manually, or importing a CSV file."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setActiveSection('discovery')}
                className="px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
              >
                Open Buyer Discovery
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('database')}
                className="px-4 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
              >
                Import CSV / Add Manually
              </button>
            </div>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">Companies by Country</h2>
              <p className="text-xs text-slate-500 mb-4">Calculated from stored buyer records</p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={countryData} margin={{ top: 8, right: 12, left: -16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Companies" fill="#2563eb" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">Business Categories</h2>
              <p className="text-xs text-slate-500 mb-4">Category distribution across database</p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryData} layout="vertical" margin={{ left: 32 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                    <YAxis type="category" dataKey="name" width={125} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Companies" fill="#0ea5e9" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              <h2 className="text-sm font-semibold text-slate-900">Data Providers</h2>
              <p className="text-xs text-slate-500 mb-4">Provenance of stored companies</p>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={sourceData} margin={{ left: -16, bottom: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Companies" radius={[6, 6, 0, 0]}>
                      {sourceData.map((_, idx) => (
                        <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Email Status Breakdown</h2>
                  <p className="text-xs text-slate-500">Verification vs. syntax readiness</p>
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
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="w-full sm:w-1/2 space-y-2 pl-0 sm:pl-4 text-xs">
                  {emailBreakdownData.map((item) => (
                    <div key={item.name} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="text-slate-700 font-medium">{item.name}</span>
                      </div>
                      <span className="font-semibold text-slate-900">{item.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Recent Activity</h2>
                <Clock className="w-4 h-4 text-slate-400" />
              </div>
              {activities.length === 0 ? (
                <p className="text-xs text-slate-500">No recent activity logged.</p>
              ) : (
                <div className="space-y-3">
                  {activities.slice(0, 6).map((act) => (
                    <div
                      key={act.id}
                      className="pb-2.5 border-b border-slate-100 last:border-0 last:pb-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-800">{act.title}</p>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">
                          {new Date(act.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{act.description}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Recent Buyers</h2>
                  <p className="text-xs text-slate-500">Latest companies stored in backend</p>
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
                      <th className="py-2.5 px-4">Source</th>
                      <th className="py-2.5 px-4">Classification</th>
                      <th className="py-2.5 px-4">Email Status</th>
                      <th className="py-2.5 px-4">Outreach</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {buyers.slice(0, 6).map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{b.company_name}</div>
                          <div className="text-[11px] text-slate-500">
                            {b.contact_name || b.business_category}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">
                          {[b.city, b.state, b.country].filter(Boolean).join(', ')}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">{b.provider_source}</td>
                        <td className="py-2.5 px-4">
                          <StatusBadge variant={classificationVariant(b.classification)}>
                            {b.classification}
                          </StatusBadge>
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusBadge variant={emailStatusVariant(b.email_status)} dot>
                            {b.email_status}
                          </StatusBadge>
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusBadge variant={outreachVariant(b.outreach_status)}>
                            {b.outreach_status}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

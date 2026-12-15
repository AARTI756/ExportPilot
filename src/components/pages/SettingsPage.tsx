import React from 'react';
import {
  MapPin,
  Briefcase,
  Sparkles,
  Mail,
  Ship,
  BookOpen,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../ui/StatusBadge';

const INTEGRATIONS = [
  {
    name: 'Google Search / Maps',
    icon: MapPin,
    requirement:
      'Requires Google Places API / Custom Search JSON API credentials and billing-enabled GCP project.',
  },
  {
    name: 'LinkedIn',
    icon: Briefcase,
    requirement:
      'Requires approved LinkedIn Marketing / Sales Navigator API partner access and OAuth 2.0 tokens.',
  },
  {
    name: 'Gemini AI',
    icon: Sparkles,
    requirement:
      'Requires a server-side Gemini API key stored securely outside client-side code for B2B classification and outreach drafting.',
  },
  {
    name: 'Gmail',
    icon: Mail,
    requirement:
      'Requires Google Cloud OAuth 2.0 consent verification and Gmail API send scopes.',
  },
  {
    name: 'ImportYeti',
    icon: Ship,
    requirement:
      'Requires an authorized ImportYeti commercial data subscription or customs bill-of-lading API feed.',
  },
  {
    name: 'Business Directories',
    icon: BookOpen,
    requirement:
      'Requires licensed directory partner feeds (e.g., ThomasNet, Kompass, trade show exhibitor exports).',
  },
];

export const SettingsPage: React.FC = () => {
  const { resetDemoData, buyers, campaigns } = useApp();

  return (
    <div className="space-y-6">
      {/* Integration Readiness */}
      <div className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Integration Readiness
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            External providers are intentionally disconnected in this front-end
            prototype. No API keys are stored in client-side code.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {INTEGRATIONS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.name}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                      <Icon className="w-4.5 h-4.5" />
                    </div>
                    <StatusBadge variant="neutral">
                      Not connected – prototype
                    </StatusBadge>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {item.name}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {item.requirement}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center gap-1.5 text-[11px] text-slate-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Credentials managed server-side in production</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Prototype Storage Management */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            LocalStorage & Demo Data
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Currently storing {buyers.length} buyer record(s) and{' '}
            {campaigns.length} campaign(s) in browser LocalStorage. Resetting
            restores the initial 16 fictional singing bowl demo records.
          </p>
        </div>
        <button
          type="button"
          onClick={resetDemoData}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Demo Data
        </button>
      </div>
    </div>
  );
};

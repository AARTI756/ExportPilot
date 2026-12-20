import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Sparkles,
  Mail,
  Database,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Send,
  Save,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { StatusBadge } from '../ui/StatusBadge';

export const SettingsPage: React.FC = () => {
  const { providers, senderProfile, updateSenderProfile, refreshProviders, addToast } =
    useApp();

  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { status: string; message: string }>
  >({});

  const [profileForm, setProfileForm] = useState(senderProfile);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setProfileForm(senderProfile);
  }, [senderProfile]);

  const [testEmailTo, setTestEmailTo] = useState('');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  const handleTestProvider = async (key: string) => {
    setTestingKey(key);
    try {
      const res = await apiRequest<{ status: string; message: string }>(
        `/api/settings/providers/${key}/test`,
        { method: 'POST' }
      );
      setTestResults((prev) => ({ ...prev, [key]: res }));
      await refreshProviders();
      addToast(
        res.status === 'Connected' ? 'success' : 'warning',
        `${key} connection test`,
        res.message
      );
    } catch (err) {
      addToast('error', 'Connection test failed', err instanceof Error ? err.message : undefined);
    } finally {
      setTestingKey(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateSenderProfile(profileForm);
      addToast('success', 'Sender profile saved', 'Outreach identity updated.');
    } catch (err) {
      addToast('error', 'Failed to save profile', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingTestEmail(true);
    try {
      const res = await apiRequest<{ accepted: boolean; messageId?: string }>(
        '/api/settings/smtp/test-email',
        {
          method: 'POST',
          body: JSON.stringify({ to: testEmailTo }),
        }
      );
      addToast(
        'success',
        'Test email accepted by SMTP',
        `Message ID: ${res.messageId ?? 'accepted'}`
      );
    } catch (err) {
      addToast('error', 'Test email failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingTestEmail(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Provider Cards */}
      <div className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            API Providers & Infrastructure
          </h2>
          <p className="text-xs text-slate-500">
            Secrets are managed exclusively on the backend via <code>.env</code> and are
            never exposed to browser bundles.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {providers.map((p) => {
            const live = testResults[p.key];
            const statusText = live?.status ?? p.status;
            const badgeVariant =
              statusText === 'Connected' || statusText === 'Available'
                ? 'success'
                : statusText === 'Error'
                ? 'error'
                : p.configured
                ? 'info'
                : 'warning';

            return (
              <div
                key={p.key}
                className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                      {p.key === 'google_places' ? (
                        <MapPin className="w-4 h-4" />
                      ) : p.key === 'gemini' ? (
                        <Sparkles className="w-4 h-4" />
                      ) : p.key === 'smtp' ? (
                        <Mail className="w-4 h-4" />
                      ) : (
                        <Database className="w-4 h-4" />
                      )}
                    </div>
                    <StatusBadge variant={badgeVariant} dot>
                      {statusText}
                    </StatusBadge>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-semibold text-slate-900">{p.name}</h3>
                    {p.optional && <StatusBadge variant="neutral">Optional</StatusBadge>}
                  </div>
                  <p className="text-xs text-slate-600">
                    {live?.message ||
                      p.message ||
                      `Required env: ${p.envVars.join(', ')}`}
                  </p>
                  {p.lastSuccessfulRequest && (
                    <p className="text-[11px] text-slate-400">
                      Last success: {new Date(p.lastSuccessfulRequest).toLocaleString()}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <a
                    href={p.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline"
                  >
                    Docs <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    disabled={testingKey === p.key}
                    onClick={() => handleTestProvider(p.key)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {testingKey === p.key ? 'Testing...' : 'Test Connection'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sender Identity & Live SMTP Test Email */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleSaveProfile}
          className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3 text-xs"
        >
          <h3 className="text-sm font-semibold text-slate-900">
            Outreach Sender Profile
          </h3>
          <p className="text-slate-500">
            Configure your real sender identity used in SMTP outreach campaigns.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Sender Name *</label>
              <input
                type="text"
                required
                value={profileForm.senderName}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, senderName: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Sender Email *</label>
              <input
                type="email"
                required
                value={profileForm.senderEmail}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, senderEmail: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Company Name</label>
              <input
                type="text"
                value={profileForm.companyName}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, companyName: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Reply-To Email</label>
              <input
                type="email"
                value={profileForm.replyTo}
                onChange={(e) =>
                  setProfileForm({ ...profileForm, replyTo: e.target.value })
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Email Signature</label>
            <textarea
              rows={3}
              value={profileForm.signature}
              onChange={(e) =>
                setProfileForm({ ...profileForm, signature: e.target.value })
              }
              className="w-full px-3 py-2 rounded-lg border border-slate-200"
            />
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700"
          >
            <Save className="w-3.5 h-3.5" />
            {savingProfile ? 'Saving...' : 'Save Sender Profile'}
          </button>
        </form>

        <form
          onSubmit={handleSendTestEmail}
          className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3 text-xs flex flex-col justify-between"
        >
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Send Live SMTP Test Email</h3>
            <p className="text-slate-500">
              Verify end-to-end SMTP delivery by sending a single test email to your own inbox.
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Recipient Email *</label>
              <input
                type="email"
                required
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="you@yourdomain.com"
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
          </div>

          <div className="pt-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-slate-500">
              {providers.find((p) => p.key === 'smtp')?.configured ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> SMTP env configured
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> SMTP env missing
                </>
              )}
            </span>
            <button
              type="submit"
              disabled={sendingTestEmail}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white font-medium hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingTestEmail ? 'Sending...' : 'Send Test Email'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

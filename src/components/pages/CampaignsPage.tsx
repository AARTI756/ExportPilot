import React, { useState } from 'react';
import { History, Eye, RefreshCw, Send } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useApp } from '../../context/AppContext';
import type { Campaign, CampaignRecipient } from '../../types/buyer';
import { StatusBadge } from '../ui/StatusBadge';
import { Modal } from '../ui/Modal';
import { EmptyState } from '../ui/EmptyState';

export const CampaignsPage: React.FC = () => {
  const { campaigns, refreshAll, addToast, setActiveSection } = useApp();
  const [detail, setDetail] = useState<{
    campaign: Campaign;
    recipients: CampaignRecipient[];
  } | null>(null);
  const [retrying, setRetrying] = useState(false);

  const openCampaign = async (id: string) => {
    try {
      const res = await apiRequest<{
        campaign: Campaign;
        recipients: CampaignRecipient[];
      }>(`/api/campaigns/${id}`);
      setDetail(res);
    } catch (err) {
      addToast('error', 'Failed to load campaign', err instanceof Error ? err.message : undefined);
    }
  };

  const handleRetryFailed = async (id: string) => {
    setRetrying(true);
    try {
      const res = await apiRequest<{ retriedAccepted: number; retriedFailed: number }>(
        `/api/campaigns/${id}/retry`,
        { method: 'POST' }
      );
      await refreshAll();
      await openCampaign(id);
      addToast(
        'info',
        'Retry completed',
        `${res.retriedAccepted} accepted, ${res.retriedFailed} still failed.`
      );
    } catch (err) {
      addToast('error', 'Retry failed', err instanceof Error ? err.message : undefined);
    } finally {
      setRetrying(false);
    }
  };

  const handleDispatchDraft = async (
    id: string,
    mode: 'smtp' | 'simulated_test'
  ) => {
    setRetrying(true);
    try {
      await apiRequest(`/api/campaigns/${id}/send`, {
        method: 'POST',
        body: JSON.stringify({ deliveryMode: mode, confirmed: true }),
      });
      await refreshAll();
      await openCampaign(id);
      addToast(
        'success',
        mode === 'smtp' ? 'Draft dispatched via SMTP' : 'Draft simulated',
        mode === 'smtp'
          ? 'Draft emails handed off to SMTP server.'
          : 'Simulated test completed (no real emails sent).'
      );
    } catch (err) {
      addToast('error', 'Draft dispatch failed', err instanceof Error ? err.message : undefined);
    } finally {
      setRetrying(false);
    }
  };

  if (campaigns.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="No campaigns recorded yet"
        description="Create a campaign in Outreach Studio to track SMTP acceptances, failures, and attachments."
        action={
          <button
            type="button"
            onClick={() => setActiveSection('outreach')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600"
          >
            <Send className="w-3.5 h-3.5" /> Open Outreach Studio
          </button>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Campaign History</h2>
            <p className="text-xs text-slate-500">
              SMTP Acceptance indicates server handoff, not guaranteed inbox open/delivery.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('outreach')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-blue-600"
          >
            <Send className="w-3.5 h-3.5" /> New Campaign
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <th className="py-3 px-4">Campaign</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Mode & Status</th>
                <th className="py-3 px-4">Accepted</th>
                <th className="py-3 px-4">Failed</th>
                <th className="py-3 px-4">Invalid / Suppressed</th>
                <th className="py-3 px-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {campaigns.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    <div className="text-[11px] text-slate-500">
                      {c.product_name || 'General'} • {c.recipient_count} target(s)
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                    {new Date(c.sent_at ?? c.created_at).toLocaleDateString()}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      variant={
                        c.status === 'Completed'
                          ? 'success'
                          : c.status === 'Failed'
                          ? 'error'
                          : 'info'
                      }
                      dot
                    >
                      {c.status}
                    </StatusBadge>
                  </td>
                  <td className="py-3 px-4 font-semibold text-emerald-700">
                    {c.accepted_count}
                  </td>
                  <td className="py-3 px-4 font-semibold text-rose-600">{c.failed_count}</td>
                  <td className="py-3 px-4 text-amber-700">{c.invalid_count}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openCampaign(c.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="w-3.5 h-3.5" /> View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.campaign.name ?? ''}
        subtitle={
          detail
            ? `${detail.campaign.status} • Mode: ${detail.campaign.delivery_mode}`
            : ''
        }
        maxWidth="2xl"
        footer={
          <div className="flex items-center gap-2">
            {detail && detail.campaign.status === 'Draft' && (
              <>
                <button
                  type="button"
                  disabled={retrying}
                  onClick={() => handleDispatchDraft(detail.campaign.id, 'simulated_test')}
                  className="px-3 py-2 rounded-lg text-xs font-medium bg-slate-100 text-slate-800 hover:bg-slate-200"
                >
                  Simulate Draft
                </button>
                <button
                  type="button"
                  disabled={retrying}
                  onClick={() => handleDispatchDraft(detail.campaign.id, 'smtp')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send Draft (SMTP)
                </button>
              </>
            )}
            {detail &&
              detail.campaign.failed_count > 0 &&
              detail.campaign.delivery_mode === 'smtp' && (
                <button
                  type="button"
                  disabled={retrying}
                  onClick={() => handleRetryFailed(detail.campaign.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-blue-600 text-white"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
                  Retry Failed ({detail.campaign.failed_count})
                </button>
              )}
            <button
              type="button"
              onClick={() => setDetail(null)}
              className="px-3.5 py-2 rounded-lg text-xs border border-slate-200 text-slate-700"
            >
              Close
            </button>
          </div>
        }
      >
        {detail && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="font-semibold text-slate-900">
                Subject: {detail.campaign.subject}
              </div>
              <div className="whitespace-pre-wrap text-slate-700">{detail.campaign.body}</div>
            </div>

            <div>
              <h4 className="font-semibold text-slate-900 mb-2">
                Recipients ({detail.recipients.length})
              </h4>
              <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {detail.recipients.map((r) => (
                  <div key={r.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-medium text-slate-900">{r.company_name}</div>
                      <div className="text-slate-500">{r.email}</div>
                      {r.error_message && (
                        <div className="text-rose-600 text-[11px]">{r.error_message}</div>
                      )}
                    </div>
                    <StatusBadge
                      variant={
                        r.status === 'SMTP Accepted'
                          ? 'success'
                          : r.status === 'Failed'
                          ? 'error'
                          : 'warning'
                      }
                    >
                      {r.status}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

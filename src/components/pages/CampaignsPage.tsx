import React, { useState } from 'react';
import { History, Eye, Paperclip, Send } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { Campaign } from '../../types/buyer';
import { StatusBadge } from '../ui/StatusBadge';
import { Modal } from '../ui/Modal';
import { EmptyState } from '../ui/EmptyState';

export const CampaignsPage: React.FC = () => {
  const { campaigns, setActiveSection, simulateDraftCampaign, addToast } = useApp();
  const [selectedCampaign, setSelectedCampaign] = useState<Campaign | null>(null);

  const handleSimulateDraft = (draft: Campaign) => {
    const updated = simulateDraftCampaign(draft.id);
    if (updated) {
      setSelectedCampaign(updated);
      addToast(
        'success',
        'Draft campaign simulated',
        `${updated.simulatedSentCount} simulated sent, ${updated.failedCount} failed/invalid. No real emails were sent.`
      );
    }
  };

  if (campaigns.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="No campaigns recorded yet"
        description="Compose an export outreach campaign in Outreach Studio to save drafts or simulate delivery."
        action={
          <button
            type="button"
            onClick={() => setActiveSection('outreach')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
          >
            <Send className="w-3.5 h-3.5" />
            Open Outreach Studio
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
            <h2 className="text-sm font-semibold text-slate-900">
              Simulated Outreach Campaigns
            </h2>
            <p className="text-xs text-slate-500">
              All sends are simulated locally; no real emails were transmitted.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('outreach')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
          >
            <Send className="w-3.5 h-3.5" />
            New Campaign
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                <th className="py-3 px-4">Campaign Name</th>
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Recipients</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Simulated Sent</th>
                <th className="py-3 px-4">Failed / Invalid</th>
                <th className="py-3 px-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {campaigns.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    <div className="text-[11px] text-slate-500">{c.productName}</div>
                  </td>
                  <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                    {new Date(c.sentAt ?? c.createdAt).toLocaleDateString()}
                  </td>
                  <td className="py-3 px-4 font-medium text-slate-800">
                    {c.recipientCount}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <StatusBadge
                      variant={c.status === 'Simulated Sent' ? 'success' : 'info'}
                      dot
                    >
                      {c.status}
                    </StatusBadge>
                  </td>
                  <td className="py-3 px-4 font-semibold text-emerald-700">
                    {c.simulatedSentCount}
                  </td>
                  <td className="py-3 px-4 font-semibold text-rose-600">
                    {c.failedCount}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setSelectedCampaign(c)}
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

      {/* Campaign Details Modal */}
      <Modal
        open={!!selectedCampaign}
        onClose={() => setSelectedCampaign(null)}
        title={selectedCampaign?.name ?? ''}
        subtitle={
          selectedCampaign
            ? `${selectedCampaign.id} • ${selectedCampaign.status} • ${new Date(
                selectedCampaign.sentAt ?? selectedCampaign.createdAt
              ).toLocaleString()}`
            : ''
        }
        maxWidth="2xl"
        footer={
          <div className="flex items-center gap-2">
            {selectedCampaign?.status === 'Draft' && (
              <button
                type="button"
                onClick={() => handleSimulateDraft(selectedCampaign)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
              >
                <Send className="w-3.5 h-3.5" />
                Simulate Send Now
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedCampaign(null)}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        }
      >
        {selectedCampaign && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="font-semibold text-slate-900">
                Subject: {selectedCampaign.subject}
              </div>
              <div className="whitespace-pre-wrap text-slate-700 leading-relaxed">
                {selectedCampaign.body}
              </div>
              {selectedCampaign.attachmentName && (
                <div className="pt-2 border-t border-slate-200 flex items-center gap-1.5 text-slate-600">
                  <Paperclip className="w-3.5 h-3.5 text-blue-600" />
                  <span>{selectedCampaign.attachmentName}</span>
                </div>
              )}
            </div>

            <div>
              <h4 className="font-semibold text-slate-900 mb-2">
                Recipient Delivery Breakdown ({selectedCampaign.results.length})
              </h4>
              {selectedCampaign.results.length === 0 ? (
                <p className="text-slate-500">
                  This campaign is saved as a draft and has not been simulated yet.
                </p>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-56 overflow-y-auto">
                  {selectedCampaign.results.map((r) => (
                    <div
                      key={r.buyerId}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-medium text-slate-900">
                          {r.companyName}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {r.contactPerson} • {r.email}
                        </div>
                        {r.reason && (
                          <div className="text-[11px] text-rose-600 mt-0.5">
                            {r.reason}
                          </div>
                        )}
                      </div>
                      <StatusBadge
                        variant={
                          r.status === 'Simulated sent' ? 'success' : 'error'
                        }
                        dot
                      >
                        {r.status}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

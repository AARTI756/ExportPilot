import React, { useMemo, useState } from 'react';
import {
  Send,
  Save,
  Paperclip,
  Info,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge, emailStatusVariant } from '../ui/StatusBadge';

const DEFAULT_SUBJECT =
  'Direct Factory Supply: Hand-Hammered {{product_name}} from India for {{company_name}}';

const DEFAULT_BODY = `Dear {{contact_name}},

I hope you are doing well.

I am reaching out from Artisan Brass Exports (Moradabad & Rishikesh, India) regarding our wholesale collection of hand-hammered seven-metal and etched {{product_name}} crafted for specialty retailers, wellness studios, and importers in {{country}}.

Given {{company_name}}'s focus on quality wellness and sound products, I have attached our 2026 Export Product Presentation with wholesale MOQ tiers, acoustic sizing specs, and private-label packaging options.

Would you be open to a brief 15-minute call next week to discuss a sample kit for your team?

Best regards,
Arjun Mehta
Export Sales Manager | Artisan Brass Exports, India`;

const PLACEHOLDERS = [
  '{{contact_name}}',
  '{{company_name}}',
  '{{product_name}}',
  '{{country}}',
];

export const OutreachPage: React.FC = () => {
  const { buyers, saveCampaignDraft, simulateSendCampaign, addToast, setActiveSection } =
    useApp();

  const [campaignName, setCampaignName] = useState(
    'US Singing Bowl Importers & Wellness Outreach'
  );
  const [productName, setProductName] = useState('Singing Bowls');
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [body, setBody] = useState(DEFAULT_BODY);
  const [attachmentEnabled, setAttachmentEnabled] = useState(true);
  const [attachmentName, setAttachmentName] = useState(
    'India_Singing_Bowls_Export_Catalog_2026.pdf'
  );
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    buyers
      .filter((b) => b.classificationStatus === 'B2B' && b.emailStatus === 'Valid format')
      .slice(0, 4)
      .map((b) => b.id)
  );
  const [previewBuyerId, setPreviewBuyerId] = useState<string>('');

  const validSelectedIds = useMemo(
    () => selectedIds.filter((id) => buyers.some((b) => b.id === id)),
    [selectedIds, buyers]
  );

  const selectedBuyers = useMemo(
    () => buyers.filter((b) => validSelectedIds.includes(b.id)),
    [buyers, validSelectedIds]
  );

  const validationSummary = useMemo(() => {
    const valid = selectedBuyers.filter((b) => b.emailStatus === 'Valid format').length;
    const invalid = selectedBuyers.filter((b) => b.emailStatus === 'Invalid format').length;
    const missing = selectedBuyers.filter((b) => b.emailStatus === 'Missing email').length;
    return { valid, invalid, missing };
  }, [selectedBuyers]);

  const previewTarget = useMemo(() => {
    if (previewBuyerId) {
      const found = selectedBuyers.find((b) => b.id === previewBuyerId);
      if (found) return found;
    }
    return selectedBuyers[0] ?? buyers[0];
  }, [previewBuyerId, selectedBuyers, buyers]);

  const applyPlaceholders = (text: string) => {
    if (!previewTarget) return text;
    return text
      .replaceAll('{{contact_name}}', previewTarget.contactPerson || 'Team')
      .replaceAll('{{company_name}}', previewTarget.companyName || 'your company')
      .replaceAll('{{product_name}}', productName || 'Singing Bowls')
      .replaceAll('{{country}}', previewTarget.country || 'United States');
  };

  const toggleRecipient = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectValidB2B = () => {
    setSelectedIds(
      buyers
        .filter((b) => b.classificationStatus === 'B2B' && b.emailStatus === 'Valid format')
        .map((b) => b.id)
    );
  };

  const insertPlaceholder = (token: string) => {
    setBody((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${token}`);
  };

  const handleSaveDraft = () => {
    if (!campaignName.trim()) {
      addToast('error', 'Campaign name required', 'Please enter a campaign name.');
      return;
    }
    saveCampaignDraft({
      name: campaignName.trim(),
      productName: productName.trim(),
      subject,
      body,
      attachmentName: attachmentEnabled ? attachmentName : undefined,
      recipientIds: validSelectedIds,
      recipientCount: validSelectedIds.length,
    });
    addToast('info', 'Draft saved', `Saved "${campaignName}" to Campaign History.`);
  };

  const handleSimulateSend = () => {
    if (!campaignName.trim()) {
      addToast('error', 'Campaign name required', 'Please enter a campaign name.');
      return;
    }
    if (validSelectedIds.length === 0) {
      addToast('warning', 'No recipients selected', 'Select at least one buyer.');
      return;
    }

    const result = simulateSendCampaign({
      name: campaignName.trim(),
      productName: productName.trim(),
      subject,
      body,
      attachmentName: attachmentEnabled ? attachmentName : undefined,
      recipientIds: validSelectedIds,
      recipientCount: validSelectedIds.length,
    });

    addToast(
      'success',
      'Outreach simulation completed',
      `${result.simulatedSentCount} simulated sent, ${result.failedCount} failed/invalid. No real emails were sent.`
    );
  };

  return (
    <div className="space-y-5">
      {/* Demo Mode Notice */}
      <div className="bg-amber-50/90 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
        <Info className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-950 leading-relaxed">
          <span className="font-semibold">
            Demo mode – Gmail API is not connected. No email has been sent.
          </span>{' '}
          Simulating a campaign updates local campaign logs and buyer outreach
          statuses without transmitting external emails.
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Composer */}
        <div className="xl:col-span-7 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Campaign Composer</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Campaign Name
                </label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Product Name
                </label>
                <input
                  type="text"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-medium text-slate-700 mb-1">
                Email Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>

            <div className="text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="font-medium text-slate-700">Email Body</label>
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[11px] text-slate-400 mr-1">Insert:</span>
                  {PLACEHOLDERS.map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => insertPlaceholder(token)}
                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 font-mono text-[11px] transition-colors"
                    >
                      {token}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={10}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-200 font-sans leading-relaxed"
              />
            </div>

            {/* Attachment */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                <Paperclip className="w-4 h-4 text-slate-500" />
                <div>
                  <div className="font-medium text-slate-800">
                    Product Presentation Attachment
                  </div>
                  {attachmentEnabled ? (
                    <input
                      type="text"
                      value={attachmentName}
                      onChange={(e) => setAttachmentName(e.target.value)}
                      className="mt-1 px-2 py-1 rounded border border-slate-200 bg-white text-[11px] w-64"
                    />
                  ) : (
                    <div className="text-[11px] text-slate-400">No attachment included</div>
                  )}
                </div>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachmentEnabled}
                  onChange={(e) => setAttachmentEnabled(e.target.checked)}
                  className="rounded text-blue-600"
                />
                <span className="font-medium text-slate-700">Include PDF</span>
              </label>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setActiveSection('campaigns')}
                className="text-xs font-medium text-blue-600 hover:underline"
              >
                View Campaign History
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={handleSimulateSend}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  Simulate Sending ({validSelectedIds.length})
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Recipient Selection + Live Preview */}
        <div className="xl:col-span-5 space-y-4">
          {/* Recipient Selector */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Recipients ({validSelectedIds.length})
                </h2>
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={selectValidB2B}
                  className="px-2 py-1 rounded bg-blue-50 text-blue-700 font-medium hover:bg-blue-100"
                >
                  Valid B2B
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(buyers.map((b) => b.id))}
                  className="px-2 py-1 rounded bg-slate-100 text-slate-700 font-medium hover:bg-slate-200"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-2 py-1 rounded bg-slate-100 text-slate-700 font-medium hover:bg-slate-200"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* Validation summary */}
            <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {validationSummary.valid} valid
              </span>
              <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                <AlertTriangle className="w-3.5 h-3.5" />
                {validationSummary.invalid} invalid
              </span>
              <span className="text-amber-700 font-medium">
                {validationSummary.missing} missing
              </span>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {buyers.map((b) => {
                const checked = selectedIds.includes(b.id);
                return (
                  <label
                    key={b.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRecipient(b.id)}
                        className="rounded text-blue-600"
                      />
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          {b.companyName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {b.contactPerson} • {b.email || 'No email'}
                        </div>
                      </div>
                    </div>
                    <StatusBadge variant={emailStatusVariant(b.emailStatus)}>
                      {b.emailStatus === 'Valid format'
                        ? 'Valid'
                        : b.emailStatus === 'Invalid format'
                        ? 'Invalid'
                        : 'Missing'}
                    </StatusBadge>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Live Preview */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Live Email Preview
                </h2>
              </div>
              {selectedBuyers.length > 0 && (
                <select
                  value={previewTarget?.id ?? ''}
                  onChange={(e) => setPreviewBuyerId(e.target.value)}
                  className="text-xs px-2 py-1 rounded border border-slate-200 bg-white max-w-[180px]"
                >
                  {selectedBuyers.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.companyName}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {previewTarget ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs space-y-2.5">
                <div className="text-slate-500">
                  <span className="font-medium text-slate-700">To:</span>{' '}
                  {previewTarget.contactPerson} &lt;
                  {previewTarget.email || 'missing@example.com'}&gt;
                </div>
                <div className="text-slate-900 font-semibold border-b border-slate-200 pb-2">
                  Subject: {applyPlaceholders(subject)}
                </div>
                <div className="whitespace-pre-wrap text-slate-700 leading-relaxed">
                  {applyPlaceholders(body)}
                </div>
                {attachmentEnabled && (
                  <div className="pt-2 border-t border-slate-200 flex items-center gap-1.5 text-[11px] text-slate-600">
                    <Paperclip className="w-3.5 h-3.5 text-blue-600" />
                    <span className="font-medium">{attachmentName}</span>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Add buyers to preview personalized outreach.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

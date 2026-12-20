import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Save,
  Paperclip,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Users,
  Trash2,
  Ban,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useApp } from '../../context/AppContext';
import type { StoredAttachment } from '../../types/buyer';
import { StatusBadge, emailStatusVariant } from '../ui/StatusBadge';
import { Modal } from '../ui/Modal';

const PLACEHOLDERS = [
  '{{contact_name}}',
  '{{company_name}}',
  '{{product_name}}',
  '{{country}}',
];

export const OutreachPage: React.FC = () => {
  const {
    buyers,
    providers,
    senderProfile,
    refreshAll,
    addToast,
    setActiveSection,
  } = useApp();

  const smtpProvider = providers.find((p) => p.key === 'smtp');
  const smtpConfigured = Boolean(smtpProvider?.configured);

  const [campaignName, setCampaignName] = useState('');
  const [productName, setProductName] = useState('');
  const [subject, setSubject] = useState(
    'Wholesale Inquiry: {{product_name}} Supply for {{company_name}}'
  );
  const [body, setBody] = useState(
    `Dear {{contact_name}},

I am reaching out regarding our export range of {{product_name}} for B2B partners in {{country}}.

Given {{company_name}}'s market focus, I would be glad to share our product specifications, wholesale pricing tiers, and sample availability.

Would you be open to a brief introductory call next week?

Best regards,`
  );

  const [deliveryMode, setDeliveryMode] = useState<'smtp' | 'simulated_test'>('simulated_test');
  const [replyTo, setReplyTo] = useState(senderProfile.replyTo || '');
  const [useHtml, setUseHtml] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [manualInput, setManualInput] = useState('');
  const [manualEmails, setManualEmails] = useState<string[]>([]);
  const [ccInput, setCcInput] = useState('');
  const [bccInput, setBccInput] = useState('');
  const [previewBuyerId, setPreviewBuyerId] = useState('');
  const [attachments, setAttachments] = useState<StoredAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Suppression list modal
  const [suppressionOpen, setSuppressionOpen] = useState(false);
  const [suppressionList, setSuppressionList] = useState<
    { id: string; normalized_email: string; reason: string; created_at: string }[]
  >([]);
  const [suppressEmail, setSuppressEmail] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (senderProfile.replyTo && !replyTo) {
      setReplyTo(senderProfile.replyTo);
    }
  }, [senderProfile.replyTo, replyTo]);

  const loadSuppressionList = async () => {
    try {
      const res = await apiRequest<{
        suppressionList: {
          id: string;
          normalized_email: string;
          reason: string;
          created_at: string;
        }[];
      }>('/api/campaigns/suppression/list');
      setSuppressionList(res.suppressionList);
    } catch {
      // ignore
    }
  };

  const validSelectedIds = useMemo(
    () => selectedIds.filter((id) => buyers.some((b) => b.id === id)),
    [selectedIds, buyers]
  );

  const selectedBuyers = useMemo(
    () => buyers.filter((b) => validSelectedIds.includes(b.id)),
    [buyers, validSelectedIds]
  );

  const EMAIL_SYNTAX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;

  const addManualRecipientsFromInput = () => {
    const tokens = manualInput
      .split(/[\s,;]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return;

    const existingBuyerEmails = new Set(
      selectedBuyers.map((b) => b.email.trim().toLowerCase()).filter(Boolean)
    );
    const next = [...manualEmails];
    let skippedDup = 0;
    for (const em of tokens) {
      if (next.includes(em) || existingBuyerEmails.has(em)) {
        skippedDup += 1;
        continue;
      }
      next.push(em);
    }
    setManualEmails(next);
    setManualInput('');
    if (skippedDup > 0) {
      addToast('info', 'Duplicate recipient skipped', `${skippedDup} duplicate email(s) ignored.`);
    }
  };

  const manualSummary = useMemo(() => {
    const valid = manualEmails.filter((e) => EMAIL_SYNTAX.test(e));
    const invalid = manualEmails.filter((e) => !EMAIL_SYNTAX.test(e));
    return { valid, invalid };
  }, [manualEmails]);

  const parseEmailList = (raw: string): string[] =>
    Array.from(
      new Set(
        raw
          .split(/[\s,;]+/)
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean)
      )
    );

  const validationSummary = useMemo(() => {
    const eligibleBuyers = selectedBuyers.filter((b) =>
      ['Verified email', 'Provider-reported email', 'Format-valid email'].includes(
        b.email_status
      )
    ).length;
    const eligible = eligibleBuyers + manualSummary.valid.length;
    const invalid =
      selectedBuyers.filter((b) => b.email_status === 'Invalid email').length +
      manualSummary.invalid.length;
    const missing = selectedBuyers.filter((b) => b.email_status === 'Missing email').length;
    return { eligible, invalid, missing };
  }, [selectedBuyers, manualSummary]);

  const previewTarget = useMemo(() => {
    if (previewBuyerId) {
      const found = selectedBuyers.find((b) => b.id === previewBuyerId);
      if (found) return found;
    }
    return selectedBuyers[0] ?? buyers[0];
  }, [previewBuyerId, selectedBuyers, buyers]);

  const applyPlaceholders = (text: string) => {
    const base = !previewTarget
      ? text
      : text
          .replaceAll('{{contact_name}}', previewTarget.contact_name || 'Purchasing Team')
          .replaceAll('{{company_name}}', previewTarget.company_name || 'your company')
          .replaceAll(
            '{{product_name}}',
            productName || previewTarget.product_relevance || 'our products'
          )
          .replaceAll('{{country}}', previewTarget.country || 'your market');
    return base;
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const form = new FormData();
    form.append('file', file);
    setUploading(true);
    try {
      const res = await apiRequest<{ attachment: StoredAttachment }>(
        '/api/campaigns/attachments',
        { method: 'POST', body: form }
      );
      setAttachments((prev) => [...prev, res.attachment]);
      addToast('success', 'Attachment uploaded', `${res.attachment.originalName} ready.`);
    } catch (err) {
      addToast('error', 'Attachment rejected', err instanceof Error ? err.message : undefined);
    } finally {
      setUploading(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!campaignName.trim()) {
      addToast('error', 'Campaign name required');
      return;
    }
    try {
      await apiRequest('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: campaignName.trim(),
          productName: productName.trim(),
          subject,
          body,
          recipientIds: validSelectedIds,
          manualRecipients: manualEmails,
          cc: parseEmailList(ccInput),
          bcc: parseEmailList(bccInput),
          deliveryMode,
          saveAsDraft: true,
          attachments,
        }),
      });
      await refreshAll();
      addToast('info', 'Draft saved', `"${campaignName}" saved to Campaign History.`);
    } catch (err) {
      addToast('error', 'Failed to save draft', err instanceof Error ? err.message : undefined);
    }
  };

  const handleDispatch = async () => {
    setConfirmOpen(false);
    setSending(true);
    try {
      const signatureBlock = senderProfile.signature
        ? `\n\n${senderProfile.signature}`
        : senderProfile.senderName
        ? `\n${senderProfile.senderName}${
            senderProfile.companyName ? `\n${senderProfile.companyName}` : ''
          }`
        : '';

      const fullText = `${body}${signatureBlock}`;
      const escapeHtml = (s: string) =>
        s
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;');
      const htmlBody = useHtml
        ? `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1e293b;">${fullText
            .split(/\n{2,}/)
            .map((p) => `<p style="margin:0 0 12px 0;">${escapeHtml(p).replaceAll('\n', '<br/>')}</p>`)
            .join('')}</div>`
        : undefined;

      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const res = await apiRequest<{
        campaign: { accepted_count: number; failed_count: number; invalid_count: number };
      }>('/api/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: campaignName.trim(),
          productName: productName.trim(),
          subject,
          body: fullText,
          htmlBody,
          replyTo: replyTo.trim() || undefined,
          idempotencyKey,
          recipientIds: validSelectedIds,
          manualRecipients: manualEmails,
          cc: parseEmailList(ccInput),
          bcc: parseEmailList(bccInput),
          deliveryMode,
          saveAsDraft: false,
          confirmed: true,
          attachments,
        }),
      });
      await refreshAll();
      addToast(
        'success',
        deliveryMode === 'smtp' ? 'SMTP Campaign Dispatched' : 'Simulated Test Completed',
        `${res.campaign.accepted_count} accepted, ${res.campaign.failed_count} failed, ${res.campaign.invalid_count} invalid/suppressed.`
      );
      setActiveSection('campaigns');
    } catch (err) {
      addToast('error', 'Dispatch failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-5">
      {!smtpConfigured && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="w-4.5 h-4.5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">SMTP Not Configured:</span> Real email
              sending requires <code>SMTP_HOST</code>, <code>SMTP_USER</code>, and{' '}
              <code>SMTP_PASS</code> in <code>.env</code>. You can still save drafts or
              explicitly run in <strong>Simulated Test</strong> mode.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('settings')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-100 text-amber-900 shrink-0"
          >
            SMTP Settings
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Composer */}
        <div className="xl:col-span-7 bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Outreach Composer</h2>
              <p className="text-xs text-slate-500">
                Sender:{' '}
                {senderProfile.senderEmail
                  ? `${senderProfile.senderName} <${senderProfile.senderEmail}>`
                  : 'Configure sender identity in Settings'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                loadSuppressionList();
                setSuppressionOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <Ban className="w-3.5 h-3.5 text-slate-500" />
              Suppression List
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Campaign Name *</label>
              <input
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                placeholder="e.g. Q1 US Wellness Buyers"
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Product Name</label>
              <input
                type="text"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g. Singing Bowls"
                className="w-full px-3 py-2 rounded-lg border border-slate-200"
              />
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-medium text-slate-700 mb-1">Subject *</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200"
            />
          </div>

          <div className="text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="font-medium text-slate-700">Email Body *</label>
              <div className="flex flex-wrap items-center gap-1">
                {PLACEHOLDERS.map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => setBody((p) => `${p} ${tok}`)}
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-50 hover:text-blue-700 font-mono text-[11px]"
                  >
                    {tok}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={9}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 leading-relaxed"
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Reply-To Email (optional)
                </label>
                <input
                  type="email"
                  value={replyTo}
                  onChange={(e) => setReplyTo(e.target.value)}
                  placeholder={senderProfile.senderEmail || 'replies@company.com'}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs"
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useHtml}
                    onChange={(e) => setUseHtml(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Send with clean HTML formatting</span>
                </label>
              </div>
            </div>
          </div>

          {/* Real File Attachments */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Paperclip className="w-4 h-4 text-slate-500" />
                <span className="font-medium text-slate-800">
                  Attachments (PDF, DOC, DOCX, PNG, JPG, JPEG, WEBP)
                </span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp"
                onChange={handleUploadAttachment}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium"
              >
                {uploading ? 'Uploading...' : 'Upload File'}
              </button>
            </div>
            {attachments.length > 0 && (
              <div className="space-y-1.5">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded bg-white border border-slate-200"
                  >
                    <span>
                      {att.originalName} ({Math.round(att.sizeBytes / 1024)} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                      }
                      className="text-rose-600 hover:text-rose-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Delivery Mode & Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 text-xs">
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="deliveryMode"
                  checked={deliveryMode === 'smtp'}
                  onChange={() => setDeliveryMode('smtp')}
                />
                <span className="font-medium text-slate-800">Real SMTP Delivery</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="deliveryMode"
                  checked={deliveryMode === 'simulated_test'}
                  onChange={() => setDeliveryMode('simulated_test')}
                />
                <span className="text-slate-600">Simulated Test Mode</span>
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium"
              >
                <Save className="w-3.5 h-3.5" />
                Save Draft
              </button>
              <button
                type="button"
                disabled={
                  sending ||
                  (validSelectedIds.length === 0 && manualEmails.length === 0) ||
                  !campaignName.trim()
                }
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white bg-blue-600 hover:bg-blue-700 font-medium disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {deliveryMode === 'smtp'
                  ? `Send via SMTP (${validationSummary.eligible})`
                  : `Simulate Test (${validationSummary.eligible})`}
              </button>
            </div>
          </div>
        </div>

        {/* Recipients & Preview */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Recipients ({validSelectedIds.length + manualEmails.length})
                </h2>
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      buyers
                        .filter((b) =>
                          ['Verified email', 'Provider-reported email', 'Format-valid email'].includes(
                            b.email_status
                          )
                        )
                        .map((b) => b.id)
                    )
                  }
                  className="px-2 py-1 rounded bg-blue-50 text-blue-700 font-medium"
                >
                  Select Valid
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds([]);
                    setManualEmails([]);
                  }}
                  className="px-2 py-1 rounded bg-slate-100 text-slate-700 font-medium"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* Manual Email Recipients + CC / BCC */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <label className="block font-medium text-slate-800">
                Manual Recipient Email(s) (no saved buyer required)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addManualRecipientsFromInput();
                    }
                  }}
                  placeholder="buyer@example.com, partner@company.com"
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                />
                <button
                  type="button"
                  onClick={addManualRecipientsFromInput}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700"
                >
                  Add
                </button>
              </div>
              {manualEmails.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {manualEmails.map((em) => {
                    const isValid = EMAIL_SYNTAX.test(em);
                    return (
                      <span
                        key={em}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] ${
                          isValid
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-rose-50 border-rose-200 text-rose-800'
                        }`}
                      >
                        {em} {!isValid && '(invalid)'}
                        <button
                          type="button"
                          onClick={() =>
                            setManualEmails((prev) => prev.filter((x) => x !== em))
                          }
                          className="ml-0.5 font-bold hover:opacity-70"
                          title="Remove recipient"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">CC (optional)</label>
                  <input
                    type="text"
                    value={ccInput}
                    onChange={(e) => setCcInput(e.target.value)}
                    placeholder="cc@company.com"
                    className="w-full px-2.5 py-1 rounded border border-slate-200 bg-white text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-0.5">BCC (optional)</label>
                  <input
                    type="text"
                    value={bccInput}
                    onChange={(e) => setBccInput(e.target.value)}
                    placeholder="bcc@company.com"
                    className="w-full px-2.5 py-1 rounded border border-slate-200 bg-white text-[11px]"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" /> {validationSummary.eligible} eligible
              </span>
              <span className="text-rose-700 font-medium">
                {validationSummary.invalid} invalid (excluded)
              </span>
              <span className="text-amber-700 font-medium">
                {validationSummary.missing} missing (excluded)
              </span>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {buyers.map((b) => (
                <label
                  key={b.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={validSelectedIds.includes(b.id)}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(b.id)
                            ? prev.filter((x) => x !== b.id)
                            : [...prev, b.id]
                        )
                      }
                    />
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 truncate">
                        {b.company_name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {b.email || 'No email'}
                      </div>
                    </div>
                  </div>
                  <StatusBadge variant={emailStatusVariant(b.email_status)}>
                    {b.email_status}
                  </StatusBadge>
                </label>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-slate-500" />
                <h2 className="text-sm font-semibold text-slate-900">Live Preview</h2>
              </div>
              {selectedBuyers.length > 0 && (
                <select
                  value={previewTarget?.id ?? ''}
                  onChange={(e) => setPreviewBuyerId(e.target.value)}
                  className="text-xs px-2 py-1 rounded border border-slate-200 max-w-[180px]"
                >
                  {selectedBuyers.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.company_name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {previewTarget ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs space-y-2">
                <div className="text-slate-500">
                  <strong>To:</strong> {previewTarget.email || '(missing)'}
                </div>
                <div className="font-semibold text-slate-900 border-b border-slate-200 pb-2">
                  Subject: {applyPlaceholders(subject)}
                </div>
                <div className="whitespace-pre-wrap text-slate-700 leading-relaxed">
                  {applyPlaceholders(body)}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">No buyers available to preview.</p>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={
          deliveryMode === 'smtp'
            ? 'Confirm Real SMTP Dispatch'
            : 'Confirm Simulated Test Run'
        }
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="px-3.5 py-2 rounded-lg text-xs border border-slate-200 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDispatch}
              className="px-4 py-2 rounded-lg text-xs bg-blue-600 text-white hover:bg-blue-700"
            >
              Confirm & Proceed
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          {deliveryMode === 'smtp'
            ? `You are about to send individual emails via your configured SMTP server to ${validationSummary.eligible} eligible recipient(s). Invalid, missing, duplicate, and suppressed addresses will be automatically excluded.`
            : `Run a local simulated test for ${validationSummary.eligible} eligible recipient(s)? No real emails will be sent.`}
        </p>
      </Modal>

      {/* Suppression List Modal */}
      <Modal
        open={suppressionOpen}
        onClose={() => setSuppressionOpen(false)}
        title="Email Suppression / Unsubscribe List"
        maxWidth="lg"
      >
        <div className="space-y-4 text-xs">
          <div className="flex gap-2">
            <input
              type="email"
              value={suppressEmail}
              onChange={(e) => setSuppressEmail(e.target.value)}
              placeholder="email@example.com"
              className="flex-1 px-3 py-2 rounded-lg border border-slate-200"
            />
            <button
              type="button"
              onClick={async () => {
                if (!suppressEmail.trim()) return;
                try {
                  await apiRequest('/api/campaigns/suppression', {
                    method: 'POST',
                    body: JSON.stringify({ email: suppressEmail.trim(), reason: 'Manual opt-out' }),
                  });
                  setSuppressEmail('');
                  await loadSuppressionList();
                } catch (err) {
                  addToast('error', 'Failed to add', err instanceof Error ? err.message : undefined);
                }
              }}
              className="px-3.5 py-2 rounded-lg bg-blue-600 text-white font-medium"
            >
              Add Opt-Out
            </button>
          </div>
          <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-56 overflow-y-auto">
            {suppressionList.length === 0 ? (
              <p className="p-3 text-slate-500">No suppressed emails.</p>
            ) : (
              suppressionList.map((s) => (
                <div key={s.id} className="px-3 py-2 flex items-center justify-between">
                  <div>
                    <div className="font-medium text-slate-900">{s.normalized_email}</div>
                    <div className="text-slate-500">{s.reason}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/campaigns/suppression/${s.id}`, {
                        method: 'DELETE',
                      });
                      await loadSuppressionList();
                    }}
                    className="text-rose-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
};

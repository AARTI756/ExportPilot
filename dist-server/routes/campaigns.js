import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { z } from 'zod';
import { config, isSmtpConfigured } from '../config.js';
import { getDb } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { resolveSafeAttachmentPath, sendEmailViaSmtp, validateAttachmentFile, } from '../services/smtp.js';
import { generateOutreachDraftWithGemini } from '../providers/gemini.js';
import { isValidPublicBusinessEmail } from '../providers/serpapi.js';
import { normalizeEmail, validateEmailSyntax } from '../utils/normalize.js';
export const campaignsRouter = Router();
campaignsRouter.use(requireAuth);
fs.mkdirSync(config.uploadDir, { recursive: true });
const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, config.uploadDir),
    filename: (_req, file, cb) => {
        const safeExt = path.extname(file.originalname).toLowerCase();
        cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
});
const upload = multer({
    storage,
    limits: { fileSize: config.maxAttachmentSizeBytes },
});
const CampaignSchema = z.object({
    name: z.string().min(1).max(200),
    productName: z.string().max(160).optional().default(''),
    subject: z.string().min(1).max(300),
    body: z.string().min(1).max(15000),
    htmlBody: z.string().max(30000).optional(),
    replyTo: z.string().max(255).optional(),
    idempotencyKey: z.string().max(120).optional(),
    recipientIds: z.array(z.string()).default([]),
    manualRecipients: z.array(z.string().max(255)).optional().default([]),
    cc: z.array(z.string().max(255)).optional().default([]),
    bcc: z.array(z.string().max(255)).optional().default([]),
    deliveryMode: z.enum(['smtp', 'simulated_test']).default('smtp'),
    saveAsDraft: z.boolean().optional().default(false),
    confirmed: z.boolean().optional().default(false),
    attachments: z
        .array(z.object({
        id: z.string(),
        originalName: z.string().min(1).max(255),
        storedFilename: z.string().min(1).max(100),
        mimeType: z.string().min(1).max(100),
        sizeBytes: z.number().int().positive(),
    }))
        .optional()
        .default([]),
});
const recentCampaignIdempotency = new Map();
function sleep(ms) {
    if (ms <= 0)
        return Promise.resolve();
    return new Promise((resolve) => setTimeout(resolve, ms));
}
async function getDailySmtpSentCount(db, userId) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const row = await db.queryOne(`SELECT COUNT(*) as cnt
     FROM campaign_recipients cr
     INNER JOIN campaigns c ON c.id = cr.campaign_id
     WHERE c.user_id = $1 AND cr.status = 'SMTP Accepted' AND cr.updated_at >= $2`, [userId, since]);
    return Number(row?.cnt ?? 0);
}
function personalizeText(template, buyer, productName) {
    return template
        .replaceAll('{{contact_name}}', buyer.contact_name || 'Purchasing Team')
        .replaceAll('{{company_name}}', buyer.company_name || 'your team')
        .replaceAll('{{product_name}}', productName || buyer.product_relevance || 'our products')
        .replaceAll('{{country}}', buyer.country || 'your market');
}
campaignsRouter.post('/attachments', upload.single('file'), (req, res) => {
    const file = req.file;
    if (!file) {
        res.status(400).json({ error: 'No file uploaded' });
        return;
    }
    const check = validateAttachmentFile(file);
    if (!check.valid) {
        try {
            fs.unlinkSync(file.path);
        }
        catch {
            // ignore
        }
        res.status(400).json({ error: check.error });
        return;
    }
    const meta = {
        id: crypto.randomUUID(),
        originalName: file.originalname,
        storedFilename: file.filename,
        mimeType: file.mimetype,
        sizeBytes: file.size,
    };
    res.status(201).json({ attachment: meta });
});
campaignsRouter.get('/suppression/list', async (req, res) => {
    const db = getDb();
    const list = await db.query('SELECT * FROM suppression_list WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
    res.json({ suppressionList: list });
});
campaignsRouter.post('/suppression', async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const reason = String(req.body?.reason ?? 'Unsubscribed').trim();
    if (!email || validateEmailSyntax(email) === 'Invalid email') {
        res.status(400).json({ error: 'Valid email address is required' });
        return;
    }
    const db = getDb();
    const existing = await db.queryOne('SELECT id FROM suppression_list WHERE user_id = $1 AND normalized_email = $2', [req.user.id, email]);
    if (existing) {
        res.status(200).json({ id: existing.id, email, alreadyPresent: true });
        return;
    }
    const id = crypto.randomUUID();
    await db.execute('INSERT INTO suppression_list (id, user_id, normalized_email, reason, created_at) VALUES ($1, $2, $3, $4, $5)', [id, req.user.id, email, reason, new Date().toISOString()]);
    res.status(201).json({ id, email, reason });
});
campaignsRouter.delete('/suppression/:id', async (req, res) => {
    const db = getDb();
    await db.execute('DELETE FROM suppression_list WHERE id = $1 AND user_id = $2', [
        req.params.id,
        req.user.id,
    ]);
    res.json({ deleted: true });
});
campaignsRouter.get('/', async (req, res) => {
    const db = getDb();
    const campaigns = await db.query('SELECT * FROM campaigns WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id]);
    const formatted = campaigns.map((c) => ({
        ...c,
        attachments: typeof c.attachments === 'string' ? JSON.parse(c.attachments) : c.attachments,
    }));
    res.json({ campaigns: formatted });
});
campaignsRouter.get('/:id', async (req, res) => {
    const db = getDb();
    const campaign = await db.queryOne('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    if (!campaign) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
    }
    const recipients = await db.query('SELECT * FROM campaign_recipients WHERE campaign_id = $1 ORDER BY updated_at DESC', [req.params.id]);
    res.json({
        campaign: {
            ...campaign,
            attachments: typeof campaign.attachments === 'string'
                ? JSON.parse(campaign.attachments)
                : campaign.attachments,
        },
        recipients,
    });
});
campaignsRouter.post('/', async (req, res) => {
    const parsed = CampaignSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid campaign data' });
        return;
    }
    const d = parsed.data;
    // Validate every attachment strictly resolves inside uploadDir
    for (const att of d.attachments) {
        const safePath = resolveSafeAttachmentPath(att.storedFilename);
        if (!safePath || !fs.existsSync(safePath)) {
            res.status(400).json({
                error: `Invalid or missing attachment "${att.originalName}". Re-upload the file and try again.`,
            });
            return;
        }
    }
    const userId = req.user.id;
    const db = getDb();
    const now = new Date().toISOString();
    if (d.idempotencyKey && !d.saveAsDraft) {
        const cacheKey = `${userId}:${d.idempotencyKey}`;
        const existing = recentCampaignIdempotency.get(cacheKey);
        if (existing && existing.expiresAt > Date.now()) {
            const existingCampaign = await db.queryOne('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [
                existing.campaignId,
                userId,
            ]);
            if (existingCampaign) {
                const existingRecipients = await db.query('SELECT * FROM campaign_recipients WHERE campaign_id = $1', [existing.campaignId]);
                res.status(200).json({
                    campaign: existingCampaign,
                    recipients: existingRecipients,
                    deduplicated: true,
                });
                return;
            }
        }
    }
    const senderProfile = await db.queryOne('SELECT sender_name, sender_email, reply_to FROM sender_profiles WHERE user_id = $1', [userId]);
    const senderName = senderProfile?.sender_name || config.smtp.fromName || '';
    const senderEmail = senderProfile?.sender_email || config.smtp.fromEmail || config.smtp.user || '';
    const campaignId = crypto.randomUUID();
    const totalInputRecipients = d.recipientIds.length + d.manualRecipients.length;
    // Validate optional CC and BCC addresses
    const validCc = [];
    for (const rawCc of d.cc) {
        const norm = normalizeEmail(rawCc);
        if (!norm)
            continue;
        if (validateEmailSyntax(norm) === 'Invalid email' || !isValidPublicBusinessEmail(norm)) {
            res.status(400).json({ error: `Invalid CC email address: ${rawCc}` });
            return;
        }
        validCc.push(norm);
    }
    const validBcc = [];
    for (const rawBcc of d.bcc) {
        const norm = normalizeEmail(rawBcc);
        if (!norm)
            continue;
        if (validateEmailSyntax(norm) === 'Invalid email' || !isValidPublicBusinessEmail(norm)) {
            res.status(400).json({ error: `Invalid BCC email address: ${rawBcc}` });
            return;
        }
        validBcc.push(norm);
    }
    if (d.saveAsDraft) {
        await db.execute(`INSERT INTO campaigns (
        id, user_id, name, product_name, subject, body, sender_name, sender_email,
        delivery_mode, status, recipient_count, accepted_count, failed_count, invalid_count,
        attachments, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Draft',$10,0,0,0,$11,$12)`, [
            campaignId,
            userId,
            d.name.trim(),
            d.productName.trim(),
            d.subject,
            d.body,
            senderName,
            senderEmail,
            d.deliveryMode,
            totalInputRecipients,
            JSON.stringify(d.attachments),
            now,
        ]);
        const allBuyers = await db.query('SELECT * FROM buyers WHERE user_id = $1', [userId]);
        const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
        const buyerByEmail = new Map(allBuyers
            .filter((b) => Boolean(b.normalized_email))
            .map((b) => [b.normalized_email, b]));
        for (const bId of d.recipientIds) {
            const buyer = buyerMap.get(bId);
            if (!buyer)
                continue;
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7)`, [
                crypto.randomUUID(),
                campaignId,
                buyer.id,
                buyer.company_name,
                buyer.contact_name,
                buyer.email || '(missing)',
                now,
            ]);
        }
        for (const rawManual of d.manualRecipients) {
            const trimmed = rawManual.trim();
            if (!trimmed)
                continue;
            const norm = normalizeEmail(trimmed);
            const linked = buyerByEmail.get(norm);
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7)`, [
                crypto.randomUUID(),
                campaignId,
                linked?.id ?? null,
                linked?.company_name ?? (trimmed.split('@')[1] || 'Manual Recipient'),
                linked?.contact_name ?? '',
                trimmed,
                now,
            ]);
        }
        const saved = await db.queryOne('SELECT * FROM campaigns WHERE id = $1', [campaignId]);
        res.status(201).json({ campaign: saved, recipients: [] });
        return;
    }
    if (!d.confirmed) {
        res.status(400).json({
            error: 'Explicit user confirmation is required before dispatching emails.',
        });
        return;
    }
    if (d.deliveryMode === 'smtp' && !isSmtpConfigured()) {
        res.status(400).json({
            error: 'SMTP is not configured on the server. Configure SMTP_* environment variables or explicitly choose Simulated Test mode.',
        });
        return;
    }
    if (totalInputRecipients === 0) {
        res.status(400).json({ error: 'Select at least one buyer or enter at least one recipient email.' });
        return;
    }
    // Load selected buyers & suppression list
    const allBuyers = await db.query('SELECT * FROM buyers WHERE user_id = $1', [userId]);
    const buyerMap = new Map(allBuyers.map((b) => [b.id, b]));
    const buyerByEmail = new Map(allBuyers
        .filter((b) => Boolean(b.normalized_email))
        .map((b) => [b.normalized_email, b]));
    const suppressedRows = await db.query('SELECT normalized_email FROM suppression_list WHERE user_id = $1', [userId]);
    const suppressedSet = new Set(suppressedRows.map((s) => s.normalized_email));
    const targets = [];
    for (const bId of d.recipientIds) {
        const buyer = buyerMap.get(bId);
        if (!buyer)
            continue;
        targets.push({
            buyerId: buyer.id,
            buyerObj: buyer,
            companyName: buyer.company_name,
            contactName: buyer.contact_name,
            email: buyer.email,
        });
    }
    for (const rawManual of d.manualRecipients) {
        const trimmed = rawManual.trim();
        if (!trimmed)
            continue;
        const norm = normalizeEmail(trimmed);
        const linked = buyerByEmail.get(norm) ?? null;
        targets.push({
            buyerId: linked?.id ?? null,
            buyerObj: linked,
            companyName: linked?.company_name ?? (trimmed.split('@')[1] || 'Manual Recipient'),
            contactName: linked?.contact_name ?? '',
            email: trimmed,
        });
    }
    // Deduplicate recipients and validate before sending
    const seenEmails = new Set();
    const batchLimit = Math.max(1, config.smtp.maxBatchSize);
    const dailyLimit = Math.max(1, config.smtp.dailyLimit);
    const dailySentBefore = d.deliveryMode === 'smtp' ? await getDailySmtpSentCount(db, userId) : 0;
    let acceptedCount = 0;
    let failedCount = 0;
    let invalidCount = 0;
    await db.execute(`INSERT INTO campaigns (
      id, user_id, name, product_name, subject, body, sender_name, sender_email,
      delivery_mode, status, recipient_count, accepted_count, failed_count, invalid_count,
      attachments, created_at, sent_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0,0,0,$12,$13,$14)`, [
        campaignId,
        userId,
        d.name.trim(),
        d.productName.trim(),
        d.subject,
        d.body,
        senderName,
        senderEmail,
        d.deliveryMode,
        d.deliveryMode === 'simulated_test' ? 'Simulated Test' : 'Sending',
        targets.length,
        JSON.stringify(d.attachments),
        now,
        now,
    ]);
    const recipientResults = [];
    let dispatchedInBatch = 0;
    for (const target of targets) {
        const normEmail = normalizeEmail(target.email);
        const syntax = validateEmailSyntax(normEmail);
        const recId = crypto.randomUUID();
        const recNow = new Date().toISOString();
        if (syntax === 'Missing email' || syntax === 'Invalid email' || !isValidPublicBusinessEmail(normEmail)) {
            invalidCount += 1;
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, error_message, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'Invalid / Excluded',$7,$8)`, [
                recId,
                campaignId,
                target.buyerId,
                target.companyName,
                target.contactName,
                target.email || '(missing)',
                syntax === 'Missing email'
                    ? 'Missing email address'
                    : syntax === 'Invalid email'
                        ? 'Invalid email syntax'
                        : 'Placeholder or unverified test email address excluded',
                recNow,
            ]);
            recipientResults.push({
                id: recId,
                buyer_id: target.buyerId,
                company_name: target.companyName,
                email: target.email || '(missing)',
                status: 'Invalid / Excluded',
            });
            continue;
        }
        if (suppressedSet.has(normEmail)) {
            invalidCount += 1;
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, error_message, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'Suppressed','Recipient is on suppression/unsubscribe list',$7)`, [
                recId,
                campaignId,
                target.buyerId,
                target.companyName,
                target.contactName,
                target.email,
                recNow,
            ]);
            recipientResults.push({
                id: recId,
                buyer_id: target.buyerId,
                company_name: target.companyName,
                email: target.email,
                status: 'Suppressed',
            });
            continue;
        }
        if (seenEmails.has(normEmail)) {
            invalidCount += 1;
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, error_message, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'Invalid / Excluded','Duplicate recipient email in campaign',$7)`, [
                recId,
                campaignId,
                target.buyerId,
                target.companyName,
                target.contactName,
                target.email,
                recNow,
            ]);
            continue;
        }
        seenEmails.add(normEmail);
        if (d.deliveryMode === 'simulated_test') {
            acceptedCount += 1;
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, message_id, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'Simulated Test','sim-test-only',$7)`, [
                recId,
                campaignId,
                target.buyerId,
                target.companyName,
                target.contactName,
                target.email,
                recNow,
            ]);
            if (target.buyerId) {
                await db.execute("UPDATE buyers SET outreach_status = 'Simulated Test', updated_at = $1 WHERE id = $2", [recNow, target.buyerId]);
            }
            recipientResults.push({
                id: recId,
                buyer_id: target.buyerId,
                company_name: target.companyName,
                email: target.email,
                status: 'Simulated Test',
            });
            continue;
        }
        // Real SMTP individual dispatch with batch limit, daily limit & rate delay
        if (dispatchedInBatch >= batchLimit) {
            failedCount += 1;
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, error_message, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'Failed',$7,$8)`, [
                recId,
                campaignId,
                target.buyerId,
                target.companyName,
                target.contactName,
                target.email,
                `Exceeded max batch size of ${batchLimit} recipients`,
                recNow,
            ]);
            continue;
        }
        if (dailySentBefore + dispatchedInBatch >= dailyLimit) {
            failedCount += 1;
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, error_message, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'Failed',$7,$8)`, [
                recId,
                campaignId,
                target.buyerId,
                target.companyName,
                target.contactName,
                target.email,
                `Conservative daily SMTP sending limit (${dailyLimit}/24h) reached.`,
                recNow,
            ]);
            continue;
        }
        if (dispatchedInBatch > 0) {
            await sleep(config.smtp.rateDelayMs);
        }
        const templateBuyer = target.buyerObj ?? {
            company_name: target.companyName,
            contact_name: target.contactName,
            product_relevance: d.productName,
            country: '',
        };
        const personalizedSubject = personalizeText(d.subject, templateBuyer, d.productName);
        const personalizedBody = personalizeText(d.body, templateBuyer, d.productName);
        const personalizedHtml = d.htmlBody
            ? personalizeText(d.htmlBody, templateBuyer, d.productName)
            : undefined;
        const smtpRes = await sendEmailViaSmtp({
            to: target.email,
            cc: validCc,
            bcc: validBcc,
            subject: personalizedSubject,
            text: personalizedBody,
            html: personalizedHtml,
            fromName: senderName,
            fromEmail: senderEmail,
            replyTo: d.replyTo?.trim() || senderProfile?.reply_to,
            attachments: d.attachments,
        });
        dispatchedInBatch += 1;
        if (smtpRes.accepted) {
            acceptedCount += 1;
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, message_id, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'SMTP Accepted',$7,$8)`, [
                recId,
                campaignId,
                target.buyerId,
                target.companyName,
                target.contactName,
                target.email,
                smtpRes.messageId ?? '',
                recNow,
            ]);
            if (target.buyerId) {
                await db.execute("UPDATE buyers SET outreach_status = 'SMTP Accepted', updated_at = $1 WHERE id = $2", [recNow, target.buyerId]);
            }
            recipientResults.push({
                id: recId,
                buyer_id: target.buyerId,
                company_name: target.companyName,
                email: target.email,
                status: 'SMTP Accepted',
            });
        }
        else {
            failedCount += 1;
            await db.execute(`INSERT INTO campaign_recipients (id, campaign_id, buyer_id, company_name, contact_name, email, status, error_message, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'Failed',$7,$8)`, [
                recId,
                campaignId,
                target.buyerId,
                target.companyName,
                target.contactName,
                target.email,
                smtpRes.error ?? 'SMTP send failed',
                recNow,
            ]);
            if (target.buyerId) {
                await db.execute("UPDATE buyers SET outreach_status = 'Failed', updated_at = $1 WHERE id = $2", [recNow, target.buyerId]);
            }
            recipientResults.push({
                id: recId,
                buyer_id: target.buyerId,
                company_name: target.companyName,
                email: target.email,
                status: 'Failed',
                error_message: smtpRes.error,
            });
        }
    }
    const finalStatus = d.deliveryMode === 'simulated_test'
        ? 'Simulated Test'
        : acceptedCount === 0 && failedCount > 0
            ? 'Failed'
            : 'Completed';
    await db.execute(`UPDATE campaigns SET status = $1, accepted_count = $2, failed_count = $3, invalid_count = $4 WHERE id = $5`, [finalStatus, acceptedCount, failedCount, invalidCount, campaignId]);
    await db.execute(`INSERT INTO activity_logs (id, user_id, type, title, description, created_at)
     VALUES ($1, $2, 'outreach', $3, $4, $5)`, [
        crypto.randomUUID(),
        userId,
        d.deliveryMode === 'simulated_test'
            ? `Simulated Test Campaign: ${d.name}`
            : `SMTP Campaign Dispatched: ${d.name}`,
        `${acceptedCount} ${d.deliveryMode === 'simulated_test' ? 'simulated' : 'SMTP accepted'}, ${failedCount} failed, ${invalidCount} excluded/invalid.`,
        new Date().toISOString(),
    ]);
    if (d.idempotencyKey) {
        recentCampaignIdempotency.set(`${userId}:${d.idempotencyKey}`, {
            campaignId,
            expiresAt: Date.now() + 10 * 60 * 1000,
        });
    }
    const campaign = await db.queryOne('SELECT * FROM campaigns WHERE id = $1', [campaignId]);
    res.status(201).json({ campaign, recipients: recipientResults });
});
campaignsRouter.post('/:id/retry', async (req, res) => {
    const db = getDb();
    const campaign = await db.queryOne('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
    if (!campaign) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
    }
    if (!isSmtpConfigured()) {
        res.status(400).json({ error: 'SMTP is not configured on the server.' });
        return;
    }
    const failedRecipients = await db.query("SELECT * FROM campaign_recipients WHERE campaign_id = $1 AND status = 'Failed'", [req.params.id]);
    let retriedAccepted = 0;
    let retriedFailed = 0;
    const dailyLimit = Math.max(1, config.smtp.dailyLimit);
    const dailySentBefore = await getDailySmtpSentCount(db, req.user.id);
    const attachments = typeof campaign.attachments === 'string'
        ? JSON.parse(campaign.attachments)
        : campaign.attachments ?? [];
    for (const r of failedRecipients) {
        const now = new Date().toISOString();
        if (dailySentBefore + retriedAccepted >= dailyLimit) {
            retriedFailed += 1;
            await db.execute('UPDATE campaign_recipients SET error_message = $1, updated_at = $2 WHERE id = $3', [`Conservative daily SMTP sending limit (${dailyLimit}/24h) reached.`, now, r.id]);
            continue;
        }
        if (retriedAccepted + retriedFailed > 0) {
            await sleep(config.smtp.rateDelayMs);
        }
        const smtpRes = await sendEmailViaSmtp({
            to: r.email,
            subject: String(campaign.subject ?? ''),
            text: String(campaign.body ?? ''),
            fromName: String(campaign.sender_name ?? ''),
            fromEmail: String(campaign.sender_email ?? ''),
            attachments,
        });
        if (smtpRes.accepted) {
            retriedAccepted += 1;
            await db.execute("UPDATE campaign_recipients SET status = 'SMTP Accepted', message_id = $1, error_message = '', updated_at = $2 WHERE id = $3", [smtpRes.messageId ?? '', now, r.id]);
            if (r.buyer_id) {
                await db.execute("UPDATE buyers SET outreach_status = 'SMTP Accepted', updated_at = $1 WHERE id = $2", [now, r.buyer_id]);
            }
        }
        else {
            retriedFailed += 1;
            await db.execute('UPDATE campaign_recipients SET error_message = $1, updated_at = $2 WHERE id = $3', [smtpRes.error ?? 'Retry failed', now, r.id]);
        }
    }
    await db.execute(`UPDATE campaigns SET
      accepted_count = accepted_count + $1,
      failed_count = failed_count - $1
     WHERE id = $2`, [retriedAccepted, req.params.id]);
    res.json({ retriedAccepted, retriedFailed });
});
campaignsRouter.post('/generate-draft', async (req, res) => {
    const productName = String(req.body?.productName ?? '').trim();
    const draft = await generateOutreachDraftWithGemini({ productName });
    res.json(draft);
});
campaignsRouter.post('/:id/send', async (req, res) => {
    const db = getDb();
    const userId = req.user.id;
    const deliveryMode = req.body?.deliveryMode === 'simulated_test' ? 'simulated_test' : 'smtp';
    const confirmed = Boolean(req.body?.confirmed);
    if (!confirmed) {
        res.status(400).json({ error: 'Explicit confirmation is required to send a draft.' });
        return;
    }
    const campaign = await db.queryOne('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [req.params.id, userId]);
    if (!campaign) {
        res.status(404).json({ error: 'Campaign not found' });
        return;
    }
    if (campaign.status !== 'Draft') {
        res.status(400).json({ error: 'Only Draft campaigns can be dispatched from this endpoint.' });
        return;
    }
    if (deliveryMode === 'smtp' && !isSmtpConfigured()) {
        res.status(400).json({
            error: 'SMTP is not configured on the server. Use Simulated Test mode or configure SMTP_* variables.',
        });
        return;
    }
    const pendingRecipients = await db.query("SELECT id, buyer_id, company_name, contact_name, email FROM campaign_recipients WHERE campaign_id = $1 AND status = 'Pending'", [req.params.id]);
    if (pendingRecipients.length === 0) {
        res.status(400).json({ error: 'This draft has no recipients selected.' });
        return;
    }
    const attachments = typeof campaign.attachments === 'string'
        ? JSON.parse(campaign.attachments)
        : campaign.attachments ?? [];
    let acceptedCount = 0;
    let failedCount = 0;
    let invalidCount = 0;
    const now = new Date().toISOString();
    for (const r of pendingRecipients) {
        const normEmail = normalizeEmail(r.email === '(missing)' ? '' : r.email);
        const syntax = validateEmailSyntax(normEmail);
        if (syntax === 'Missing email' || syntax === 'Invalid email') {
            invalidCount += 1;
            await db.execute("UPDATE campaign_recipients SET status = 'Invalid / Excluded', error_message = $1, updated_at = $2 WHERE id = $3", [syntax === 'Missing email' ? 'Missing email address' : 'Invalid email syntax', now, r.id]);
            continue;
        }
        if (deliveryMode === 'simulated_test') {
            acceptedCount += 1;
            await db.execute("UPDATE campaign_recipients SET status = 'Simulated Test', message_id = 'sim-test-only', updated_at = $1 WHERE id = $2", [now, r.id]);
            continue;
        }
        const smtpRes = await sendEmailViaSmtp({
            to: normEmail,
            subject: String(campaign.subject ?? ''),
            text: String(campaign.body ?? ''),
            fromName: String(campaign.sender_name ?? ''),
            fromEmail: String(campaign.sender_email ?? ''),
            attachments,
        });
        if (smtpRes.accepted) {
            acceptedCount += 1;
            await db.execute("UPDATE campaign_recipients SET status = 'SMTP Accepted', message_id = $1, updated_at = $2 WHERE id = $3", [smtpRes.messageId ?? '', now, r.id]);
        }
        else {
            failedCount += 1;
            await db.execute("UPDATE campaign_recipients SET status = 'Failed', error_message = $1, updated_at = $2 WHERE id = $3", [smtpRes.error ?? 'SMTP send failed', now, r.id]);
        }
    }
    const finalStatus = deliveryMode === 'simulated_test'
        ? 'Simulated Test'
        : acceptedCount === 0 && failedCount > 0
            ? 'Failed'
            : 'Completed';
    await db.execute(`UPDATE campaigns SET delivery_mode = $1, status = $2, accepted_count = $3, failed_count = $4, invalid_count = $5, sent_at = $6 WHERE id = $7`, [deliveryMode, finalStatus, acceptedCount, failedCount, invalidCount, now, req.params.id]);
    const updated = await db.queryOne('SELECT * FROM campaigns WHERE id = $1', [req.params.id]);
    res.json({ campaign: updated });
});

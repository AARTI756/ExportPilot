import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { getDb } from '../db/index.js';
import { requireAuth, signAuthToken } from '../middleware/auth.js';

export const authRouter = Router();

const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  fullName: z.string().min(2).max(120),
  companyName: z.string().max(160).optional().default(''),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const SenderProfileSchema = z.object({
  senderName: z.string().min(1).max(120),
  senderEmail: z.string().email(),
  companyName: z.string().max(160).optional().default(''),
  replyTo: z.string().email().optional().or(z.literal('')),
  signature: z.string().max(1000).optional().default(''),
});

authRouter.post('/register', async (req, res) => {
  const parsed = RegisterSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' });
    return;
  }

  const db = getDb();
  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const existing = await db.queryOne<{ id: string }>(
    'SELECT id FROM users WHERE email = $1',
    [normalizedEmail]
  );

  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists' });
    return;
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = await bcrypt.hash(parsed.data.password, 10);

  await db.execute(
    `INSERT INTO users (id, email, password_hash, full_name, company_name, role, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'user', $6, $7)`,
    [
      id,
      normalizedEmail,
      passwordHash,
      parsed.data.fullName.trim(),
      parsed.data.companyName.trim(),
      now,
      now,
    ]
  );

  // Create empty configurable sender profile for this user (no fictional default!)
  await db.execute(
    `INSERT INTO sender_profiles (id, user_id, sender_name, sender_email, company_name, reply_to, signature, updated_at)
     VALUES ($1, $2, $3, $4, $5, '', '', $6)`,
    [
      crypto.randomUUID(),
      id,
      parsed.data.fullName.trim(),
      normalizedEmail,
      parsed.data.companyName.trim(),
      now,
    ]
  );

  const token = signAuthToken({
    id,
    email: normalizedEmail,
    fullName: parsed.data.fullName.trim(),
    role: 'user',
  });

  res.status(201).json({
    token,
    user: {
      id,
      email: normalizedEmail,
      fullName: parsed.data.fullName.trim(),
      companyName: parsed.data.companyName.trim(),
      role: 'user',
    },
  });
});

authRouter.post('/login', async (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required' });
    return;
  }

  const db = getDb();
  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const user = await db.queryOne<{
    id: string;
    email: string;
    password_hash: string;
    full_name: string;
    company_name: string;
    role: 'admin' | 'user';
  }>(
    'SELECT id, email, password_hash, full_name, company_name, role FROM users WHERE email = $1',
    [normalizedEmail]
  );

  if (!user) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const valid = await bcrypt.compare(parsed.data.password, user.password_hash);
  if (!valid) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const token = signAuthToken({
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    role: user.role,
  });

  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      companyName: user.company_name,
      role: user.role,
    },
  });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const db = getDb();
  const user = await db.queryOne<{
    id: string;
    email: string;
    full_name: string;
    company_name: string;
    role: string;
    created_at: string;
  }>(
    'SELECT id, email, full_name, company_name, role, created_at FROM users WHERE id = $1',
    [req.user!.id]
  );

  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }

  res.json({
    user: {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      companyName: user.company_name,
      role: user.role,
      createdAt: user.created_at,
    },
  });
});

authRouter.get('/sender-profile', requireAuth, async (req, res) => {
  const db = getDb();
  const profile = await db.queryOne<{
    sender_name: string;
    sender_email: string;
    company_name: string;
    reply_to: string;
    signature: string;
    updated_at: string;
  }>(
    'SELECT sender_name, sender_email, company_name, reply_to, signature, updated_at FROM sender_profiles WHERE user_id = $1',
    [req.user!.id]
  );

  res.json({
    profile: profile
      ? {
          senderName: profile.sender_name,
          senderEmail: profile.sender_email,
          companyName: profile.company_name,
          replyTo: profile.reply_to,
          signature: profile.signature,
          updatedAt: profile.updated_at,
        }
      : {
          senderName: '',
          senderEmail: '',
          companyName: '',
          replyTo: '',
          signature: '',
        },
  });
});

authRouter.put('/sender-profile', requireAuth, async (req, res) => {
  const parsed = SenderProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid sender profile' });
    return;
  }

  const db = getDb();
  const now = new Date().toISOString();
  const existing = await db.queryOne<{ id: string }>(
    'SELECT id FROM sender_profiles WHERE user_id = $1',
    [req.user!.id]
  );

  if (existing) {
    await db.execute(
      `UPDATE sender_profiles
       SET sender_name = $1, sender_email = $2, company_name = $3, reply_to = $4, signature = $5, updated_at = $6
       WHERE user_id = $7`,
      [
        parsed.data.senderName.trim(),
        parsed.data.senderEmail.trim().toLowerCase(),
        parsed.data.companyName.trim(),
        (parsed.data.replyTo ?? '').trim().toLowerCase(),
        parsed.data.signature ?? '',
        now,
        req.user!.id,
      ]
    );
  } else {
    await db.execute(
      `INSERT INTO sender_profiles (id, user_id, sender_name, sender_email, company_name, reply_to, signature, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        crypto.randomUUID(),
        req.user!.id,
        parsed.data.senderName.trim(),
        parsed.data.senderEmail.trim().toLowerCase(),
        parsed.data.companyName.trim(),
        (parsed.data.replyTo ?? '').trim().toLowerCase(),
        parsed.data.signature ?? '',
        now,
      ]
    );
  }

  res.json({
    profile: {
      senderName: parsed.data.senderName.trim(),
      senderEmail: parsed.data.senderEmail.trim().toLowerCase(),
      companyName: parsed.data.companyName.trim(),
      replyTo: (parsed.data.replyTo ?? '').trim().toLowerCase(),
      signature: parsed.data.signature ?? '',
      updatedAt: now,
    },
  });
});

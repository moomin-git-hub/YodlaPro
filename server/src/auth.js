import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { q } from './db.js';
import { deleteObject } from './storage.js';
import { rateLimit } from './util.js';

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 32) throw new Error('JWT_SECRET must be set (at least 32 random characters)');
const isEmail = (s) => typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim()) && s.length <= 254;
const strong = (p) => typeof p === 'string' && p.length >= 8 && p.length <= 200 && /[A-Za-z]/.test(p) && /\d/.test(p);
export const signToken = (u) => sign(u);
export const publicUser = (u) => pub(u);
const pub = (u) => ({ id: u.id, email: u.email, name: u.name, createdAt: new Date(u.created_at).getTime(), emailVerified: !!u.email_verified || !mailer });
const sign = (u) => jwt.sign({ sub: u.id }, SECRET, { expiresIn: '60d' });

const mailer = process.env.SMTP_HOST
  ? nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: Number(process.env.SMTP_PORT) === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } })
  : null;

export function requireAuth(req, res, next) {
  const h = req.headers.authorization ?? '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  try {
    req.userId = jwt.verify(token, SECRET).sub;
    next();
  } catch {
    res.status(401).json({ error: 'notSignedIn' });
  }
}

export const authRouter = Router();
const limiter = rateLimit({ windowMs: 15 * 60_000, max: 30 });

authRouter.post('/signup', limiter, async (req, res) => {
  const { email, password, name } = req.body ?? {};
  if (!isEmail(email)) return res.status(400).json({ error: 'invalidEmail' });
  if (!strong(password)) return res.status(400).json({ error: 'weakPassword' });
  if (typeof name !== 'string' || !name.trim() || name.length > 60) return res.status(400).json({ error: 'nameRequired' });
  const hash = await bcrypt.hash(password, 11);
  try {
    const { rows } = await q('insert into users (email, name, password_hash) values ($1,$2,$3) returning *', [email.trim().toLowerCase(), name.trim(), hash]);
    res.json({ token: sign(rows[0]), user: pub(rows[0]) });
    sendVerify(req, rows[0]).catch((e) => console.error('verify mail', e.message));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'emailTaken' });
    throw e;
  }
});

authRouter.post('/login', limiter, async (req, res) => {
  const { email, password } = req.body ?? {};
  if (!isEmail(email) || typeof password !== 'string') return res.status(400).json({ error: 'wrongCredentials' });
  const { rows } = await q('select * from users where email=$1', [email.trim().toLowerCase()]);
  const ok = rows[0] && (await bcrypt.compare(password, rows[0].password_hash));
  if (!ok) return res.status(401).json({ error: 'wrongCredentials' });
  res.json({ token: sign(rows[0]), user: pub(rows[0]) });
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const { rows } = await q('select * from users where id=$1', [req.userId]);
  if (!rows[0]) return res.status(401).json({ error: 'notSignedIn' });
  res.json({ user: pub(rows[0]) });
});

authRouter.patch('/me', requireAuth, async (req, res) => {
  const { name } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim() || name.length > 60) return res.status(400).json({ error: 'nameRequired' });
  const { rows } = await q('update users set name=$2 where id=$1 returning *', [req.userId, name.trim()]);
  res.json({ user: pub(rows[0]) });
});

authRouter.post('/password', requireAuth, limiter, async (req, res) => {
  const { oldPassword, newPassword } = req.body ?? {};
  if (!strong(newPassword)) return res.status(400).json({ error: 'weakPassword' });
  const { rows } = await q('select password_hash from users where id=$1', [req.userId]);
  if (!rows[0] || !(await bcrypt.compare(oldPassword ?? '', rows[0].password_hash))) return res.status(401).json({ error: 'wrongCredentials' });
  await q('update users set password_hash=$2 where id=$1', [req.userId, await bcrypt.hash(newPassword, 11)]);
  res.json({ ok: true });
});

/** Where the reset link points: APP_URL, or the request's own host. A foreign `redirect` is ignored (no phishing links). */
function resetBase(req, redirect) {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/[?#].*$/, '');
  const own = `${req.protocol}://${req.get('host')}/`;
  try {
    const u = new URL(String(redirect ?? ''));
    if (u.host === req.get('host') && /^https?:$/.test(u.protocol)) return `${u.origin}${u.pathname}`;
  } catch { /* not a URL */ }
  return own;
}

// ---- email verification (only when SMTP is configured; without it every account counts as verified) ----
async function sendVerify(req, u) {
  if (!mailer || u.email_verified) return;
  const token = jwt.sign({ sub: u.id, v: 'email', e: u.email }, SECRET, { expiresIn: '7d' });
  const base = process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
  await mailer.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER, to: u.email, subject: 'Yodla — confirm your email / emailingizni tasdiqlang',
    text: `Confirm your email for Yodla:\n${base}/api/auth/verify?t=${token}\n\nYodla uchun emailingizni tasdiqlang (havolani oching).`,
  });
}
/** Express guard: AI and sharing features need a confirmed email (stops throwaway accounts abusing them). */
export async function requireVerified(req, res, next) {
  if (!mailer) return next();
  const { rows: [u] } = await q('select email_verified from users where id=$1', [req.userId]);
  if (u?.email_verified) return next();
  res.status(403).json({ error: 'emailNotVerified' });
}
export const isVerified = async (userId) => { if (!mailer) return true; const { rows: [u] } = await q('select email_verified from users where id=$1', [userId]); return !!u?.email_verified; };
authRouter.post('/verify/resend', requireAuth, rateLimit({ windowMs: 60 * 60_000, max: 5 }), async (req, res) => {
  const { rows: [u] } = await q('select * from users where id=$1', [req.userId]);
  if (!u) return res.status(401).json({ error: 'notSignedIn' });
  await sendVerify(req, u).catch((e) => { console.error('verify mail', e.message); });
  res.json({ ok: true, emailEnabled: !!mailer });
});
authRouter.get('/verify', async (req, res) => {
  let ok = false;
  try {
    const p = jwt.verify(String(req.query.t ?? ''), SECRET);
    if (p.v === 'email') ok = (await q('update users set email_verified=true where id=$1 and email=$2', [p.sub, p.e])).rowCount > 0;
  } catch { /* bad / expired link */ }
  res.type('html').send(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Yodla</title><body style="font-family:system-ui;display:grid;place-items:center;min-height:90vh;text-align:center;background:#0f0e1a;color:#fff"><div><h1 style="color:#8b6cff">Yodla</h1><p style="font-size:18px">${ok ? '✓ Email confirmed — Email tasdiqlandi' : 'This link is invalid or expired — Havola eskirgan'}</p><p><a style="color:#8b6cff" href="/">Open Yodla</a></p></div>`);
});

authRouter.post('/forgot', limiter, async (req, res) => {
  const { email, redirect } = req.body ?? {};
  if (!isEmail(email)) return res.status(400).json({ error: 'invalidEmail' });
  // Always answer the same way so the endpoint can't be used to discover accounts.
  res.json({ ok: true, emailEnabled: !!mailer });
  // the answer is already sent: any error below must only be logged (never reach the Express error handler)
  try {
    const { rows } = await q('select id, email from users where email=$1', [email.trim().toLowerCase()]);
    if (!rows[0] || !mailer) return;
    const token = crypto.randomBytes(32).toString('base64url');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    await q("insert into password_resets (token_hash, user_id, expires_at) values ($1,$2, now() + interval '1 hour')", [hash, rows[0].id]);
    const link = `${resetBase(req, redirect)}?reset=${token}`;
    await mailer.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER, to: rows[0].email, subject: 'Yodla — reset your password',
      text: `Open this link within 1 hour to set a new password:\n${link}\n\nIf you didn't ask for this, ignore this email.`,
    });
  } catch (e) { console.error('forgot error', e.message); }
});

authRouter.post('/reset', limiter, async (req, res) => {
  const { token, newPassword } = req.body ?? {};
  if (!strong(newPassword)) return res.status(400).json({ error: 'weakPassword' });
  const hash = crypto.createHash('sha256').update(String(token ?? '')).digest('hex');
  const { rows } = await q('update password_resets set used=true where token_hash=$1 and not used and expires_at > now() returning user_id', [hash]);
  if (!rows[0]) return res.status(400).json({ error: 'wrongCode' });
  await q('update users set password_hash=$2 where id=$1', [rows[0].user_id, await bcrypt.hash(newPassword, 11)]);
  res.json({ ok: true });
});

authRouter.delete('/me', requireAuth, async (req, res) => {
  // the account's images/uploads live in object storage: remove them too (DB rows go with the cascade)
  const { rows: files } = await q('select key from files where user_id=$1', [req.userId]);
  await q('delete from users where id=$1', [req.userId]);
  Promise.allSettled(files.map((f) => deleteObject(f.key))).then((r) => { const bad = r.filter((x) => x.status === 'rejected').length; if (bad) console.error(`account delete: ${bad} objects left`); });
  res.json({ ok: true });
});

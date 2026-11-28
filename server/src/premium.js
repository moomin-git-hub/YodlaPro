// Yodla Premium: plan limits, usage counters and Google Play subscription verification.
import { Router } from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { q } from './db.js';
import { requireAuth } from './auth.js';
import { rateLimit, wrap } from './util.js';

const MB = 1024 * 1024;
export const LIMITS = {
  free: { aiPerDay: 10, storage: 100 * MB, connector: false, telegram: false, ads: true, reviewsPerDay: 50, newCardsPerDay: 20 },
  premium: { aiPerDay: 300, storage: 5 * 1024 * MB, connector: true, telegram: true, ads: false, reviewsPerDay: null, newCardsPerDay: null },
};
export const PRODUCT_ID = process.env.GOOGLE_PLAY_PRODUCT || 'yodla_premium';
const PACKAGE = process.env.GOOGLE_PLAY_PACKAGE || 'uz.yodla.app';
const API = process.env.GOOGLE_PLAY_API_BASE || 'https://androidpublisher.googleapis.com';
const TOKEN_URL = process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';
/** Accounts that are always Premium (the owner, testers): comma-separated emails. */
const COMP = new Set(String(process.env.PREMIUM_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));

/** The obfuscated account id the Android app passes to Play Billing (binds a purchase to one Yodla account). */
export const accountTag = (userId) => crypto.createHash('sha256').update(`yodla:${userId}`).digest('hex').slice(0, 64);
const today = () => new Date().toISOString().slice(0, 10);

export async function planOf(userId) {
  const { rows: [u] } = await q('select email, premium_until, premium_source from users where id=$1', [userId]);
  if (!u) return { premium: false, until: null, source: null };
  if (COMP.has(u.email)) return { premium: true, until: null, source: 'comp' };
  // until Google Play billing is set up nobody can buy Premium, so nobody is limited yet
  if (!billingConfigured()) return { premium: true, until: null, source: 'preview' };
  const until = u.premium_until ? new Date(u.premium_until) : null;
  return { premium: !!until && until > new Date(), until, source: u.premium_source };
}
export const isPremium = async (userId) => (await planOf(userId)).premium;

async function aiUsed(userId) {
  const { rows: [r] } = await q('select count from ai_usage where user_id=$1 and day=$2', [userId, today()]);
  return r?.count ?? 0;
}
export class LimitError extends Error {
  constructor(code, info) { super(code); this.code = code; this.info = info; this.status = 402; }
}
/** Counts one AI request; throws LimitError('aiLimit') when today's quota is used up. */
export async function useAi(userId, n = 1) {
  const { premium } = await planOf(userId);
  const limit = LIMITS[premium ? 'premium' : 'free'].aiPerDay;
  const { rows: [r] } = await q(`insert into ai_usage (user_id, day, count) values ($1,$2,$3)
    on conflict (user_id, day) do update set count = ai_usage.count + $3
    where ai_usage.count + $3 <= $4 returning count`, [userId, today(), n, limit]);
  if (!r) throw new LimitError('aiLimit', { limit, premium });
  return { used: r.count, limit };
}
export async function storageUsed(userId) {
  const { rows: [r] } = await q('select coalesce(sum(size),0)::bigint s from files where user_id=$1', [userId]);
  return Number(r.s);
}
/** Throws LimitError('storageLimit') when adding `bytes` would go over the plan's storage. */
export async function checkStorage(userId, bytes) {
  const { premium } = await planOf(userId);
  const limit = LIMITS[premium ? 'premium' : 'free'].storage;
  if ((await storageUsed(userId)) + bytes > limit) throw new LimitError('storageLimit', { limit, premium });
}
/** Express helper: answer a LimitError as 402 with a stable error code. */
export const limitResponse = (res, e) => res.status(402).json({ error: e.code, ...e.info });

/** Plan summary for the apps (GET /api/premium). */
export async function planInfo(userId) {
  const p = await planOf(userId);
  const L = LIMITS[p.premium ? 'premium' : 'free'];
  return {
    premium: p.premium, until: p.until ? p.until.getTime() : null, source: p.source,
    ai: { used: await aiUsed(userId), limit: L.aiPerDay },
    storage: { used: await storageUsed(userId), limit: L.storage },
    connector: L.connector, telegram: L.telegram, ads: L.ads, reviewsPerDay: L.reviewsPerDay, newCardsPerDay: L.newCardsPerDay,
    limits: LIMITS, productId: PRODUCT_ID, accountTag: accountTag(userId),
  };
}

// ---------------- Google Play Developer API ----------------
let cached = { token: '', exp: 0 };
function serviceAccount() {
  const raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT;
  if (!raw) return null;
  try { return JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')); } catch { return null; }
}
export const billingConfigured = () => !!serviceAccount();
async function accessToken() {
  if (cached.token && cached.exp > Date.now() + 60_000) return cached.token;
  const sa = serviceAccount();
  if (!sa) throw new Error('Google Play billing is not configured on the server');
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: TOKEN_URL, iat: now, exp: now + 3600 }, sa.private_key, { algorithm: 'RS256' });
  const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Google auth failed (${r.status})`);
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return cached.token;
}
async function play(path, method = 'GET', body) {
  const r = await fetch(`${API}/androidpublisher/v3/applications/${PACKAGE}${path}`, {
    method, headers: { authorization: `Bearer ${await accessToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error?.message || `Google Play API ${r.status}`); e.status = r.status; throw e; }
  return j;
}
const ACTIVE = new Set(['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED']);

/**
 * Checks a purchase token with Google, stores it and updates the user's Premium end date.
 * `userId` is null for server notifications (the owner is then taken from the stored token).
 */
export async function verifyPurchase(userId, purchaseToken, productId = PRODUCT_ID) {
  const sub = await play(`/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`);
  const item = (sub.lineItems ?? []).find((l) => l.productId === productId) ?? sub.lineItems?.[0];
  if (!item) throw Object.assign(new Error('Unknown subscription'), { status: 400 });
  const tag = sub.externalAccountIdentifiers?.obfuscatedExternalAccountId;
  const { rows: [known] } = await q('select user_id from subscriptions where purchase_token=$1', [purchaseToken]);
  let owner = known?.user_id ?? null;
  if (userId) {
    if (tag && tag !== accountTag(userId)) throw Object.assign(new Error('This purchase belongs to another Yodla account'), { status: 409 });
    if (owner && owner !== userId && !tag) throw Object.assign(new Error('This purchase belongs to another Yodla account'), { status: 409 });
    owner = userId;
  }
  if (!owner && sub.linkedPurchaseToken) {
    const { rows: [l] } = await q('select user_id from subscriptions where purchase_token=$1', [sub.linkedPurchaseToken]);
    owner = l?.user_id ?? null;
  }
  if (!owner) return { premium: false, state: sub.subscriptionState, unknownOwner: true };
  const expiry = item.expiryTime ? new Date(item.expiryTime) : null;
  const active = ACTIVE.has(sub.subscriptionState) && !!expiry && expiry > new Date();
  await q(`insert into subscriptions (purchase_token, user_id, product_id, base_plan, state, expiry, updated_at)
    values ($1,$2,$3,$4,$5,$6,now())
    on conflict (purchase_token) do update set user_id=$2, product_id=$3, base_plan=$4, state=$5, expiry=$6, updated_at=now()`,
  [purchaseToken, owner, item.productId ?? productId, item.offerDetails?.basePlanId ?? '', sub.subscriptionState ?? '', expiry]);
  // Premium lasts until the latest expiry of the user's active subscriptions
  const { rows: [best] } = await q(`select max(expiry) e from subscriptions where user_id=$1 and state = any($2)`, [owner, [...ACTIVE]]);
  await q(`update users set premium_until=$2, premium_source='google_play' where id=$1 and (premium_source is null or premium_source='google_play' or premium_until is null or premium_until < $2)`, [owner, best?.e ?? null]);
  if (active && sub.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING') {
    await play(`/purchases/subscriptions/${encodeURIComponent(item.productId ?? productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`, 'POST', {}).catch(() => {});
  }
  return { premium: active, state: sub.subscriptionState, until: expiry?.getTime() ?? null };
}

export const premiumRouter = Router();
premiumRouter.get('/', requireAuth, wrap(async (req, res) => res.json(await planInfo(req.userId))));
premiumRouter.post('/google', requireAuth, rateLimit({ windowMs: 60_000, max: 20 }), wrap(async (req, res) => {
  const { purchaseToken, productId } = req.body ?? {};
  if (typeof purchaseToken !== 'string' || purchaseToken.length < 10 || purchaseToken.length > 4000) return res.status(400).json({ error: 'purchaseToken required' });
  if (!billingConfigured()) return res.status(503).json({ error: 'billingNotConfigured' });
  try {
    const r = await verifyPurchase(req.userId, purchaseToken, typeof productId === 'string' ? productId : PRODUCT_ID);
    res.json({ ...r, plan: await planInfo(req.userId) });
  } catch (e) {
    res.status(e.status && e.status < 500 ? e.status : 502).json({ error: e.message });
  }
}));
// Google Play Real-time developer notifications (Pub/Sub push subscription → https://…/api/premium/google/rtdn?secret=…)
premiumRouter.post('/google/rtdn', wrap(async (req, res) => {
  const secret = process.env.BILLING_RTDN_SECRET;
  if (!secret || req.query.secret !== secret) return res.status(401).end();
  let msg = {};
  try { msg = JSON.parse(Buffer.from(req.body?.message?.data ?? '', 'base64').toString('utf8')); } catch { /* ignore */ }
  const n = msg.subscriptionNotification;
  if (n?.purchaseToken && billingConfigured()) await verifyPurchase(null, n.purchaseToken, n.subscriptionId).catch((e) => console.error('rtdn', e.message));
  res.status(204).end(); // always ack so Pub/Sub does not retry forever
}));

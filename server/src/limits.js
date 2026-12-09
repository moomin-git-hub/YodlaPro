// Fair-use limits that protect the server's paid resources (AI calls, image storage).
// Every Yodla feature is free; these only stop abuse (scripts, runaway imports).
import { Router } from 'express';
import { q } from './db.js';
import { requireAuth } from './auth.js';
import { wrap } from './util.js';

const MB = 1024 * 1024;
export const LIMITS = {
  /** AI "units" a day; a request costs more units when it sends a lot of text (see aiCost) */
  aiPerDay: Number(process.env.AI_DAILY_LIMIT || 150),
  storage: Number(process.env.STORAGE_LIMIT_MB || 2048) * MB,
};
const today = () => new Date().toISOString().slice(0, 10);

/** Cost of one AI request: 1 unit per started 6 000 characters of input (a big PDF is not "one request"). */
export const aiCost = (chars = 0) => 1 + Math.floor(Math.max(0, chars - 1) / 6000);

export class LimitError extends Error {
  constructor(code, info) { super(code); this.code = code; this.info = info; this.status = 429; }
}
/** Counts AI usage; throws LimitError('aiLimit') when today's fair-use quota is used up. */
export async function useAi(userId, units = 1) {
  const limit = LIMITS.aiPerDay;
  const { rows: [r] } = await q(`insert into ai_usage (user_id, day, count) values ($1,$2,$3)
    on conflict (user_id, day) do update set count = ai_usage.count + $3
    where ai_usage.count + $3 <= $4 returning count`, [userId, today(), units, limit]);
  if (!r) throw new LimitError('aiLimit', { limit });
  return { used: r.count, limit };
}
export async function storageUsed(userId) {
  const { rows: [r] } = await q('select coalesce(sum(size),0)::bigint s from files where user_id=$1', [userId]);
  return Number(r.s);
}
export async function checkStorage(userId, bytes) {
  if ((await storageUsed(userId)) + bytes > LIMITS.storage) throw new LimitError('storageLimit', { limit: LIMITS.storage });
}
export const limitResponse = (res, e) => res.status(429).json({ error: e.code, ...e.info });

export const usageRouter = Router();
usageRouter.get('/', requireAuth, wrap(async (req, res) => {
  const { rows: [a] } = await q('select count from ai_usage where user_id=$1 and day=$2', [req.userId, today()]);
  res.json({ ai: { used: a?.count ?? 0, limit: LIMITS.aiPerDay }, storage: { used: await storageUsed(req.userId), limit: LIMITS.storage } });
}));

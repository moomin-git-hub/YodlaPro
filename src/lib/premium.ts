import { useEffect, useState } from 'react';
import { api, cloudEnabled, getToken } from './api';

export type Plan = {
  premium: boolean; until: number | null; source: string | null;
  ai: { used: number; limit: number }; storage: { used: number; limit: number }; connector: boolean;
};
export const PLAY_URL = 'https://play.google.com/store/apps/details?id=uz.yodla.app';
let cache: Plan | null = null;
const subs = new Set<(p: Plan | null) => void>();
export async function loadPlan(): Promise<Plan | null> {
  if (!cloudEnabled || !getToken()) return null;
  try { cache = await api<Plan>('/premium'); } catch { /* offline: keep the last one */ }
  subs.forEach((f) => f(cache));
  return cache;
}
/** The user's plan from the server (null in local mode / signed out). */
export function usePlan() {
  const [p, setP] = useState<Plan | null>(cache);
  useEffect(() => { subs.add(setP); if (!cache) loadPlan(); return () => { subs.delete(setP); }; }, []);
  return p;
}
export const fmtBytes = (b: number) => (b >= 1024 ** 3 ? `${Math.round(b / 1024 ** 3)} GB` : `${Math.round(b / 1024 ** 2)} MB`);

// ---------- free plan limits (counted on this device from today's data) ----------
import { getData } from './store';
import { startOfDay } from './srs';
export const FREE = { reviewsPerDay: 50, newCardsPerDay: 20 };
/** Free plan = signed-in cloud user whose plan says not Premium (local mode has no limits). */
export const isFree = () => !!cache && !cache.premium;
export function reviewsLeft() {
  if (!isFree()) return Infinity;
  const s = startOfDay(Date.now());
  return Math.max(0, FREE.reviewsPerDay - getData().reviews.filter((r) => r.ts >= s).length);
}
export function createLeft() {
  if (!isFree()) return Infinity;
  const s = startOfDay(Date.now());
  return Math.max(0, FREE.newCardsPerDay - new Set(getData().cards.filter((c) => c.createdAt >= s && c.cardType !== 'reverse').map((c) => c.noteId || c.id)).size);
}
type Ask = 'reviews' | 'create' | null;
const askSubs = new Set<(a: Ask) => void>();
/** Opens the "free limit reached" dialog (rendered by <LimitHost />). */
export const askPremium = (a: Ask) => askSubs.forEach((f) => f(a));
export function useLimitAsk() {
  const [a, setA] = useState<Ask>(null);
  useEffect(() => { askSubs.add(setA); return () => { askSubs.delete(setA); }; }, []);
  return [a, () => setA(null)] as const;
}

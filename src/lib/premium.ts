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

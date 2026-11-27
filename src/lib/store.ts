import { useSyncExternalStore } from 'react';
import type { Card, Deck, Folder, ReviewLog, Settings, StudySession, UserData, DraftCard, Rating } from './types';
import { kvGet, kvSet, uid, ls } from './util';
import { api, cloudEnabled, ApiError } from './api';
import type { AuthUser } from './auth';
import { cleanRich, clozeIndices } from './rich';
import { newCardDefaults, schedule, PRESETS, DEFAULT_CONFIG, type Algorithm, type SrsConfig } from './srs';

export const defaultSettings = (): Settings => ({
  dailyGoal: 20, newPerDay: 20, reminderEnabled: false, reminderTime: '20:00',
  lang: ls.get('yodla:lang', detectLang()), theme: ls.get('yodla:theme', 'system'),
  shuffle: false, tts: true, onboarded: false, updatedAt: 0,
});
function detectLang(): Settings['lang'] {
  const n = (navigator.language || 'en').slice(0, 2);
  return n === 'ru' ? 'ru' : n === 'uz' ? 'uz' : 'en';
}
const empty = (): UserData => ({ decks: [], cards: [], reviews: [], sessions: [], folders: [], savedPublic: [], settings: defaultSettings() });

let state: UserData = empty();
let user: AuthUser | null = null;
let ready = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => subs.delete(f); };

export const useData = () => useSyncExternalStore(subscribe, () => state);
export const getData = () => state;
export const isReady = () => ready;

// ---------- persistence ----------
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function persist() {
  if (!user) return;
  clearTimeout(saveTimer);
  const k = 'data:' + user.id, snap = state;
  saveTimer = setTimeout(() => kvSet(k, snap), 250);
}
window.addEventListener('pagehide', () => { if (user) kvSet('data:' + user.id, state); });

function set(next: Partial<UserData>, ops: Op[] = []) {
  state = { ...state, ...next };
  persist();
  emit();
  if (ops.length) enqueue(ops);
}

// ---------- cloud sync (offline queue) ----------
type Table = 'decks' | 'flashcards' | 'review_logs' | 'study_sessions' | 'folders' | 'user_settings' | 'saved_public_decks';
type Op = { t: 'up' | 'del'; table: Table; row?: Record<string, unknown>; id?: string };
let queue: Op[] = [];
export const syncState = { pending: 0, syncing: false, error: '' as string, lastSync: 0 };

const TIME = new Set(['due', 'lastReview', 'createdAt', 'updatedAt', 'ts', 'startedAt', 'endedAt']);
const snake = (s: string) => s.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase());
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
function toRow(o: object) {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) r[snake(k)] = TIME.has(k) && typeof v === 'number' ? new Date(v).toISOString() : v;
  if (user) r.user_id = user.id;
  return r;
}
function fromRow<T>(r: Record<string, unknown>): T {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) {
    if (k === 'user_id') continue;
    const ck = camel(k);
    o[ck] = TIME.has(ck) && typeof v === 'string' ? Date.parse(v) : v;
  }
  return o as T;
}

/** Bumped on every local change; a download that started before a change must not overwrite it. */
let localEdits = 0;
function enqueue(ops: Op[]) {
  if (user?.mode !== 'cloud') return;
  localEdits++;
  queue.push(...ops);
  kvSet('queue:' + user.id, queue);
  syncState.pending = queue.length;
  scheduleFlush();
}
let flushTimer: ReturnType<typeof setTimeout> | undefined;
const scheduleFlush = () => { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 800); };

/** Upload any inline (offline-created) images to object storage before syncing their rows. */
async function uploadInlineImages(ops: Op[]) {
  for (const op of ops) {
    const img = op.row?.image;
    if (op.t !== 'up' || typeof img !== 'string' || !img.startsWith('data:')) continue;
    let url: string;
    try {
      const blob = await (await fetch(img)).blob();
      url = (await api<{ url: string }>('/images', { raw: blob })).url;
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) throw e; // offline: retry later
      continue; // storage unavailable / rejected: keep the inline image so sync is never blocked
    }
    op.row!.image = url;
    const id = op.row!.id as string;
    if (op.table === 'flashcards') state = { ...state, cards: state.cards.map((c) => (c.id === id && c.image === img ? { ...c, image: url } : c)) };
    if (op.table === 'decks') state = { ...state, decks: state.decks.map((d) => (d.id === id && d.image === img ? { ...d, image: url } : d)) };
  }
}

export async function flush() {
  if (!cloudEnabled || user?.mode !== 'cloud' || syncState.syncing || !queue.length || !navigator.onLine) return;
  syncState.syncing = true; emit();
  try {
    while (queue.length) {
      const batch = queue.slice(0, 400);
      await uploadInlineImages(batch);
      await api('/sync', { body: { ops: batch } });
      queue.splice(0, batch.length);
      kvSet('queue:' + user.id, queue);
    }
    persist();
    syncState.error = ''; syncState.lastSync = Date.now();
  } catch (e) {
    syncState.error = (e as Error).message === 'offline' ? '' : (e as Error).message;
    setTimeout(scheduleFlush, 15_000);
  } finally {
    syncState.syncing = false; syncState.pending = queue.length; emit();
  }
}
window.addEventListener('online', () => scheduleFlush());
// Coming back to the tab (e.g. after studying on the phone): fetch what other devices changed.
let lastPull = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !user || user.mode !== 'cloud' || !navigator.onLine || Date.now() - lastPull < 30_000) return;
  lastPull = Date.now();
  syncNow().catch(() => {});
});

async function pullCloud() {
  if (!cloudEnabled || !user) return;
  type R = Record<string, unknown>[];
  const edits0 = localEdits;
  const r = await api<{ decks: R; flashcards: R; review_logs: R; study_sessions: R; folders: R; user_settings: R; saved_public_decks: R }>('/sync');
  // a change was made while downloading (even if already uploaded meanwhile): this snapshot is older than the
  // local state, so keep local and let the next sync bring the rest
  if (queue.length || localEdits !== edits0) return;
  const { decks, flashcards: cards, review_logs: reviews, study_sessions: sessions, folders, user_settings: settings, saved_public_decks: saved } = r;
  const s = settings[0] as { data?: Settings } | undefined;
  set({
    decks: decks.map((r) => fromRow<Deck>(r)),
    cards: cards.map((r) => fromRow<Card>(r)),
    reviews: reviews.map((r) => fromRow<ReviewLog>(r)),
    sessions: sessions.map((r) => fromRow<StudySession>(r)),
    folders: folders.map((r) => fromRow<Folder>(r)),
    savedPublic: saved.map((r) => String(r.public_deck_id)),
    settings: s?.data && s.data.updatedAt >= state.settings.updatedAt ? { ...defaultSettings(), ...s.data } : state.settings,
  });
  syncState.lastSync = Date.now();
}

export async function loadUser(u: AuthUser | null) {
  user = u; ready = false;
  if (!u) { state = empty(); ready = true; emit(); return; }
  const saved = await kvGet<UserData>('data:' + u.id);
  state = saved ? { ...empty(), ...saved, settings: { ...defaultSettings(), ...saved.settings } } : empty();
  queue = (await kvGet<Op[]>('queue:' + u.id)) ?? [];
  syncState.pending = queue.length;
  ready = true; emit();
  if (u.mode === 'cloud' && navigator.onLine) {
    try { await flush(); if (!queue.length) await pullCloud(); } catch (e) { syncState.error = (e as Error).message; emit(); }
  }
}
export async function syncNow() { await flush(); if (!queue.length) await pullCloud().catch((e) => { syncState.error = e.message; }); emit(); }

// ---------- actions ----------
const now = () => Date.now();

export function saveDeck(d: Partial<Deck> & { title: string }): Deck {
  const existing = d.id ? state.decks.find((x) => x.id === d.id) : undefined;
  const deck: Deck = { description: '', category: 'general', folderId: null, parentId: null, algorithm: state.settings.defaultAlgorithm ?? 'fsrs', preset: state.settings.defaultPreset ?? 'standard', cover: '📘', color: 'violet', image: '', sourcePublicId: null, createdAt: now(), ...existing, ...d, id: d.id ?? uid(), updatedAt: now() } as Deck;
  set({ decks: existing ? state.decks.map((x) => (x.id === deck.id ? deck : x)) : [deck, ...state.decks] }, [{ t: 'up', table: 'decks', row: toRow(deck) }]);
  return deck;
}

/** All subdeck ids below a deck (any depth). */
export function descendants(id: string, decks = state.decks): string[] {
  const out: string[] = [];
  const walk = (p: string) => decks.forEach((d) => { if (d.parentId === p && !out.includes(d.id) && d.id !== id) { out.push(d.id); walk(d.id); } });
  walk(id);
  return out;
}
/** Deck + all its subdecks. */
export const deckTree = (id: string, decks = state.decks) => [id, ...descendants(id, decks)];

/** Deletes the deck, all its subdecks and their cards (cards cascade in the DB). */
export function deleteDeck(id: string) {
  const ids = new Set(deckTree(id));
  const n = state.cards.filter((c) => ids.has(c.deckId)).length;
  set(
    { decks: state.decks.filter((d) => !ids.has(d.id)), cards: state.cards.filter((c) => !ids.has(c.deckId)) },
    [...ids].reverse().map((x) => ({ t: 'del' as const, table: 'decks' as const, id: x })),
  );
  return n;
}

export function addCards(deckId: string, drafts: (DraftCard & { image?: string })[]): Card[] {
  const t = now();
  const cards: Card[] = [];
  drafts.forEach((d, i) => {
    const front = cleanRich(d.front), back = cleanRich(d.back ?? '');
    const base = { deckId, front, back, example: (d.example ?? '').trim(), explanation: (d.explanation ?? '').trim(), image: d.image ?? '', difficult: false, bookmarked: false };
    const cz = clozeIndices(front);
    if (cz.length) {
      // a {{c1::…}} note becomes one card per cloze number (same as Android)
      const noteId = uid();
      cz.forEach((n, k) => cards.push({ ...base, ...newCardDefaults(), id: uid(), noteId, cardType: 'cloze', extra: JSON.stringify({ c: n }), due: t + i, createdAt: t + i + k / 100, updatedAt: t }));
    } else {
      const id = uid();
      cards.push({ ...base, ...newCardDefaults(), id, noteId: id, cardType: 'basic', due: t + i, createdAt: t + i, updatedAt: t });
    }
  });
  set({ cards: [...state.cards, ...cards] }, cards.map((c) => ({ t: 'up', table: 'flashcards', row: toRow(c) })));
  return cards;
}

export function updateCard(id: string, patch: Partial<Card>) {
  let updated: Card | undefined;
  const cards = state.cards.map((c) => (c.id === id ? (updated = { ...c, ...patch, updatedAt: now() }) : c));
  if (updated) set({ cards }, [{ t: 'up', table: 'flashcards', row: toRow(updated) }]);
}

export function deleteCards(ids: string[]) {
  const s = new Set(ids);
  set({ cards: state.cards.filter((c) => !s.has(c.id)) }, ids.map((id) => ({ t: 'del', table: 'flashcards', id })));
}

export function moveCards(ids: string[], deckId: string) {
  const s = new Set(ids), ops: Op[] = [];
  const cards = state.cards.map((c) => { if (!s.has(c.id)) return c; const n = { ...c, deckId, updatedAt: now() }; ops.push({ t: 'up', table: 'flashcards', row: toRow(n) }); return n; });
  set({ cards }, ops);
}

export function resetProgress(ids: string[]) {
  const s = new Set(ids), ops: Op[] = [];
  const cards = state.cards.map((c) => { if (!s.has(c.id)) return c; const n = { ...c, ...newCardDefaults(), updatedAt: now() }; ops.push({ t: 'up', table: 'flashcards', row: toRow(n) }); return n; });
  set({ cards }, ops);
}

export const algoFor = (deck?: Deck): Algorithm => deck?.algorithm ?? 'fsrs';
export function presetFor(deck?: Deck): SrsConfig {
  const id = deck?.preset ?? state.settings.defaultPreset ?? 'standard';
  const base = id === 'custom' ? { ...DEFAULT_CONFIG, ...(state.settings.customPreset ?? {}) } : PRESETS[id as keyof typeof PRESETS] ?? DEFAULT_CONFIG;
  return { ...base, newPerDay: state.settings.newPerDay }; // one global, user-adjustable "new words per day"
}

/** All cards of the same note (forward card + its reverse sibling, cloze siblings…). */
export const noteOf = (c: Card) => state.cards.filter((x) => (x.noteId ?? x.id) === (c.noteId ?? c.id));
export const hasReverse = (c: Card) => noteOf(c).some((x) => x.cardType === 'reverse');

/** Saves a basic note's content to all its cards and adds/removes the reverse sibling. */
export function saveBasicNote(card: Card, patch: Partial<Card>, reversed: boolean) {
  const t = now(), noteId = card.noteId ?? card.id;
  const sib = noteOf(card);
  const ops: Op[] = [];
  if (patch.front !== undefined) patch = { ...patch, front: cleanRich(patch.front) };
  if (patch.back !== undefined) patch = { ...patch, back: cleanRich(patch.back) };
  const content = { front: patch.front, back: patch.back, example: patch.example, explanation: patch.explanation, image: patch.image, deckId: patch.deckId } as Partial<Card>;
  Object.keys(content).forEach((k) => content[k as keyof Card] === undefined && delete content[k as keyof Card]);
  const flags = { difficult: patch.difficult, bookmarked: patch.bookmarked, frozen: patch.frozen } as Partial<Card>;
  Object.keys(flags).forEach((k) => flags[k as keyof Card] === undefined && delete flags[k as keyof Card]);

  if (card.cardType === 'cloze') {
    // one card per {{cN::…}}: keep progress of numbers that stay, add new numbers, drop removed ones
    const front = content.front ?? card.front;
    const keep: Card[] = clozeIndices(front).map((n, k) => {
      const ex = sib.find((x) => x.cardType === 'cloze' && clozeNo(x) === n);
      return { ...(ex ?? { ...card, ...newCardDefaults(), id: uid(), createdAt: t + k / 100 }), ...content, ...flags, noteId, cardType: 'cloze', extra: JSON.stringify({ c: n }), updatedAt: t };
    });
    const keepIds = new Set(keep.map((k) => k.id)), sibIds = new Set(sib.map((x) => x.id));
    sib.filter((x) => !keepIds.has(x.id)).forEach((x) => ops.push({ t: 'del', table: 'flashcards', id: x.id }));
    keep.forEach((k) => ops.push({ t: 'up', table: 'flashcards', row: toRow(k) }));
    set({ cards: [...state.cards.filter((c) => !sibIds.has(c.id)), ...keep] }, ops);
    return;
  }

  let cards = state.cards.map((c) => {
    if (!sib.includes(c)) return c;
    const n: Card = { ...c, ...content, ...flags, ...(c.id === card.id ? patch : {}), noteId, updatedAt: t };
    ops.push({ t: 'up', table: 'flashcards', row: toRow(n) });
    return n;
  });
  if (card.cardType !== 'occlusion') {
    const rev = sib.find((x) => x.cardType === 'reverse');
    if (reversed && !rev) {
      const base = cards.find((c) => c.id === card.id)!;
      const n: Card = { ...base, ...newCardDefaults(), id: uid(), noteId, cardType: 'reverse', difficult: false, bookmarked: false, frozen: false, createdAt: t + 1, updatedAt: t };
      cards = [...cards, n]; ops.push({ t: 'up', table: 'flashcards', row: toRow(n) });
    } else if (!reversed && rev) {
      cards = cards.filter((c) => c.id !== rev.id); ops.push({ t: 'del', table: 'flashcards', id: rev.id });
    }
  }
  set({ cards }, ops);
}

export type OccMask = { id: string; x: number; y: number; w: number; h: number };
export type OccData = { masks: OccMask[]; mode: 'all' | 'one' };
export const occOf = (c: Card): { masks: OccMask[]; t?: string; mode?: string } => { try { return JSON.parse(c.extra || '{}'); } catch { return { masks: [] }; } };

/** Image-occlusion note: one card per mask (same data shape as Android: extra = {masks, mode, t}). */
export function addOcclusion(deckId: string, d: { front?: string; back?: string; example?: string; explanation?: string; image: string }, occ: OccData): Card[] {
  const t = now(), noteId = uid();
  const cards: Card[] = occ.masks.map((m, i) => ({
    ...newCardDefaults(), id: uid(), noteId, deckId, front: cleanRich(d.front ?? ''), back: cleanRich(d.back ?? ''), example: (d.example ?? '').trim(), explanation: (d.explanation ?? '').trim(),
    image: d.image, difficult: false, bookmarked: false, cardType: 'occlusion', extra: JSON.stringify({ masks: occ.masks, mode: occ.mode, t: m.id }), due: t + i, createdAt: t + i, updatedAt: t,
  }));
  set({ cards: [...state.cards, ...cards] }, cards.map((c) => ({ t: 'up', table: 'flashcards', row: toRow(c) })));
  return cards;
}

/** Saves an edited occlusion note: masks that stay keep their progress, new masks add cards, removed masks delete theirs. */
export function saveOcclusionNote(card: Card, patch: Partial<Card>, occ: OccData) {
  const t = now(), noteId = card.noteId ?? card.id, sib = noteOf(card);
  const content: Partial<Card> = { front: cleanRich(patch.front ?? card.front), back: cleanRich(patch.back ?? card.back), example: patch.example ?? card.example, explanation: patch.explanation ?? card.explanation, image: patch.image ?? card.image, deckId: patch.deckId ?? card.deckId, difficult: patch.difficult ?? card.difficult, bookmarked: patch.bookmarked ?? card.bookmarked };
  const keep: Card[] = occ.masks.map((m, k) => {
    const ex = sib.find((x) => x.cardType === 'occlusion' && occOf(x).t === m.id);
    return { ...(ex ?? { ...card, ...newCardDefaults(), id: uid(), createdAt: t + k }), ...content, noteId, cardType: 'occlusion', extra: JSON.stringify({ masks: occ.masks, mode: occ.mode, t: m.id }), updatedAt: t } as Card;
  });
  const keepIds = new Set(keep.map((k) => k.id)), sibIds = new Set(sib.map((x) => x.id)), ops: Op[] = [];
  sib.filter((x) => !keepIds.has(x.id)).forEach((x) => ops.push({ t: 'del', table: 'flashcards', id: x.id }));
  keep.forEach((k) => ops.push({ t: 'up', table: 'flashcards', row: toRow(k) }));
  set({ cards: [...state.cards.filter((c) => !sibIds.has(c.id)), ...keep] }, ops);
}

/** A list row per note: the reverse card is stacked under its forward card (flagged with `rev`) instead of listed separately. */
export type NoteRow = { card: Card; rev?: Card };
export function noteRows(cards: Card[], match: (c: Card) => boolean = () => true): NoteRow[] {
  const revOf = new Map<string, Card>();
  cards.forEach((c) => { if (c.cardType === 'reverse') revOf.set(c.noteId || c.id, c); });
  const out: NoteRow[] = [];
  for (const c of cards) {
    if (c.cardType === 'reverse') { const base = cards.some((x) => x.cardType !== 'reverse' && (x.noteId || x.id) === (c.noteId || c.id)); if (base) continue; }
    const rev = c.cardType === 'reverse' ? undefined : revOf.get(c.noteId || c.id);
    if (match(c) || (rev && match(rev))) out.push({ card: c, rev });
  }
  return out;
}
const clozeNo = (c: Card) => { try { return Number(JSON.parse(c.extra || '{}').c) || 1; } catch { return 1; } };

/**
 * One entry per note for export/sharing: the reverse card and the other cloze cards of a note are the same
 * content (they would be duplicated), and image-occlusion masks can't be expressed as question/answer text.
 */
export function notesOnly<T extends { id: string; noteId?: string; cardType?: string }>(cards: T[]): T[] {
  const seen = new Set<string>();
  return cards.filter((c) => {
    if (c.cardType === 'occlusion' || c.cardType === 'reverse') return false;
    const k = c.noteId || c.id;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Copies a note (all its cards) with fresh progress. */
export function duplicateNote(card: Card) {
  const t = now(), noteId = uid();
  const copies = noteOf(card).map((c, i) => ({ ...c, ...newCardDefaults(), id: uid(), noteId, createdAt: t + i, updatedAt: t }));
  set({ cards: [...state.cards, ...copies] }, copies.map((c) => ({ t: 'up' as const, table: 'flashcards' as const, row: toRow(c) })));
}

/** Copies a deck (only its own cards) with fresh progress. */
export function duplicateDeck(id: string) {
  const src = state.decks.find((d) => d.id === id);
  if (!src) return null;
  const copy = saveDeck({ ...src, id: undefined, title: src.title + ' (2)', sourcePublicId: null, createdAt: now() } as unknown as Deck);
  const t = now(), notes = new Map<string, string>();
  const cards = state.cards.filter((c) => c.deckId === id).map((c, i) => {
    const nid = notes.get(c.noteId ?? c.id) ?? uid(); notes.set(c.noteId ?? c.id, nid);
    return { ...c, ...newCardDefaults(), id: uid(), deckId: copy.id, noteId: nid, createdAt: t + i, updatedAt: t };
  });
  set({ cards: [...state.cards, ...cards] }, cards.map((c) => ({ t: 'up' as const, table: 'flashcards' as const, row: toRow(c) })));
  return copy;
}

export function review(cardId: string, rating: Rating, durationMs: number): { prev: Card } | null {
  const c = state.cards.find((x) => x.id === cardId);
  if (!c) return null;
  const deck = state.decks.find((d) => d.id === c.deckId);
  const s = schedule(c, rating, algoFor(deck), presetFor(deck));
  const next: Card = { ...c, ...s, lastReview: now(), updatedAt: now() };
  const log: ReviewLog = { id: uid(), cardId, deckId: c.deckId, rating, ts: now(), durationMs: Math.min(durationMs, 120_000), prevStatus: c.status, prevInterval: c.interval, newInterval: s.interval };
  set(
    { cards: state.cards.map((x) => (x.id === cardId ? next : x)), reviews: [...state.reviews, log] },
    [{ t: 'up', table: 'flashcards', row: toRow(next) }, { t: 'up', table: 'review_logs', row: toRow(log) }],
  );
  return { prev: c };
}

export function undoReview(prev: Card) {
  const last = [...state.reviews].reverse().find((r) => r.cardId === prev.id);
  const reviews = last ? state.reviews.filter((r) => r !== last) : state.reviews;
  const restored = { ...prev, updatedAt: now() };
  set({ cards: state.cards.map((x) => (x.id === prev.id ? restored : x)), reviews },
    [{ t: 'up', table: 'flashcards', row: toRow(restored) }, ...(last ? [{ t: 'del' as const, table: 'review_logs' as const, id: last.id }] : [])]);
}

export function addSession(s: Omit<StudySession, 'id'>) {
  if (s.cardsReviewed === 0) return;
  const ses = { ...s, id: uid() };
  set({ sessions: [...state.sessions, ses] }, [{ t: 'up', table: 'study_sessions', row: toRow(ses) }]);
}

export function updateSettings(p: Partial<Settings>) {
  const settings = { ...state.settings, ...p, updatedAt: now() };
  if (p.lang) ls.set('yodla:lang', p.lang);
  if (p.theme) ls.set('yodla:theme', p.theme);
  set({ settings }, [{ t: 'up', table: 'user_settings', row: { user_id: user?.id, data: settings, updated_at: new Date().toISOString() } }]);
}

export function saveFolder(name: string, id?: string, look: { color?: string; emoji?: string } = {}) {
  const ex = id ? state.folders.find((f) => f.id === id) : undefined;
  const f: Folder = { color: 'violet', emoji: '📁', ...ex, ...look, id: id ?? uid(), name: name.trim(), createdAt: ex?.createdAt ?? now(), updatedAt: now() };
  set({ folders: ex ? state.folders.map((x) => (x.id === f.id ? f : x)) : [...state.folders, f] }, [{ t: 'up', table: 'folders', row: toRow(f) }]);
  return f;
}
export function deleteFolder(id: string) {
  const ops: Op[] = [];
  const decks = state.decks.map((d) => { if (d.folderId !== id) return d; const n = { ...d, folderId: null, updatedAt: now() }; ops.push({ t: 'up', table: 'decks', row: toRow(n) }); return n; });
  set({ folders: state.folders.filter((f) => f.id !== id), decks }, [...ops, { t: 'del', table: 'folders', id }]);
}

export function toggleSavedPublic(pid: string) {
  const has = state.savedPublic.includes(pid);
  set({ savedPublic: has ? state.savedPublic.filter((x) => x !== pid) : [...state.savedPublic, pid] },
    [has ? { t: 'del', table: 'saved_public_decks', id: pid } : { t: 'up', table: 'saved_public_decks', row: { user_id: user?.id, public_deck_id: pid } }]);
  if (!has && user?.mode === 'cloud') api(`/public-decks/${pid}/save`, { method: 'POST' }).catch(() => {});
}

export function exportBackup() {
  return JSON.stringify({ app: 'yodla', version: 1, exportedAt: new Date().toISOString(), data: state }, null, 2);
}
/** Backup rows may come from Android (ISO date strings, snake_case) or the web (epoch ms, camelCase). */
function normRecord<T>(raw: unknown): T {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries((raw ?? {}) as Record<string, unknown>)) {
    if (k === 'user_id' || k === 'userId') continue;
    const ck = k === 'type' ? 'cardType' : camel(k);
    o[ck] = TIME.has(ck) && typeof v === 'string' ? (Date.parse(v) || 0) : v;
  }
  return o as T;
}
/** Parents before subdecks, so the server never sees a subdeck whose parent doesn't exist yet. */
function parentFirst(decks: Deck[]): Deck[] {
  const byId = new Map(decks.map((d) => [d.id, d])), seen = new Set<string>(), out: Deck[] = [];
  const visit = (d: Deck, depth = 0) => {
    if (seen.has(d.id)) return;
    seen.add(d.id);
    const p = d.parentId ? byId.get(d.parentId) : undefined;
    if (p && depth < 50) visit(p, depth + 1);
    out.push(d);
  };
  decks.forEach((d) => visit(d));
  return out;
}

/** Only known settings keys with the same value type (an Android backup has a few extra/different fields). */
function mergeSettings(incoming: unknown): Settings {
  const out = { ...state.settings } as Record<string, unknown>;
  if (incoming && typeof incoming === 'object') for (const [k, v] of Object.entries(incoming)) {
    if (k in out && v !== null && typeof v === typeof out[k]) out[k] = v;
  }
  return out as unknown as Settings;
}

export function importBackup(json: string) {
  const parsed = JSON.parse(json);
  const raw = parsed?.data ?? parsed;
  if (!Array.isArray(raw?.decks) || !Array.isArray(raw?.cards)) throw new Error('invalid');
  const arr = <T,>(a: unknown): T[] => (Array.isArray(a) ? a.map((x) => normRecord<T>(x)) : []);
  const decks = parentFirst(arr<Deck>(raw.decks));
  const cards = arr<Card>(raw.cards).map((c) => ({ ...c, noteId: c.noteId || c.id }));
  const reviews = arr<ReviewLog>(raw.reviews), sessions = arr<StudySession>(raw.sessions), folders = arr<Folder>(raw.folders);
  const keep = <T extends { id: string }>(a: T[], b: T[]): T[] => { const ids = new Set(a.map((x) => x.id)); return [...a, ...b.filter((x) => !ids.has(x.id))]; };
  const next: UserData = {
    decks: keep(decks, state.decks), cards: keep(cards, state.cards), reviews: keep(reviews, state.reviews),
    sessions: keep(sessions, state.sessions), folders: keep(folders, state.folders),
    savedPublic: Array.from(new Set([...(Array.isArray(raw.savedPublic) ? raw.savedPublic : []), ...state.savedPublic])), settings: mergeSettings(raw.settings),
  };
  const ops: Op[] = [
    ...folders.map((f) => ({ t: 'up' as const, table: 'folders' as const, row: toRow(f) })),
    ...decks.map((x) => ({ t: 'up' as const, table: 'decks' as const, row: toRow(x) })),
    ...cards.map((x) => ({ t: 'up' as const, table: 'flashcards' as const, row: toRow(x) })),
    ...reviews.map((x) => ({ t: 'up' as const, table: 'review_logs' as const, row: toRow(x) })),
    ...sessions.map((x) => ({ t: 'up' as const, table: 'study_sessions' as const, row: toRow(x) })),
  ];
  set(next, ops);
  return { decks: decks.length, cards: cards.length };
}

export function wipeData() {
  const ops: Op[] = state.decks.map((d) => ({ t: 'del', table: 'decks', id: d.id }));
  ops.push(...state.reviews.map((r) => ({ t: 'del' as const, table: 'review_logs' as const, id: r.id })), ...state.sessions.map((s) => ({ t: 'del' as const, table: 'study_sessions' as const, id: s.id })), ...state.folders.map((f) => ({ t: 'del' as const, table: 'folders' as const, id: f.id })));
  set({ ...empty(), settings: { ...state.settings, onboarded: true } }, ops);
}

/** Question text normalised for duplicate checks (same rule as the server): no HTML / cloze markup / punctuation, lower case. */
export const normQ = (s: string) => String(s ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/\{\{c\d+::([\s\S]*?)(?:::[\s\S]*?)?\}\}/g, '$1').toLowerCase().normalize('NFC')
  .replace(/[\s.,!?;:"'`’‘«»“”()[\]\-–—…]+/g, ' ').trim();
/** An existing card (in any deck) whose question equals `front`, ignoring the note being edited. */
export function findDuplicate(front: string, exceptNote?: string | null): { card: Card; deck?: Deck } | null {
  const k = normQ(front);
  if (!k) return null;
  const d = getData();
  const c = d.cards.find((x) => x.cardType !== 'reverse' && (x.noteId || x.id) !== exceptNote && normQ(x.front) === k);
  return c ? { card: c, deck: d.decks.find((x) => x.id === c.deckId) } : null;
}

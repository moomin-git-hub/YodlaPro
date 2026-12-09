// Platform checks: Play pages (privacy, delete account), Explore reports, sync clock clamp, AI fair-use quota.
// Run: node --env-file=<env with DATABASE_URL, JWT_SECRET> test/platform.test.mjs   (starts its own server on :3003)
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';

const ai = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: '{"text":"ok"}' } }] })); }); }).listen(9101);
const env = { ...process.env, PORT: '3003', PUBLIC_URL: 'http://localhost:3003', AI_PROVIDER: 'openai', AI_API_KEY: 'k', AI_BASE_URL: 'http://127.0.0.1:9101', AI_DAILY_LIMIT: '3', SMTP_HOST: '' };
const srv = spawn(process.execPath, ['src/index.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => srv.stdout.on('data', (d) => { if (/on :3003/.test(d)) ok(); }));
const BASE = 'http://localhost:3003';
const j = async (path, { token, ...opts } = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const signup = async (tag) => (await j('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: `${tag}${Date.now()}${Math.random().toString(36).slice(2, 6)}@x.uz`, password: 'secret123', name: 'T' }) })).data;

try {
  // Play pages
  let r = await fetch(`${BASE}/privacy`); assert.equal(r.status, 200); assert.match(await r.text(), /Privacy policy[\s\S]*Maxfiylik siyosati/);
  r = await fetch(`${BASE}/delete-account`); assert.equal(r.status, 200); assert.match(await r.text(), /<form method="post"/);
  const a = await signup('del');
  assert.equal(a.user.emailVerified, true); // no SMTP → verification is off
  r = await fetch(`${BASE}/delete-account`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: a.user.email, password: 'wrong999' }) });
  assert.equal(r.status, 401);
  r = await fetch(`${BASE}/delete-account`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: a.user.email, password: 'secret123' }) });
  assert.equal(r.status, 200); assert.match(await r.text(), /deleted/);
  assert.equal((await j('/api/auth/me', { token: a.token })).status, 401);
  console.log('✓ /privacy and /delete-account (wrong password refused, account deleted)');

  // Explore: 3 reports hide a deck
  const owner = await signup('own');
  const pub = await j('/api/public-decks', { token: owner.token, method: 'POST', body: JSON.stringify({ title: 'Spam deck', cover: 'i:book', cards: [1, 2, 3].map((i) => ({ front: `q${i}`, back: `a${i}` })) }) });
  assert.equal(pub.status, 200, JSON.stringify(pub.data));
  const pid = pub.data.id;
  const listed = async () => (await j('/api/public-decks')).data.some((d) => d.id === pid);
  assert.ok(await listed());
  for (let i = 0; i < 3; i++) { const u = await signup('rep'); assert.equal((await j(`/api/public-decks/${pid}/report`, { token: u.token, method: 'POST', body: '{"reason":"spam"}' })).status, 200); if (i < 2) assert.ok(await listed()); }
  assert.ok(!(await listed()));
  console.log('✓ Explore: deck hidden after 3 reports');

  // sync: a timestamp from the future is clamped to now
  const s = await signup('sync');
  const future = new Date(Date.now() + 5 * 864e5).toISOString();
  const deckId = crypto.randomUUID();
  r = await j('/api/sync', { token: s.token, method: 'POST', body: JSON.stringify({ ops: [{ t: 'up', table: 'decks', row: { id: deckId, title: 'Clock', created_at: future, updated_at: future } }] }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const pulled = (await j('/api/sync', { token: s.token })).data;
  const deck = pulled.decks.find((d) => d.id === deckId);
  assert.ok(new Date(deck.updated_at ?? deck.updatedAt).getTime() < Date.now() + 3 * 60_000, JSON.stringify(deck));
  console.log('✓ sync clamps future timestamps');

  // AI fair use: limit 3 units/day; long text costs more
  r = await j('/api/ai/assist', { token: s.token, method: 'POST', body: JSON.stringify({ front: 'apple', action: 'answer' }) }); assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await j('/api/ai/generate', { token: s.token, method: 'POST', body: JSON.stringify({ text: 'x'.repeat(13000), count: 5 }) }); assert.equal(r.status, 429); // 3 units + 1 used > 3
  r = await j('/api/ai/assist', { token: s.token, method: 'POST', body: JSON.stringify({ front: 'apple', action: 'answer' }) }); assert.equal(r.status, 200);
  r = await j('/api/ai/assist', { token: s.token, method: 'POST', body: JSON.stringify({ front: 'apple', action: 'answer' }) }); assert.equal(r.status, 200);
  r = await j('/api/ai/assist', { token: s.token, method: 'POST', body: JSON.stringify({ front: 'apple', action: 'answer' }) }); assert.equal(r.status, 429); assert.equal(r.data.error, 'aiLimit');
  r = await j('/api/usage', { token: s.token }); assert.equal(r.data.ai.used, 3); assert.equal(r.data.ai.limit, 3);
  console.log('✓ AI fair-use quota (size-weighted)');
  console.log('\nALL PLATFORM TESTS PASSED');
} finally { srv.kill(); ai.close(); }

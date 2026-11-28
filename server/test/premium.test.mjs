// Premium: AI quota, storage quota, connector gating, Google Play verification (mocked Google + AI).
// Run: node --env-file=/tmp/srv.env test/premium.test.mjs   (needs Postgres from DATABASE_URL; starts its own server on :3002)
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

// ---- mock Google (OAuth + Play Developer API) and AI ----
const subs = new Map(); // token -> subscriptionsv2 body
const acks = [];
const mock = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const send = (code, j) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
    if (req.url === '/token') return send(200, { access_token: 'tok', expires_in: 3600 });
    if (req.url === '/v1/chat/completions') return send(200, { choices: [{ message: { content: '{"text":"ok","front":"","back":""}' } }] });
    const m = req.url.match(/subscriptionsv2\/tokens\/([^/?]+)/);
    if (m) { const s = subs.get(decodeURIComponent(m[1])); return s ? send(200, s) : send(404, { error: { message: 'not found' } }); }
    if (/:acknowledge$/.test(req.url)) { acks.push(req.url); return send(200, {}); }
    send(404, {});
  });
}).listen(9100);

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const env = {
  ...process.env, PORT: '3002', PUBLIC_URL: 'http://localhost:3002',
  GOOGLE_PLAY_API_BASE: 'http://127.0.0.1:9100', GOOGLE_OAUTH_TOKEN_URL: 'http://127.0.0.1:9100/token',
  GOOGLE_PLAY_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'x@y.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
  BILLING_RTDN_SECRET: 'rtdnsecret', AI_PROVIDER: 'openai', AI_API_KEY: 'k', AI_BASE_URL: 'http://127.0.0.1:9100', PREMIUM_EMAILS: 'boss@x.uz',
};
const srv = spawn(process.execPath, ['src/index.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => srv.stdout.on('data', (d) => { if (/on :3002/.test(d)) ok(); }));
const BASE = 'http://localhost:3002';
let token = '';
const j = async (path, opts = {}) => {
  const r = await fetch(BASE + path, { ...opts, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...opts.headers } });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const signup = async (email) => { token = ''; const r = await j('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email, password: 'secret123', name: 'P' }) }); token = r.data.token; return r.data.user; };

try {
  const user = await signup(`p${Date.now()}@x.uz`);
  let r = await j('/api/premium'); assert.equal(r.data.premium, false); assert.equal(r.data.ai.limit, 10); assert.equal(r.data.storage.limit, 100 * 1024 * 1024);
  const tag = r.data.accountTag; assert.equal(tag.length, 64);
  console.log('✓ free plan info');

  // AI quota: 10 a day on free
  for (let i = 0; i < 10; i++) { r = await j('/api/ai/assist', { method: 'POST', body: JSON.stringify({ front: 'apple', action: 'answer' }) }); assert.equal(r.status, 200, JSON.stringify(r.data)); }
  r = await j('/api/ai/assist', { method: 'POST', body: JSON.stringify({ front: 'apple', action: 'answer' }) });
  assert.equal(r.status, 402); assert.equal(r.data.error, 'aiLimit'); assert.equal(r.data.limit, 10);
  console.log('✓ free AI limit 10/day → 402 aiLimit');

  // connector is Premium-only
  r = await j('/api/claude', { method: 'POST' }); const link = r.data.url.match(/yod_[\w-]+/)[0];
  assert.ok(link, JSON.stringify(r.data));
  let c = await fetch(`${BASE}/api/connect/${link}/list_decks`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(c.status, 400); assert.match((await c.json()).error, /Premium/);
  console.log('✓ connector blocked on free');

  // Google Play purchase for this account
  const now = Date.now();
  subs.set('tokA-1234567890', { subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE', acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING', externalAccountIdentifiers: { obfuscatedExternalAccountId: tag },
    lineItems: [{ productId: 'yodla_premium', expiryTime: new Date(now + 30 * 864e5).toISOString(), offerDetails: { basePlanId: 'monthly' } }] });
  r = await j('/api/premium/google', { method: 'POST', body: JSON.stringify({ purchaseToken: 'tokA-1234567890', productId: 'yodla_premium' }) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.premium, true); assert.equal(r.data.plan.premium, true); assert.equal(r.data.plan.ai.limit, 300);
  assert.equal(acks.length, 1);
  console.log('✓ Google Play purchase verified + acknowledged → Premium');

  r = await j('/api/ai/assist', { method: 'POST', body: JSON.stringify({ front: 'apple', action: 'answer' }) }); assert.equal(r.status, 200);
  c = await fetch(`${BASE}/api/connect/${link}/list_decks`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); assert.equal(c.status, 200);
  console.log('✓ Premium: AI works again, connector works');

  // another account cannot claim the same purchase
  const keep = token; await signup(`q${Date.now()}@x.uz`);
  r = await j('/api/premium/google', { method: 'POST', body: JSON.stringify({ purchaseToken: 'tokA-1234567890' }) }); assert.equal(r.status, 409);
  console.log('✓ purchase of another account rejected');
  token = keep;

  // RTDN: subscription expires → Premium ends
  subs.set('tokA-1234567890', { ...subs.get('tokA-1234567890'), subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED', acknowledgementState: 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED', lineItems: [{ productId: 'yodla_premium', expiryTime: new Date(now - 1000).toISOString() }] });
  const data = Buffer.from(JSON.stringify({ subscriptionNotification: { notificationType: 13, purchaseToken: 'tokA-1234567890', subscriptionId: 'yodla_premium' } })).toString('base64');
  let n = await fetch(`${BASE}/api/premium/google/rtdn?secret=wrong`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: { data } }) }); assert.equal(n.status, 401);
  n = await fetch(`${BASE}/api/premium/google/rtdn?secret=rtdnsecret`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: { data } }) }); assert.equal(n.status, 204);
  r = await j('/api/premium'); assert.equal(r.data.premium, false);
  console.log('✓ RTDN expiry ends Premium');

  // comp account from PREMIUM_EMAILS
  await signup('boss@x.uz').catch(() => {});
  if (!token) { r = await j('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: 'boss@x.uz', password: 'secret123' }) }); token = r.data.token; }
  r = await j('/api/premium'); assert.equal(r.data.premium, true); assert.equal(r.data.source, 'comp');
  console.log('✓ PREMIUM_EMAILS account is Premium');

  // storage quota (free 100 MB): fake a big file row
  const free = await signup(`s${Date.now()}@x.uz`);
  const { default: pg } = await import('pg');
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await db.query("insert into files (id, user_id, key, kind, mime, size) values (gen_random_uuid(), $1, 'fake-' || gen_random_uuid(), 'image', 'image/png', $2)", [free.id, 100 * 1024 * 1024 - 10]);
  await db.end();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const up = await fetch(`${BASE}/api/images`, { method: 'POST', headers: { 'content-type': 'image/png', authorization: `Bearer ${token}` }, body: png });
  assert.equal(up.status, 402); assert.equal((await up.json()).error, 'storageLimit');
  console.log('✓ free storage limit → 402 storageLimit');
  void user;
  console.log('\nALL PREMIUM TESTS PASSED');
} finally {
  srv.kill(); mock.close();
}

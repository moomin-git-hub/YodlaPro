import express, { Router } from 'express';
import crypto from 'node:crypto';
import { q } from './db.js';
import { requireAuth } from './auth.js';
import { putObject, signedGetUrl, deleteObject, storageEnabled } from './storage.js';
import { rateLimit } from './util.js';
import { checkStorage, LimitError, limitResponse } from './premium.js';

const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const UPLOAD_TYPES = { 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/markdown': 'md' };
const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_UPLOAD = 20 * 1024 * 1024;

export const filesRouter = Router();
const raw = (limit) => express.raw({ type: () => true, limit });

// Upload an image (raw body, Content-Type = image/*). Returns a stable URL served by /files/:id.
filesRouter.post('/images', requireAuth, rateLimit({ windowMs: 60_000, max: 60 }), raw(MAX_IMAGE), async (req, res) => {
  if (!storageEnabled) return res.status(503).json({ error: 'Object storage is not configured' });
  const mime = String(req.headers['content-type'] ?? '').split(';')[0];
  const ext = IMAGE_TYPES[mime];
  if (!ext) return res.status(415).json({ error: 'Only JPEG, PNG, WebP or GIF images' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Empty body' });
  try { await checkStorage(req.userId, req.body.length); } catch (e) { if (e instanceof LimitError) return limitResponse(res, e); throw e; }
  const id = crypto.randomUUID();
  const key = `users/${req.userId}/images/${id}.${ext}`;
  await putObject(key, req.body, mime);
  await q('insert into files (id, user_id, key, kind, mime, size) values ($1,$2,$3,$4,$5,$6)', [id, req.userId, key, 'image', mime, req.body.length]);
  res.json({ id, url: `${publicBase(req)}/files/${id}` });
});

// Archive an uploaded study document (PDF / notes).
filesRouter.post('/uploads', requireAuth, rateLimit({ windowMs: 60_000, max: 20 }), raw(MAX_UPLOAD), async (req, res) => {
  if (!storageEnabled) return res.status(503).json({ error: 'Object storage is not configured' });
  const mime = String(req.headers['content-type'] ?? '').split(';')[0];
  const ext = UPLOAD_TYPES[mime];
  if (!ext) return res.status(415).json({ error: 'Only PDF, TXT or MD' });
  const name = String(req.headers['x-file-name'] ?? 'file').slice(0, 200);
  try { await checkStorage(req.userId, req.body?.length ?? 0); } catch (e) { if (e instanceof LimitError) return limitResponse(res, e); throw e; }
  const id = crypto.randomUUID();
  const key = `users/${req.userId}/uploads/${id}.${ext}`;
  await putObject(key, req.body, mime);
  await q('insert into files (id, user_id, key, kind, name, mime, size) values ($1,$2,$3,$4,$5,$6,$7)', [id, req.userId, key, 'upload', decodeURIComponent(name), mime, req.body.length]);
  res.json({ id });
});

filesRouter.delete('/files/:id', requireAuth, async (req, res) => {
  const { rows } = await q('delete from files where id=$1 and user_id=$2 returning key', [req.params.id, req.userId]);
  if (rows[0]) await deleteObject(rows[0].key);
  res.json({ ok: true });
});

export function publicBase(req) {
  return (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '') + '/api';
}

// Public image URL used in <img src>. IDs are random UUIDs; we redirect to a short-lived presigned URL.
export const fileServe = Router();
fileServe.get('/files/:id', async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) return res.sendStatus(404);
  const { rows } = await q("select key from files where id=$1 and kind='image'", [req.params.id]);
  if (!rows[0]) return res.sendStatus(404);
  const url = await signedGetUrl(rows[0].key, 6 * 3600);
  res.set('Cache-Control', 'public, max-age=3600');
  res.redirect(302, url);
});

// ---------- images from a URL (used by the Claude / ChatGPT connector) ----------
const isPrivateIp = (ip) => /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip)
  || /^(::1$|::$|f[cd]|fe[89ab]|::ffff:(10\.|127\.|192\.168\.|169\.254\.))/i.test(ip);
async function assertPublicHost(host) {
  const { lookup } = await import('node:dns/promises');
  const addrs = await lookup(host.replace(/^\[|\]$/g, ''), { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new Error('Image host is not allowed');
}
const sniff = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 ? 'image/png'
  : b.slice(0, 4).toString() === 'GIF8' ? 'image/gif' : b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' ? 'image/webp' : '');

/** Downloads an image (http(s) URL or data: URL), stores it in object storage and returns a stable Yodla URL.
 *  Without object storage the original http(s) URL is kept. */
export async function importImage(userId, src, base) {
  const s = String(src ?? '').trim();
  if (!s) return '';
  let buf;
  const m = /^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(s);
  if (m) buf = Buffer.from(m[2], 'base64');
  else {
    let url;
    try { url = new URL(s); } catch { throw new Error('image_url is not a valid URL'); }
    if (!/^https?:$/.test(url.protocol)) throw new Error('image_url must be http(s)');
    if (!storageEnabled) return url.href;
    let res;
    for (let hop = 0; hop < 4; hop++) {
      await assertPublicHost(url.hostname);
      res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; YodlaBot/1.0)', accept: 'image/*' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location'), url); continue; }
      break;
    }
    if (!res?.ok) throw new Error(`Could not download the image (HTTP ${res?.status ?? '?'})`);
    if (+(res.headers.get('content-length') ?? 0) > MAX_IMAGE) throw new Error('Image is larger than 5 MB');
    const chunks = []; let n = 0;
    for await (const ch of res.body) { n += ch.length; if (n > MAX_IMAGE) throw new Error('Image is larger than 5 MB'); chunks.push(ch); }
    buf = Buffer.concat(chunks);
  }
  if (buf.length > MAX_IMAGE) throw new Error('Image is larger than 5 MB');
  const mime = sniff(buf);
  if (!mime) throw new Error('The link is not a JPEG, PNG, WebP or GIF image');
  if (!storageEnabled) throw new Error('Image storage is not configured');
  try { await checkStorage(userId, buf.length); } catch (e) { if (e instanceof LimitError) throw new Error('Storage is full (Yodla Premium gives 5 GB)'); throw e; }
  const id = crypto.randomUUID();
  const key = `users/${userId}/images/${id}.${IMAGE_TYPES[mime]}`;
  await putObject(key, buf, mime);
  await q('insert into files (id, user_id, key, kind, mime, size) values ($1,$2,$3,$4,$5,$6)', [id, userId, key, 'image', mime, buf.length]);
  return `${base}/api/files/${id}`;
}

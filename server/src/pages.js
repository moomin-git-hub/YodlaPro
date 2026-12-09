// Public pages Google Play needs: privacy policy and account deletion (outside the app).
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q } from './db.js';
import { deleteObject } from './storage.js';
import { rateLimit } from './util.js';

const CONTACT = process.env.CONTACT_EMAIL || process.env.MAIL_FROM || 'support@yodla.uz';
const UPDATED = '2026-12-09';
const page = (title, body) => `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Yodla</title><style>
:root{color-scheme:light dark;--b:#6d4aff}body{font:16px/1.65 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:760px;margin:0 auto;padding:32px 20px 64px;color:#17162a;background:#fff}
@media(prefers-color-scheme:dark){body{color:#ecebf5;background:#0f0e1a}input{background:#1b1a2b;color:#fff}}
h1{font-size:30px;margin:8px 0 4px}h2{font-size:19px;margin:28px 0 6px}a{color:var(--b)}.muted{opacity:.65;font-size:14px}
.logo{display:inline-flex;gap:10px;align-items:center;font-weight:800;font-size:20px;text-decoration:none;color:inherit}.logo span{display:grid;place-items:center;width:36px;height:36px;border-radius:11px;background:var(--b);color:#fff}
nav{margin:14px 0 22px;display:flex;gap:14px;font-size:14px}form{display:grid;gap:10px;margin-top:14px}input{font:inherit;padding:12px 14px;border-radius:12px;border:1px solid #8884}
button{font:inherit;font-weight:700;padding:13px;border-radius:14px;border:0;background:#e11d48;color:#fff;cursor:pointer}.ok{color:#16a34a;font-weight:700}.err{color:#e11d48;font-weight:700}
</style></head><body><a class="logo" href="/"><span>Y</span>Yodla</a><nav><a href="/privacy">Privacy</a><a href="/delete-account">Delete account</a></nav>${body}</body></html>`;

export const pagesRouter = Router();

pagesRouter.get('/privacy', (_req, res) => res.type('html').send(page('Privacy policy', `
<h1>Privacy policy</h1><p class="muted">Last updated ${UPDATED} · O‘zbekcha pastda / По-русски ниже</p>
<h2>What Yodla stores</h2>
<p>Yodla is a flashcard app. When you create an account we store your <b>name, email and a hashed password</b>, and the <b>decks, cards, images and study history</b> you create, so they sync between your devices. Without an account everything stays only on your device.</p>
<h2>How it is used</h2>
<p>Only to run the app: sync, reminders, study statistics, the optional Telegram bot and the optional Claude / ChatGPT / Gemini connector that <i>you</i> turn on. We do not sell data, show ads or use third-party trackers.</p>
<h2>AI features</h2>
<p>When you use an AI action (make cards, fill an example, read a photo or PDF), the text or file you send is passed to our AI provider (Google Gemini or OpenAI) only to produce the answer. It is not used to build a profile of you.</p>
<h2>Where data lives</h2>
<p>Servers: Render (application) and Neon (PostgreSQL database and object storage for images), with encrypted connections (HTTPS/TLS).</p>
<h2>Your choices</h2>
<p>You can export your cards, change or delete them at any time, and delete your whole account in the app (Profile → Delete account) or on <a href="/delete-account">this page</a>. Deleting the account removes all of its data from our servers immediately; backups are overwritten within 30 days.</p>
<h2>Children</h2><p>Yodla is for general audiences and does not knowingly collect data from children under 13 without a parent’s consent.</p>
<h2>Contact</h2><p><a href="mailto:${CONTACT}">${CONTACT}</a></p>
<hr style="margin:36px 0;border:0;border-top:1px solid #8883">
<h1>Maxfiylik siyosati</h1>
<p>Akkaunt ochsangiz <b>ismingiz, emailingiz va shifrlangan parolingiz</b>, siz yaratgan <b>decklar, kartalar, rasmlar va o‘qish tarixi</b> qurilmalar o‘rtasida sync qilish uchun saqlanadi. Akkauntsiz hammasi faqat telefoningizda qoladi. Ma’lumotlar sotilmaydi, reklama va begona kuzatuvchilar yo‘q. AI amallarida yuborilgan matn/fayl faqat javob olish uchun AI xizmatiga (Google Gemini yoki OpenAI) uzatiladi. Akkauntni ilovada (Profil → Akkauntni o‘chirish) yoki <a href="/delete-account">shu sahifada</a> o‘chirasiz — barcha ma’lumot darhol o‘chadi, zaxira nusxalar 30 kun ichida yangilanadi.</p>
<h1>Политика конфиденциальности</h1>
<p>При создании аккаунта хранятся <b>имя, email и хеш пароля</b>, а также ваши <b>колоды, карточки, изображения и история обучения</b> для синхронизации. Без аккаунта всё остаётся только на устройстве. Данные не продаются, рекламы и сторонних трекеров нет. Текст/файлы для ИИ передаются провайдеру (Google Gemini или OpenAI) только для ответа. Удалить аккаунт можно в приложении (Профиль → Удалить аккаунт) или <a href="/delete-account">на этой странице</a> — данные удаляются сразу, резервные копии — в течение 30 дней.</p>
`)));

pagesRouter.get('/delete-account', (_req, res) => res.type('html').send(page('Delete account', `
<h1>Delete your Yodla account</h1>
<p>Akkauntni o‘chirish · Удалить аккаунт</p>
<p>This permanently deletes your account and <b>all</b> decks, cards, images, study history and connected Telegram / Claude links. It cannot be undone. You can also do this in the app: <b>Profile → Delete account</b>.</p>
<form method="post" action="/delete-account">
<input name="email" type="email" placeholder="Email" required autocomplete="email">
<input name="password" type="password" placeholder="Password / Parol" required autocomplete="current-password">
<button>Delete my account forever</button></form>
<p class="muted">Forgot the password? Reset it in the app first (Sign in → Forgot password).</p>`)));

pagesRouter.post('/delete-account', rateLimit({ windowMs: 15 * 60_000, max: 10 }), async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  const { rows: [u] } = await q('select id, password_hash from users where email=$1', [email]);
  if (!u || !(await bcrypt.compare(password, u.password_hash))) {
    return res.status(401).type('html').send(page('Delete account', '<h1>Delete account</h1><p class="err">Email or password is wrong. · Email yoki parol noto‘g‘ri.</p><p><a href="/delete-account">Try again</a></p>'));
  }
  const { rows: files } = await q('select key from files where user_id=$1', [u.id]);
  await q('delete from users where id=$1', [u.id]);
  Promise.allSettled(files.map((f) => deleteObject(f.key)));
  res.type('html').send(page('Account deleted', '<h1>Account deleted</h1><p class="ok">✓ Your account and all its data were deleted. · Akkaunt va barcha ma’lumotlar o‘chirildi.</p>'));
});

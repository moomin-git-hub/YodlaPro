// Manually give / remove Premium:  node --env-file=.env src/grant-premium.js user@mail.uz 30   (days; 0 = remove)
import { q, pool } from './db.js';
const [email, days = '30'] = process.argv.slice(2);
if (!email) { console.log('usage: grant-premium.js <email> <days|0>'); process.exit(1); }
const d = Number(days);
const { rowCount } = await q(`update users set premium_until = ${d > 0 ? `greatest(coalesce(premium_until, now()), now()) + ($2 || ' days')::interval` : 'null'}, premium_source = ${d > 0 ? "'manual'" : 'null'} where email=$1`, d > 0 ? [email.toLowerCase(), String(d)] : [email.toLowerCase()]);
console.log(rowCount ? `ok: ${email} ${d > 0 ? `+${d} days` : 'removed'}` : 'user not found');
await pool.end();

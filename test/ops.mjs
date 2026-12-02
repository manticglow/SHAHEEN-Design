// حالة النظام: التشغيل اليومي ينسجّل، والأخطاء تبين للمالك — node test/ops.mjs
import assert from 'node:assert/strict';
import app from '../lib/app.js';
import { makeSession } from '../lib/cms.js';
import { opsError } from '../lib/ops.js';
function makeKV() { const m = new Map(); return { m, async get(k, t) { const v = m.get(k); if (v == null) return null; return t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, String(v)); }, async delete(k) { m.delete(k); } }; }
const env = { BOT_KV: makeKV(), SESSION_SECRET: 's'.repeat(40), CRON_SECRET: 'c'.repeat(32), __fetch: async () => new Response('{}') };
let n = 0; const ok = (t) => { n++; console.log('✓ ' + t); };
const call = async (path, h = {}) => { const r = await app.fetch(new Request('https://x' + path, { headers: h }), env, null); return { s: r.status, j: await r.json() }; };
const admin = { cookie: 'sd_admin=' + await makeSession(env, Date.now()) };
let r = await call('/api/owner/ops', admin); assert.equal(r.s, 200); assert.equal(r.j.cronStale, true);
assert.equal((await call('/api/cron/reminders', { authorization: 'Bearer wrong' })).s, 403);
r = await call('/api/cron/reminders', { authorization: 'Bearer ' + env.CRON_SECRET }); assert.equal(r.s, 200);
r = await call('/api/owner/ops', admin); assert.equal(r.j.cronStale, false); assert.ok(r.j.cron.at);
ok('التشغيل اليومي ينسجّل وقته، واللوحة تعرف لو تأخر');
await opsError(env.BOT_KV, 'test', new Error('boom token=abc123'));
r = await call('/api/owner/ops', admin); assert.equal(r.j.errors24h, 1); assert.match(r.j.errors[0].msg, /token=\*\*\*/);
assert.equal((await call('/api/owner/ops')).s, 401);
ok('الأخطاء تنحفظ للمالك بدون أسرار، والصفحة للمالك بس');
console.log(`\nops: ${n} passed`);

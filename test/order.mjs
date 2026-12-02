// طلب الحقيبة ينحفظ قبل الواتساب — node test/order.mjs
import assert from 'node:assert/strict';
import app from '../lib/app.js';
function makeKV() { const m = new Map(); return { m, async get(k, t) { const v = m.get(k); if (v == null) return null; return t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, String(v)); }, async delete(k) { m.delete(k); } }; }
const env = { BOT_KV: makeKV(), SESSION_SECRET: 's'.repeat(40), __fetch: async () => new Response('{}') };
let n = 0, ipn = 0; const ok = (t) => { n++; console.log('✓ ' + t); };
const post = async (body, h = {}) => { const r = await app.fetch(new Request('https://x/api/order', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://x', 'x-real-ip': '9.9.9.' + (ipn++ % 250), ...h }, body: JSON.stringify(body) }), env, null); return { s: r.status, j: await r.json() }; };
let r = await post({ id: 'SD-261202-AB2C', name: 'نورة', phone: '0551234567', services: ['موقع شركة (أساسي)'], total: 6500, timeline: 'خلال شهر' });
assert.equal(r.s, 200); const l = await env.BOT_KV.get('lead:SD-261202-AB2C', 'json');
assert.equal(l.wa, '966551234567'); assert.equal(l.source, 'متجر الموقع'); assert.ok(l.webOrder); assert.match(l.budget, /6,500/);
assert.deepEqual(await env.BOT_KV.get('leads:index', 'json'), ['SD-261202-AB2C']);
ok('طلب الحقيبة ينحفظ في الطلبات مع رقم الجوال');
r = await post({ id: 'SD-261202-AB2C', name: 'مهاجم', phone: '0559999999' }); assert.equal(r.s, 200);
assert.equal((await env.BOT_KV.get('lead:SD-261202-AB2C', 'json')).name, 'نورة', 'same id never overwrites');
ok('نفس رقم الطلب ما يكتب فوق الطلب الأول');
assert.equal((await post({ id: 'bad', name: 'x' })).s, 400);
assert.equal((await post({ id: 'SD-261202-ZZ9Z', name: 'نورة' }, { origin: 'https://evil.example' })).s, 403);
for (let i = 0; i < 6; i++) await post({ id: 'SD-261202-Q' + 'ABCDEFGH'[i] + 'ZZ', name: 'سارة' }, { 'x-real-ip': '1.2.3.4' });
assert.equal((await post({ id: 'SD-261202-QXZZ', name: 'سارة' }, { 'x-real-ip': '1.2.3.4' })).s, 429);
ok('الطلب يحتاج رقم صحيح ومن نفس الموقع، ومحدود لكل جهاز');
console.log(`\norder: ${n} passed`);

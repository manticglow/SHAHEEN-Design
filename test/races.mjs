// حجوزات وطلبات بنفس اللحظة: ما يضيع شي وما ينحجز نفس الموعد مرتين — node test/races.mjs
import assert from 'node:assert/strict';
import { reserveSlot, bookCfg, openSlots } from '../lib/booking.js';
import { handleTenant, handlePlatform } from '../lib/saas/platform.js';
import { makeSession } from '../lib/cms.js';
import { addMonths } from '../lib/saas/plans.js';

// تخزين بطيء شوي مثل الشبكة، فيه إضافة ذرّية وكتابة مشروطة مثل Supabase
function slowKV() {
  const m = new Map(), ver = new Map(); let n = 0; const tick = () => new Promise((r) => setTimeout(r, 3 + Math.random() * 4));
  return { m,
    async get(k, t) { await tick(); const v = m.get(k); if (v == null) return null; return t === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { await tick(); m.set(k, String(v)); ver.set(k, ++n); },
    async add(k, v) { await tick(); if (m.has(k) && m.get(k) !== '') return false; m.set(k, String(v)); ver.set(k, ++n); return true; },
    async getVer(k) { await tick(); return { value: m.get(k) ?? null, ver: ver.get(k) ?? null }; },
    async putIf(k, v, vv) { if (vv == null) return this.add(k, v); await tick(); if (ver.get(k) !== vv) return false; m.set(k, String(v)); ver.set(k, ++n); return true; } };
}
let c = 0; const ok = (t) => { c++; console.log('✓ ' + t); };
const now = Date.UTC(2026, 10, 25, 6, 0);

{ // استشارة الموقع
  const kv = slowKV(), cfg = { ...bookCfg({}), days: [0, 1, 2, 3, 4, 5, 6], closed: [] };
  const [slot, slot2] = await openSlots(kv, cfg, now, 2);
  const r = await Promise.all([1, 2, 3].map((i) => reserveSlot(kv, cfg, { name: 'ع' + i, wa: '96650000000' + i, slot, now })));
  assert.equal(r.filter(Boolean).length, 1, 'one winner');
  const [a, b] = await Promise.all([reserveSlot(kv, cfg, { name: 'س', wa: '966500000011', slot: slot2, now }), reserveSlot(kv, cfg, { name: 'ص', wa: '966500000012', slot: slot2 === slot ? slot : (await openSlots(kv, cfg, now, 3))[2], now })]);
  assert.ok(a && b);
  const idx = JSON.parse(kv.m.get('leads:index'));
  assert.equal(idx.length, 3, 'no lead lost from the index'); assert.equal(new Set(idx).size, 3);
  const taken = JSON.parse(kv.m.get('book:taken')); assert.equal(Object.keys(taken).length, 3, 'all three slots shown as taken');
  ok('موعد الاستشارة ينحجز مرة وحدة، والطلبات كلها تنحفظ');
}
{ // صالون مشترك: حجزين بنفس اللحظة لنفس الموعد، وحجزين لموعدين مختلفين
  const kv = slowKV(), env = { BOT_KV: kv, SESSION_SECRET: 'z'.repeat(40) };
  const req = (p, body, h = {}) => new Request('https://x' + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '1.1.1.' + Math.floor(Math.random() * 200), ...h }, body: JSON.stringify(body) });
  const admin = { cookie: 'sd_admin=' + await makeSession(env, now), origin: 'https://x' };
  let r = await handlePlatform(req('/api/platform/admin', { action: 'create', name: 'صالون', kind: 'salon', slug: 'lujain' }, admin), env, new URL('https://x/api/platform/admin'), now);
  r = await handlePlatform(req('/api/platform/activate', { code: (await r.json()).code, password: 'Passw0rd!!' }, { origin: 'https://x' }), env, new URL('https://x/api/platform/activate'), now);
  const own = r.headers.get('set-cookie').split(';')[0];
  const T = async (body, h) => { const p = '/api/t/lujain/op'; const x = await handleTenant(req(p, body, h), env, new URL('https://x' + p), now); return { s: x.status, j: await x.json() }; };
  await T({ op: 'staffAdd', auth: { owner: 'cookie' }, data: { name: 'منى', pin: '123456' } }, { cookie: own, origin: 'https://x' });
  const o = await T({ op: 'state' }); const svc = o.j.services[0], day = o.j.days[1];
  const S = await T({ op: 'state', data: { slots: { svc: svc.id, day } } }); const sl = S.j.slots;
  const [x, y] = await Promise.all([T({ op: 'book', data: { svc: svc.id, day, time: sl[0].t, name: 'هيا', phone: '0501111111' } }), T({ op: 'book', data: { svc: svc.id, day, time: sl[0].t, name: 'ريم', phone: '0502222222' } })]);
  assert.deepEqual([x.s, y.s].sort(), [200, 409], 'one booked, the other told the time is gone');
  const [p, q] = await Promise.all([T({ op: 'book', data: { svc: svc.id, day, time: sl[2].t, name: 'نوف', phone: '0503333333' } }), T({ op: 'book', data: { svc: svc.id, day, time: sl[4].t, name: 'جود', phone: '0504444444' } })]);
  assert.equal(p.s, 200); assert.equal(q.s, 200);
  assert.equal(JSON.parse(kv.m.get('sd:state:lujain')).bookings.length, 3, 'every confirmed booking is stored');
  ok('حجوزات المحل بنفس اللحظة: ما يضيع حجز ولا يتكرر موعد');
}
{ // الاشتراك يحسب بتقويم السعودية
  const paid = Date.parse('2026-02-28T22:00:00Z'); // ١ مارس ١ الفجر بتوقيت السعودية
  assert.equal(new Date(addMonths(paid, 1) + 3 * 3600e3).toISOString().slice(0, 10), '2026-04-01');
  ok('اشتراك شهر يبدأ بعد نص الليل ينتهي في نفس اليوم من الشهر الجاي');
}
console.log(`\nraces: ${c} passed`);

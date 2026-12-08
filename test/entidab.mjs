// نظام الانتداب: node test/entidab.mjs
import assert from 'node:assert/strict';
import worker from '../lib/app.js';
import { hashPw } from '../lib/saas/core.js';

// تخزين مؤقت يدعم الكتابة المشروطة مثل Supabase
function makeKV() {
  const m = new Map(), ver = new Map(); let t = 0;
  return {
    m, del(k) { m.delete(k); ver.delete(k); },
    async get(k, ty) { const v = m.get(k); if (v == null) return null; return ty === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, String(v)); ver.set(k, String(++t)); },
    async add(k, v) { if (m.has(k)) return false; m.set(k, String(v)); ver.set(k, String(++t)); return true; },
    async getVer(k) { return m.has(k) ? { value: m.get(k), ver: ver.get(k) } : { value: null, ver: null }; },
    async putIf(k, v, vr) { if ((ver.get(k) || null) !== (vr || null)) return false; m.set(k, String(v)); ver.set(k, String(++t)); return true; },
  };
}
const env = { BOT_KV: makeKV(), ADMIN_PASSWORD: 'owner-secret-pass', SESSION_SECRET: 'q'.repeat(40) };
let n = 0, ipn = 0;
const ok = (t) => { n++; console.log('✓ ' + t); };
const call = async (path, { method = 'GET', body, tok, origin } = {}) => {
  const h = { 'content-type': 'application/json', 'x-forwarded-for': '7.7.' + (ipn++ % 250) + '.1' };
  if (tok) h['x-ent-token'] = tok; if (origin) h.origin = origin;
  const r = await worker.fetch(new Request('https://shaheen.test/api/entidab/' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), env, {});
  let j = null; try { j = await r.json(); } catch {}
  return { s: r.status, j };
};

// كلمة مرور معروفة للاختبار بدل المبدئية
const users = [
  { u: 'boss', name: 'المدير', role: 'admin', pw: await hashPw('Boss-pass-2026'), mustChange: true },
  { u: 'sup', name: 'المشرف', role: 'supervisor', pw: await hashPw('Sup-pass-2026') },
  { u: 'emp', name: 'الموظف', role: 'viewer', pw: await hashPw('Emp-pass-2026') },
  { u: 'emp2', name: 'موظف ثاني', role: 'viewer', pw: await hashPw('Emp2-pass-2026') },
];
await env.BOT_KV.put('entidab:users', JSON.stringify(users));

let r = await call('state'); assert.equal(r.s, 401);
r = await call('login', { method: 'POST', body: { u: 'boss', p: 'wrong' } }); assert.equal(r.s, 401);
r = await call('login', { method: 'POST', body: { u: 'BOSS', p: 'Boss-pass-2026' } }); assert.equal(r.s, 200); const boss = r.j.token;
assert.equal(r.j.me.mustChange, true); assert.equal(r.j.me.pw, undefined);
const sup = (await call('login', { method: 'POST', body: { u: 'sup', p: 'Sup-pass-2026' } })).j.token;
const emp = (await call('login', { method: 'POST', body: { u: 'emp', p: 'Emp-pass-2026' } })).j.token;
const emp2 = (await call('login', { method: 'POST', body: { u: 'emp2', p: 'Emp2-pass-2026' } })).j.token;
r = await call('state', { tok: boss }); assert.equal(r.s, 200); assert.ok(r.j.users.every((u) => u.pw === undefined));
ok('الدخول باسم المستخدم وكلمة المرور، وكلمات المرور ما ترجع أبداً');

r = await call('items', { method: 'POST', tok: boss, origin: 'https://evil.example', body: { key: 'asg', upserts: [{ id: 'a1' }] } }); assert.equal(r.s, 403);
ok('الكتابة من موقع ثاني مرفوضة');

r = await call('items', { method: 'POST', tok: boss, body: { key: 'asg', upserts: [{ id: 'a1', staffId: 'TEC-01' }] } }); assert.equal(r.s, 200);
r = await call('items', { method: 'POST', tok: sup, body: { key: 'asg', upserts: [{ id: 'a2', staffId: 'TEC-02' }] } }); assert.equal(r.s, 200);
assert.deepEqual(r.j.value.map((x) => x.id), ['a1', 'a2']);
ok('جهازين يسجلون بنفس الوقت وما أحد يمسح تسجيل الثاني');

r = await call('items', { method: 'POST', tok: emp, body: { key: 'asg', upserts: [{ id: 'a3' }] } }); assert.equal(r.s, 403);
r = await call('items', { method: 'POST', tok: sup, body: { key: 'staff', upserts: [{ id: 'X' }] } }); assert.equal(r.s, 403);
r = await call('obj', { method: 'POST', tok: sup, body: { key: 'remote', value: { days: [1] } } }); assert.equal(r.s, 403);
r = await call('items', { method: 'POST', tok: boss, body: { key: 'asg', upserts: [{ id: 'a"__proto__' }] } }); assert.equal(r.s, 400);
ok('الموظف ما يسجل انتداب، والمشرف ما يعدّل الفريق ولا جدول العمل عن بعد');

// المهام
const t1 = { id: 't1', no: 'T-0001', title: 'تقرير', to: 'emp', from: 'sup', status: 'new', log: [{ by: 'sup', text: 'أرسل' }] };
r = await call('items', { method: 'POST', tok: emp, body: { key: 'tasks', upserts: [{ ...t1, id: 't0', from: 'emp' }] } }); assert.equal(r.j.denied, true); assert.equal(r.j.value.length, 0);
r = await call('items', { method: 'POST', tok: sup, body: { key: 'tasks', upserts: [{ ...t1, from: 'boss' }] } }); assert.equal(r.j.denied, true);
r = await call('items', { method: 'POST', tok: sup, body: { key: 'tasks', upserts: [t1] } }); assert.equal(r.j.denied, false); assert.equal(r.j.value.length, 1);
ok('المشرف يرسل مهمة باسمه بس، والموظف ما يقدر ينشئ مهام');

r = await call('items', { method: 'POST', tok: emp2, body: { key: 'tasks', upserts: [{ ...t1, status: 'done', response: 'x', log: [...t1.log, {}] }] } }); assert.equal(r.j.denied, true);
r = await call('items', { method: 'POST', tok: emp, body: { key: 'tasks', upserts: [{ ...t1, title: 'غيرت العنوان', status: 'done', log: [...t1.log, {}] }] } }); assert.equal(r.j.denied, true);
r = await call('items', { method: 'POST', tok: emp, body: { key: 'tasks', upserts: [{ ...t1, status: 'closed', log: [...t1.log, {}] }] } }); assert.equal(r.j.denied, true);
r = await call('items', { method: 'POST', tok: emp, body: { key: 'tasks', upserts: [{ ...t1, status: 'done', replyMode: 'notes', response: 'تم الحصر', log: [...t1.log, { by: 'emp', text: 'أنجز' }] }] } });
assert.equal(r.j.denied, false); assert.equal(r.j.value[0].response, 'تم الحصر');
r = await call('items', { method: 'POST', tok: emp, body: { key: 'tasks', deletes: ['t1'] } }); assert.equal(r.j.denied, true); assert.equal(r.j.value.length, 1);
r = await call('items', { method: 'POST', tok: sup, body: { key: 'tasks', upserts: [{ ...r.j.value[0], status: 'closed' }] } }); assert.equal(r.j.denied, false);
ok('الموظف يرد على مهمته بس، وما يغيّر العنوان ولا يعتمد ولا يحذف، والمشرف يعتمد');

// الكائنات: كتابة مشروطة برقم النسخة
r = await call('obj', { method: 'POST', tok: sup, body: { key: 'round', value: { no: 1, order: ['A'] }, ver: null } }); assert.equal(r.s, 200); const v1 = r.j.ver;
r = await call('obj', { method: 'POST', tok: boss, body: { key: 'round', value: { no: 1, order: ['B'] }, ver: null } }); assert.equal(r.s, 409); assert.deepEqual(r.j.value.order, ['A']);
r = await call('obj', { method: 'POST', tok: boss, body: { key: 'round', value: { no: 2, order: ['B'] }, ver: v1 } }); assert.equal(r.s, 200);
ok('القرعة ما تنكتب فوق نسخة أحدث، والجهاز ياخذ آخر نسخة');

// المستخدمون وكلمة المرور
r = await call('users', { method: 'POST', tok: sup, body: { action: 'save', isNew: true, u: 'x1', name: 'x', password: 'Xxxx-2026' } }); assert.equal(r.s, 403);
r = await call('users', { method: 'POST', tok: boss, body: { action: 'save', isNew: true, u: 'reem', name: 'ريم', role: 'viewer', email: 'reem@x.sa', password: 'Reem-2026-pass' } }); assert.equal(r.s, 200);
assert.ok(r.j.users.find((u) => u.u === 'reem' && u.mustChange && u.email === 'reem@x.sa'));
r = await call('users', { method: 'POST', tok: boss, body: { action: 'save', isNew: true, u: 'reem', name: 'ريم', password: 'Reem-2026-pass' } }); assert.equal(r.s, 400);
r = await call('password', { method: 'POST', tok: boss, body: { old: 'bad', new: 'New-Boss-2026' } }); assert.equal(r.s, 400);
r = await call('password', { method: 'POST', tok: boss, body: { old: 'Boss-pass-2026', new: 'New-Boss-2026' } }); assert.equal(r.s, 200); assert.equal(r.j.me.mustChange, false);
r = await call('login', { method: 'POST', body: { u: 'boss', p: 'New-Boss-2026' } }); assert.equal(r.s, 200);
r = await call('users', { method: 'POST', tok: boss, body: { action: 'save', u: 'emp', name: 'الموظف', role: 'viewer', disabled: true } }); assert.equal(r.s, 200);
r = await call('state', { tok: emp }); assert.equal(r.s, 401);
ok('المدير يضيف ويوقف حسابات، وكل واحد يغيّر كلمة مروره، والموقوف ينطرد');

r = await call('logout', { method: 'POST', tok: sup }); assert.equal(r.s, 200);
r = await call('state', { tok: sup }); assert.equal(r.s, 401);
ok('تسجيل الخروج يلغي الجلسة');

// الحسابات المبدئية تنزرع لو ما فيه مستخدمين
env.BOT_KV.del('entidab:users');
r = await call('login', { method: 'POST', body: { u: 'bukhari', p: 'x' } }); assert.equal(r.s, 401);
assert.equal(JSON.parse(env.BOT_KV.m.get('entidab:users')).length, 2);
ok('أول تشغيل يجهّز حسابي المدير');

for (let i = 0; i < 14; i++) r = await worker.fetch(new Request('https://shaheen.test/api/entidab/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' }, body: JSON.stringify({ u: 'boss', p: 'nope' }) }), env, {});
assert.equal(r.status, 429);
ok('تخمين كلمة المرور محدود');

// حسابات الفريق تنضاف مرة وحدة، والمحذوف ما يرجع
{
  env.BOT_KV.del('entidab:seeded:team-2026-12'); env.BOT_KV.del('entidab:seeded:titles-1');
  await worker.fetch(new Request('https://shaheen.test/api/entidab/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '5.5.5.6' }, body: JSON.stringify({ u: 'x', p: 'y' }) }), env, {});
  const all = JSON.parse(env.BOT_KV.m.get('entidab:users'));
  assert.ok(all.find((u) => u.u === 'talbuqami' && u.role === 'viewer' && u.mustChange && u.staffId === 'RPT-01'));
  assert.ok(all.find((u) => u.u === 'malharbi' && u.role === 'supervisor'));
  assert.equal(all.length, 22);
  await env.BOT_KV.put('entidab:users', JSON.stringify(all.filter((u) => u.u !== 'mbanjar')));
  await worker.fetch(new Request('https://shaheen.test/api/entidab/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '5.5.5.5' }, body: JSON.stringify({ u: 'x', p: 'y' }) }), env, {});
  assert.ok(!JSON.parse(env.BOT_KV.m.get('entidab:users')).some((u) => u.u === 'mbanjar'));
  ok('حسابات الفريق تنضاف مرة وحدة، واللي يحذفه المدير ما يرجع');
  const b = JSON.parse(env.BOT_KV.m.get('entidab:users')).find((u) => u.u === 'bukhari');
  assert.equal(b.title, 'مدير الصيانة والبلاغات'); assert.equal(b.name, 'محمد عبدالحميد بخاري');
  ok('المسمى الوظيفي لبخاري وشاهين');
}
console.log(`\nentidab: ${n} passed`);

// نظام الانتداب (Shaheen Solution): node test/entidab.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../lib/app.js';
import { hashPw } from '../lib/saas/core.js';
import webpush from 'web-push';
import { remoteReminders, remoteDay, dailyBackup } from '../lib/entidab.js';

const SENT = []; webpush.sendNotification = async (sub, body) => { SENT.push({ ep: sub.endpoint, ...JSON.parse(body) }); };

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
const PW = { bukhari: await hashPw('Bukhari-seed-pass'), shaheen: await hashPw('Shaheen-seed-pass'), talbuqami: await hashPw('Tahani-seed-pass'), nalali: await hashPw('Nasser-seed-pass') };
const env = { BOT_KV: makeKV(), ADMIN_PASSWORD: 'owner-secret-pass', SESSION_SECRET: 'q'.repeat(40), CRON_SECRET: 'cron-secret', ENTIDAB_PW: JSON.stringify(PW) };
let n = 0, ipn = 0;
const ok = (t) => { n++; console.log('✓ ' + t); };
const call = async (path, { method = 'GET', body, ck, origin, noHdr, ip, e = env } = {}) => {
  ipn++;
  const h = { 'content-type': 'application/json', 'x-forwarded-for': ip || `7.${ipn % 250}.${(ipn >> 8) % 250}.9` };
  if (ck) h.cookie = ck; if (origin) h.origin = origin; if (method !== 'GET' && !noHdr) h['x-ent'] = '1';
  const r = await worker.fetch(new Request('https://shaheen.test/api/entidab/' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), e, {});
  let j = null; try { j = await r.json(); } catch {}
  return { s: r.status, j, sc: r.headers.get('set-cookie') || '' };
};
const login = async (u, p) => { const r = await call('login', { method: 'POST', body: { u, p } }); assert.equal(r.s, 200, u + ' login ' + JSON.stringify(r.j)); return r.sc.split(';')[0]; };
const usersRaw = () => JSON.parse(env.BOT_KV.m.get('entidab:users'));
const saveUsers = (list) => env.BOT_KV.put('entidab:users', JSON.stringify(list));
const setPw = async (u, p) => { const list = usersRaw(); const x = list.find((y) => y.u === u); x.pw = await hashPw(p); x.mustChange = false; await saveUsers(list); };

// ---- التجهيز وكلمات المرور ----
let r = await call('state'); assert.equal(r.s, 401);
r = await call('login', { method: 'POST', body: { u: 'bukhari', p: 'wrong' } }); assert.equal(r.s, 401);
assert.equal(usersRaw().length, 22);
const src = readFileSync(new URL('../lib/entidab.js', import.meta.url), 'utf8');
assert.ok(!/[0-9a-f]{64}/.test(src), 'no password hashes in code');
r = await call('login', { method: 'POST', body: { u: 'BUKHARI', p: 'Bukhari-seed-pass' } }); assert.equal(r.s, 200);
assert.match(r.sc, /^ent_s=[A-Za-z0-9_-]{20,}; Path=\/api\/entidab; HttpOnly; Secure; SameSite=Strict/);
assert.equal(r.j.token, undefined); assert.equal(r.j.me.pw, undefined); assert.equal(r.j.me.title, 'مدير الصيانة والبلاغات');
const boss = r.sc.split(';')[0];
r = await call('login', { method: 'POST', body: { u: 'malharbi', p: 'anything' } }); assert.equal(r.s, 401);
ok('الحسابات تتجهز، كلمات المرور المبدئية من متغير سري مو من الكود، والجلسة كوكي HttpOnly');

// ---- الكتابة من موقع ثاني أو بدون الترويسة ----
r = await call('items', { method: 'POST', ck: boss, origin: 'https://evil.example', body: { key: 'asg', upserts: [] } }); assert.equal(r.s, 403);
r = await call('items', { method: 'POST', ck: boss, noHdr: true, body: { key: 'asg', upserts: [] } }); assert.equal(r.s, 403);
r = await call('state', { ck: 'ent_s=' + 'A'.repeat(40) }); assert.equal(r.s, 401);
ok('الكتابة من موقع ثاني أو بدون ترويسة x-ent مرفوضة، والجلسة المزورة ما تمشي');

// ---- تنظيف البيانات ----
r = await call('items', { method: 'POST', ck: boss, body: { key: 'asg', upserts: [{ id: 'a1', staffId: 'TEC-01', startDate: '2026-12-01', endDate: '2026-12-02', days: 2, location: '<img src=x onerror=alert(1)>', by: 'هاكر', evil: 'x' }] } });
assert.equal(r.s, 200, JSON.stringify(r.j)); const a1 = r.j.value.find((x) => x.id === 'a1');
assert.ok(!/[<>]/.test(a1.location)); assert.equal(a1.evil, undefined); assert.notEqual(a1.by, 'هاكر');
r = await call('items', { method: 'POST', ck: boss, body: { key: 'asg', upserts: [{ id: 'a2', staffId: '<script>', startDate: '2026-12-01', endDate: '2026-12-01' }] } }); assert.equal(r.s, 400);
r = await call('items', { method: 'POST', ck: boss, body: { key: 'asg', upserts: [{ id: 'a3', staffId: 'TEC-01', startDate: '"><svg onload=x>', endDate: '2026-12-01' }] } }); assert.equal(r.s, 400);
r = await call('items', { method: 'POST', ck: boss, body: { key: 'asg', upserts: [{ id: '__proto__' }] } }); assert.equal(r.s, 400);
r = await call('obj', { method: 'POST', ck: boss, body: { key: 'remote', value: { v: 3, days: [1, 9], start: '2026-12-13', members: [{ id: 'X1', name: '<b>x</b>', offset: 1 }], exceptions: { bad: { X1: 2 } } }, ver: null } });
assert.equal(r.s, 200, JSON.stringify(r.j)); assert.deepEqual(r.j.value.days, [1]); assert.ok(!/[<>]/.test(r.j.value.members[0].name)); assert.deepEqual(r.j.value.exceptions, {});
ok('كل حقل ينتظف: الوسوم تنشال، الصيغ الغلط تنرفض، والحقول الغريبة تنحذف، ومين سجّل يكتبه الخادم');

// ---- الصلاحيات ----
await setPw('aaljahmi', 'Sup-pass-2026'); await setPw('amaashi', 'Emp-pass-2026'); await setPw('salshehri', 'Emp2-pass-2026');
const supC = await login('aaljahmi', 'Sup-pass-2026'), emp = await login('amaashi', 'Emp-pass-2026'), emp2 = await login('salshehri', 'Emp2-pass-2026');
r = await call('items', { method: 'POST', ck: emp, body: { key: 'asg', upserts: [] } }); assert.equal(r.s, 403);
r = await call('items', { method: 'POST', ck: supC, body: { key: 'staff', upserts: [] } }); assert.equal(r.s, 403);
r = await call('obj', { method: 'POST', ck: supC, body: { key: 'remote', value: { days: [1], start: '2026-12-13' } } }); assert.equal(r.s, 403);
r = await call('users', { method: 'POST', ck: supC, body: { action: 'save', isNew: true, u: 'x1', name: 'x', password: 'Xxxx-2026' } }); assert.equal(r.s, 403);
r = await call('audit', { ck: supC }); assert.equal(r.s, 403);
ok('الموظف ما يسجل انتداب، والمشرف ما يعدّل الفريق ولا العمل عن بعد ولا المستخدمين ولا يشوف سجل الأمان');

// ---- الموظف يشوف اللي يخصه بس ----
{
  await env.BOT_KV.put('entidab:staff', JSON.stringify([{ id: 'TEC-07', name: 'عبدالرحمن معشي', active: true }, { id: 'TEC-03', name: 'سلطان الشهري', active: true }, { id: 'SUP-02', name: 'خطاب', active: true }]));
  const ul = usersRaw(); ul.find((u) => u.u === 'amaashi').staffId = 'TEC-07'; await saveUsers(ul);
  await env.BOT_KV.put('entidab:asg', JSON.stringify([{ id: 'x1', staffId: 'TEC-07', round: 1, startDate: '2026-11-01', endDate: '2026-11-01' }, { id: 'x2', staffId: 'TEC-03', startDate: '2026-11-05', endDate: '2026-11-06' }]));
  await env.BOT_KV.put('entidab:round', JSON.stringify({ no: 1, order: ['TEC-07', 'TEC-03', 'SUP-02'] }));
  await env.BOT_KV.put('entidab:remote', JSON.stringify({ v: 3, days: [1, 2, 3], start: '2026-12-13', members: [{ id: 'TEC-07', staffId: 'TEC-07', name: 'معشي', offset: 0 }, { id: 'TEC-03', staffId: 'TEC-03', name: 'سلطان', offset: 1 }], exceptions: { '2026-12-13': { 'TEC-07': 4, 'TEC-03': 0 } } }));
  r = await call('state', { ck: emp });
  const d = r.j.data;
  assert.deepEqual(d.asg.map((a) => a.id), ['x1']);
  assert.deepEqual(d.staff.map((x) => x.id), ['TEC-07']);
  assert.equal(d.round.order, undefined); assert.equal(d.round.next, false); assert.equal(d.round.doneThisRound, true);
  assert.deepEqual(d.remote.members.map((m) => m.id), ['TEC-07']); assert.deepEqual(d.remote.exceptions, { '2026-12-13': { 'TEC-07': 4 } });
  assert.ok(!r.j.users.some((u) => u.u === 'salshehri'));                       // زملاؤه ما يطلعون
  const ul2 = usersRaw(); ul2.find((u) => u.u === 'salshehri').staffId = 'TEC-03'; await saveUsers(ul2);
  r = await call('state', { ck: emp2 }); assert.equal(r.j.data.round.next, true); assert.deepEqual(r.j.data.asg.map((a) => a.id), ['x2']);
  r = await call('state', { ck: supC }); assert.equal(r.j.data.asg.length, 2); assert.equal(r.j.data.round.order.length, 3);   // المشرف يشوف الكل
  await env.BOT_KV.put('entidab:asg', '[]'); await env.BOT_KV.put('entidab:round', JSON.stringify({ no: 1, order: [] }));
  ok('الموظف يشوف انتداباته ويومه عن بعد بس، ويعرف إذا الدور الجاي عليه، والمشرف والمدير يشوفون الكل');
}

// ---- المهام ----
const t1 = { id: 't1', no: 'T-0001', title: 'تقرير', to: 'amaashi', from: 'aaljahmi', status: 'new', log: [{ by: 'aaljahmi', text: 'أرسل' }] };
r = await call('items', { method: 'POST', ck: emp, body: { key: 'tasks', upserts: [{ ...t1, id: 't0', from: 'amaashi' }] } }); assert.equal(r.j.denied, true);
r = await call('items', { method: 'POST', ck: supC, body: { key: 'tasks', upserts: [{ ...t1, from: 'bukhari' }] } }); assert.equal(r.j.denied, false); assert.equal(r.j.value.find((x) => x.id === 't1').from, 'aaljahmi');
r = await call('state', { ck: emp2 }); assert.equal(r.j.data.tasks.length, 0);
r = await call('state', { ck: emp }); assert.equal(r.j.data.tasks.length, 1);
assert.ok(!r.j.users.some((u) => u.u === 'salshehri'));
r = await call('items', { method: 'POST', ck: emp2, body: { key: 'tasks', upserts: [{ ...t1, status: 'done', response: 'x', log: [...t1.log, {}] }] } }); assert.equal(r.j.denied, true);
r = await call('items', { method: 'POST', ck: emp, body: { key: 'tasks', upserts: [{ ...t1, title: 'غيرت', status: 'done', log: [...t1.log, {}] }] } }); assert.equal(r.j.denied, true);
r = await call('items', { method: 'POST', ck: emp, body: { key: 'tasks', upserts: [{ ...t1, status: 'done', replyMode: 'notes', response: 'تم الحصر', log: [...t1.log, { by: 'amaashi', text: 'أنجز' }] }] } });
assert.equal(r.j.denied, false);
r = await call('items', { method: 'POST', ck: emp, body: { key: 'tasks', deletes: ['t1'] } }); assert.equal(r.j.denied, true);
ok('الموظف يشوف ويرد على مهمته بس، والمشرف يرسل باسمه بس، وما أحد يشوف مهام غيره');

// ---- الجلسات ----
r = await call('password', { method: 'POST', ck: emp, body: { old: 'bad', new: 'New-Emp-2026' } }); assert.equal(r.s, 400);
const empOther = await login('amaashi', 'Emp-pass-2026');
r = await call('password', { method: 'POST', ck: emp, body: { old: 'Emp-pass-2026', new: 'New-Emp-2026' } }); assert.equal(r.s, 200, JSON.stringify(r.j));
const empNew = r.sc.split(';')[0];
r = await call('state', { ck: empOther }); assert.equal(r.s, 401);
r = await call('state', { ck: emp }); assert.equal(r.s, 401);
r = await call('state', { ck: empNew }); assert.equal(r.s, 200);
r = await call('users', { method: 'POST', ck: boss, body: { action: 'save', u: 'salshehri', name: 'سلطان', role: 'viewer', disabled: true } }); assert.equal(r.s, 200, JSON.stringify(r.j));
r = await call('state', { ck: emp2 }); assert.equal(r.s, 401);
r = await call('logout', { method: 'POST', ck: supC }); assert.equal(r.s, 200);
r = await call('state', { ck: supC }); assert.equal(r.s, 401);
ok('تغيير كلمة المرور يطرد الأجهزة الثانية، والإيقاف والخروج يلغون الجلسة');

r = await call('audit', { ck: boss }); assert.equal(r.s, 200);
const acts = new Set(r.j.log.map((e) => e.act));
assert.ok(acts.has('login_fail') && acts.has('password_change') && acts.has('user_edit'), [...acts].join(','));
ok('سجل الأمان يحفظ الدخول الفاشل وتغيير كلمات المرور وتعديل الحسابات');

for (let i = 0; i < 14; i++) r = await call('login', { method: 'POST', ip: '1.2.3.4', body: { u: 'bukhari', p: 'nope' } });
assert.equal(r.s, 429);
for (let i = 0; i < 22; i++) r = await call('login', { method: 'POST', body: { u: 'nalali', p: 'nope' } });
assert.equal(r.s, 429);
ok('تخمين كلمة المرور محدود لكل جهاز ولكل حساب');

// ---- الإشعارات ----
await setPw('talbuqami', 'Tah-2026-pass');
const tah = await login('talbuqami', 'Tah-2026-pass');
r = await call('push/sub', { method: 'POST', ck: tah, body: { sub: { endpoint: 'https://evil.example/x', keys: { p256dh: 'a', auth: 'b' } } } }); assert.equal(r.s, 400);
r = await call('push/sub', { method: 'POST', ck: tah, body: { sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'p', auth: 'a' } } } }); assert.equal(r.s, 200);
SENT.length = 0; r = await call('push/test', { method: 'POST', ck: tah }); assert.equal(r.j.sent, 1);
ok('الموظف يفعّل الإشعارات، وما ينقبل عنوان إشعارات غريب');

const remote = { v: 3, days: [1, 2, 3], start: '2026-12-13', exceptions: {}, members: [{ id: 'RPT-01', name: 'تهاني عاضه البقمي', staffId: 'RPT-01', offset: 1 }] };
await env.BOT_KV.put('entidab:remote', JSON.stringify(remote));
assert.equal(remoteDay(remote, remote.members[0], new Date(Date.UTC(2026, 11, 15))), 2);
assert.equal(remoteDay(remote, remote.members[0], new Date(Date.UTC(2026, 11, 8))), null);
SENT.length = 0;
assert.equal(await remoteReminders(env.BOT_KV, Date.UTC(2026, 11, 14, 15)), 1); assert.match(SENT[0].title, /عن بعد بكرا/);
assert.equal(await remoteReminders(env.BOT_KV, Date.UTC(2026, 11, 15, 15)), 0);
r = await call('cron'); assert.equal(r.s, 403);
ok('تذكير العمل عن بعد يوصل لصاحبه بس قبل يومه بيوم، والتشغيل اليومي محمي');

// إشعار من المدير
r = await call('push/send', { method: 'POST', ck: tah, body: { title: 'x', body: 'y', to: 'all' } }); assert.equal(r.s, 403);
r = await call('push/send', { method: 'POST', ck: boss, body: { title: '', body: 'y', to: 'all' } }); assert.equal(r.s, 400);
SENT.length = 0;
r = await call('push/send', { method: 'POST', ck: boss, body: { title: 'اجتماع', body: 'الساعة 10 في المكتب', to: ['talbuqami', 'evil<'] } });
assert.equal(r.s, 200); assert.equal(r.j.to, 1); assert.equal(SENT.length, 1); assert.equal(SENT[0].title, 'اجتماع');
r = await call('push/who', { ck: boss }); assert.deepEqual(r.j.users, ['talbuqami']);
ok('مدير النظام بس يرسل إشعار للكل أو لأشخاص يختارهم، ويعرف مين مفعّل الإشعارات');

// النسخ الاحتياطي
const id = await dailyBackup(env.BOT_KV, Date.UTC(2026, 11, 8, 15));
assert.equal(id, '2026-12-08');
r = await call('backups', { ck: tah }); assert.equal(r.s, 403);
r = await call('backups', { ck: boss }); assert.equal(r.j.list[0].id, '2026-12-08'); assert.ok(r.j.list[0].n.users >= 20);
const before = JSON.parse(env.BOT_KV.m.get('entidab:asg'));
await env.BOT_KV.put('entidab:asg', '[]');                                    // كأن أحد مسح الانتدابات بالغلط
r = await call('restore', { method: 'POST', ck: boss, body: { id: '2026-12-08' } }); assert.equal(r.s, 200, JSON.stringify(r.j));
assert.equal(JSON.parse(env.BOT_KV.m.get('entidab:asg')).length, before.length);
r = await call('state', { ck: boss }); assert.equal(r.s, 200);                 // المدير ما ينطرد
r = await call('state', { ck: tah }); assert.equal(r.s, 401);                  // الباقي يسجلون دخول من جديد
const dl = await worker.fetch(new Request('https://shaheen.test/api/entidab/backup', { headers: { cookie: boss } }), env, {});
assert.match(dl.headers.get('content-disposition'), /attachment/); const file = await dl.json(); assert.equal(file.app, 'shaheen-solution');
file.data.users = file.data.users.filter((u) => u.role !== 'admin');
r = await call('restore', { method: 'POST', ck: boss, body: { backup: file } }); assert.equal(r.s, 400);
r = await call('restore', { method: 'POST', ck: boss, body: { backup: { data: { asg: [{ id: 'q', staffId: '<x>' }] } } } }); assert.equal(r.s, 400);
r = await call('backups', { ck: boss }); assert.ok(r.j.list.some((x) => x.id.startsWith('pre-restore-')));
ok('نسخة يومية تلقائية، تنزيل ملف، واسترجاع يحفظ نسخة قبله وما يقفل المدير برا');
const tah2 = await login('talbuqami', 'Tah-2026-pass');

// تقارير العمل عن بعد
{
  await setPw('mbanjar', 'Maher-2026-pass');
  const mah = await login('mbanjar', 'Maher-2026-pass'), tah3 = await login('talbuqami', 'Tah-2026-pass');
  for (const [c, e] of [[boss, 'b1'], [mah, 'm1']]) assert.equal((await call('push/sub', { method: 'POST', ck: c, body: { sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/' + e, keys: { p256dh: 'p', auth: 'a' } } } })).s, 200);
  const rep = { id: 'r1', u: 'bukhari', date: '2026-12-15', acts: ['visit', 'letter', 'hack'], details: 'زرت محطة الليث المتنقلة <script>', imgs: ['x'], status: 'approved' };
  SENT.length = 0;
  r = await call('items', { method: 'POST', ck: mah, body: { key: 'reports', upserts: [rep] } });
  assert.equal(r.j.denied, false); const saved = r.j.value.find((x) => x.id === 'r1');
  assert.equal(saved.u, 'mbanjar'); assert.equal(saved.status, 'pending'); assert.deepEqual(saved.acts, ['visit', 'letter']); assert.equal(saved.imgs, undefined); assert.ok(!/[<>]/.test(saved.details));
  assert.ok(SENT.some((x) => /تقرير عمل عن بعد من ماهر/.test(x.title)), JSON.stringify(SENT));
  r = await call('state', { ck: tah3 }); assert.equal((r.j.data.reports || []).length, 0);     // زميله ما يشوفه
  r = await call('img', { method: 'POST', ck: mah, body: { data: 'x' } }); assert.equal(r.s, 404);       // ما فيه رفع صور
  // المدير يرجّعه بملاحظة، وما يقدر يغيّر محتواه
  r = await call('items', { method: 'POST', ck: boss, body: { key: 'reports', upserts: [{ ...saved, details: 'غيرته', status: 'approved' }] } }); assert.equal(r.j.denied, true);
  SENT.length = 0;
  r = await call('items', { method: 'POST', ck: boss, body: { key: 'reports', upserts: [{ ...saved, status: 'returned', note: 'أرفق صورة الخطاب' }] } });
  assert.equal(r.j.denied, false); assert.ok(SENT.some((x) => /رجع لك للتعديل/.test(x.title)));
  // الموظف يعدّل ويرجع "بانتظار الاعتماد"، والمدير يعتمد
  r = await call('items', { method: 'POST', ck: mah, body: { key: 'reports', upserts: [{ ...saved, details: 'زرت المحطة وأرفقت الخطاب', status: 'approved' }] } });
  assert.equal(r.j.value.find((x) => x.id === 'r1').status, 'pending');
  const cur = r.j.value.find((x) => x.id === 'r1');
  SENT.length = 0;
  r = await call('items', { method: 'POST', ck: boss, body: { key: 'reports', upserts: [{ ...cur, status: 'approved', note: '' }] } });
  const ap = r.j.value.find((x) => x.id === 'r1'); assert.equal(ap.status, 'approved'); assert.equal(ap.reviewBy, 'bukhari');
  assert.ok(SENT.some((x) => /تم اعتماد تقريرك/.test(x.title)));
  r = await call('items', { method: 'POST', ck: mah, body: { key: 'reports', upserts: [{ ...ap, details: 'بعد الاعتماد' }] } }); assert.equal(r.j.denied, true);
  r = await call('items', { method: 'POST', ck: mah, body: { key: 'reports', deletes: ['r1'] } }); assert.equal(r.j.denied, true);
  ok('تقرير العمل عن بعد (نص بس): الموظف يرفع، يوصل المدير، يعتمد أو يرجّع، وزميله ما يشوفه');
}

await env.BOT_KV.put('entidab:staff', JSON.stringify([{ id: 'TEC-01', name: 'أ', active: true }, { id: 'RPT-01', name: 'تهاني', active: true }]));
await env.BOT_KV.put('entidab:round', JSON.stringify({ no: 1, order: ['TEC-01', 'RPT-01'] }));
SENT.length = 0;
r = await call('items', { method: 'POST', ck: boss, body: { key: 'asg', upserts: [{ id: 'z1', staffId: 'TEC-01', round: 1, startDate: '2026-12-01', endDate: '2026-12-01' }] } });
assert.equal(r.s, 200); assert.ok(SENT.some((x) => /الانتداب الجاي عليك/.test(x.title)), JSON.stringify(SENT));
ok('اللي عليه الدور الجاي يجيه إشعار');

{
  const kv2 = makeKV(), e2 = { ...env, BOT_KV: kv2 };
  await kv2.put('entidab:seeded:team-2026-12', '1'); await kv2.put('entidab:seeded:titles-1', '1');
  await kv2.put('entidab:users', JSON.stringify([{ u: 'nalali', name: 'ناصر', role: 'viewer', mustChange: true, pw: await hashPw('OLD1-2345') }, { u: 'talbuqami', name: 'تهاني', role: 'viewer', mustChange: false, pw: await hashPw('Mine-2026-x') }]));
  assert.equal((await call('login', { method: 'POST', e: e2, body: { u: 'nalali', p: 'OLD1-2345' } })).s, 401);
  assert.equal((await call('login', { method: 'POST', e: e2, body: { u: 'nalali', p: 'Nasser-seed-pass' } })).s, 200);
  assert.equal((await call('login', { method: 'POST', e: e2, body: { u: 'talbuqami', p: 'Mine-2026-x' } })).s, 200);
  ok('كلمات المرور المبدئية القديمة تتبدل بالجديدة الأقوى، واللي غيّر كلمته ما يتأثر');
}

console.log(`\nentidab: ${n} passed`);

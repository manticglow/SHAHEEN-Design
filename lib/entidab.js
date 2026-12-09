// نظام الانتداب (Shaheen Solution) — الصيانة والبلاغات: /entidab
// الواجهة ثابتة في /entidab/، والبيانات المشتركة هنا عبر /api/entidab/*
// التخزين: جدول kv نفسه بمفاتيح entidab:* ، والكتابة مشروطة (compare-and-swap) عشان ما يمسح جهاز تعديل جهاز ثاني
// الحماية:
// - الجلسة في كوكي HttpOnly + SameSite=Strict (ما يقدر سكربت في الصفحة يقراها)، وكل طلب كتابة لازم من نفس الموقع وفيه ترويسة x-ent
// - كلمات المرور PBKDF2، والمبدئية ما تنحفظ في الكود (تجي من متغير ENTIDAB_PW في Vercel)
// - تغيير كلمة المرور أو إيقاف الحساب يطرد كل الأجهزة (رقم نسخة الجلسة sv)
// - كل بيانات جاية من الجهاز تنتظف حقل حقل (أنواع وأطوال وصيغ)، والحقول الغريبة تنشال
// - الموظف ما يشوف إلا مهامه، والإيميلات تظهر بس للي يحتاجها
// - محاولات الدخول محدودة لكل جهاز ولكل اسم مستخدم، وسجل أمان للمدير
import { json, hashPw, checkPw, limited, str, text, int, BAD_KEYS, randomCode, sha256 } from './saas/core.js';
import { sameOrigin } from './cms.js';
import webpush from 'web-push';
import { vapid } from './push.js';

const P = 'entidab:';
const SESSION_DAYS = 30;
const COOKIE = 'ent_s';
const ROLES = ['admin', 'supervisor', 'editor', 'viewer'];
const ITEM_KEYS = { staff: 2000, asg: 20000, tasks: 20000, reports: 20000 };   // أقصى عدد عناصر
const OBJ_KEYS = ['round', 'remote'];

// الحسابات الأولى. كلمات المرور المبدئية (مشفّرة) في متغير ENTIDAB_PW بـ Vercel، مو في الكود
const SEED_ADMINS = [
  { u: 'bukhari', name: 'محمد عبدالحميد بخاري', title: 'مدير الصيانة والبلاغات', role: 'admin', staffId: null },
  { u: 'shaheen', name: 'عبدالرحمن فهد شاهين', title: 'مدير النظام · فني صيانة', role: 'admin', staffId: 'TEC-02' },
];
const T_SUP = 'مشرف صيانة', T_TEC = 'فني صيانة';
const SEED_TEAM = [
  ['malharbi', 'محمد عبد المحسن الحربي', 'supervisor', 'SUP-01', T_SUP], ['kalthaqafi', 'خطاب سالم الثقفي', 'supervisor', 'SUP-02', T_SUP],
  ['aaljahmi', 'عبد الرحمن محمد الجهمي', 'supervisor', 'SUP-03', T_SUP], ['salharbi', 'سلطان طارش الحربي', 'supervisor', 'SUP-04', T_SUP],
  ['salsaiari', 'صالح عمرو الصيعري', 'supervisor', 'SUP-05', T_SUP], ['rbukhari', 'رضوان عبد الحميد بخاري', 'supervisor', 'SUP-06', T_SUP],
  ['amaashi', 'عبد الرحمن محسن معشي', 'viewer', 'TEC-01', T_TEC], ['salshehri', 'سلطان عبد الله الشهري', 'viewer', 'TEC-03', T_TEC],
  ['zalnakhli', 'زهير أحمد النخلي', 'viewer', 'TEC-04', T_TEC], ['mhazazi', 'منصور محمد هزازي', 'viewer', 'TEC-05', T_TEC],
  ['malhuraiqi', 'مهند حمد الحريقي', 'viewer', 'TEC-06', T_TEC], ['falsulaimi', 'فهد سالم الصليمي', 'viewer', 'TEC-07', T_TEC],
  ['mfallatah', 'محمد تاسع فلاته', 'viewer', 'TEC-08', T_TEC], ['nalali', 'ناصر محمد العلي', 'viewer', 'TEC-09', T_TEC],
  ['kalqahtani', 'خالد سعيد القحطاني', 'viewer', 'TEC-10', T_TEC], ['talbuqami', 'تهاني عاضه البقمي', 'viewer', 'RPT-01', 'أخصائية بلاغات', 'f'],
  ['mbanjar', 'ماهر عزمي بنجر', 'viewer', 'RPT-02', 'أخصائي بلاغات'], ['asabai', 'علي عيسى سبعي', 'viewer', null, ''],
  ['salghamdi', 'صالح عبدالله الغامدي', 'viewer', null, ''], ['aalmajnouni', 'عبدالله محمد المجنوني', 'viewer', null, ''],
].map(([u, name, role, staffId, title, g]) => ({ u, name, role, staffId, title, ...(g ? { g } : {}) }));
const seedPw = (env) => { try { const o = JSON.parse((env && env.ENTIDAB_PW) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };

const ipOf = (r) => (r.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'x';
const err = (m, s = 400, h = {}) => json2({ error: m }, s, h);
const json2 = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra } });
const cookieHdr = (tok, maxAge) => `${COOKIE}=${tok}; Path=/api/entidab; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const STAFFY = ['admin', 'supervisor'];
// اللي يشوفه المستخدم عن غيره: الإيميل يظهر بس للمدير والمشرف، أو إيميل المدراء والمشرفين (عشان الموظف يرد عليهم)، أو إيميله هو
const pub = (u, me) => ({ u: u.u, name: u.name, role: u.role, title: u.title || '', g: u.g || '', staffId: u.staffId || null, disabled: !!u.disabled, mustChange: !!u.mustChange,
  email: !me || STAFFY.includes(me.role) || me.u === u.u || STAFFY.includes(u.role) ? (u.email || '') : '' });

async function readVer(kv, k) {
  if (kv.getVer) { const r = await kv.getVer(P + k); return { value: r.value ? JSON.parse(r.value) : null, ver: r.ver }; }
  const v = await kv.get(P + k); const o = v ? JSON.parse(v) : null; return { value: o, ver: o ? String(kv.__ver && kv.__ver[P + k] || '') : null };
}
// تعديل ذرّي: نقرأ، نطبّق، ونكتب بس لو ما أحد كتب بعدنا، وإلا نعيد
async function cas(kv, k, fn) {
  for (let i = 0; i < 8; i++) {
    const { value, ver } = await readVer(kv, k);
    const next = fn(value);
    if (next === undefined) return { value, ver };
    const s = JSON.stringify(next);
    if (s.length > 1_500_000) throw Object.assign(new Error('البيانات كبيرة جداً'), { code: 413 });
    if (kv.putIf) { if (await kv.putIf(P + k, s, ver)) { const r = await readVer(kv, k); return r; } }
    else { await kv.put(P + k, s); kv.__ver = kv.__ver || {}; kv.__ver[P + k] = String(Date.now()) + i; return { value: next, ver: kv.__ver[P + k] }; }
    await new Promise((ok) => setTimeout(ok, 15 + Math.random() * 40 * (i + 1)));
  }
  throw Object.assign(new Error('النظام مشغول، جرّب مرة ثانية'), { code: 503 });
}

// المستخدمون + التجهيز لمرة وحدة (كل خطوة لها علامة ما تتكرر بعدها)
async function users(kv, env) {
  let { value } = await readVer(kv, 'users');
  if (!env) return Array.isArray(value) ? value : [];
  const PW = seedPw(env);
  if (!Array.isArray(value) || !value.length) {
    value = (await cas(kv, 'users', (cur) => (Array.isArray(cur) && cur.length ? undefined
      : SEED_ADMINS.map((a) => ({ ...a, email: '', mustChange: true, sv: 0, pw: PW[a.u] || null }))))).value;
  }
  if (!(await kv.get(P + 'seeded:team-2026-12'))) {
    value = (await cas(kv, 'users', (cur) => {
      const list = (cur || []).slice();
      for (const t of SEED_TEAM) if (!list.some((x) => x.u === t.u)) list.push({ ...t, email: '', mustChange: true, sv: 0, pw: PW[t.u] || null });
      return list;
    })).value;
    await kv.put(P + 'seeded:team-2026-12', '1');
  }
  if (!(await kv.get(P + 'seeded:titles-1'))) {
    const T = Object.fromEntries(SEED_ADMINS.map((a) => [a.u, a]));
    value = (await cas(kv, 'users', (cur) => (cur || []).map((x) => (T[x.u] && !x.title ? { ...x, name: T[x.u].name, title: T[x.u].title } : x)))).value;
    await kv.put(P + 'seeded:titles-1', '1');
  }
  // دفعة أولى من كلمات المرور كانت ضعيفة: اللي ما دخل للحين تتبدل كلمته بالجديدة الأقوى، ونضيف المسميات
  if (!(await kv.get(P + 'seeded:rotate-1'))) {
    const T = Object.fromEntries(SEED_TEAM.map((t) => [t.u, t]));
    value = (await cas(kv, 'users', (cur) => (cur || []).map((x) => {
      if (!T[x.u]) return x;
      const y = { ...x, title: x.title || T[x.u].title, ...(T[x.u].g && !x.g ? { g: T[x.u].g } : {}) };
      if (x.mustChange && PW[x.u]) { y.pw = PW[x.u]; y.sv = (x.sv || 0) + 1; }
      return y;
    }))).value;
    await kv.put(P + 'seeded:rotate-1', '1');
  }
  return value;
}
async function audit(kv, me, act, extra = {}) {
  try {
    const e = { at: new Date().toISOString(), u: me ? me.u || me : '', act, ...extra };
    await cas(kv, 'audit', (cur) => [e, ...(Array.isArray(cur) ? cur : [])].slice(0, 400));
  } catch (x) { console.log('entidab audit failed', String(x)); }
}
function readCookie(request) {
  const c = request.headers.get('cookie') || '';
  const m = c.split(/;\s*/).find((x) => x.startsWith(COOKIE + '='));
  return m ? m.slice(COOKIE.length + 1) : '';
}
async function session(request, kv, env) {
  const tok = readCookie(request);
  if (!/^[A-Za-z0-9]{40}$/.test(tok)) return null;
  const th = await sha256(tok);
  const s = await kv.get(P + 'sess:' + th, 'json');
  if (!s || !s.u || !(s.exp > Date.now())) return null;
  const u = (await users(kv, env)).find((x) => x.u === s.u && !x.disabled);
  if (!u || (u.sv || 0) !== (s.sv || 0)) return null;
  return { ...u, tokHash: th };
}
async function newSession(kv, u) {
  const tok = randomCode(40, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
  await kv.put(P + 'sess:' + await sha256(tok), JSON.stringify({ u: u.u, sv: u.sv || 0, exp: Date.now() + SESSION_DAYS * 864e5 }), { expirationTtl: SESSION_DAYS * 86400 });
  return cookieHdr(tok, SESSION_DAYS * 86400);
}
const can = {
  items: (me, key) => key === 'staff' ? me.role === 'admin' : key === 'asg' ? ['admin', 'supervisor', 'editor'].includes(me.role) : key === 'tasks' || key === 'reports',
  obj: (me, key) => key === 'remote' ? me.role === 'admin' : ['admin', 'supervisor', 'editor'].includes(me.role),
};
const TASK_ASSIGNEE_FIELDS = ['status', 'replyMode', 'response', 'respondedAt', 'log'];
function checkTask(me, prev, next) {
  if (me.role === 'admin') return true;
  if (!prev) return me.role === 'supervisor' && next && next.from === me.u;
  if (!next) return prev.from === me.u && prev.status === 'cancelled';
  if (prev.from === me.u && me.role === 'supervisor') return next.from === me.u && next.to === prev.to;
  if (prev.to === me.u) {
    for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) if (!TASK_ASSIGNEE_FIELDS.includes(k) && JSON.stringify(prev[k]) !== JSON.stringify(next[k])) return false;
    return ['progress', 'done'].includes(next.status) && (next.log || []).length >= (prev.log || []).length;
  }
  return false;
}
const visibleTasks = (me, list) => (me.role === 'admin' ? list : list.filter((t) => t.to === me.u || t.from === me.u));
// تقارير العمل عن بعد: الموظف يرفع ويعدّل تقريره لين يُعتمد، والمدير يعتمد أو يرجّع
const REPORT_BODY = ['date', 'acts', 'details'];
const REPORT_REVIEW = ['status', 'reviewBy', 'reviewAt', 'note'];
function checkReport(me, prev, next) {
  if (!prev) return !!next && next.u === me.u && next.status === 'pending';
  if (!next) return me.role === 'admin' || (prev.u === me.u && prev.status !== 'approved');
  const changed = (k) => JSON.stringify(prev[k]) !== JSON.stringify(next[k]);
  if (next.u !== prev.u) return false;
  if (me.role === 'admin' && prev.u !== me.u) return !REPORT_BODY.some(changed) && ['approved', 'returned', 'pending'].includes(next.status);
  if (prev.u === me.u) return prev.status !== 'approved' && next.status === 'pending' && !['reviewBy', 'reviewAt'].some(changed);
  return false;
}
const visibleReports = (me, list) => (me.role === 'admin' ? list : list.filter((r) => r.u === me.u));
const REPORT_ACTS = ['visit', 'letter', 'follow', 'meeting', 'report', 'other'];

// ---------- تنظيف البيانات الجاية من الجهاز ----------
const RE_ID = /^[A-Za-z0-9_.-]{1,48}$/, RE_UN = /^[a-z0-9._-]{3,40}$/, RE_DATE = /^\d{4}-\d{2}-\d{2}$/, RE_ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z?)?$/;
const vId = (v) => (typeof v === 'string' && RE_ID.test(v) ? v : null);
const vUn = (v) => (typeof v === 'string' && RE_UN.test(v) ? v : null);
const vDate = (v) => (typeof v === 'string' && RE_DATE.test(v) ? v : null);
const vIso = (v) => (typeof v === 'string' && RE_ISO.test(v) ? v : null);
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const drop = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === '') delete o[k]; return o; };
const SANITIZE = {
  staff: (o) => {
    const x = { id: vId(o.id), name: str(o.name, 80), role: oneOf(o.role, ['sup', 'tec', 'rpt'], 'tec'), team: str(o.team, 80), active: o.active !== false };
    return x.id && x.name ? drop(x) : null;
  },
  asg: (o) => {
    const x = { id: vId(o.id), staffId: vId(o.staffId), startDate: vDate(o.startDate), endDate: vDate(o.endDate), days: int(o.days, 1, 366),
      location: str(o.location, 200), reason: text(o.reason, 1000), recordedAt: vDate(o.recordedAt) || undefined, createdAt: vIso(o.createdAt) || undefined,
      by: str(o.by, 80), editedBy: str(o.editedBy, 80), editedAt: vIso(o.editedAt) || undefined, priorityId: vId(o.priorityId) || undefined,
      followed: typeof o.followed === 'boolean' ? o.followed : undefined, overrideReason: text(o.overrideReason, 300),
      round: Number.isInteger(o.round) && o.round > 0 && o.round < 1e6 ? o.round : undefined };
    return x.id && x.staffId && x.startDate && x.endDate && x.endDate >= x.startDate ? drop(x) : null;
  },
  tasks: (o) => {
    const x = { id: vId(o.id), no: typeof o.no === 'string' && /^T-\d{1,7}$/.test(o.no) ? o.no : undefined, title: str(o.title, 160), details: text(o.details, 4000),
      to: vUn(o.to), from: vUn(o.from), priority: oneOf(o.priority, ['normal', 'high', 'urgent'], 'normal'), due: vDate(o.due) || undefined,
      wantMode: oneOf(o.wantMode, ['any', 'email', 'notes'], 'any'), status: oneOf(o.status, ['new', 'progress', 'done', 'closed', 'cancelled'], 'new'),
      createdAt: vIso(o.createdAt) || undefined, replyMode: oneOf(o.replyMode, ['email', 'notes'], undefined), response: text(o.response, 4000), respondedAt: vIso(o.respondedAt) || undefined,
      log: (Array.isArray(o.log) ? o.log : []).slice(-200).map((l) => drop({ at: vIso(l && l.at) || undefined, by: vUn(l && l.by) || undefined, text: str(l && l.text, 300) })) };
    return x.id && x.title && x.to && x.from ? drop(x) : null;
  },
  round: (o) => {
    const order = [...new Set((Array.isArray(o.order) ? o.order : []).map(vId).filter(Boolean))].slice(0, 2000);
    const x = { no: int(o.no, 1, 1e6), order, startedAt: vIso(o.startedAt) || undefined,
      log: (Array.isArray(o.log) ? o.log : []).slice(-100).map((l) => drop({ at: vIso(l && l.at) || undefined, by: str(l && l.by, 80), act: str(l && l.act, 20) })) };
    return drop(x);
  },
  remote: (o) => {
    const days = [...new Set((Array.isArray(o.days) ? o.days : []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 4))].sort();
    if (!days.length || !vDate(o.start)) return null;
    const members = (Array.isArray(o.members) ? o.members : []).slice(0, 500).map((m) => m && drop({ id: vId(m.id), name: str(m.name, 80), staffId: vId(m.staffId) || undefined, title: str(m.title, 60), offset: int(m.offset, 0, 6) })).filter((m) => m && m.id && m.name);
    const exceptions = {};
    for (const [wk, map] of Object.entries(o.exceptions && typeof o.exceptions === 'object' ? o.exceptions : {}).slice(-520)) {
      if (!vDate(wk) || !map || typeof map !== 'object') continue;
      const e = {}; for (const [mid, d] of Object.entries(map).slice(0, 500)) if (vId(mid) && Number.isInteger(d) && d >= 0 && d <= 4) e[mid] = d;
      if (Object.keys(e).length) exceptions[wk] = e;
    }
    return { v: int(o.v, 1, 99), days, start: o.start, members, exceptions };
  },
  reports: (o) => {
    const acts = [...new Set((Array.isArray(o.acts) ? o.acts : []).filter((a) => REPORT_ACTS.includes(a)))];
    const x = { id: vId(o.id), u: vUn(o.u), date: vDate(o.date), acts, details: text(o.details, 3000),
      status: oneOf(o.status, ['pending', 'approved', 'returned'], 'pending'), createdAt: vIso(o.createdAt) || undefined, editedAt: vIso(o.editedAt) || undefined,
      reviewBy: vUn(o.reviewBy) || undefined, reviewAt: vIso(o.reviewAt) || undefined, note: text(o.note, 1000) };
    return x.id && x.u && x.date && (acts.length || x.details) ? drop(x) : null;
  },
};
function cleanItem(key, o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const s = JSON.stringify(o);
  if (s.length > 40000 || BAD_KEYS.test(s)) return null;
  return SANITIZE[key](o);
}

// ---------- إشعارات الجوال (Web Push) ----------
const PUSH_HOSTS = /^https:\/\/(fcm\.googleapis\.com|[a-z0-9.-]*\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]*\.notify\.windows\.com|[a-z0-9.-]*\.push\.services\.mozilla\.com)\//i;
const validSub = (x) => x && typeof x.endpoint === 'string' && x.endpoint.length < 800 && PUSH_HOSTS.test(x.endpoint) && x.keys && typeof x.keys.p256dh === 'string' && typeof x.keys.auth === 'string' && x.keys.p256dh.length < 200 && x.keys.auth.length < 100;
export async function pushTo(kv, users, payload) {
  const want = new Set(users.filter(Boolean)); if (!want.size) return 0;
  const { value } = await readVer(kv, 'push'); const list = Array.isArray(value) ? value : [];
  const targets = list.filter((x) => want.has(x.u)); if (!targets.length) return 0;
  const v = await vapid(kv);
  const opts = { vapidDetails: { subject: 'https://shaheendesign.sa', publicKey: v.publicKey, privateKey: v.privateKey }, TTL: 60 * 60 * 24, urgency: 'high', timeout: 6000 };
  const body = JSON.stringify({ url: '/entidab/', ...payload });
  const dead = []; let sent = 0;
  await Promise.all(targets.map((x) => webpush.sendNotification(x.sub, body, opts).then(() => { sent++; }, (e) => { if (e && (e.statusCode === 404 || e.statusCode === 410)) dead.push(x.sub.endpoint); else console.log('entidab push failed', e && e.statusCode); })));
  if (dead.length) await cas(kv, 'push', (cur) => (cur || []).filter((x) => !dead.includes(x.sub.endpoint)));
  return sent;
}
const DAY = 864e5;
const ksaDate = (t) => { const d = new Date(t + 3 * 3600e3); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };
const isoD = (d) => d.toISOString().slice(0, 10);
const mod = (n, m) => ((n % m) + m) % m;
const WD = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
// يوم العمل عن بعد لكل شخص بنفس منطق الواجهة
export function remoteDay(c, m, day) {
  const sunday = new Date(day.getTime() - day.getUTCDay() * DAY), wk = isoD(sunday);
  const ex = c.exceptions && c.exceptions[wk] && c.exceptions[wk][m.id];
  if (ex !== undefined && ex !== null) return ex;
  const w = Math.round((sunday - Date.parse(c.start + 'T00:00:00Z')) / (7 * DAY));
  if (w < 0 || !Array.isArray(c.days) || !c.days.length) return null;
  return c.days[mod(m.offset + w, c.days.length)];
}
const userOfMember = (users, m) => users.find((u) => !u.disabled && ((m.staffId && u.staffId === m.staffId) || u.name === m.name));
// تذكير مساءً: عملك عن بعد بكرا
export async function remoteReminders(kv, now = Date.now()) {
  const c = (await readVer(kv, 'remote')).value; if (!c || !Array.isArray(c.members)) return 0;
  const tomorrow = new Date(ksaDate(now).getTime() + DAY), wd = tomorrow.getUTCDay();
  if (wd === 5 || wd === 6) return 0;
  const us = await users(kv); const to = [];
  for (const m of c.members) if (remoteDay(c, m, tomorrow) === wd) { const u = userOfMember(us, m); if (u) to.push(u.u); }
  return pushTo(kv, to, { title: 'عملك عن بعد بكرا', body: `تذكير: بكرا ${WD[wd]} ${tomorrow.getUTCDate()}/${tomorrow.getUTCMonth() + 1} يومك عن بعد.`, tag: 'remote-' + isoD(tomorrow) });
}
// صاحب الدور الجاي في القرعة (بنفس منطق الواجهة)
// الموظف (viewer) يشوف اللي يخصه بس: انتداباته، يومه عن بعد، وهل الدور الجاي عليه
function pickFrom(round, staff, list) {
  if (!round || !Array.isArray(round.order) || !Array.isArray(staff)) return null;
  const act = new Set(staff.filter((x) => x.active !== false).map((x) => x.id));
  const done = new Set((list || []).filter((a) => a.round === round.no).map((a) => a.staffId));
  const id = round.order.find((x) => act.has(x) && !done.has(x));
  return id ? { no: round.no, id, done } : { no: round.no, id: null, done };
}
function myStaffId(me, staff) {
  if (me.staffId) return me.staffId;
  const s = (staff || []).find((x) => x.name === me.name);
  return s ? s.id : null;
}
function scopeData(me, data) {
  if (me.role !== 'viewer') return data;
  const sid = myStaffId(me, data.staff);
  const p = pickFrom(data.round, data.staff, data.asg);
  const out = { ...data };
  out.asg = (data.asg || []).filter((a) => sid && a.staffId === sid);
  out.staff = (data.staff || []).filter((x) => sid && x.id === sid);
  out.round = { no: (data.round && data.round.no) || 1, viewer: true, next: !!(p && sid && p.id === sid), doneThisRound: !!(p && sid && p.done.has(sid)) };
  if (data.remote && Array.isArray(data.remote.members)) {
    const mine = data.remote.members.filter((m) => sid && (m.staffId === sid || m.id === sid));
    const ids = new Set(mine.map((m) => m.id)), ex = {};
    for (const [wk, v] of Object.entries(data.remote.exceptions || {})) for (const [id, d] of Object.entries(v || {})) if (ids.has(id)) (ex[wk] = ex[wk] || {})[id] = d;
    out.remote = { ...data.remote, members: mine, exceptions: ex };
  }
  return out;
}
const visibleUsers = (me, list) => (me.role !== 'viewer' ? list : list.filter((u) => u.u === me.u || u.role === 'admin' || u.role === 'supervisor'));

async function currentPick(kv) {
  const [r, st, asg] = await Promise.all([readVer(kv, 'round'), readVer(kv, 'staff'), readVer(kv, 'asg')]);
  const round = r.value, staff = st.value, list = asg.value || [];
  if (!round || !Array.isArray(round.order) || !Array.isArray(staff)) return null;
  const act = new Set(staff.filter((x) => x.active !== false).map((x) => x.id));
  const done = new Set(list.filter((a) => a.round === round.no).map((a) => a.staffId));
  const id = round.order.find((x) => act.has(x) && !done.has(x));
  return id ? { no: round.no, id, name: (staff.find((x) => x.id === id) || {}).name } : null;
}
async function notifyPick(kv) {
  try {
    const p = await currentPick(kv); if (!p) return;
    const key = p.no + ':' + p.id;
    if ((await kv.get(P + 'lastpick')) === key) return;
    await kv.put(P + 'lastpick', key);
    const to = (await users(kv)).filter((u) => !u.disabled && u.staffId === p.id).map((u) => u.u);
    await pushTo(kv, to, { title: 'الانتداب الجاي عليك', body: 'قرعة النظام اختارتك للانتداب القادم. جهّز نفسك.', tag: 'pick' });
  } catch (e) { console.log('notifyPick failed', String(e)); }
}


// ---------- تقارير العمل عن بعد (نص فقط، بدون صور للسرية) ----------
const ACT_NAME = { visit: 'زيارة محطات', letter: 'خطاب', follow: 'متابعة', meeting: 'اجتماع', report: 'تقرير / بلاغ', other: 'أخرى' };
const reportLine = (r) => [(r.acts || []).map((a) => ACT_NAME[a]).join('، '), String(r.details || '').slice(0, 90)].filter(Boolean).join(' · ') || ('يوم ' + r.date);
// ---------- النسخ الاحتياطي ----------
// نسخة تلقائية كل يوم (تنحفظ ٣٠ يوم) + تنزيل واسترجاع من المدير
const BK_KEYS = ['users', 'staff', 'asg', 'tasks', 'reports', 'round', 'remote'];
const BK_DAYS = 30;
async function snapshot(kv) {
  const data = {};
  for (const k of BK_KEYS) data[k] = (await readVer(kv, k)).value ?? null;
  return { app: 'shaheen-solution', v: 1, at: new Date().toISOString(), data };
}
const bkCounts = (d) => ({ users: (d.users || []).length, staff: (d.staff || []).length, asg: (d.asg || []).length, tasks: (d.tasks || []).length, reports: (d.reports || []).length });
export async function dailyBackup(kv, now = Date.now(), tag) {
  const snap = await snapshot(kv), id = tag || isoD(ksaDate(now));
  const raw = JSON.stringify(snap);
  await kv.put(P + 'backup:' + id, raw, { expirationTtl: BK_DAYS * 86400 });
  const cutoff = isoD(new Date(ksaDate(now).getTime() - BK_DAYS * DAY));
  await cas(kv, 'backups', (cur) => [{ id, at: snap.at, size: raw.length, n: bkCounts(snap.data) }, ...(cur || []).filter((x) => x.id !== id && x.id.slice(0, 10) >= cutoff)].slice(0, 60));
  return id;
}
const cleanUser = (o) => {
  if (!o || typeof o !== 'object' || !vUn(o.u)) return null;
  const pw = o.pw && typeof o.pw.salt === 'string' && typeof o.pw.hash === 'string' && o.pw.salt.length < 100 && o.pw.hash.length < 200 ? { salt: o.pw.salt, hash: o.pw.hash } : null;
  return drop({ u: o.u, name: str(o.name, 80) || o.u, title: str(o.title, 60), role: ROLES.includes(o.role) ? o.role : 'viewer', email: str(o.email, 120),
    staffId: vId(o.staffId) || null, disabled: !!o.disabled, mustChange: !!o.mustChange, sv: int(o.sv, 0, 1e6), g: o.g === 'f' ? 'f' : undefined, pw });
};
function cleanBackup(d) {
  if (!d || typeof d !== 'object') return null;
  const out = {};
  if (Array.isArray(d.users)) out.users = d.users.map(cleanUser).filter(Boolean);
  for (const k of Object.keys(ITEM_KEYS)) if (Array.isArray(d[k])) out[k] = d[k].slice(0, ITEM_KEYS[k]).map((o) => cleanItem(k, o)).filter(Boolean);
  for (const k of OBJ_KEYS) if (d[k] && typeof d[k] === 'object') { const c = cleanItem(k, d[k]); if (c) out[k] = c; }
  for (const k of Object.keys(out)) if (Array.isArray(d[k]) && out[k].length < d[k].length * 0.9) return null; // ملف معطوب: ما نسترجع نص بيانات
  return Object.keys(out).length ? out : null;
}
async function restore(kv, me, data) {
  await dailyBackup(kv, Date.now(), 'pre-restore-' + new Date().toISOString().slice(0, 16).replace(':', ''));
  for (const k of Object.keys(data)) {
    if (k === 'users') {
      // المدير اللي يسترجع يبقى حسابه زي ما هو عشان ما يقفل على نفسه، والباقي يرجعون يسجلون دخول
      await cas(kv, 'users', (cur) => {
        const meNow = (cur || []).find((x) => x.u === me.u);
        const list = data.users.filter((x) => x.u !== me.u).map((x) => ({ ...x, sv: (x.sv || 0) + 1000 }));
        return meNow ? [meNow, ...list] : list;
      });
    } else await cas(kv, k, () => data[k]);
  }
}

export async function handleEntidab(request, env, url) {
  const kv = env.BOT_KV, path = url.pathname.replace(/^\/api\/entidab\/?/, ''), m = request.method;
  if (m !== 'GET') {
    // كتابة: لازم من نفس الموقع ومع ترويسة خاصة (النماذج من مواقع ثانية ما تقدر تضيفها)
    if (!sameOrigin(request) || request.headers.get('x-ent') !== '1') return err('origin', 403);
  }
  let body = {};
  if (m === 'POST') { try { const t = await request.text(); if (t.length > 1_600_000) return err('كبير جداً', 413); body = t ? JSON.parse(t) : {}; } catch { return err('طلب غير صحيح'); } }
  if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
  try {
    if (path === 'cron' && m === 'GET') {
      const secret = String(env.CRON_SECRET || '');
      if (!secret || request.headers.get('authorization') !== 'Bearer ' + secret) return err('forbidden', 403);
      let bk = null; try { bk = await dailyBackup(kv); } catch (e) { console.log('entidab backup failed', String(e)); }
      return json2({ remote: await remoteReminders(kv), backup: bk });
    }
    if (path === 'login' && m === 'POST') {
      const u = str(body.u, 40).toLowerCase(), p = String(body.p || '').slice(0, 200), ip = ipOf(request);
      if (await limited(kv, 'ent:' + ip, 12, 15 * 60e3, Date.now())) return err('محاولات كثيرة، انتظر ربع ساعة', 429);
      if (await limited(kv, 'entu:' + u, 20, 60 * 60e3, Date.now())) return err('محاولات كثيرة على هالحساب، انتظر ساعة', 429);
      const rec = (await users(kv, env)).find((x) => x.u === u && !x.disabled);
      const ok = await checkPw(p, rec && rec.pw ? rec.pw : { salt: 'x'.repeat(16), hash: 'x' }); // نفس الوقت حتى لو الحساب مو موجود
      if (!rec || !rec.pw || !ok) { await audit(kv, u || '?', 'login_fail', { ip }); return err('اسم المستخدم أو كلمة المرور غير صحيحة', 401); }
      await audit(kv, rec, 'login', { ip });
      return json2({ me: pub(rec, rec) }, 200, { 'set-cookie': await newSession(kv, rec) });
    }
    const me = await session(request, kv, env);
    if (!me) return err('سجّل دخول', 401, { 'set-cookie': cookieHdr('', 0) });
    if (path === 'logout' && m === 'POST') {
      await kv.put(P + 'sess:' + me.tokHash, '{}', { expirationTtl: 60 });
      return json2({ ok: true }, 200, { 'set-cookie': cookieHdr('', 0) });
    }
    if (path === 'state' && m === 'GET') {
      const data = {}, vers = {};
      for (const k of [...Object.keys(ITEM_KEYS), ...OBJ_KEYS]) { const r = await readVer(kv, k); data[k] = r.value; vers[k] = r.ver; }
      if (Array.isArray(data.tasks)) data.tasks = visibleTasks(me, data.tasks);
      if (Array.isArray(data.reports)) data.reports = visibleReports(me, data.reports);
      return json2({ me: pub(me, me), users: visibleUsers(me, await users(kv, env)).map((u) => pub(u, me)), data: scopeData(me, data), vers, at: Date.now() });
    }
    if (path === 'audit' && m === 'GET') {
      if (me.role !== 'admin') return err('ما عندك صلاحية', 403);
      return json2({ log: ((await readVer(kv, 'audit')).value || []).slice(0, 200) });
    }
    if (path === 'push/key' && m === 'GET') return json2({ key: (await vapid(kv)).publicKey });
    if (path === 'push/sub' && m === 'POST') {
      const sub = body.sub; if (!validSub(sub)) return err('اشتراك غير صالح');
      const clean = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
      await cas(kv, 'push', (cur) => [{ u: me.u, sub: clean, at: new Date().toISOString() }, ...(cur || []).filter((x) => x.sub.endpoint !== clean.endpoint)].slice(0, 300));
      return json2({ ok: true });
    }
    if (path === 'push/unsub' && m === 'POST') {
      await cas(kv, 'push', (cur) => (cur || []).filter((x) => !(x.sub.endpoint === body.endpoint && x.u === me.u)));
      return json2({ ok: true });
    }
    if (path === 'push/test' && m === 'POST') {
      if (await limited(kv, 'entpt:' + me.u, 10, 60 * 60e3, Date.now())) return err('كثير، جرّب بعد شوي', 429);
      const n = await pushTo(kv, [me.u], { title: 'Shaheen Solution', body: 'الإشعارات شغالة على هذا الجهاز.', tag: 'test' });
      return json2({ sent: n });
    }
    if (path === 'push/send' && m === 'POST') {
      if (me.role !== 'admin') return err('ما عندك صلاحية', 403);
      const title = str(body.title, 80), msg = text(body.body, 300);
      if (!title || !msg) return err('اكتب العنوان والنص');
      if (await limited(kv, 'entps:' + me.u, 30, 60 * 60e3, Date.now())) return err('أرسلت كثير، جرّب بعد شوي', 429);
      const all = (await users(kv)).filter((u) => !u.disabled).map((u) => u.u);
      const to = body.to === 'all' ? all : (Array.isArray(body.to) ? body.to.map(vUn).filter((u) => u && all.includes(u)) : []);
      if (!to.length) return err('اختر المستلمين');
      const sent = await pushTo(kv, to, { title, body: msg, tag: 'admin-' + Date.now() });
      await audit(kv, me, 'push_send', { n: to.length });
      return json2({ sent, to: to.length });
    }
    if (path === 'push/who' && m === 'GET') {
      if (me.role !== 'admin') return err('ما عندك صلاحية', 403);
      return json2({ users: [...new Set(((await readVer(kv, 'push')).value || []).map((x) => x.u))] });
    }
    if (path === 'backups' && m === 'GET') {
      if (me.role !== 'admin') return err('ما عندك صلاحية', 403);
      return json2({ list: (await readVer(kv, 'backups')).value || [], keepDays: BK_DAYS });
    }
    if (path === 'backup' && m === 'GET') {
      if (me.role !== 'admin') return err('ما عندك صلاحية', 403);
      const id = url.searchParams.get('id');
      let snap;
      if (id) { const raw = await kv.get(P + 'backup:' + id); if (!raw) return err('النسخة غير موجودة', 404); snap = JSON.parse(raw); }
      else snap = await snapshot(kv);
      await audit(kv, me, 'backup_download', { target: id || 'now' });
      const name = 'shaheen-solution-backup-' + (id || new Date().toISOString().slice(0, 10)).replace(/[^\w.-]/g, '') + '.json';
      return new Response(JSON.stringify(snap), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': `attachment; filename="${name}"`, 'x-content-type-options': 'nosniff' } });
    }
    if (path === 'backup/now' && m === 'POST') {
      if (me.role !== 'admin') return err('ما عندك صلاحية', 403);
      const id = await dailyBackup(kv, Date.now(), 'manual-' + new Date().toISOString().slice(0, 16).replace(':', ''));
      await audit(kv, me, 'backup_make', { target: id });
      return json2({ id, list: (await readVer(kv, 'backups')).value || [] });
    }
    if (path === 'restore' && m === 'POST') {
      if (me.role !== 'admin') return err('ما عندك صلاحية', 403);
      if (await limited(kv, 'entrs:' + me.u, 6, 60 * 60e3, Date.now())) return err('كثير، جرّب بعد شوي', 429);
      let src = null;
      if (typeof body.id === 'string') { const raw = await kv.get(P + 'backup:' + body.id.slice(0, 80)); if (!raw) return err('النسخة غير موجودة', 404); src = JSON.parse(raw).data; }
      else if (body.backup && typeof body.backup === 'object' && body.backup.app === 'shaheen-solution') src = body.backup.data;
      const data = cleanBackup(src);
      if (!data) return err('ملف النسخة غير صالح');
      if (data.users && !data.users.some((u) => u.role === 'admin')) return err('النسخة ما فيها مدير نظام');
      await restore(kv, me, data);
      await audit(kv, me, 'restore', { target: typeof body.id === 'string' ? body.id.slice(0, 80) : 'file' });
      return json2({ ok: true, n: bkCounts(data) });
    }
    if (path === 'items' && m === 'POST') {
      const key = body.key; if (!own(ITEM_KEYS, key)) return err('مفتاح غير معروف');
      if (!can.items(me, key)) return err('ما عندك صلاحية', 403);
      const raw = Array.isArray(body.upserts) ? body.upserts.slice(0, 2000) : [];
      const ups = raw.map((o) => cleanItem(key, o));
      if (ups.some((x) => !x)) return err('عنصر غير صالح');
      const dels = (Array.isArray(body.deletes) ? body.deletes : []).filter((x) => typeof x === 'string').slice(0, 500);
      let denied = false; const events = []; let removed = 0;
      const nowIso = new Date().toISOString();
      const r = await cas(kv, key, (cur) => {
        events.length = 0; denied = false; removed = 0;
        const list = Array.isArray(cur) ? cur.slice() : [];
        const idx = new Map(list.map((x, i) => [x.id, i]));
        for (const it0 of ups) {
          const i = idx.get(it0.id), prev = i == null ? null : list[i];
          let it = it0;
          // الخادم هو اللي يكتب مين سجّل ومتى (ما ينقبل من الجهاز)
          if (key === 'asg') it = prev ? { ...it, by: prev.by, createdAt: prev.createdAt, recordedAt: prev.recordedAt, editedBy: me.name, editedAt: nowIso } : { ...it, by: me.name, createdAt: it.createdAt || nowIso, editedBy: undefined, editedAt: undefined };
          if (key === 'tasks' && !prev && me.role !== 'admin') it = { ...it, from: me.u };
          if (key === 'tasks' && prev) it = { ...it, createdAt: prev.createdAt, no: prev.no };
          if (key === 'reports') {
            if (!prev) it = { ...it, u: me.u, status: 'pending', createdAt: nowIso, reviewBy: undefined, reviewAt: undefined, note: undefined };
            else if (me.role === 'admin' && prev.u !== me.u) it = { ...it, u: prev.u, createdAt: prev.createdAt, editedAt: prev.editedAt, reviewBy: me.u, reviewAt: nowIso };
            else it = { ...it, u: prev.u, createdAt: prev.createdAt, editedAt: nowIso, reviewBy: prev.reviewBy, reviewAt: prev.reviewAt, status: 'pending' };
          }
          it = drop(it);
          if (key === 'tasks' && !checkTask(me, prev, it)) { denied = true; continue; }
          if (key === 'reports' && !checkReport(me, prev, it)) { denied = true; continue; }
          if (key === 'reports' && (!prev || (prev.u === me.u && prev.status === 'returned'))) events.push({ admins: true, title: (prev ? 'تقرير معدّل من ' : 'تقرير عمل عن بعد من ') + me.name, body: reportLine(it), tag: 'rep-' + it.id, url: '/entidab/#reports' });
          if (key === 'reports' && prev && prev.u !== me.u && prev.status !== it.status && it.status !== 'pending') events.push({ to: it.u, title: it.status === 'approved' ? 'تم اعتماد تقريرك' : 'تقريرك رجع لك للتعديل', body: (it.note ? it.note : 'تقرير يوم ' + it.date).slice(0, 140), tag: 'rep-' + it.id, url: '/entidab/#reports' });
          if (key === 'tasks' && !prev) events.push({ to: it.to, title: 'مهمة جديدة من ' + me.name, body: String(it.title || '').slice(0, 120), tag: 'task-' + it.id });
          if (key === 'tasks' && prev && prev.status !== 'done' && it.status === 'done' && it.from !== me.u) events.push({ to: it.from, title: 'تم الرد على المهمة', body: me.name + ': ' + String(it.title || '').slice(0, 100), tag: 'task-' + it.id });
          if (i == null) { idx.set(it.id, list.length); list.push(it); } else list[i] = it;
        }
        const dropIds = new Set();
        for (const id of dels) { const i = idx.get(id); if (i == null) continue; if (key === 'tasks' && !checkTask(me, list[i], null)) { denied = true; continue; } if (key === 'reports' && !checkReport(me, list[i], null)) { denied = true; continue; } dropIds.add(id); }
        removed = dropIds.size;
        const out = list.filter((x) => !dropIds.has(x.id));
        if (out.length > ITEM_KEYS[key]) throw Object.assign(new Error('وصلت الحد الأعلى'), { code: 413 });
        return out;
      });
      let admins = null;
      for (const e of events) {
        try {
          if (e.admins) admins = admins || (await users(kv)).filter((u) => u.role === 'admin' && !u.disabled && u.u !== me.u).map((u) => u.u);
          await pushTo(kv, e.admins ? admins : [e.to], { title: e.title, body: e.body, tag: e.tag, ...(e.url ? { url: e.url } : {}) });
        } catch (x) { console.log('push failed', String(x)); }
      }
      if (removed && key !== 'tasks' && key !== 'reports') await audit(kv, me, 'delete_' + key, { n: removed });
      if (key === 'asg' || key === 'staff') await notifyPick(kv);
      const value = key === 'tasks' ? visibleTasks(me, r.value || []) : key === 'reports' ? visibleReports(me, r.value || []) : (r.value || []);
      return json2({ value, ver: r.ver, denied });
    }
    if (path === 'obj' && m === 'POST') {
      const key = body.key; if (!OBJ_KEYS.includes(key)) return err('مفتاح غير معروف');
      if (!can.obj(me, key)) return err('ما عندك صلاحية', 403);
      const v0 = body.value; const s0 = JSON.stringify(v0 ?? null);
      if (!v0 || typeof v0 !== 'object' || Array.isArray(v0) || s0.length > 300000 || BAD_KEYS.test(s0)) return err('قيمة غير صالحة');
      const v = SANITIZE[key](v0); if (!v) return err('قيمة غير صالحة');
      const s = JSON.stringify(v);
      const cur = await readVer(kv, key);
      if ((cur.ver || null) !== (body.ver || null)) return json2({ conflict: true, value: cur.value, ver: cur.ver }, 409);
      const r = await cas(kv, key, (c) => (JSON.stringify(c) === JSON.stringify(cur.value) ? v : undefined));
      if (JSON.stringify(r.value) !== s) return json2({ conflict: true, value: r.value, ver: r.ver }, 409);
      if (key === 'round') await notifyPick(kv);
      return json2({ value: r.value, ver: r.ver });
    }
    if (path === 'password' && m === 'POST') {
      const nw = String(body.new || '');
      if (nw.length < 8 || nw.length > 200) return err('كلمة المرور 8 أحرف على الأقل');
      if (await limited(kv, 'entpw:' + me.u, 10, 60 * 60e3, Date.now())) return err('محاولات كثيرة، انتظر ساعة', 429);
      if (!(await checkPw(String(body.old || ''), me.pw))) return err('كلمة المرور الحالية غير صحيحة', 400);
      if (nw === String(body.old || '')) return err('اختر كلمة مرور جديدة غير الحالية');
      const rec = await hashPw(nw);
      const r = await cas(kv, 'users', (cur) => cur.map((x) => (x.u === me.u ? { ...x, pw: rec, mustChange: false, sv: (x.sv || 0) + 1 } : x)));
      const fresh = r.value.find((x) => x.u === me.u);
      await audit(kv, me, 'password_change');
      // كل الأجهزة الثانية تنطرد، وهذا الجهاز ياخذ جلسة جديدة
      return json2({ me: pub(fresh, fresh) }, 200, { 'set-cookie': await newSession(kv, fresh) });
    }
    if (path === 'users' && m === 'POST') {
      if (me.role !== 'admin') return err('ما عندك صلاحية', 403);
      const act = body.action, u = str(body.u, 40).toLowerCase();
      if (act === 'delete') {
        if (u === me.u) return err('ما تقدر تحذف نفسك');
        const r = await cas(kv, 'users', (cur) => cur.filter((x) => x.u !== u));
        await audit(kv, me, 'user_delete', { target: u });
        return json2({ users: r.value.map((x) => pub(x, me)) });
      }
      if (act !== 'save') return err('عملية غير معروفة');
      const title = str(body.title, 60), name = str(body.name, 60), role = ROLES.includes(body.role) ? body.role : 'viewer', email = str(body.email, 120);
      const staffId = body.staffId ? vId(body.staffId) : null, pw = body.password ? String(body.password) : '';
      if (!name) return err('أدخل الاسم');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err('البريد الإلكتروني غير صحيح');
      if (pw && (pw.length < 8 || pw.length > 200)) return err('كلمة المرور 8 أحرف على الأقل');
      const rec = pw ? await hashPw(pw) : null;
      let bad = '';
      const r = await cas(kv, 'users', (cur) => {
        bad = '';
        const list = cur.slice(), i = list.findIndex((x) => x.u === u);
        if (body.isNew) {
          if (!RE_UN.test(u)) { bad = 'اسم الدخول: حروف إنجليزية وأرقام، 3 على الأقل'; return undefined; }
          if (i >= 0) { bad = 'اسم الدخول مستخدم'; return undefined; }
          if (!rec) { bad = 'أدخل كلمة المرور'; return undefined; }
          list.push({ u, name, title, role, email, staffId, disabled: false, mustChange: true, sv: 0, pw: rec });
        } else {
          if (i < 0) { bad = 'المستخدم غير موجود'; return undefined; }
          const x = { ...list[i], name, title, email, staffId };
          if (u !== me.u) {
            if (x.role !== role || !!x.disabled !== !!body.disabled) x.sv = (x.sv || 0) + 1; // تغيير الصلاحية أو الإيقاف يطرد أجهزته
            x.role = role; x.disabled = !!body.disabled;
          }
          if (rec) { x.pw = rec; x.mustChange = u !== me.u; x.sv = (x.sv || 0) + 1; }
          list[i] = x;
        }
        return list;
      });
      if (bad) return err(bad);
      await audit(kv, me, body.isNew ? 'user_create' : (pw ? 'user_reset' : 'user_edit'), { target: u });
      return json2({ users: r.value.map((x) => pub(x, me)) });
    }
    return err('غير موجود', 404);
  } catch (e) {
    if (e && e.code) return err(e.message, e.code);
    throw e;
  }
}
function own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }

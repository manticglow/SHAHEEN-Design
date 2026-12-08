// نظام الانتداب — الصيانة والبلاغات: /entidab
// الواجهة ثابتة في /entidab/، والبيانات المشتركة هنا عبر /api/entidab/*
// التخزين: جدول kv نفسه بمفاتيح entidab:* ، والكتابة مشروطة (compare-and-swap) عشان ما يمسح جهاز تعديل جهاز ثاني
import { json, hashPw, checkPw, limited, str, text, BAD_KEYS, randomCode, sha256 } from './saas/core.js';
import { sameOrigin } from './cms.js';

const P = 'entidab:';
const SESSION_DAYS = 30;
const ROLES = ['admin', 'supervisor', 'editor', 'viewer'];
const ITEM_KEYS = { staff: 2000, asg: 20000, tasks: 20000 };   // أقصى عدد عناصر
const OBJ_KEYS = ['round', 'remote'];
// الحسابات الأولى (كلمة المرور المبدئية تتغير إجبارياً أول دخول)
const SEED_USERS = [
  { u: 'bukhari', name: 'محمد بخاري', role: 'admin', email: '', staffId: null, mustChange: true, pw: {"salt": "D7YXTMF58QD57MLK", "hash": "A4X9Zc0qzjxGT6Lp_MCWkkUtkIf8u3TwUBFRjrW-JWY"} },
  { u: 'shaheen', name: 'عبدالرحمن شاهين', role: 'admin', email: '', staffId: null, mustChange: true, pw: {"salt": "GMXDRFCFVNP4KPUH", "hash": "Af-6snfsx_tDwnf2TmWuJ4pRQeeUYyM9CYtx4SsXUEk"} },
];

const pub = (u) => ({ u: u.u, name: u.name, role: u.role, email: u.email || '', staffId: u.staffId || null, disabled: !!u.disabled, mustChange: !!u.mustChange });
const ipOf = (r) => (r.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'x';
const err = (m, s = 400) => json({ error: m }, s);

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
async function users(kv) {
  const { value } = await readVer(kv, 'users');
  if (Array.isArray(value) && value.length) return value;
  const r = await cas(kv, 'users', (cur) => (Array.isArray(cur) && cur.length ? undefined : SEED_USERS));
  return r.value;
}
async function session(request, kv) {
  const tok = request.headers.get('x-ent-token') || '';
  if (!/^[A-Za-z0-9]{40}$/.test(tok)) return null;
  const s = await kv.get(P + 'sess:' + await sha256(tok), 'json');
  if (!s || !s.u || !(s.exp > Date.now())) return null;
  const u = (await users(kv)).find((x) => x.u === s.u && !x.disabled);
  return u ? { ...u, tokHash: await sha256(tok) } : null;
}
const can = {
  items: (me, key) => key === 'staff' ? me.role === 'admin' : key === 'asg' ? ['admin', 'supervisor', 'editor'].includes(me.role) : key === 'tasks',
  obj: (me, key) => key === 'remote' ? me.role === 'admin' : ['admin', 'supervisor', 'editor'].includes(me.role),
};
const TASK_ASSIGNEE_FIELDS = ['status', 'replyMode', 'response', 'respondedAt', 'log'];
function checkTask(me, prev, next) {
  if (me.role === 'admin') return true;
  if (!prev) return me.role === 'supervisor' && next && next.from === me.u;
  if (!next) return prev.from === me.u && prev.status === 'cancelled';
  if (prev.from === me.u && me.role === 'supervisor') return next.from === me.u;
  if (prev.to === me.u) {
    for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) if (!TASK_ASSIGNEE_FIELDS.includes(k) && JSON.stringify(prev[k]) !== JSON.stringify(next[k])) return false;
    return ['progress', 'done'].includes(next.status) && (next.log || []).length >= (prev.log || []).length;
  }
  return false;
}
function cleanItem(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const s = JSON.stringify(o);
  if (s.length > 40000 || BAD_KEYS.test(s)) return null;
  if (typeof o.id !== 'string' || !/^[A-Za-z0-9_.-]{1,48}$/.test(o.id)) return null;
  return JSON.parse(s);
}

export async function handleEntidab(request, env, url) {
  const kv = env.BOT_KV, path = url.pathname.replace(/^\/api\/entidab\/?/, ''), m = request.method;
  if (m !== 'GET' && !sameOrigin(request)) return err('origin', 403);
  let body = {};
  if (m === 'POST') { try { const t = await request.text(); if (t.length > 1_600_000) return err('كبير جداً', 413); body = t ? JSON.parse(t) : {}; } catch { return err('طلب غير صحيح'); } }
  try {
    if (path === 'login' && m === 'POST') {
      const u = str(body.u, 40).toLowerCase(), p = String(body.p || '').slice(0, 200);
      if (await limited(kv, 'ent:' + ipOf(request), 12, 15 * 60e3, Date.now())) return err('محاولات كثيرة، انتظر ربع ساعة', 429);
      const rec = (await users(kv)).find((x) => x.u === u && !x.disabled);
      if (!rec || !(await checkPw(p, rec.pw))) return err('اسم المستخدم أو كلمة المرور غير صحيحة', 401);
      const tok = randomCode(40, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789');
      await kv.put(P + 'sess:' + await sha256(tok), JSON.stringify({ u: rec.u, exp: Date.now() + SESSION_DAYS * 864e5 }), { expirationTtl: SESSION_DAYS * 86400 });
      return json({ token: tok, me: pub(rec) });
    }
    const me = await session(request, kv);
    if (!me) return err('سجّل دخول', 401);
    if (path === 'logout' && m === 'POST') { await kv.put(P + 'sess:' + me.tokHash, '{}', { expirationTtl: 60 }); return json({ ok: true }); }
    if (path === 'state' && m === 'GET') {
      const data = {}, vers = {};
      for (const k of [...Object.keys(ITEM_KEYS), ...OBJ_KEYS]) { const r = await readVer(kv, k); data[k] = r.value; vers[k] = r.ver; }
      return json({ me: pub(me), users: (await users(kv)).map(pub), data, vers, at: Date.now() });
    }
    if (path === 'items' && m === 'POST') {
      const key = body.key; if (!own(ITEM_KEYS, key)) return err('مفتاح غير معروف');
      if (!can.items(me, key)) return err('ما عندك صلاحية', 403);
      const ups = (Array.isArray(body.upserts) ? body.upserts : []).map(cleanItem);
      if (ups.some((x) => !x)) return err('عنصر غير صالح');
      const dels = (Array.isArray(body.deletes) ? body.deletes : []).filter((x) => typeof x === 'string').slice(0, 500);
      let denied = false;
      const r = await cas(kv, key, (cur) => {
        const list = Array.isArray(cur) ? cur.slice() : [];
        const idx = new Map(list.map((x, i) => [x.id, i]));
        for (const it of ups) {
          const i = idx.get(it.id), prev = i == null ? null : list[i];
          if (key === 'tasks' && !checkTask(me, prev, it)) { denied = true; continue; }
          if (i == null) { idx.set(it.id, list.length); list.push(it); } else list[i] = it;
        }
        const drop = new Set();
        for (const id of dels) { const i = idx.get(id); if (i == null) continue; if (key === 'tasks' && !checkTask(me, list[i], null)) { denied = true; continue; } drop.add(id); }
        const out = list.filter((x) => !drop.has(x.id));
        if (out.length > ITEM_KEYS[key]) throw Object.assign(new Error('وصلت الحد الأعلى'), { code: 413 });
        return out;
      });
      return json({ value: r.value || [], ver: r.ver, denied });
    }
    if (path === 'obj' && m === 'POST') {
      const key = body.key; if (!OBJ_KEYS.includes(key)) return err('مفتاح غير معروف');
      if (!can.obj(me, key)) return err('ما عندك صلاحية', 403);
      const v = body.value; const s = JSON.stringify(v ?? null);
      if (!v || typeof v !== 'object' || s.length > 300000 || BAD_KEYS.test(s)) return err('قيمة غير صالحة');
      const cur = await readVer(kv, key);
      if ((cur.ver || null) !== (body.ver || null)) return json({ conflict: true, value: cur.value, ver: cur.ver }, 409);
      const r = await cas(kv, key, (c) => (JSON.stringify(c) === JSON.stringify(cur.value) ? v : undefined));
      if (JSON.stringify(r.value) !== s) return json({ conflict: true, value: r.value, ver: r.ver }, 409);
      return json({ value: r.value, ver: r.ver });
    }
    if (path === 'password' && m === 'POST') {
      const nw = String(body.new || '');
      if (nw.length < 8 || nw.length > 200) return err('كلمة المرور 8 أحرف على الأقل');
      if (!(await checkPw(String(body.old || ''), me.pw))) return err('كلمة المرور الحالية غير صحيحة', 400);
      const rec = await hashPw(nw);
      const r = await cas(kv, 'users', (cur) => cur.map((x) => (x.u === me.u ? { ...x, pw: rec, mustChange: false } : x)));
      return json({ me: pub(r.value.find((x) => x.u === me.u)) });
    }
    if (path === 'users' && m === 'POST') {
      if (me.role !== 'admin') return err('ما عندك صلاحية', 403);
      const act = body.action, u = str(body.u, 40).toLowerCase();
      if (act === 'delete') {
        if (u === me.u) return err('ما تقدر تحذف نفسك');
        const r = await cas(kv, 'users', (cur) => cur.filter((x) => x.u !== u));
        return json({ users: r.value.map(pub) });
      }
      if (act !== 'save') return err('عملية غير معروفة');
      const name = str(body.name, 60), role = ROLES.includes(body.role) ? body.role : 'viewer', email = str(body.email, 120);
      const staffId = body.staffId ? str(body.staffId, 40) : null, pw = body.password ? String(body.password) : '';
      if (!name) return err('أدخل الاسم');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err('البريد الإلكتروني غير صحيح');
      if (pw && (pw.length < 8 || pw.length > 200)) return err('كلمة المرور 8 أحرف على الأقل');
      const rec = pw ? await hashPw(pw) : null;
      let bad = '';
      const r = await cas(kv, 'users', (cur) => {
        const list = cur.slice(), i = list.findIndex((x) => x.u === u);
        if (body.isNew) {
          if (!/^[a-z0-9._-]{3,40}$/.test(u)) { bad = 'اسم الدخول: حروف إنجليزية وأرقام، 3 على الأقل'; return undefined; }
          if (i >= 0) { bad = 'اسم الدخول مستخدم'; return undefined; }
          if (!rec) { bad = 'أدخل كلمة المرور'; return undefined; }
          list.push({ u, name, role, email, staffId, disabled: false, mustChange: true, pw: rec });
        } else {
          if (i < 0) { bad = 'المستخدم غير موجود'; return undefined; }
          const x = { ...list[i], name, email, staffId };
          if (u !== me.u) { x.role = role; x.disabled = !!body.disabled; }
          if (rec) { x.pw = rec; x.mustChange = u !== me.u; }
          list[i] = x;
        }
        return list;
      });
      if (bad) return err(bad);
      return json({ users: r.value.map(pub) });
    }
    return err('غير موجود', 404);
  } catch (e) {
    if (e && e.code) return err(e.message, e.code);
    throw e;
  }
}
function own(o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }

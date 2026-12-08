// نظام الانتداب — الصيانة والبلاغات: /entidab
// الواجهة ثابتة في /entidab/، والبيانات المشتركة هنا عبر /api/entidab/*
// التخزين: جدول kv نفسه بمفاتيح entidab:* ، والكتابة مشروطة (compare-and-swap) عشان ما يمسح جهاز تعديل جهاز ثاني
import { json, hashPw, checkPw, limited, str, text, BAD_KEYS, randomCode, sha256 } from './saas/core.js';
import { sameOrigin } from './cms.js';
import webpush from 'web-push';
import { vapid } from './push.js';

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

const pub = (u) => ({ u: u.u, name: u.name, role: u.role, email: u.email || '', staffId: u.staffId || null, title: u.title || '', disabled: !!u.disabled, mustChange: !!u.mustChange });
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
// حسابات الفريق (دفعة أولى): تنضاف مرة وحدة بس، ولو حذفها المدير بعدين ما ترجع
const TEAM_BATCH = 'team-2026-12';
const SEED_TEAM = [{"u": "malharbi", "name": "محمد عبد المحسن الحربي", "role": "supervisor", "email": "", "staffId": "SUP-01", "mustChange": true, "pw": {"salt": "VX6SU2HRA92C5HUB", "hash": "dkJArW5PweJuAtOusB45TTfYGAy6gKOd7SSTba_mGGs"}}, {"u": "kalthaqafi", "name": "خطاب سالم الثقفي", "role": "supervisor", "email": "", "staffId": "SUP-02", "mustChange": true, "pw": {"salt": "CMXVAMRZAHT4ALTX", "hash": "6VCmWJbCSEn6U4zTYkHYwjTk5nKSSnHb3pThgl0IBgI"}}, {"u": "aaljahmi", "name": "عبد الرحمن محمد الجهمي", "role": "supervisor", "email": "", "staffId": "SUP-03", "mustChange": true, "pw": {"salt": "CDEKVKBKK6ZPMC53", "hash": "abSL90oA8FmtaSuEAIEqAvxhCIdonJFntg3DlrFNjYw"}}, {"u": "salharbi", "name": "سلطان طارش الحربي", "role": "supervisor", "email": "", "staffId": "SUP-04", "mustChange": true, "pw": {"salt": "VP5JMDMW353Q5PET", "hash": "C3w1iqRHFn7xNENEotXaL2WAO4nLEjFXErBGkDjRCHQ"}}, {"u": "salsaiari", "name": "صالح عمرو الصيعري", "role": "supervisor", "email": "", "staffId": "SUP-05", "mustChange": true, "pw": {"salt": "QDLG4NDQB6GVLFAK", "hash": "7p3tV_MgRjnlDyEIlgvUw2c_XL5X3_y6JivMhrRIEUo"}}, {"u": "rbukhari", "name": "رضوان عبد الحميد بخاري", "role": "supervisor", "email": "", "staffId": "SUP-06", "mustChange": true, "pw": {"salt": "GD75MMW2VTDERLAP", "hash": "wzmWgF400-7-ACWdaW8L-FaGOw0aPENtJ2qZMQaIpWk"}}, {"u": "amaashi", "name": "عبد الرحمن محسن معشي", "role": "viewer", "email": "", "staffId": "TEC-01", "mustChange": true, "pw": {"salt": "5SZLJLXKJWNEMZMR", "hash": "FQIyqULsg53lrYOJvu6jpJ8_ztlKOKAXzVVb7azIk7A"}}, {"u": "salshehri", "name": "سلطان عبد الله الشهري", "role": "viewer", "email": "", "staffId": "TEC-03", "mustChange": true, "pw": {"salt": "ENMNYE93QEURG4UD", "hash": "i3exACpNS7VA4Nk8HzBSqbQZMKmvi2dbQTiuwwzx5Q0"}}, {"u": "zalnakhli", "name": "زهير أحمد النخلي", "role": "viewer", "email": "", "staffId": "TEC-04", "mustChange": true, "pw": {"salt": "S7CZWKFY3RUSFCHJ", "hash": "4S4UDPFeXBfNseVeU8WDItpR9qFdvHSJwuMj-Vvv9uc"}}, {"u": "mhazazi", "name": "منصور محمد هزازي", "role": "viewer", "email": "", "staffId": "TEC-05", "mustChange": true, "pw": {"salt": "47HLL7HYL6GLK9SA", "hash": "KO1O-YTZ96RrPNE4zcdd0swvyeQFWdKYBxpxG3G2wNA"}}, {"u": "malhuraiqi", "name": "مهند حمد الحريقي", "role": "viewer", "email": "", "staffId": "TEC-06", "mustChange": true, "pw": {"salt": "LX69LHCSEDB8WQ76", "hash": "VPw6J3x0NY_w4rZY26Aup8f1NE8z6zOPA1cIcPt5oe0"}}, {"u": "falsulaimi", "name": "فهد سالم الصليمي", "role": "viewer", "email": "", "staffId": "TEC-07", "mustChange": true, "pw": {"salt": "AU4YZK7ZR6EBQXPX", "hash": "gYQoyIvaxiye37m7F96HasJXkhVBc7jC4CJZKPeEp7A"}}, {"u": "mfallatah", "name": "محمد تاسع فلاته", "role": "viewer", "email": "", "staffId": "TEC-08", "mustChange": true, "pw": {"salt": "UWLV9V3M254FA8TU", "hash": "nYC1P8Ylx1Hv-f0Whll28V6b6wrOgO3YcRWRMxvKa3o"}}, {"u": "nalali", "name": "ناصر محمد العلي", "role": "viewer", "email": "", "staffId": "TEC-09", "mustChange": true, "pw": {"salt": "2WW4HE4WZMY6ZT67", "hash": "XNrrUuVM2cNb-_OSHgXLUZzDLw1KlQGRvUAbjomndvg"}}, {"u": "kalqahtani", "name": "خالد سعيد القحطاني", "role": "viewer", "email": "", "staffId": "TEC-10", "mustChange": true, "pw": {"salt": "4MV8NQLGEHWLWN2H", "hash": "-i62NG6HC9_MaXNq28P1F64OZq7B9sgfJz2T516Yo9o"}}, {"u": "talbuqami", "name": "تهاني عاضه البقمي", "role": "viewer", "email": "", "staffId": "RPT-01", "mustChange": true, "pw": {"salt": "MLHZ48R2VNZ6VXPF", "hash": "B_-ZtAAOmAnHk16txu6EL7BP1JndYT6Qu0LS2Ds4e5c"}}, {"u": "mbanjar", "name": "ماهر عزمي بنجر", "role": "viewer", "email": "", "staffId": "RPT-02", "mustChange": true, "pw": {"salt": "NGG4RGLFFBTEHCEJ", "hash": "JSjGhh7Cy_vrTgGGp-9jHpwtHULCYKG7_sSK4bRYMOI"}}, {"u": "asabai", "name": "علي عيسى سبعي", "role": "viewer", "email": "", "staffId": null, "mustChange": true, "pw": {"salt": "PYNJP9ZT3MRM5ZJE", "hash": "PamZNMC-r37BhweB1mSgz7YZiBvGHAIKSX10pyeC5m8"}}, {"u": "salghamdi", "name": "صالح عبدالله الغامدي", "role": "viewer", "email": "", "staffId": null, "mustChange": true, "pw": {"salt": "277L653QTD483BKC", "hash": "59LsJaz_jLujPf053jlorPylMubiyqYLMRGkvADF0H8"}}, {"u": "aalmajnouni", "name": "عبدالله محمد المجنوني", "role": "viewer", "email": "", "staffId": null, "mustChange": true, "pw": {"salt": "C76FC3UFZWYY3YXK", "hash": "MtuNJxycN0AIYFxLed4Xdr0pSyhHvtBdxI4ZLtI4Ne8"}}];
async function users(kv) {
  let { value } = await readVer(kv, 'users');
  if (!Array.isArray(value) || !value.length) value = (await cas(kv, 'users', (cur) => (Array.isArray(cur) && cur.length ? undefined : SEED_USERS))).value;
  if (!value.some((x) => x.u === '__seeded') && !(await kv.get(P + 'seeded:' + TEAM_BATCH))) {
    const r = await cas(kv, 'users', (cur) => {
      const list = (cur || []).slice();
      for (const t of SEED_TEAM) if (!list.some((x) => x.u === t.u)) list.push(t);
      const sh = list.find((x) => x.u === 'shaheen'); if (sh && !sh.staffId) sh.staffId = 'TEC-02';
      return list;
    });
    await kv.put(P + 'seeded:' + TEAM_BATCH, '1');
    value = r.value;
  }
  if (!(await kv.get(P + 'seeded:titles-1'))) {
    const T = { bukhari: ['محمد عبدالحميد بخاري', 'مدير الصيانة والبلاغات'], shaheen: ['عبدالرحمن فهد شاهين', 'مدير النظام · فني صيانة'] };
    value = (await cas(kv, 'users', (cur) => (cur || []).map((x) => (T[x.u] && !x.title ? { ...x, name: x.name === 'محمد بخاري' || x.name === 'عبدالرحمن شاهين' ? T[x.u][0] : x.name, title: T[x.u][1] } : x)))).value;
    await kv.put(P + 'seeded:titles-1', '1');
  }
  return value;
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

export async function handleEntidab(request, env, url) {
  const kv = env.BOT_KV, path = url.pathname.replace(/^\/api\/entidab\/?/, ''), m = request.method;
  if (m !== 'GET' && !sameOrigin(request)) return err('origin', 403);
  let body = {};
  if (m === 'POST') { try { const t = await request.text(); if (t.length > 1_600_000) return err('كبير جداً', 413); body = t ? JSON.parse(t) : {}; } catch { return err('طلب غير صحيح'); } }
  try {
    if (path === 'cron' && m === 'GET') {
      const secret = String(env.CRON_SECRET || '');
      if (!secret || request.headers.get('authorization') !== 'Bearer ' + secret) return err('forbidden', 403);
      return json({ remote: await remoteReminders(kv) });
    }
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
    if (path === 'push/key' && m === 'GET') return json({ key: (await vapid(kv)).publicKey });
    if (path === 'push/sub' && m === 'POST') {
      const sub = body.sub; if (!validSub(sub)) return err('اشتراك غير صالح');
      const clean = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
      await cas(kv, 'push', (cur) => [{ u: me.u, sub: clean, at: new Date().toISOString() }, ...(cur || []).filter((x) => x.sub.endpoint !== clean.endpoint)].slice(0, 300));
      return json({ ok: true });
    }
    if (path === 'push/unsub' && m === 'POST') {
      await cas(kv, 'push', (cur) => (cur || []).filter((x) => !(x.sub.endpoint === body.endpoint && x.u === me.u)));
      return json({ ok: true });
    }
    if (path === 'push/test' && m === 'POST') {
      const n = await pushTo(kv, [me.u], { title: 'Shaheen Solution', body: 'الإشعارات شغالة على هذا الجهاز.', tag: 'test' });
      return json({ sent: n });
    }
    if (path === 'items' && m === 'POST') {
      const key = body.key; if (!own(ITEM_KEYS, key)) return err('مفتاح غير معروف');
      if (!can.items(me, key)) return err('ما عندك صلاحية', 403);
      const ups = (Array.isArray(body.upserts) ? body.upserts : []).map(cleanItem);
      if (ups.some((x) => !x)) return err('عنصر غير صالح');
      const dels = (Array.isArray(body.deletes) ? body.deletes : []).filter((x) => typeof x === 'string').slice(0, 500);
      let denied = false; const events = [];
      const r = await cas(kv, key, (cur) => {
        events.length = 0;
        const list = Array.isArray(cur) ? cur.slice() : [];
        const idx = new Map(list.map((x, i) => [x.id, i]));
        for (const it of ups) {
          const i = idx.get(it.id), prev = i == null ? null : list[i];
          if (key === 'tasks' && !checkTask(me, prev, it)) { denied = true; continue; }
          if (key === 'tasks' && !prev) events.push({ to: it.to, title: 'مهمة جديدة من ' + me.name, body: String(it.title || '').slice(0, 120), tag: 'task-' + it.id });
          if (key === 'tasks' && prev && prev.status !== 'done' && it.status === 'done' && it.from !== me.u) events.push({ to: it.from, title: 'تم الرد على المهمة', body: me.name + ': ' + String(it.title || '').slice(0, 100), tag: 'task-' + it.id });
          if (i == null) { idx.set(it.id, list.length); list.push(it); } else list[i] = it;
        }
        const drop = new Set();
        for (const id of dels) { const i = idx.get(id); if (i == null) continue; if (key === 'tasks' && !checkTask(me, list[i], null)) { denied = true; continue; } drop.add(id); }
        const out = list.filter((x) => !drop.has(x.id));
        if (out.length > ITEM_KEYS[key]) throw Object.assign(new Error('وصلت الحد الأعلى'), { code: 413 });
        return out;
      });
      for (const e of events) { try { await pushTo(kv, [e.to], e); } catch (x) { console.log('task push failed', String(x)); } }
      if (key === 'asg' || key === 'staff') await notifyPick(kv);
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
      if (key === 'round') await notifyPick(kv);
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
      const title = str(body.title, 60), name = str(body.name, 60), role = ROLES.includes(body.role) ? body.role : 'viewer', email = str(body.email, 120);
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
          list.push({ u, name, title, role, email, staffId, disabled: false, mustChange: true, pw: rec });
        } else {
          if (i < 0) { bad = 'المستخدم غير موجود'; return undefined; }
          const x = { ...list[i], name, title, email, staffId };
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

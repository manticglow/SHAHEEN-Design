// منصة الاشتراكات: كل مشترك (مقهى، صالون، عيادة...) له رابطه /s/<slug> وبياناته المنفصلة
//   شاهين ديزاين (لوحة /admin): ينشئ الاشتراك ويعطي رابط تفعيل، يوقف أو يمدد
//   المشترك (/app): يفعّل حسابه بكلمة مرور، ويدير نظامه وموظفينه وعملاءه
//   الموظف: يدخل برمز يحطه له المشترك  ·  العميل: بطاقته بتوكن على جواله، ويرجع لها برقمه ورمز البطاقة
// التجارب الحية demo-<النوع> ترجع لبدايتها كل يوم، ورموزها ١٢٣٤ للموظف و٩٩٩٩ للمدير
import { own, BAD_KEYS, json, str, int, cleanPhone, phoneOk, HttpError, fail, sign, verify, hashPw, checkPw, randomCode, randomDigits, sha256, limited, peekLimit, ksaDay, uid, HEX, mask, same } from './core.js';
import { isAdmin, sameOrigin } from '../cms.js';
import KINDS from './kinds/index.js';
import { addMonths } from './plans.js';
import { phase, graceEnd, handleAccount, ownSession, ownsTenant, strictOrigin, manualPayment, payMode, refConfig, REF_KEY, REFS } from './billing.js';

const TKEY = (s) => 'sd:tenant:' + s, SKEY = (s) => 'sd:state:' + s, CKEY = (h) => 'sd:code:' + h, INDEX = 'sd:tenants';
const SLUG = /^[a-z][a-z0-9-]{2,30}$/;
const RESERVED = new Set(['admin', 'api', 'app', 'demo', 'demos', 'www', 'shaheen', 'test', 'carwash', 'static', 'vendor', 'invitations', 'pay', 'billing']);
const H = 3600e3, D = 86400e3;
const PUBLIC_CREATE = new Set(['order', 'join', 'book', 'ticket', 'request', 'inquire', 'rsvp']);
const ANALYTICS = new Set(['hit', 'click', 'open']);
export const DEMO_PIN = { staff: '1234', owner: '9999' };
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const ipOf = (r) => (r.headers.get('x-real-ip') || r.headers.get('x-forwarded-for') || 'x').split(',')[0].trim().slice(0, 60);

function demoTenant(slug, now) {
  const kind = slug.slice(5); if (!own(KINDS, kind)) return null;
  return { slug, kind, name: KINDS[kind].demoName, status: 'active', demo: true, until: new Date(now + D).toISOString() };
}
async function getTenant(kv, slug, now) {
  if (!SLUG.test(slug)) return null;
  if (slug.startsWith('demo-')) return demoTenant(slug, now);
  const t = await kv.get(TKEY(slug), 'json');
  return t && own(KINDS, t.kind) ? t : null;
}
const activeT = (t, now) => t && t.status === 'active' && (!t.until || Date.parse(t.until) > now);
const pubTenant = (t, full) => ({ slug: t.slug, name: t.name, kind: t.kind, demo: !!t.demo, ...(full ? { status: t.status, until: t.until, phone: mask(t.phone), createdAt: t.createdAt } : {}) });

export function seedState(t, now) {
  const K = KINDS[t.kind], day = ksaDay(now);
  const s = { kind: t.kind, day, brand: { name: t.name, tagline: K.tagline, color: K.color }, staff: [], customers: {}, feed: [], ...K.seed(now, !!t.demo) };
  if (t.demo) s.ownerPin = DEMO_PIN.owner;
  s.staff = s.staff.map((x, i) => ({ id: x.id || 'st' + i, v: 1, ...x }));
  return s;
}
export async function loadStateFor(kv, t, now) { return (await loadState(kv, t, now))[0]; }
async function loadState(kv, t, now) {
  let s, ver;
  if (kv.getVer) { const r = await kv.getVer(SKEY(t.slug)); s = r.value ? JSON.parse(r.value) : null; ver = r.ver; } else s = await kv.get(SKEY(t.slug), 'json');
  if (!s || s.kind !== t.kind || (t.demo && s.day !== ksaDay(now))) return [seedState(t, now), true, ver];
  return [s, false, ver];
}
// حفظ بيانات المحل: لو عدّلها طلب ثاني بنفس اللحظة نرجع ونعيد العملية على أحدث نسخة (ما يضيع حجز ولا طلب)
class StateConflict extends Error {}
async function saveState(kv, t, s, ver) {
  if (kv.putIf) { if (!(await kv.putIf(SKEY(t.slug), JSON.stringify(s), ver))) throw new StateConflict('conflict'); }
  else await kv.put(SKEY(t.slug), JSON.stringify(s));
}

async function rolesOf(auth, secret, t, s, now) {
  const R = { owner: false, staff: null, cust: new Set() };
  auth = obj(auth);
  const ok = (x, r) => x && x.t === t.slug && x.r === r && (!t.demo || x.d === s.day);
  const o = await verify(secret, auth.owner, now);
  if (ok(o, 'owner') && (t.demo || o.v === t.pwv)) R.owner = true;
  const st = await verify(secret, auth.staff, now);
  if (ok(st, 'staff')) { const m = s.staff.find((x) => x.id === st.n && x.v === st.v); if (m) R.staff = m; }
  for (const c of (Array.isArray(auth.cust) ? auth.cust : []).slice(0, 5)) {
    const x = await verify(secret, c, now);
    if (ok(x, 'cust') && s.customers[x.n] && (s.customers[x.n].v || 1) === x.v) R.cust.add(x.n);
  }
  return R;
}

function view(ctx) {
  const { t, s, R, now } = ctx, K = KINDS[t.kind];
  const staff = R.owner ? s.staff.map(({ pin, ...x }) => x) : K.publicStaff ? s.staff.map((x) => ({ id: x.id, name: x.name, ...(K.publicStaff(x) || {}) })) : [];
  return {
    tenant: pubTenant(t, R.owner), brand: s.brand, day: s.day,
    me: { owner: R.owner, staff: R.staff ? { id: R.staff.id, name: R.staff.name } : null, cust: [...R.cust] },
    staff, feed: R.owner ? s.feed.slice(0, 30) : [], ...K.view(ctx), serverTime: new Date(now).toISOString(),
    ...(R.owner && !t.demo ? { billing: { phase: phase(t, now), until: t.until, graceEnd: graceEnd(t), test: !!t.test } } : {}),
  };
}

// ---------- صفحة المشترك: /api/t/<slug>/op ----------
export async function handleTenant(request, env, url, now = Date.now()) {
  for (let i = 0; i < 4; i++) {
    const r = await tenantOnce(i < 3 ? request.clone() : request, env, url, now);
    if (r !== RETRY) return r;
    await new Promise((ok) => setTimeout(ok, 20 + Math.random() * 60 * (i + 1)));
  }
  return json({ error: 'الضغط عالي الحين، جرّب مرة ثانية' }, 503);
}
const RETRY = Symbol('retry');
async function tenantOnce(request, env, url, now) {
  const m = /^\/api\/t\/([a-z0-9-]{3,31})\/op$/.exec(url.pathname);
  if (!m || request.method !== 'POST') return json({ error: 'not found' }, 404);
  const kv = env.BOT_KV, secret = env.SESSION_SECRET || '';
  if (!secret) return json({ error: 'الخادم ناقصه SESSION_SECRET' }, 500);
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json({ error: 'bad content type' }, 415);
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const ip = ipOf(request);
  if (await limited(kv, 'ip:' + ip, 240, 60e3, now)) return json({ error: 'طلبات كثيرة، انتظر دقيقة' }, 429);
  const raw = await request.text(); if (raw.length > 30000) return json({ error: 'البيانات كبيرة' }, 413);
  if (BAD_KEYS.test(raw)) return json({ error: 'bad json' }, 400); // مفاتيح خطيرة (prototype pollution)
  let b; try { b = obj(JSON.parse(raw)); } catch { return json({ error: 'bad json' }, 400); }
  const t = await getTenant(kv, m[1], now);
  if (!t) return json({ error: 'الصفحة مو موجودة' }, 404);
  const ph = phase(t, now);
  if (ph === 'invited') return json({ blocked: true, tenant: pubTenant(t), error: 'الحساب لسا ما تفعّل' }, 402);
  const K = KINDS[t.kind];
  const [s, fresh, ver] = await loadState(kv, t, now);
  const R = await rolesOf(b.auth, secret, t, s, now);
  // المالك يقدر يدخل بحساب شاهين (كوكي) بدل كلمة المرور، بس لما الصفحة تطلب وضع الإدارة صراحة
  if (!t.demo && obj(b.auth).owner === 'cookie' && strictOrigin(request)) { const sess = await ownSession(request, env, now); if (ownsTenant(sess, t)) R.owner = true; }
  if (ph === 'expired' || ph === 'suspended') {
    // العملاء ما يشوفون شي عن الفوترة. المالك يشوف زر التجديد
    if (R.owner && ph === 'expired') return json({ blocked: true, owner: true, renew: '/app#billing', tenant: pubTenant(t), error: 'انتهى اشتراكك', note: 'جدّد اشتراكك ويرجع كل شي مثل ما هو. بياناتك محفوظة' }, 402);
    return json({ blocked: true, tenant: pubTenant(t), error: 'الصفحة متوقفة مؤقتًا', note: 'ترجع قريب إن شاء الله' }, 402);
  }
  const op = String(b.op || ''), d = obj(b.data);
  const dtag = t.demo ? s.day : undefined;
  const ctx = {
    t, s, d, R, now, demo: !!t.demo, kv, ip,
    feed: (txt) => { s.feed = [{ at: new Date(now).toISOString(), text: str(txt, 160) }, ...s.feed].slice(0, 60); },
    issue: (id) => sign(secret, { t: t.slug, r: 'cust', n: id, v: s.customers[id].v || 1, d: dtag }, t.demo ? D : 180 * D, now),
    owner: () => { if (!R.owner) fail('سجّل دخول كمدير', 401); },
    staff: () => { if (!R.staff && !R.owner) fail('سجّل دخول كموظف', 401); },
    newCustomer: (fields) => {
      const ids = Object.keys(s.customers); if (ids.length >= (t.demo ? 300 : 20000)) fail(t.demo ? 'التجربة امتلت، ترجع لبدايتها بكرة' : 'وصلت الحد', 409);
      const phone = cleanPhone(fields.phone); if (!phoneOk(phone)) fail('رقم الجوال لازم يبدأ بـ 05 ومن ١٠ أرقام');
      if (Object.values(s.customers).some((c) => c.phone === phone)) fail('الرقم مسجّل من قبل. ادخل برقمك ورمز البطاقة', 409);
      const id = uid('c'), c = { id, v: 1, name: str(fields.name, 40) || 'عميل', phone, code: randomDigits(6), at: new Date(now).toISOString(), ...fields.extra };
      if (c.name.length < 2) fail('اكتب الاسم'); s.customers[id] = c; return c;
    },
  };
  // نعدّ المحاولات الغلط بس: عشان أحد ما يقدر يقفل دخول موظفين المحل بطلبات عشوائية
  // كل محاولة دخول تحجز تذكرة ذرّية من حد الجهاز (١٢ كل ربع ساعة)، والغلط ينحسب على المحل كله (حد ثابت لكل الأجهزة)
  // عشان التخمين من أجهزة كثيرة ما يوصل للرمز. الموظف اللي داخل من قبل جلسته تبقى ١٢ ساعة
  const lock = async (what) => {
    if (await peekLimit(kv, `pinall:${t.slug}:${what}`, what === 'lookup' ? 40 : 30, 900e3, now)) fail('الدخول موقوف مؤقتًا بسبب محاولات كثيرة، جرّب بعد ربع ساعة', 429);
    if (await limited(kv, `pin:${t.slug}:${what}:${ip}`, 12, 900e3, now)) fail('محاولات كثيرة، جرّب بعد ربع ساعة', 429);
  };
  const bad = async (what, msg) => { await limited(kv, `pinall:${t.slug}:${what}`, what === 'lookup' ? 40 : 30, 900e3, now); fail(msg, 403); };
  try {
    let extra = {}, dirty = fresh;
    switch (op) {
      case 'state': break;
      case 'staffPin': {
        await lock('staff'); const pin = String(b.pin || '');
        const st = /^\d{4,6}$/.test(pin) && s.staff.find((x) => x.pin && same(x.pin, pin));
        if (!st) await bad('staff', 'الرمز غلط');
        ctx.R.staff = st;
        extra = { token: await sign(secret, { t: t.slug, r: 'staff', n: st.id, v: st.v, d: dtag }, 12 * H, now) }; break;
      }
      case 'ownerPin': {
        if (!t.demo) fail('ادخل بكلمة المرور', 400); await lock('owner');
        if (!same(String(b.pin || ''), s.ownerPin)) await bad('owner', 'الرمز غلط');
        ctx.R.owner = true; extra = { token: await sign(secret, { t: t.slug, r: 'owner', n: 'owner', d: dtag }, 12 * H, now) }; break;
      }
      case 'ownerLogin': {
        if (t.demo) fail('التجربة تدخل برمز ٩٩٩٩', 400); await lock('owner');
        const accId = (t.ownerPhone || t.slug).slice(0, 40); // نفس عدّاد دخول الحساب في /app، فما يصير طريق جانبي للتخمين
        if (await peekLimit(kv, 'loginfid:' + accId, 20, 900e3, now)) fail('محاولات كثيرة، جرّب بعد ربع ساعة', 429);
        const pwRec = t.ownerPhone ? ((await kv.get('sd:acct:' + t.ownerPhone, 'json')) || {}).pw : t.pw;
        if (!(await checkPw(String(b.password || '').slice(0, 200), pwRec))) { await limited(kv, 'loginfid:' + accId, 20, 900e3, now); await bad('owner', 'كلمة المرور غلط'); }
        ctx.R.owner = true; extra = { token: await sign(secret, { t: t.slug, r: 'owner', n: 'owner', v: t.pwv }, 12 * H, now) }; break;
      }
      case 'lookup': { // العميل يرجع لبطاقته من جوال ثاني: رقمه + رمز البطاقة
        await lock('lookup'); const phone = cleanPhone(b.phone), code = String(b.code || '');
        if (await peekLimit(kv, `pinph:${t.slug}:${phone}`, 10, 86400e3, now)) fail('البطاقة موقوفة اليوم بسبب محاولات كثيرة، كلّم المحل', 429); // حد لكل رقم باليوم
        const c = Object.values(s.customers).find((x) => x.phone === phone);
        if (!c || !same(c.code, code)) { await limited(kv, `pinph:${t.slug}:${phone}`, 10, 86400e3, now); await bad('lookup', 'الرقم أو رمز البطاقة غلط'); }
        ctx.R.cust.add(c.id); extra = { issued: { id: c.id, token: await ctx.issue(c.id) } }; break;
      }
      case 'brand': {
        ctx.owner(); const name = str(d.name, 40), tag = str(d.tagline, 90);
        if (name.length < 2) fail('اكتب اسم النشاط');
        s.brand = { name, tagline: tag, color: HEX.test(d.color) ? d.color : s.brand.color }; dirty = true; break;
      }
      case 'staffAdd': {
        ctx.owner(); const name = str(d.name, 30), pin = String(d.pin || '');
        if (name.length < 2) fail('اكتب اسم الموظف'); if (!(t.demo ? /^\d{4,6}$/ : /^\d{6}$/).test(pin)) fail('رمز الموظف ٦ أرقام'); // ٤ أرقام سهل تخمينه (الرموز القديمة تبقى شغالة)
        if (s.staff.some((x) => x.pin === pin) || pin === s.ownerPin) fail('الرمز مستخدم، اختر رمز ثاني', 409);
        if (s.staff.length >= 40) fail('وصلت الحد', 409);
        s.staff.push({ id: uid('st'), v: 1, name, pin, ...(K.staffExtra ? K.staffExtra(d, ctx) : {}) });
        ctx.feed('موظف جديد: ' + name); dirty = true; break;
      }
      case 'staffDel': {
        ctx.owner(); const i = s.staff.findIndex((x) => x.id === d.id); if (i < 0) fail('الموظف مو موجود', 404);
        ctx.feed('حذف الموظف ' + s.staff[i].name); s.staff.splice(i, 1); dirty = true; break;
      }
      default: {
        const fn = K.ops[op]; if (!fn || !Object.prototype.hasOwnProperty.call(K.ops, op)) fail('عملية غير معروفة', 404);
        // الزائر (بدون دخول) يقدر يطلب/يحجز ٦ مرات كل ١٠ دقايق من نفس الجهاز، عشان أحد ما يغرق المحل بطلبات وهمية
        if (PUBLIC_CREATE.has(op) && !R.staff && !R.owner && !t.demo) {
          if (await limited(kv, `pub:${t.slug}:${ip}`, 6, 600e3, now)) fail('طلبات كثيرة من جهازك، جرّب بعد شوي', 429);
          if (await limited(kv, `puball:${t.slug}`, 150, 3600e3, now)) fail('فيه ضغط كبير الحين، جرّب بعد شوي', 429); // حد للمحل كله بالساعة (حماية من الإغراق من أجهزة كثيرة)
        }
        extra = (await fn(ctx)) || {}; dirty = true;
        // إحصائيات الزيارات والنقرات: نحفظها لين ٢٠ مرة بالدقيقة للمحل، والباقي يتجاهل، عشان ما تزاحم حفظ صاحب المحل
        if (ANALYTICS.has(op) && await limited(kv, `an:${t.slug}`, 20, 60e3, now)) dirty = false;
      }
    }
    if (dirty) await saveState(kv, t, s, ver);
    const iss = extra.issued; // الطلب/الحجز الجديد يطلع في الرد على طول
    if (iss && iss.key) { const id = iss.order || iss.booking || iss.appt || iss.ticket; if (id) d.mine = [[id, iss.key], ...(Array.isArray(d.mine) ? d.mine : [])]; }
    return json({ ...view(ctx), ...extra });
  } catch (e) {
    if (e instanceof StateConflict) return RETRY;
    if (e instanceof HttpError) { const body = { error: e.message }; if (e.code === 409 || e.code === 400) Object.assign(body, { state: view(ctx) }); return json(body, e.code); }
    console.log('tenant op failed', op, String(e && e.stack || e)); return json({ error: 'صار خطأ، جرّب مرة ثانية' }, 500);
  }
}

// ---------- المنصة: /api/platform/* ----------
export async function handlePlatform(request, env, url, now = Date.now()) {
  const kv = env.BOT_KV, secret = env.SESSION_SECRET || '';
  const reply = (o, st = 200, h = {}) => new Response(JSON.stringify(o), { status: st, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });
  if (request.method === 'GET' && url.pathname === '/api/platform/plans') { try { return await handleAccount('plans', request, env, {}, now, reply); } catch (e) { return json({ error: 'صار خطأ' }, 500); } }
  if (request.method === 'GET' && url.pathname === '/api/platform/kinds') return json(Object.fromEntries(Object.entries(KINDS).map(([k, K]) => [k, { title: K.title, demoName: K.demoName, color: K.color }])));
  if (request.method !== 'POST') return json({ error: 'not found' }, 404);
  if (!secret) return json({ error: 'الخادم ناقصه SESSION_SECRET' }, 500);
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) return json({ error: 'bad content type' }, 415);
  if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
  const ip = ipOf(request);
  let b; try { b = obj(JSON.parse((await request.text()).slice(0, 8000))); } catch { return json({ error: 'bad json' }, 400); }
  const path = url.pathname.slice('/api/platform/'.length);
  try {
    if (path === 'admin') return json(await adminAction(request, env, b, now));
    const acc = await handleAccount(path, request, env, b, now, reply); if (acc) return acc;
    if (path === 'activate') {
      if (await limited(kv, 'act:' + ip, 10, 900e3, now)) fail('محاولات كثيرة، جرّب بعد ربع ساعة', 429);
      const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const slug = code.length === 20 ? await kv.get(CKEY(await sha256(code))) : null;
      const t = slug && await kv.get(TKEY(slug), 'json');
      if (!t || !t.codeHash || !same(t.codeHash, await sha256(code)) || Date.parse(t.codeExp) < now) fail('رابط التفعيل غير صالح أو انتهى. اطلب رابط جديد من شاهين ديزاين', 403);
      const pw = String(b.password || '');
      if (pw.length < 8 || pw.length > 100) fail('كلمة المرور ٨ حروف أو أكثر');
      const ph = await hashPw(pw); t.pwv = (t.pwv || 0) + 1; delete t.codeHash; delete t.codeExp;
      let own;
      if (t.ownerPhone) { // حساب برقم جوال: الرابط يغيّر كلمة مرور الحساب ويطلّع الأجهزة الثانية
        const a = (await kv.get('sd:acct:' + t.ownerPhone, 'json')) || { phone: t.ownerPhone, name: t.name, slugs: [slug], sv: 0 };
        a.pw = ph; a.sv = (a.sv || 0) + 1; await kv.put('sd:acct:' + t.ownerPhone, JSON.stringify(a));
        own = await sign(secret, { r: 'own', k: 'p', p: t.ownerPhone, v: a.sv }, 30 * D, now);
      } else { t.pw = ph; own = await sign(secret, { r: 'own', k: 's', p: slug, v: t.pwv }, 30 * D, now); }
      if (t.status === 'invited') t.status = 'active'; t.activatedAt = t.activatedAt || new Date(now).toISOString();
      await kv.put(TKEY(slug), JSON.stringify(t)); await kv.put(CKEY(await sha256(code)), '');
      return reply({ ok: true, tenant: pubTenant(t, true) }, 200, { 'set-cookie': `sd_own=${encodeURIComponent(own)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * 86400}` });
    }
    fail('not found', 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.code);
    console.log('platform failed', String(e && e.stack || e)); return json({ error: 'صار خطأ، جرّب مرة ثانية' }, 500);
  }
}

async function newCode(kv, t, now) {
  if (t.codeHash) await kv.put(CKEY(t.codeHash), '');
  const code = randomCode(20); t.codeHash = await sha256(code); t.codeExp = new Date(now + 14 * D).toISOString();
  await kv.put(CKEY(t.codeHash), t.slug); return code;
}

async function adminAction(request, env, b, now) {
  const kv = env.BOT_KV;
  if (!(await isAdmin(request, env, now))) fail('سجّل دخول في لوحة التحكم أول', 401);
  const list = (await kv.get(INDEX, 'json')) || [];
  const act = String(b.action || '');
  if (act === 'list') {
    const out = [];
    for (const slug of list.slice(0, 500)) { const t = await kv.get(TKEY(slug), 'json'); if (t) out.push({ slug, name: t.name, kind: t.kind, status: t.status, phase: phase(t, now), until: t.until, phone: t.ownerPhone || t.phone, note: t.note || '', createdAt: t.createdAt, activated: !!(t.pw || t.ownerPhone), test: !!t.test, self: !!t.ownerPhone, ref: t.ref || '' }); }
    const month = ksaDay(now).slice(0, 7), led = (await kv.get('sd:pays:' + month, 'json')) || [];
    return { refs: { ...(await refConfig(kv)), list: ((await kv.get(REFS, 'json')) || []).slice(0, 100) }, tenants: out, mode: payMode(env), month: { key: month, revenue: led.reduce((a, x) => a + x.total, 0), count: led.length, pays: led.slice(0, 50) }, kinds: Object.fromEntries(Object.entries(KINDS).map(([k, K]) => [k, K.title])) };
  }
  if (act === 'refcfg') { // المالك يحدد أيام مكافأة الإحالة وأكواد الشركاء
    const days = int(b.days, 0, 365); const partners = String(b.partners || '').toLowerCase().split(/[\s,،]+/).filter((x) => SLUG.test(x)).slice(0, 30);
    await kv.put(REF_KEY, JSON.stringify({ days, partners })); return { refs: { days, partners } };
  }
  if (act === 'create') {
    const slug = String(b.slug || '').toLowerCase().trim(), kind = String(b.kind || ''), name = str(b.name, 40);
    if (!SLUG.test(slug) || slug.startsWith('demo-') || RESERVED.has(slug)) fail('الرابط بالإنجليزي الصغير والأرقام والشرطة، من ٣ إلى ٣١ حرف');
    if (!own(KINDS, kind)) fail('اختر نوع النظام'); if (name.length < 2) fail('اكتب اسم النشاط');
    if (await kv.get(TKEY(slug), 'json') || await kv.get('sd:hold:' + slug)) fail('الرابط مستخدم، اختر غيره', 409);
    const phone = cleanPhone(b.phone); if (b.phone && !phoneOk(phone)) fail('رقم الجوال لازم يبدأ بـ 05');
    const t = { slug, name, kind, phone: phone || '', status: 'invited', until: new Date(addMonths(now, int(b.months || 1, 1, 36))).toISOString(), createdAt: new Date(now).toISOString(), pwv: 0, note: str(b.note, 200) };
    const code = await newCode(kv, t, now);
    await kv.put(TKEY(slug), JSON.stringify(t)); await kv.put(SKEY(slug), JSON.stringify(seedState(t, now)));
    await kv.put(INDEX, JSON.stringify([...list.filter((x) => x !== slug), slug]));
    return { tenant: pubTenant(t, true), code };
  }
  const slug = String(b.slug || ''); const t = SLUG.test(slug) && !slug.startsWith('demo-') && await kv.get(TKEY(slug), 'json');
  if (t && !list.includes(slug)) await kv.put(INDEX, JSON.stringify([...list, slug])); // يصلّح الفهرس لو فاته مشترك
  if (!t) fail('المشترك مو موجود', 404);
  let code;
  if (act === 'extend') { const base = Math.max(now, Date.parse(t.until) || now); t.until = new Date(addMonths(base, int(b.months || 1, 1, 36))).toISOString(); }
  else if (act === 'suspend') t.status = 'suspended';
  else if (act === 'resume') t.status = (t.pw || t.ownerPhone) ? 'active' : 'invited';
  else if (act === 'code') code = await newCode(kv, t, now); // تفعيل جديد أو نسيان كلمة المرور
  else if (act === 'note') t.note = str(b.note, 200);
  else if (act === 'pay') { const inv = await manualPayment(env, t, b, now); return { tenant: { ...pubTenant(t, true), phone: t.phone, activated: !!(t.pw || t.ownerPhone) }, invoice: inv.no }; }
  else if (act === 'invoices') { const nos = (await kv.get('sd:tinv:' + slug, 'json')) || []; const out = []; for (const no of nos.slice(0, 50)) { const i = await kv.get('sd:inv:' + no, 'json'); if (i) out.push({ no: i.no, issuedAt: i.issuedAt, total: i.total, method: i.method }); } return { invoices: out }; }
  else fail('عملية غير معروفة', 404);
  await kv.put(TKEY(slug), JSON.stringify(t));
  return { tenant: { ...pubTenant(t, true), phone: t.phone, activated: !!t.pw }, ...(code ? { code } : {}) };
}

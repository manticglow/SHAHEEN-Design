// الاشتراك الذاتي والدفع والفواتير والجلسات — node test/billing.mjs
import assert from 'node:assert/strict';
import { handleTenant, handlePlatform } from '../lib/saas/platform.js';
import { subWebhook, applyPaid, phase, renewReminders, settleReferrals } from '../lib/saas/billing.js';
import { addMonths, quote } from '../lib/saas/plans.js';
import { handleCarwash } from '../lib/carwash.js';
import { makeSession } from '../lib/cms.js';

function makeKV() { const m = new Map(); return { m, async get(k, t) { const v = m.get(k); if (v == null) return null; return t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, String(v)); }, async add(k, v) { if (m.has(k)) return false; m.set(k, String(v)); return true; } }; }
const pays = new Map(); let moyasarDown = false;
const mkEnv = (live) => ({ BOT_KV: makeKV(), SESSION_SECRET: 'q'.repeat(40), ADMIN_PASSWORD: 'adminpass123', ...(live ? { MOYASAR_SECRET_KEY: 'sk_live_x', MOYASAR_PUBLISHABLE_KEY: 'pk_live_x', MOYASAR_WEBHOOK_SECRET: 'w'.repeat(30) } : {}),
  __fetch: async (u) => { if (moyasarDown) return new Response('x', { status: 503 }); const p = pays.get(String(u).split('/').pop()); return new Response(JSON.stringify(p || {}), { status: p ? 200 : 404 }); } });
let now = Date.UTC(2026, 10, 18, 9, 0), n = 0, ipn = 0;
const ok = (t) => { n++; console.log('✓ ' + t); };
const req = (path, body, h = {}) => new Request('https://x' + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://x', 'x-real-ip': '10.1.' + (ipn % 200) + '.' + (ipn++ % 250), ...h }, body: JSON.stringify(body) });
const mk = (env) => ({
  P: async (path, body = {}, h) => { const p = '/api/platform/' + path; const r = await handlePlatform(req(p, body, h), env, new URL('https://x' + p), now); return { s: r.status, j: await r.json(), c: (r.headers.get('set-cookie') || '').split(';')[0] }; },
  T: async (slug, body, h) => { const p = '/api/t/' + slug + '/op'; const r = await handleTenant(req(p, body, h), env, new URL('https://x' + p), now); return { s: r.status, j: await r.json() }; },
});

// --- الأسعار والأشهر
assert.equal(new Date(addMonths(Date.UTC(2027, 0, 31), 1)).toISOString().slice(0, 10), '2027-02-28');
assert.equal(new Date(addMonths(Date.UTC(2028, 0, 31), 1)).toISOString().slice(0, 10), '2028-02-29');
assert.equal(new Date(addMonths(Date.UTC(2026, 10, 18), 12)).toISOString().slice(0, 10), '2027-11-18');
assert.equal(quote('cafe', 'm', null, { renew: true }).total, 14900); assert.equal(quote('cafe', 'y', null, { renew: true }).total, 149000);
assert.equal(quote('cafe', 'm', null, { renew: true, vat: true }).vat, 1943);
ok('الأشهر تقويمية (٣١ يناير + شهر = آخر فبراير)، والسعر من الخادم، والضريبة شاملة');

// ===== وضع الإنتاج مع ميسّر =====
let env = mkEnv(true); let { P, T } = mk(env);
let r = await P('plans'); assert.equal(r.j.mode, 'live'); assert.equal(r.j.plans.cafe.m, 14900); assert.equal(r.j.plans.invite, undefined);
r = await P('checkout', { kind: 'cafe', period: 'm', name: 'مقهى ورد', slug: 'Admin', phone: '0551112222', password: 'Wardcafe2026' }); assert.equal(r.s, 400);
r = await P('checkout', { kind: 'cafe', period: 'm', name: 'مقهى ورد', slug: 'ward-cafe', phone: '12', password: 'Wardcafe2026' }); assert.equal(r.s, 400);
r = await P('checkout', { kind: 'cafe', period: 'm', name: 'مقهى ورد', slug: 'ward-cafe', phone: '0551112222', password: 'short' }); assert.equal(r.s, 400);
r = await P('checkout', { kind: 'cafe', period: 'm', name: 'مقهى ورد', slug: 'ward-cafe', phone: '0551112222', password: 'Wardcafe2026', amount: 1 }, { origin: '' }); assert.equal(r.s, 403);
r = await P('checkout', { kind: 'cafe', period: 'm', name: 'مقهى ورد', slug: 'ward-cafe', phone: '0551112222', password: 'Wardcafe2026', amount: 1 });
assert.equal(r.s, 200); assert.equal(r.j.amount, 14900); assert.ok(r.c.startsWith('sd_co=')); const coCookie = r.c; const co = r.j.co.id, g1 = r.j.given_id;
assert.match(g1, /^[0-9a-f-]{36}$/); assert.ok(!JSON.stringify(r.j).includes('Wardcafe2026'));
r = await P('slug', { slug: 'ward-cafe' }); assert.equal(r.j.ok, false);
r = await P('checkout', { kind: 'cafe', period: 'm', name: 'سارق', slug: 'ward-cafe', phone: '0559998888', password: 'Thief20266' }); assert.equal(r.s, 409);
ok('الاشتراك: السعر من الخادم مو من المتصفح، والرابط ينحجز لصاحبه أثناء الدفع');

r = await P('pay/confirm', { co }); assert.equal(r.j.status, 'pending');
pays.set(g1, { id: g1, status: 'failed', amount: 14900, currency: 'SAR', metadata: { co, kind: 'sub' }, source: { type: 'creditcard', message: 'رفض البنك' } });
r = await P('pay/confirm', { co }); assert.equal(r.j.status, 'failed'); assert.equal(r.j.message, 'رفض البنك');
assert.equal((await P('checkout/attempt', { co })).s, 403, 'only the buyer device');
r = await P('checkout/attempt', { co }, { cookie: coCookie }); const g2 = r.j.given_id; assert.notEqual(g2, g1);
pays.set(g2, { id: g2, status: 'paid', amount: 100, currency: 'SAR', metadata: { co, kind: 'sub' }, source: { type: 'creditcard', company: 'mada' } });
r = await P('pay/confirm', { co }); assert.notEqual(r.j.status, 'paid'); assert.equal(await env.BOT_KV.get('sd:tenant:ward-cafe'), null);
ok('فشل الدفع يرجع رسالة البنك، ودفعة بمبلغ غلط ما تفعّل شي');

pays.set(g2, { id: g2, status: 'paid', amount: 14900, currency: 'SAR', metadata: { co, kind: 'sub' }, source: { type: 'applepay' } });
const res = await Promise.all(Array.from({ length: 20 }, () => P('pay/confirm', { co })));
r = await P('pay/confirm', { co }); assert.equal(r.j.status, 'paid'); assert.equal(r.j.co.slug, undefined, 'no business details without the buyer cookie');
const t1 = await env.BOT_KV.get('sd:tenant:ward-cafe', 'json'); assert.equal(t1.status, 'active'); assert.equal(t1.until.slice(0, 10), '2026-12-18'); assert.equal(t1.pays.length, 1);
const invs = [...env.BOT_KV.m.keys()].filter((k) => /^sd:inv:SD-/.test(k)); assert.equal(invs.length, 1); assert.equal(invs[0], 'sd:inv:SD-2026-000001');
assert.ok(res.every((x) => !x.c), 'no login cookie without the checkout device cookie');
ok('٢٠ تأكيد بنفس اللحظة = مشترك واحد وفاتورة وحدة بالرقم SD-2026-000001');

r = await P('pay/confirm', { co }, { cookie: coCookie }); assert.equal(r.j.loggedIn, true); const own = r.c; assert.ok(own.startsWith('sd_own='));
r = await P('pay/confirm', { co }, { cookie: coCookie }); assert.equal(r.j.loggedIn, undefined);
r = await P('me', {}, { cookie: own }); assert.equal(r.s, 200); assert.equal(r.j.tenant.slug, 'ward-cafe'); assert.equal(r.j.invoices.length, 1); assert.equal(r.j.invoices[0].method, 'Apple Pay');
ok('بعد الدفع يدخل تلقائيًا بس على نفس الجهاز اللي دفع منه ومرة وحدة؛ أي أحد معه الرابط ما يدخل');

r = await P('invoice', { no: 'SD-2026-000001' }, { cookie: own }); assert.equal(r.s, 200); assert.equal(r.j.invoice.title, 'فاتورة'); assert.equal(r.j.invoice.total, 14900); assert.equal(r.j.invoice.seller.doc, 'FL-609963534'); assert.equal(r.j.invoice.vat, 0);
r = await P('invoice', { no: 'SD-2026-000001' }); assert.equal(r.s, 401);
const admin = { cookie: 'sd_admin=' + await makeSession(env, now) };
r = await P('invoice', { no: 'SD-2026-000001' }, admin); assert.equal(r.s, 200);
ok('الفاتورة تنعرض لصاحبها وللإدارة بس، والأرقام المتسلسلة ما تكشف بيانات أحد');

// الدخول برقم الجوال، والكوكي على صفحة النظام
r = await P('login', { id: '٠٥٥١١١٢٢٢٢', password: 'wrong-pass' }); assert.equal(r.s, 403);
r = await P('login', { id: '0551112222', password: 'Wardcafe2026' }); assert.equal(r.s, 200); const own2 = r.c;
r = await P('login', { id: 'ward-cafe', password: 'Wardcafe2026' }); assert.equal(r.s, 200);
let s = await T('ward-cafe', { op: 'state', auth: { owner: 'cookie' } }, { cookie: own2 }); assert.equal(s.j.me.owner, true); assert.equal(s.j.billing.phase, 'active');
s = await T('ward-cafe', { op: 'ownerLogin', password: 'Wardcafe2026' }); assert.ok(s.j.token); const body = s.j.token;
ok('الدخول برقم الجوال (حتى بالأرقام العربية) أو باسم الحساب، ونفس الحساب يفتح لوحة النظام');

// إضافة نظام ثاني لنفس الرقم: لازم يكون داخل
r = await P('checkout', { kind: 'bio', period: 'y', name: 'روابط ورد', slug: 'ward-links', phone: '0551112222', password: 'Another2026' }); assert.equal(r.s, 409);
r = await P('checkout', { kind: 'bio', period: 'y', name: 'روابط ورد', slug: 'ward-links' }, { cookie: own2 }); assert.equal(r.s, 200); assert.equal(r.j.amount, 39000);
const co2 = r.j.co.id, g3 = r.j.given_id;
pays.set(g3, { id: g3, status: 'paid', amount: 39000, currency: 'SAR', metadata: { co: co2, kind: 'sub' }, source: { type: 'creditcard', company: 'mada' } });
r = await handleCarwash(new Request('https://x/api/wallet/moyasar', { method: 'POST', body: JSON.stringify({ secret_token: 'bad', data: { id: g3, metadata: { co: co2, kind: 'sub' } } }) }), env, new URL('https://x/api/wallet/moyasar'), now); assert.equal(r.status, 403);
r = await handleCarwash(new Request('https://x/api/wallet/moyasar', { method: 'POST', body: JSON.stringify({ secret_token: 'w'.repeat(30), type: 'payment_paid', data: { id: g3, status: 'paid', amount: 1, metadata: { co: co2, kind: 'sub' } } }) }), env, new URL('https://x/api/wallet/moyasar'), now); assert.equal(r.status, 200);
r = await P('me', { slug: 'ward-links' }, { cookie: own2 }); assert.equal(r.j.tenants.length, 2); assert.equal(r.j.tenant.slug, 'ward-links'); assert.equal(r.j.invoices[0].no, 'SD-2026-000002');
moyasarDown = true; r = await handleCarwash(new Request('https://x/api/wallet/moyasar', { method: 'POST', body: JSON.stringify({ secret_token: 'w'.repeat(30), data: { id: g3, metadata: { co: co2, kind: 'sub' } } }) }), env, new URL('https://x/api/wallet/moyasar'), now); assert.equal(r.status, 200); moyasarDown = false;
ok('الرقم المسجّل ما ينسرق، وإشعار ميسّر يفعّل الاشتراك حتى لو العميل قفل الصفحة (ويتأكد من ميسّر نفسها)');

// التجديد يمدد من نهاية المدة الحالية
r = await P('checkout', { renew: 'ward-cafe', period: 'y' }); assert.equal(r.s, 401);
r = await P('checkout', { renew: 'ward-cafe', period: 'y' }, { cookie: own2 }); assert.equal(r.j.amount, 149000); const co3 = r.j.co.id, g4 = r.j.given_id;
pays.set(g4, { id: g4, status: 'paid', amount: 149000, currency: 'SAR', metadata: { co: co3, kind: 'sub' }, source: { type: 'creditcard' } });
r = await P('pay/confirm', { co: co3 }); assert.equal(r.j.status, 'paid');
assert.equal((await env.BOT_KV.get('sd:tenant:ward-cafe', 'json')).until.slice(0, 10), '2027-12-18');
r = await P('pay/confirm', { co: co3 }); assert.equal((await env.BOT_KV.get('sd:tenant:ward-cafe', 'json')).until.slice(0, 10), '2027-12-18');
ok('التجديد يضيف سنة من نهاية الاشتراك الحالي، والتأكيد المكرر ما يضيف مرتين');

// السماح ثم الانتهاء
let t = await env.BOT_KV.get('sd:tenant:ward-links', 'json');
now = Date.parse(t.until) + 2 * 86400e3; assert.equal(phase(t, now), 'grace');
s = await T('ward-links', { op: 'state' }); assert.equal(s.s, 200);
now = Date.parse(t.until) + 4 * 86400e3; assert.equal(phase(t, now), 'expired');
s = await T('ward-links', { op: 'state' }); assert.equal(s.s, 402); assert.equal(s.j.owner, undefined); assert.ok(!/اشتراك/.test(s.j.error));
r = await P('login', { id: '0551112222', password: 'Wardcafe2026' }); const own3 = r.c;
s = await T('ward-links', { op: 'state', auth: { owner: 'cookie' } }, { cookie: own3 }); assert.equal(s.s, 402); assert.equal(s.j.owner, true); assert.equal(s.j.renew, '/app#billing');
ok('بعد الانتهاء: ٣ أيام سماح والصفحة شغالة، بعدها العملاء يشوفون "متوقفة مؤقتًا" بدون كلام فوترة، والمالك يشوف زر التجديد');

// خروج من كل الأجهزة
r = await P('logout-all', {}, { cookie: own3 }); assert.equal(r.s, 200);
assert.equal((await P('me', {}, { cookie: own2 })).s, 401); assert.equal((await P('me', {}, { cookie: own3 })).s, 401);
s = await T('ward-cafe', { op: 'state', auth: { owner: body } }); assert.equal(s.j.me.owner, false);
r = await P('logout'); assert.match(r.c, /^sd_own=$/);
ok('خروج من كل الأجهزة يطلّع كل الجلسات (حتى لوحة الإدارة القديمة)');

// دفعة يدوية من الإدارة = فاتورة بنفس التسلسل
const ad = { cookie: 'sd_admin=' + await makeSession(env, now) };
r = await P('admin', { action: 'pay', slug: 'ward-links', period: 'm', months: 1, amount: 39, method: 'تحويل بنكي', resume: true }, ad); assert.equal(r.s, 200); assert.equal(r.j.invoice, 'SD-2027-000001'); // سنة جديدة = تسلسل جديد
r = await P('admin', { action: 'list' }, ad); assert.equal(r.j.tenants.find((x) => x.slug === 'ward-links').phase, 'active'); assert.ok(r.j.month.revenue >= 3900);
ok('الدفع اليدوي (تحويل) يمدد ويطلع فاتورة بنفس التسلسل، ويظهر في دخل الشهر');

// ===== بدون مفاتيح ميسّر: دفع تجريبي آمن =====
env = mkEnv(false); ({ P, T } = mk(env));
r = await P('checkout', { kind: 'salon', period: 'm', name: 'صالون لمى', slug: 'lama-salon', phone: '0561234567', password: 'LamaSalon26' }); assert.equal(r.j.mode, 'test'); const cot = r.j.co.id, cc = r.c;
r = await P('pay/confirm', { co: cot, sim: true }, { origin: '' }); assert.equal(r.s, 403);
r = await P('pay/confirm', { co: cot, sim: true }, { cookie: cc }); assert.equal(r.j.status, 'paid'); assert.equal(r.j.loggedIn, true); assert.match(r.j.co.invoice, /^TEST-\d{4}-000001$/);
t = await env.BOT_KV.get('sd:tenant:lama-salon', 'json'); assert.equal(t.test, true); assert.ok(Date.parse(t.until) - now <= 86400e3);
assert.equal(await env.BOT_KV.get('sd:pays:' + new Date(now + 3 * 3600e3).toISOString().slice(0, 7)), null);
ok('بدون مفاتيح ميسّر: الدفع التجريبي يجرب الرحلة كاملة، والحساب تجريبي ليوم واحد وما يدخل في الدخل');

// القفل ما ينسرق: ٦٠ محاولة غلط لبطاقة عميل ما تقفل دخول الموظفين
env = mkEnv(false); ({ P, T } = mk(env));
s = await T('demo-cafe', { op: 'state' });
for (let i = 0; i < 60; i++) await T('demo-cafe', { op: 'lookup', phone: '0500000000', code: '0000' }, { 'x-real-ip': '9.9.9.' + i });
s = await T('demo-cafe', { op: 'staffPin', pin: '1234' }); assert.equal(s.s, 200);
ok('محاولات غلط على بطاقات العملاء ما تقفل دخول موظفين المحل');

// سرقة الحساب: مهاجم يبدأ اشتراك برقم الضحية ويدفع بعد ما الضحية يسجّل
env = mkEnv(true); ({ P, T } = mk(env));
r = await P('checkout', { kind: 'bio', period: 'm', name: 'مهاجم', slug: 'evil-page', phone: '0507777777', password: 'Attacker2026' }); const coA = r.j.co.id, gA = r.j.given_id, ckA = r.c;
r = await P('checkout', { kind: 'cafe', period: 'm', name: 'الضحية', slug: 'victim-cafe', phone: '0507777777', password: 'Victim20266' }); const coV = r.j.co.id, gV = r.j.given_id, ckV = r.c;
pays.set(gV, { id: gV, status: 'paid', amount: 14900, currency: 'SAR', metadata: { co: coV, kind: 'sub' }, source: { type: 'creditcard' } });
r = await P('pay/confirm', { co: coV }, { cookie: ckV }); assert.equal(r.j.status, 'paid'); assert.equal(r.j.loggedIn, true);
pays.set(gA, { id: gA, status: 'paid', amount: 3900, currency: 'SAR', metadata: { co: coA, kind: 'sub' }, source: { type: 'creditcard' } });
r = await P('pay/confirm', { co: coA }, { cookie: ckA }); assert.equal(r.j.status, 'conflict'); assert.equal(r.j.loggedIn, undefined); assert.equal(r.c, '');
const acct = await env.BOT_KV.get('sd:acct:0507777777', 'json'); assert.deepEqual(acct.slugs, ['victim-cafe']); assert.equal(await env.BOT_KV.get('sd:tenant:evil-page'), null);
r = await P('login', { id: '0507777777', password: 'Attacker2026' }); assert.equal(r.s, 403);
ok('ما ينسرق الحساب: اشتراك ثاني بنفس الرقم ما ينربط بالحساب ولا يدخل صاحبه، والدفعة تتعلّم للاسترجاع');

// صفحة طويلة الرابط ومأخوذ: الرقم الإضافي ما ينقص
const long = 'a' + 'b'.repeat(30); await env.BOT_KV.put('sd:tenant:' + long, JSON.stringify({ slug: long, kind: 'bio', coId: 'other' }));
const coL = { id: 'L'.repeat(24), kind: 'bio', period: 'm', months: 1, total: 3900, vat: 0, lines: [], attempts: ['gL'], signup: { name: 'طويل', slug: long, phone: '0508888888', pw: { salt: 'x', hash: 'y' } } };
await env.BOT_KV.put('sd:co:' + coL.id, JSON.stringify(coL));
r = await applyPaid(env, coL, { id: 'gL', status: 'paid', amount: 3900, currency: 'SAR', metadata: { co: coL.id } }, now); assert.equal(r.ok, true); assert.equal(r.co.slugFinal, long.slice(0, 29) + '-2');
ok('رابط بطول ٣١ ومأخوذ ياخذ رقم في آخره بدل ما يعلق الدفع');

// إيقاف وتشغيل مشترك برقم جوال، واستعادة كلمة المرور برابط من الإدارة
const ad2 = { cookie: 'sd_admin=' + await makeSession(env, now) };
await P('admin', { action: 'suspend', slug: 'victim-cafe' }, ad2); await P('admin', { action: 'resume', slug: 'victim-cafe' }, ad2);
assert.equal((await env.BOT_KV.get('sd:tenant:victim-cafe', 'json')).status, 'active');
r = await P('admin', { action: 'code', slug: 'victim-cafe' }, ad2); r = await P('activate', { code: r.j.code, password: 'NewVictim2026' }); assert.equal(r.s, 200);
r = await P('me', {}, { cookie: r.c }); assert.equal(r.s, 200); assert.equal(r.j.tenant.slug, 'victim-cafe');
r = await P('login', { id: '+966 50 777 7777', password: 'NewVictim2026' }); assert.equal(r.s, 200);
r = await P('login', { id: '0507777777', password: 'Victim20266' }); assert.equal(r.s, 403);
ok('الإيقاف والتشغيل ما يخرب حساب الجوال، ورابط الاستعادة يغيّر كلمة مرور الحساب نفسه');

// بدون مفاتيح: ما نمدد مشترك حقيقي بدفع تجريبي
const kvReal = env.BOT_KV; env = mkEnv(false); env.BOT_KV = kvReal; ({ P, T } = mk(env));
r = await P('login', { id: '0507777777', password: 'NewVictim2026' });
r = await P('checkout', { renew: 'victim-cafe', period: 'y' }, { cookie: r.c }); assert.equal(r.s, 400);
ok('الدفع التجريبي ما يمدد اشتراك حقيقي ولا يطلع فاتورة حقيقية');

// applyPaid يرفض دفعة مو من محاولات هذا الطلب
r = await applyPaid(env, { id: 'X', total: 100, attempts: ['a'] }, { id: 'b', status: 'paid', amount: 100, currency: 'SAR', metadata: { co: 'X' } }, now); assert.equal(r.ok, false);
r = await subWebhook(env, { data: { id: 'zz', metadata: { co: 'NOPE' } } }, now); assert.equal(r.skip, true);
ok('دفعة غريبة أو طلب مو موجود ما يأثر على شي');
// --- الإحالة: صاحب الرابط ياخذ الأيام اللي يحددها المالك، مرة وحدة، وبس على دفعة حقيقية
{
  const e2 = mkEnv(true); const { P: P2 } = mk(e2); const adm = { cookie: 'sd_admin=' + await makeSession(e2, now) };
  const buy = async (slug, phone, ref) => { const r = await P2('checkout', { kind: 'cafe', period: 'm', name: 'نشاط ' + slug, slug, phone, password: 'Passw0rd2026', ref }); const g = r.j.given_id, co = r.j.co.id;
    pays.set(g, { id: g, status: 'paid', amount: 14900, currency: 'SAR', metadata: { co, kind: 'sub' }, source: { type: 'applepay' } }); const c = await P2('pay/confirm', { co }); assert.equal(c.j.status, 'paid'); };
  await buy('ref-owner', '0551110001');
  const before = (await e2.BOT_KV.get('sd:tenant:ref-owner', 'json')).until;
  let r = await P2('admin', { action: 'refcfg', days: 45, partners: 'lamar, x' }, adm); assert.equal(r.s, 200); assert.deepEqual(r.j.refs.partners, ['lamar']);
  await buy('ref-new', '0551110002', 'ref-owner');
  assert.equal((await e2.BOT_KV.get('sd:tenant:ref-owner', 'json')).until, before, 'nothing before the 7-day refund window');
  assert.equal((await settleReferrals(e2, now + 3 * 86400e3)).granted, 0);
  assert.equal((await settleReferrals(e2, now + 8 * 86400e3)).granted, 1);
  assert.equal((await settleReferrals(e2, now + 9 * 86400e3)).granted, 0, 'only once');
  const after = await e2.BOT_KV.get('sd:tenant:ref-owner', 'json');
  assert.equal(Date.parse(after.until) - Date.parse(before), 45 * 86400e3); assert.equal(after.refCount, 1);
  await buy('ref-trial', '0551110009', 'nobody-here'); // كود مو موجود: ما يصير شي
  assert.equal((await e2.BOT_KV.get('sd:tenant:ref-owner', 'json')).refCount, 1);
  await buy('via-lamar', '0551110003', 'lamar');
  r = await P2('admin', { action: 'list' }, adm); const L = r.j.refs.list;
  assert.ok(L.some((x) => x.slug === 'via-lamar' && x.partner)); assert.ok(L.some((x) => x.slug === 'ref-new' && x.days === 45 && !x.pending));
  ok('الإحالة: الأيام المجانية حسب إعداد المالك وتنضاف بعد مهلة الاسترجاع مرة وحدة، والكود الغلط ما يعطي شي، وأكواد الشركاء تنحسب');
}
// --- تذكير التجديد: قبل ٧ و٣ و١ أيام، مرة وحدة لكل تذكير، والتجريبي ما يوصله شي
{
  const e3 = mkEnv(true), kv = e3.BOT_KV, sent = [];
  const api = { template: async (to, name, lang, params) => { sent.push({ to, name, params }); } };
  const mkT = async (slug, days, extra = {}) => { await kv.put('sd:tenant:' + slug, JSON.stringify({ slug, name: 'محل ' + slug, kind: 'cafe', status: 'active', ownerPhone: '0551230000', until: new Date(now + days * 86400e3).toISOString(), ...extra })); };
  await mkT('a-three', 3); await mkT('b-ten', 10); await mkT('c-test', 3, { test: true }); await mkT('d-one', 1);
  await kv.put('sd:tenants', JSON.stringify(['a-three', 'b-ten', 'c-test', 'd-one']));
  let r = await renewReminders(e3, { api, templates: { renewReminder: 'subscription_renewal', lang: 'ar' }, now });
  assert.equal(r.sent, 2); assert.deepEqual(sent.map((x) => x.params[1]).sort(), ['3 أيام', 'يوم واحد']); assert.equal(sent[0].to, '966551230000');
  r = await renewReminders(e3, { api, templates: { renewReminder: 'subscription_renewal' }, now }); assert.equal(r.sent, 0, 'no repeats');
  r = await renewReminders(e3, { api: null, templates: {}, now }); assert.equal(r.due.length, 2, 'owner still gets the list without a template');
  ok('تذكير التجديد قبل ٣ و١ أيام يوصل مرة وحدة، والحسابات التجريبية ما يوصلها شي');
}
console.log(`\nbilling: ${n} passed`);

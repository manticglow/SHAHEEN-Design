import { createHash } from 'node:crypto';
// بوت واتساب شاهين ديزاين — Cloudflare Worker
import { createBot, cfgFrom } from './flow.js';
import { handleCms, isAdmin, staffSession, getContent, catalogFromContent, sameOrigin, adminByPhone } from './cms.js';
import ADMIN_HTML from './admin-html.js';
import TEAM_HTML from './team-html.js';
import { handleBooking, bookingNotifier, openSlots, reserveSlot, bookCfg, whenLabel } from './booking.js';
import { handleStore, getStore, bookFromStore } from './store.js';
import { recordHit, ownerApi, followUpDigest } from './owner.js';
import { productIds, siteDefaults } from './seo.js';
import { messagesFrom, templatesFrom } from './messages.js';
import { customerBookingNotice, sendReminders } from './notify.js';
import { handleCarwash } from './carwash.js';
import { handleOrder } from './order.js';
import { handleTenant, handlePlatform } from './saas/platform.js';
import { sweepCheckouts, renewReminders, settleReferrals } from './saas/billing.js';
import { handleLegal, audit } from './compliance.js';
import { sendPush } from './push.js';
import { opsError, cronDone, opsStatus } from './ops.js';
import { limited, same } from './saas/core.js';
import { handleEntidab, morningGreetings } from './entidab.js';

const ADMIN_CSP = "default-src 'self'; script-src 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
// اللوحة تسمح بسكربتها المكتوب فيها بس (ببصمته)، بدل أي سكربت داخلي — لو انحقن شي من بيانات العملاء ما يشتغل
const inlineHashes = (html) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`).join(' ');
const OWNER_CSP = ADMIN_CSP.replace("script-src 'unsafe-inline'", "script-src 'self' " + inlineHashes(ADMIN_HTML));
const TEAM_CSP = ADMIN_CSP.replace("script-src 'unsafe-inline'", "script-src 'self' " + inlineHashes(TEAM_HTML));

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8' } });

// ---------- WhatsApp Cloud API ----------
export function makeApi(env, fetchImpl = fetch) {
  const base = (env.GRAPH_BASE || 'https://graph.facebook.com').replace(/\/$/, '');
  const url = `${base}/${env.GRAPH_VERSION || 'v26.0'}/${env.PHONE_NUMBER_ID}/messages`;
  async function post(payload) {
    const r = await fetchImpl(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.WA_TOKEN}`, 'content-type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
    });
    if (!r.ok) throw new Error(`WhatsApp API ${r.status}: ${await r.text()}`);
    return r.json().catch(() => ({}));
  }
  const to = (n) => ({ recipient_type: 'individual', to: String(n) });
  return {
    text: (n, body) => post({ ...to(n), type: 'text', text: { preview_url: true, body: String(body).slice(0, 4096) } }),
    buttons: (n, body, buttons) => post({ ...to(n), type: 'interactive', interactive: {
      type: 'button', body: { text: String(body).slice(0, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title } })) },
    } }),
    list: (n, { body, button, sections }) => post({ ...to(n), type: 'interactive', interactive: {
      type: 'list', body: { text: String(body).slice(0, 4096) }, action: { button, sections },
    } }),
    template: (n, name, lang, params) => post({ ...to(n), type: 'template', template: {
      name, language: { code: lang },
      components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p) })) }],
    } }),
    // رسالة فيها زر يفتح رابط (الرابط ما يطلع كنص طويل)
    link: (n, body, label, url) => post({ ...to(n), type: 'interactive', interactive: {
      type: 'cta_url', body: { text: String(body).slice(0, 1024) },
      action: { name: 'cta_url', parameters: { display_text: String(label).slice(0, 20), url } },
    } }),
    read: (id) => post({ status: 'read', message_id: id }),
  };
}

// ---------- security ----------
async function validSignature(env, raw, header) {
  if (!env.APP_SECRET) return false;
  if (!header || !header.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  const got = header.slice(7);
  if (got.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function leadsPage(leads) {
  const rows = leads.map((l) => `<tr><td>${esc(l.id)}</td><td>${esc(l.at?.slice(0, 16).replace('T', ' '))}</td><td>${esc(l.name)}</td><td>${esc(l.org)}</td><td>${esc(l.serviceName || l.services || l.reason)}</td><td>${esc(l.timeline)}</td><td>${esc(l.budget)}</td><td>${esc(l.pref)}</td><td>${esc(l.details)}</td><td><a href="https://wa.me/${esc(l.wa)}">+${esc(l.wa)}</a></td><td>${esc(l.source)}</td></tr>`).join('');
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>طلبات شاهين ديزاين</title>
<style>body{font-family:system-ui,Tahoma,sans-serif;margin:0;padding:24px;background:#F1ECDF;color:#0E0E11}h1{font-size:22px}table{border-collapse:collapse;width:100%;background:#fff;font-size:14px}th,td{border:1px solid #E2D9C6;padding:8px 10px;text-align:start;vertical-align:top}th{background:#0E0E11;color:#F1ECDF}a{color:#8A6A3E}.wrap{overflow-x:auto}</style></head>
<body><h1>آخر الطلبات (${leads.length})</h1><div class="wrap"><table><thead><tr><th>رقم الطلب</th><th>الوقت (UTC)</th><th>الاسم</th><th>الجهة</th><th>الخدمة</th><th>الموعد</th><th>الميزانية</th><th>التواصل</th><th>التفاصيل</th><th>واتساب</th><th>المصدر</th></tr></thead><tbody>${rows || '<tr><td colspan="11">ما فيه طلبات للحين</td></tr>'}</tbody></table></div></body></html>`;
}

// تنبيه المالك بشكوى أو طلب بيانات: واتساب (نص لو كان نشط خلال ٢٣ ساعة، وإلا القالب) + إشعار الجوال
async function ownerAlert(env, text, params) {
  const cfg = cfgFrom(env), api = makeApi(env, env.__fetch || fetch), kv = env.BOT_KV;
  try { await sendPush(kv, { title: params[1], body: params[0] + ' · ' + params[2], url: '/admin#compliance', tag: 'lg-' + params[2] }); } catch (e) { console.log('push failed', String(e)); }
  if (!cfg.admins.length) return;
  const lastSeen = Number((await kv.get('owner:lastSeen')) || 0);
  // حد للرسائل: أكثر من ٦ تنبيهات بالساعة (مثلًا سيل شكاوى وهمية) يكتفي بإشعار الجوال بدون رسائل واتساب مدفوعة
  if (await limited(kv, 'owneralert', 6, 3600e3, Date.now())) return;
  if (Date.now() - lastSeen < 23 * 3600e3) { for (const a of cfg.admins) await api.text(a, text); return; }
  if (cfg.alertTemplate) for (const a of cfg.admins) await api.template(a, cfg.alertTemplate, cfg.templateLang, params.map((x) => String(x).slice(0, 60)));
}

// سجل نشاط اللوحة: كل تعديل ناجح من المالك أو الموظف ينحفظ بوقته ومساره (بدون محتوى الطلب)
const PUBLIC_WRITES = /^\/api\/(entidab\/|hit|order|booking|slots|legal\/(complaint|data-request|consent)|t\/|wallet\/|platform\/(signup|checkout|pay|wal|login|logout|account|renew|otp))/;

export default {
  async fetch(request, env, ctx) {
    let res;
    try { res = await route(request, env, ctx); }
    catch (e) { await opsError(env && env.BOT_KV, 'request ' + new URL(request.url).pathname.slice(0, 40), e); res = json({ error: 'صار خطأ عندنا، جرّب بعد شوي' }, 500); } // أي خطأ غير متوقع ينسجّل للمالك
    try {
      if (request.method !== 'GET' && request.method !== 'HEAD' && res.status < 400) {
        const u = new URL(request.url), routed = u.searchParams.get('__p'), path = routed != null ? '/' + routed.replace(/^\/+/, '') : u.pathname;
        if (path.startsWith('/api/') && !PUBLIC_WRITES.test(path)) {
          const who = (await isAdmin(request, env)) ? 'owner' : await staffSession(request, env).then((x) => (x ? 'staff:' + x.name : null)).catch(() => null);
          if (who) { const w = audit(env.BOT_KV, { who, method: request.method, path: path.slice(0, 120), status: res.status }); if (ctx && ctx.waitUntil) ctx.waitUntil(w); else await w; }
        }
      }
    } catch (e) { console.log('audit hook failed', String(e)); }
    return res;
  },
};

async function route(request, env, ctx) {
  {
    const url = new URL(request.url);
    // على Vercel كل الطلبات تمر على دالة وحدة، والمسار الأصلي يجي في __p
    const routed = url.searchParams.get('__p');
    if (routed != null) { url.pathname = '/' + routed.replace(/^\/+/, ''); url.searchParams.delete('__p'); }

    // لوحة التحكم
    if (url.pathname === '/admin' || url.pathname === '/admin/') {
      // الموظف (أو المالك لو طلب ?view=team) ياخذ تطبيق الفريق، والمالك ياخذ لوحة التحكم
      const isOwner = await isAdmin(request, env);
      const team = (!isOwner && await staffSession(request, env)) || (isOwner && url.searchParams.get('view') === 'team');
      if (team) return new Response(TEAM_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': TEAM_CSP, 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'x-robots-tag': 'noindex' } });
      return new Response(ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': OWNER_CSP, 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'x-robots-tag': 'noindex' } });
    }
    // زيارات الموقع (عدّاد بسيط بدون بيانات شخصية)
    if (url.pathname === '/api/hit' && request.method === 'POST') return recordHit(request, env.BOT_KV);
    // لوحة المالك
    if (url.pathname.startsWith('/api/owner/')) {
      // المالك يشوف كل شي، والموظف يشوف الطلبات ويحدّث الحالة والملاحظات بس
      const who = (await isAdmin(request, env)) ? { role: 'owner' } : await staffSession(request, env).then((x) => x && { role: 'staff', id: x.id, name: x.name });
      if (!who) return new Response(JSON.stringify({ error: 'سجّل دخول' }), { status: 401, headers: { 'content-type': 'application/json; charset=utf-8' } });
      if (request.method !== 'GET' && !sameOrigin(request)) return new Response(JSON.stringify({ error: 'origin' }), { status: 403 });
      return ownerApi(request, env.BOT_KV, url, Date.now(), who);
    }
    // تعديلات المتجر (للمالك فقط)
    if (url.pathname === '/api/store' || url.pathname.startsWith('/api/store/')) {
      if (!(await isAdmin(request, env))) return new Response(JSON.stringify({ error: 'سجّل دخول' }), { status: 401, headers: { 'content-type': 'application/json; charset=utf-8' } });
      if (request.method !== 'GET' && !sameOrigin(request)) return new Response(JSON.stringify({ error: 'origin' }), { status: 403 });
      if (url.pathname === '/api/store/defaults') return new Response(JSON.stringify(siteDefaults(env.__siteFile)), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
      return handleStore(request, env.BOT_KV, url, { ids: productIds(env.__siteFile) });
    }
    // حجز الاستشارة
    if (url.pathname === '/api/order') return handleOrder(request, env, { sameOrigin });
    if (url.pathname === '/api/slots' || url.pathname === '/api/booking') {
      const api = makeApi(env, env.__fetch || fetch);
      const owner = bookingNotifier({ kv: env.BOT_KV, api, cfg: cfgFrom(env) });
      const notify = async (lead) => {
        try { await owner(lead); } catch (e) { await opsError(env.BOT_KV, 'booking owner alert', e); }
        try { await customerBookingNotice({ api, templates: templatesFrom(await getContent(env.BOT_KV)), lead }); } catch (e) { await opsError(env.BOT_KV, 'booking customer confirm', e); }
      };
      return handleBooking(request, env, url, { notify });
    }
    // تجربة نظام المغسلة (/carwash)
    if (url.pathname.startsWith('/api/wallet/')) return handleCarwash(request, env, url);
    // نظام الانتداب (الصيانة والبلاغات): /entidab
    if (url.pathname.startsWith('/api/entidab/')) return handleEntidab(request, env, url);
    // أنظمة الاشتراك: صفحات المشتركين والمنصة
    if (url.pathname.startsWith('/api/t/')) return handleTenant(request, env, url);
    if (url.pathname.startsWith('/api/platform/')) return handlePlatform(request, env, url);
    // تذكير مواعيد اليوم (Vercel Cron يناديه كل صباح)
    if (url.pathname === '/api/cron/reminders') {
      const secret = String(env.CRON_SECRET || '');
      if (!secret || !same(String(request.headers.get('authorization') || ''), `Bearer ${secret}`)) return json({ error: 'forbidden' }, 403);
      const r = await sendReminders({ kv: env.BOT_KV, api: makeApi(env, env.__fetch || fetch), templates: templatesFrom(await getContent(env.BOT_KV)) });
      const errs = []; const fail = async (w, e) => { errs.push(w + ': ' + String((e && e.message) || e).slice(0, 120)); await opsError(env.BOT_KV, 'cron ' + w, e); };
      if (r.failed && r.failed.length) await fail('reminders', r.failed.length + ' تذكير ما وصل');
      let entidab = null; try { entidab = await morningGreetings(env.BOT_KV); } catch (e) { await fail('entidab', e); } // صباح الخير لفريق الصيانة والبلاغات
      let sweep = null; try { sweep = await sweepCheckouts(env); } catch (e) { await fail('sweep', e); } // دفعات اشتراكات انقفلت صفحتها قبل الرجوع
      let digest = null; try { digest = await followUpDigest(env.BOT_KV); } catch (e) { await fail('digest', e); } // إشعار متابعات اليوم للمالك والموظفين
      let renew = null; try { // تذكير المشتركين قبل نهاية اشتراكهم، وإشعار للمالك بالقائمة
        renew = await renewReminders(env, { api: makeApi(env, env.__fetch || fetch), templates: templatesFrom(await getContent(env.BOT_KV)) });
        if (renew.due.length) await sendPush(env.BOT_KV, { title: `${renew.due.length} اشتراك قرب ينتهي`, body: renew.due.slice(0, 4).map((x) => `${x.name} (${x.left} ${x.left === 1 ? 'يوم' : 'أيام'})`).join('، '), url: '/app#admin', tag: 'renew' }, { toWho: 'owner' });
      } catch (e) { await fail('renew', e); }
      let refs = null; try { refs = await settleReferrals(env); } catch (e) { await fail('referrals', e); } // مكافآت الإحالة بعد مهلة الاسترجاع
      await cronDone(env.BOT_KV, { reminders: r.sent || 0, entidab, sweep, digest, renew: renew && { sent: renew.sent, due: renew.due.length }, refs }, errs);
      if (errs.length) { try { await sendPush(env.BOT_KV, { title: 'فيه مشكلة في التشغيل اليومي', body: errs.slice(0, 2).join(' · '), url: '/admin#settings', tag: 'ops' }, { toWho: 'owner' }); } catch {} }
      return json({ ...r, sweep, digest, renew, refs, errors: errs });
    }
    // الشكاوى وطلبات البيانات وتقرير الامتثال
    if (url.pathname.startsWith('/api/legal/')) return handleLegal(request, env, url, { isAdmin: (r) => isAdmin(r, env), sameOrigin, notify: (t, p) => ownerAlert(env, t, p) });
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/')) return handleCms(request, env, url);

    // البوت ياخذ الخدمات والميزانيات من المحتوى اللي تعدله في اللوحة
    const content = url.pathname === '/webhook' && request.method === 'POST' ? await getContent(env.BOT_KV) : null;
    const catalog = content ? catalogFromContent(content) : undefined;
    const messages = content ? messagesFrom(content) : undefined;
    const hasAccount = async (phone, kind) => (kind === 'admin' ? !!(await adminByPhone(env, phone)) : !!(await env.BOT_KV.get('sd:acct:' + phone))); // الدخول بالواتساب
    const extras = content ? { faq: content.faq, works: content.works } : undefined;
    // حجز الاستشارة من داخل الواتساب: نفس مواعيد الموقع ونفس جدول المحجوز
    const booking = {
      label: whenLabel,
      slots: async (t) => openSlots(env.BOT_KV, bookFromStore(bookCfg(env), await getStore(env.BOT_KV)), t),
      book: async ({ now: t, ...o }) => reserveSlot(env.BOT_KV, bookFromStore(bookCfg(env), await getStore(env.BOT_KV)), { ...o, now: t }),
    };
    const bot = createBot({ kv: env.BOT_KV, api: makeApi(env, env.__fetch || fetch), cfg: cfgFrom(env), log: (...a) => console.log(...a), catalog, messages, hasAccount, extras, booking });

    if (url.pathname === '/webhook' && request.method === 'GET') {
      const ok = url.searchParams.get('hub.mode') === 'subscribe' && env.VERIFY_TOKEN && same(String(url.searchParams.get('hub.verify_token') || ''), String(env.VERIFY_TOKEN));
      return ok ? new Response(url.searchParams.get('hub.challenge') || '', { status: 200 }) : new Response('forbidden', { status: 403 });
    }

    if (url.pathname === '/webhook' && request.method === 'POST') {
      const raw = await request.text();
      if (!(await validSignature(env, raw, request.headers.get('x-hub-signature-256')))) return new Response('bad signature', { status: 401 });
      let body; try { body = JSON.parse(raw); } catch { return new Response('bad json', { status: 400 }); }
      const work = bot.handle(body);
      if (ctx && ctx.waitUntil) ctx.waitUntil(work); else await work;
      return new Response('ok', { status: 200 });
    }

    if (url.pathname === '/leads') {
      const lk = String(env.LEADS_KEY || ''), given = String(url.searchParams.get('key') || '');
      let diff = !lk || given.length !== lk.length ? 1 : 0;
      for (let i = 0; i < lk.length; i++) diff |= lk.charCodeAt(i) ^ given.charCodeAt(i % (given.length || 1));
      const byKey = !diff;
      if (!byKey && !(await isAdmin(request, env))) return new Response('forbidden', { status: 403 });
      const leads = await bot.recentLeads(100);
      return url.searchParams.get('format') === 'json' ? json(leads)
        : new Response(leadsPage(leads), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }

    return new Response('not found', { status: 404 });
  }
}

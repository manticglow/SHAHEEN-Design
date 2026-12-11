import { createHash } from 'node:crypto';
// صفحات قابلة للأرشفة: كل منتج له رابط (/salla، /wallet …) بعنوان ووصف وصورة معاينة خاصة فيه
// يقرأ بيانات المنتجات من lib/site.html نفسه، فأي تعديل على الأسعار والنصوص هناك يظهر هنا تلقائيًا
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { getStore, applyStore, publicStore } from './store.js';
import { getContent } from './cms.js';

const BRAND = 'شاهين ديزاين';
const HOME_TITLE = 'شاهين ديزاين | تصميم وبرمجة مواقع ومتاجر سلة وأنظمة في جدة';
const HOME_DESC = 'شاهين ديزاين في جدة: مواقع شركات، ثيمات سلة، أنظمة تشغيل، بطاقات ولاء Apple Wallet، منيو QR وبوت واتساب. احجز استشارة مجانية ١٥ دقيقة.';
const BOOK_TITLE = 'احجز استشارة مجانية ١٥ دقيقة | شاهين ديزاين';
const BOOK_DESC = 'اختر اليوم والوقت المناسب لك، ونتكلم ١٥ دقيقة عن مشروعك: موقع، متجر سلة، نظام، أو أتمتة. مجانًا وبدون التزام.';
const PHONE = '+966582409776';

let cache = null;
export function loadSite(file = join(process.cwd(), 'lib', 'site.html')) {
  if (cache && cache.file === file) return cache;
  const html = readFileSync(file, 'utf8');
  cache = { file, html, data: extractData(html) };
  return cache;
}

function block(html, start, end) {
  const i = html.indexOf(start); if (i < 0) return '';
  const j = html.indexOf(end, i); if (j < 0) return '';
  return html.slice(i, j + end.length);
}

export function extractData(html) {
  try {
    const code = [block(html, 'var CATS=', '};'), block(html, 'var TIERS_BY=', '\n};'), block(html, 'var PRODUCTS=', '\n];'), 'var CONTACT_PHONE=(' + JSON.stringify((/phone:'(\d+)'/.exec(html) || [])[1] || '') + ');'].join('\n');
    const ctx = {}; vm.runInNewContext(code + '\nthis.out={CATS:CATS,TIERS_BY:TIERS_BY,PRODUCTS:PRODUCTS};', ctx, { timeout: 200 });
    const { CATS, TIERS_BY, PRODUCTS } = ctx.out;
    return PRODUCTS.map((p) => {
      const tiers = (TIERS_BY[p.id] || []).map((t) => ({ name: t[0], price: t[1], days: t[2], sub: t[3], items: t[4], support: t[5] }));
      return { id: p.id, name: p.name, full: p.full || p.name, cat: CATS[p.cat] || '', desc: p.desc || p.short || '', short: p.short || '', hook: p.hook || '', tag: p.tag || '', days: p.days || '', support: p.support || '', inc: p.inc || [], tiers, from: tiers.length ? tiers[0].price : p.price, to: tiers.length ? tiers[tiers.length - 1].price : p.price };
    });
  } catch (e) { console.log('seo: could not read products', String(e)); return []; }
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ldJson = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
// بيانات المتجر تنحط كـ JSON (مو سكربت)، وسكربت ثابت يقراها: كذا بصمة السكربت ما تتغير مع البيانات
const STORE_LOADER = "window.SD_PATHS=1;try{window.SD_STORE=JSON.parse(document.getElementById('sd-store').textContent)}catch(e){window.SD_STORE={}}";

export function routeOf(pathname, products) {
  const p = pathname.replace(/\/+$/, '') || '/';
  if (p === '/' || p === '/index') return { kind: 'home' };
  if (p === '/book') return { kind: 'book' };
  const id = p.slice(1);
  const prod = products.find((x) => x.id === id);
  return prod ? { kind: 'product', product: prod } : null;
}

function business(origin, products) {
  return {
    '@type': 'ProfessionalService', '@id': `${origin}/#business`, name: BRAND, alternateName: 'Shaheen Design',
    url: `${origin}/`, logo: `${origin}/icon-512.png`, image: `${origin}/og/home.png`, telephone: PHONE,
    description: HOME_DESC,
    address: { '@type': 'PostalAddress', addressLocality: 'جدة', addressRegion: 'منطقة مكة المكرمة', addressCountry: 'SA' },
    areaServed: [{ '@type': 'City', name: 'جدة' }, { '@type': 'City', name: 'مكة المكرمة' }, { '@type': 'City', name: 'الرياض' }, { '@type': 'Country', name: 'المملكة العربية السعودية' }],
    openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'], opens: '17:00', closes: '22:00' }],
    founder: { '@type': 'Person', name: 'عبدالرحمن فهد شاهين' },
    potentialAction: { '@type': 'ReserveAction', name: 'احجز استشارة مجانية', target: `${origin}/book` },
    hasOfferCatalog: { '@type': 'OfferCatalog', name: 'منتجات شاهين ديزاين', itemListElement: products.map((p) => ({
      '@type': 'Offer', url: `${origin}/${p.id}`,
      itemOffered: { '@type': 'Service', name: p.full, description: p.short },
    })) },
  };
}

// أسئلة شائعة لكل منتج من بياناته نفسها (تظهر في الصفحة وفي بيانات FAQPage لمحركات البحث والذكاء الاصطناعي)
export function faqFor(p) {
  const qa = [];
  if (p.days) qa.push([`كم مدة تنفيذ ${p.full}؟`, `مدة التنفيذ ${p.days} حسب الباقة وحجم المشروع، ونحدد الموعد بالضبط في عرض السعر.`]);
  if ((p.inc || []).length) qa.push([`وش يشمل ${p.full}؟`, `${p.inc.join('، ')}.${p.tiers.length ? ` ومتوفر بـ${p.tiers.length} باقات: ${p.tiers.map((t) => t.name).join('، ')}.` : ''}`]);
  qa.push([`كيف أطلب ${p.full}؟`, 'احجز استشارة مجانية ١٥ دقيقة أو اطلب عرض سعر من الصفحة، ونرسل لك عرض سعر مكتوب قبل أي دفعة.']);
  qa.push(['هل تخدمون خارج جدة؟', 'نعم، مقرنا جدة ونخدم كل مدن المملكة عن بعد، والتسليم والتدريب أونلاين.']);
  return qa;
}

export function metaFor(route, origin, products) {
  if (route.kind === 'product') {
    const p = route.product;
    const title = `${p.full} في جدة | اطلب عرض سعر | ${BRAND}`;
    const desc = clipWords(`${p.full} في جدة، ${p.desc} اطلب عرض سعر مجاني.`, 160); // قوقل يعرض ~١٦٠ حرف
    const ld = { '@context': 'https://schema.org', '@graph': [
      business(origin, products),
      { '@type': 'Service', '@id': `${origin}/${p.id}#service`, name: p.full, serviceType: p.cat, description: p.desc, url: `${origin}/${p.id}`, image: `${origin}/og/${p.id}.png`,
        provider: { '@id': `${origin}/#business` }, areaServed: { '@type': 'Country', name: 'المملكة العربية السعودية' },
        hasOfferCatalog: { '@type': 'OfferCatalog', name: `باقات ${p.full}`,
          itemListElement: p.tiers.map((t) => ({ '@type': 'Offer', name: `باقة ${t.name}`, description: t.sub })) } },
      { '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'المتجر', item: `${origin}/` },
        { '@type': 'ListItem', position: 2, name: p.cat || 'المنتجات', item: `${origin}/` },
        { '@type': 'ListItem', position: 3, name: p.full, item: `${origin}/${p.id}` }] },
      { '@type': 'FAQPage', '@id': `${origin}/${p.id}#faq`, mainEntity: faqFor(p).map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    ] };
    return { title, desc, url: `${origin}/${p.id}`, image: `${origin}/og/${p.id}.png`, alt: `${p.full} من شاهين ديزاين`, ld };
  }
  if (route.kind === 'book') {
    return { title: BOOK_TITLE, desc: BOOK_DESC, url: `${origin}/book`, image: `${origin}/og/book.png`, alt: 'احجز استشارة مجانية مع شاهين ديزاين',
      ld: { '@context': 'https://schema.org', '@graph': [business(origin, products)] } };
  }
  return { title: HOME_TITLE, desc: HOME_DESC, url: `${origin}/`, image: `${origin}/og/home.png`, alt: 'متجر شاهين ديزاين',
    ld: { '@context': 'https://schema.org', '@graph': [business(origin, products),
      { '@type': 'WebSite', '@id': `${origin}/#site`, url: `${origin}/`, name: BRAND, alternateName: ['Shaheen Design', 'شاهين'], inLanguage: 'ar-SA', publisher: { '@id': `${origin}/#business` } }] } };
}

// الرابط الرسمي دايمًا www.shaheendesign.sa (حتى لو الطلب جا من الدومين بدون www أو نسخة معاينة)
export const siteOrigin = (url) => process.env.SITE_ORIGIN || (/(^|\.)shaheendesign\.sa$/.test(url.hostname) ? 'https://www.shaheendesign.sa' : url.origin);
const clipWords = (s, n) => { if (s.length <= n) return s; const c = s.slice(0, n - 1); return c.slice(0, Math.max(c.lastIndexOf(' '), n - 20)).replace(/[،,.\s]+$/, '') + '…'; };
export function injectMeta(html, m, store) {
  const head = [
    `<title>${esc(m.title)}</title>`,
    `<meta name="description" content="${esc(m.desc)}">`,
    `<link rel="canonical" href="${esc(m.url)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${BRAND}">`,
    `<meta property="og:locale" content="ar_SA">`,
    `<meta property="og:title" content="${esc(m.title)}">`,
    `<meta property="og:description" content="${esc(m.desc)}">`,
    `<meta property="og:url" content="${esc(m.url)}">`,
    `<meta property="og:image" content="${esc(m.image)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${esc(m.alt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(m.title)}">`,
    `<meta name="twitter:description" content="${esc(m.desc)}">`,
    `<meta name="twitter:image" content="${esc(m.image)}">`,
    `<script type="application/ld+json">${ldJson(m.ld)}</script>`,
    `<script type="application/json" id="sd-store">${ldJson(store || {})}</script>`,
    `<script>${STORE_LOADER}</script>`,
  ].join('\n');
  // نشيل العنوان والوصف ومعاينة og الموجودة في الملف ونحط الجديدة
  let out = html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta\s+name="description"[^>]*>\s*/i, '')
    .replace(/<meta\s+(?:property|name)="(?:og|twitter):[^"]*"[^>]*>\s*/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>\s*/i, '');
  return out.replace(/<meta name="viewport"[^>]*>/i, (v) => `${v}\n${head}`);
}

// كل صفحة منتج لها عنوان H1 ونص خاص فيها داخل الـHTML نفسه، عشان قوقل ما يشوف ١٤ نسخة من الصفحة الرئيسية
const HERO_H1 = /<h1>موقعك أو نظامك جاهز خلال أسابيع\. <span>ونبدأ باستشارة مجانية\.<\/span><\/h1>/;
function heroFor(route) {
  if (route.kind === 'product') {
    const p = route.product;
    const inc = (p.inc || []).slice(0, 6).map((x) => `<li>${esc(x)}</li>`).join('');
    const tiers = (p.tiers || []).map((t) => `<li><b>${esc(t.name)}</b> ${esc(t.sub || '')}</li>`).join('');
    return `<nav class="sh-crumb" aria-label="مسار الصفحة"><a href="/">المتجر</a><span aria-hidden="true">/</span><span>${esc(p.cat || 'المنتجات')}</span></nav>`
      + `<h1>${esc(p.full)} في جدة. <span>${esc(p.hook || 'اطلب عرض سعر مجاني.')}</span></h1>`
      + `<p class="sh-lead">${esc(p.desc)}</p>`
      + (inc ? `<ul class="sh-inc" aria-label="يشمل">${inc}</ul>` : '')
      + `<p class="sh-meta">مدة التنفيذ ${esc(p.days || '')}${p.support ? ' · ' + esc(p.support) : ''} · السعر بعرض سعر مكتوب قبل أي دفعة</p>`
      + (tiers ? `<details class="sh-tiers"><summary>الباقات المتاحة</summary><ul>${tiers}</ul></details>` : '')
      + `<details class="sh-tiers sh-faq"><summary>أسئلة شائعة عن ${esc(p.full)}</summary><dl>${faqFor(p).map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join('')}</dl></details>`;
  }
  if (route.kind === 'book') return '<h1>احجز استشارة مجانية ١٥ دقيقة. <span>نفهم احتياجك ونقترح لك الأنسب.</span></h1>';
  return null;
}

export function renderPage(url, file, store = {}, content = null) {
  const { html: tpl, data: base } = loadSite(file);
  const data = applyStore(base, store);
  const route = routeOf(url.pathname, data);
  if (!route) return null;
  const hero = heroFor(route);
  const html = hero ? tpl.replace(HERO_H1, hero) : tpl;
  return injectMeta(html, metaFor(route, siteOrigin(url), data), publicStore(store, content)).replace('<ul id="fProd"></ul>', `<ul id="fProd">${data.map((p) => `<li><a href="/${esc(p.id)}">${esc(p.full)}</a></li>`).join('')}</ul>`);
}

export function productIds(file) { return loadSite(file).data.map((p) => p.id); }
export function siteDefaults(file) { return loadSite(file).data; }

export function sitemap(origin, file, store = {}) {
  const data = applyStore(loadSite(file).data, store);
  let day = ''; try { day = statSync(file || join(process.cwd(), 'lib', 'site.html')).mtime.toISOString().slice(0, 10); } catch {} // تاريخ آخر تعديل حقيقي، مو تاريخ اليوم
  if (day < '2024') day = ''; // Vercel يثبّت تاريخ الملفات على ٢٠١٨ وقت البناء، فتاريخ غلط أسوأ من بدون تاريخ
  const urls = [['/', '1.0'], ['/book', '0.8'], ['/demos', '0.8'], ['/invitations', '0.8'], ['/free', '0.7'], ['/free/raffle', '0.7'], ['/free/vat', '0.7'], ['/free/whatsapp', '0.7'], ['/privacy', '0.3'], ['/terms', '0.3'], ['/refund', '0.3'], ['/delivery', '0.3'], ['/complaints', '0.3'], ...data.map((p) => [`/${p.id}`, '0.9'])];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, pr]) => `  <url><loc>${origin}${u}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}

// الصفحات العامة: ما تحتاج Supabase، عشان الموقع يشتغل حتى لو الخادم ناقصه إعدادات
// سياسة محتوى الصفحة الرئيسية وصفحات المنتجات: السكربتات والطلبات من نفس الموقع بس، والخطوط من قوقل
// السكربتات المكتوبة داخل الصفحة نسمح لها ببصمتها (sha256) بدل 'unsafe-inline'، فأي سكربت ينحقن ما يشتغل
function scriptHashes(html) {
  const out = new Set();
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)) { if (/type\s*=\s*["']?application\/(ld\+)?json/i.test(m[1])) continue; out.add(`'sha256-${createHash('sha256').update(m[2], 'utf8').digest('base64')}'`); }
  return [...out].join(' ');
}
// البصمات تنحسب من ملف القالب نفسه (قبل ما تدخل أي بيانات)، فلو انحقن سكربت من البيانات ما ياخذ بصمة
let tplHash = null;
function templateHashes(file) {
  const { html, file: f } = loadSite(file);
  if (!tplHash || tplHash.f !== f) tplHash = { f, h: scriptHashes(html + `<script>${STORE_LOADER}</script>`) };
  return tplHash.h;
}
// يبدّل 'unsafe-inline' في script-src ببصمات سكربتات الصفحة نفسها (البصمات تنحسب مرة لكل نسخة من الصفحة)
const hashMemo = new Map();
export function hashedCsp(csp, html) {
  let h = hashMemo.get(html); if (h == null) { h = scriptHashes(html); if (hashMemo.size > 50) hashMemo.clear(); hashMemo.set(html, h); }
  return csp.replace(/script-src 'self' 'unsafe-inline'/, "script-src 'self'" + (h ? ' ' + h : ''));
}
const siteCsp = (html, tpl, file) => SITE_CSP.replace("script-src 'self'", "script-src 'self' " + (tpl ? templateHashes(file) : scriptHashes(html)));
const SITE_CSP = "default-src 'self'; script-src 'self' https://connect.facebook.net; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https://*.supabase.co https://www.facebook.com; media-src 'self' blob: https://*.supabase.co; connect-src 'self' https://www.facebook.com https://connect.facebook.net; frame-src 'none'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; upgrade-insecure-requests";
const PAGE_CACHE = 'public, max-age=0, s-maxage=20, stale-while-revalidate=300';
export async function servePublic(url, file, kv = null) {
  const p = url.pathname;
  if (p === '/robots.txt') return new Response(robots(siteOrigin(url)), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': PAGE_CACHE } });
  if (p.startsWith('/api/') || p.startsWith('/media/') || ['/admin', '/admin/', '/webhook', '/leads'].includes(p)) return null;
  // صفحات المشتركين والتجارب: /s/<slug> و /app (بوابة المشترك) و /demos (كل الأنظمة)
  const sm = /^\/s\/[a-z0-9-]{3,31}\/?$/.test(p) ? 'tenant' : (p === '/app' || p === '/demos' || p === '/invitations') ? p.slice(1) : null;
  if (sm) {
    const pay = sm === 'app'; // صفحة الحساب فيها الدفع بميسّر وApple Pay
    const csp = "default-src 'self'; script-src 'self' 'unsafe-inline'" + (pay ? ' https://applepay.cdn-apple.com' : '') + "; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com" + (pay ? ' https://cdn.moyasar.com' : '') + "; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:" + (pay ? ' https://cdn.moyasar.com https://*.moyasar.com' : '') + "; connect-src 'self'" + (pay ? ' https://api.moyasar.com' : '') + ";" + (pay ? ' frame-src https://*.moyasar.com;' : '') + (pay ? '' : " frame-src 'none';") + " media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" + (pay ? ' https://api.moyasar.com https://*.moyasar.com' : '');
    // صفحات المشتركين فيها محتوى يكتبه المشترك، فنسمح بسكربتاتنا المكتوبة في الصفحة بالبصمة بس (مو أي سكربت داخلي)
    try { const html = readFileSync(join(process.cwd(), sm + '.html'), 'utf8'); return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': (sm === 'demos' || sm === 'invitations') ? PAGE_CACHE : 'no-cache', 'content-security-policy': pay ? csp : hashedCsp(csp, html), 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } }); } catch {}
  }
  if (['/privacy', '/terms', '/refund', '/delivery', '/complaints', '/carwash'].includes(p)) {
    // صفحات ثابتة بسياسة محتوى صارمة: سكربتاتها وطلباتها من نفس الموقع بس
    const csp = "default-src 'self'; script-src 'self' 'unsafe-inline' https://applepay.cdn-apple.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.moyasar.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://cdn.moyasar.com; connect-src 'self' https://api.moyasar.com; frame-src https://*.moyasar.com; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://api.moyasar.com";
    try { const html = readFileSync(join(process.cwd(), p.slice(1) + '.html'), 'utf8'); return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': PAGE_CACHE, 'content-security-policy': p === '/carwash' ? csp : hashedCsp(csp, html), 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin' } }); } catch {}
  }
  const store = await getStore(kv);
  let content = null; if (kv) { try { content = await getContent(kv); } catch {} }
  if (p === '/sitemap.xml') return new Response(sitemap(siteOrigin(url), file, store), { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': PAGE_CACHE } });
  if (p === '/llms.txt') return new Response(llmsTxt(siteOrigin(url), file, store), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': PAGE_CACHE } });
  const html = renderPage(url, file, store, content);
  if (html) return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': PAGE_CACHE, 'content-security-policy': siteCsp(html, true, file) } });
  let nf = '<!doctype html><meta charset="utf-8"><title>الصفحة غير موجودة</title><p style="font-family:system-ui;text-align:center;margin-top:20vh">الصفحة غير موجودة. <a href="/">ارجع للمتجر</a></p>';
  try { nf = readFileSync(join(process.cwd(), '404.html'), 'utf8'); } catch {}
  return new Response(nf, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': siteCsp(nf), 'x-robots-tag': 'noindex' } });
}

// دليل مختصر لمحركات الذكاء الاصطناعي: مين احنا ووش نقدم وروابط كل صفحة (يتحدث تلقائي مع المنتجات)
export function llmsTxt(origin, file, store = {}) {
  const data = applyStore(loadSite(file).data, store);
  const line = (p) => `- [${p.full}](${origin}/${p.id}): ${p.desc}${p.days ? ` مدة التنفيذ ${p.days}.` : ''}`;
  return `# ${BRAND} (Shaheen Design)\n\n> استوديو في جدة، السعودية، يصمم ويبرمج مواقع الشركات وثيمات متاجر سلة والأنظمة ولوحات التحكم، ويقدم أنظمة جاهزة باشتراك شهري. يعمل بوثيقة العمل الحر. الأسعار تتحدد بعرض سعر مكتوب بعد استشارة مجانية ١٥ دقيقة.\n\n## المنتجات\n\n${data.map(line).join('\n')}\n\n## صفحات أساسية\n\n- [احجز استشارة مجانية](${origin}/book): استشارة ١٥ دقيقة لفهم احتياجك.\n- [الأنظمة الجاهزة بالاشتراك](${origin}/demos): تجارب حية لأنظمة المقاهي والصالونات والعيادات وغيرها.\n- [الدعوات الإلكترونية](${origin}/invitations): دعوات مناسبات بتأكيد حضور وباركود دخول.\n\n## أدوات مجانية\n\n- [قرعة إلكترونية مجانية](${origin}/free/raffle): اختيار اسم أو أكثر عشوائيًا وبعدل، بدون تسجيل.\n- [حاسبة ضريبة القيمة المضافة ١٥٪](${origin}/free/vat): إضافة الضريبة أو استخراجها من مبلغ شامل.\n- [رابط واتساب مباشر ورمز QR](${origin}/free/whatsapp): رابط wa.me برسالة جاهزة ورمز QR للطباعة.\n\n## السياسات\n\n- [سياسة الخصوصية](${origin}/privacy)\n- [الشروط والأحكام](${origin}/terms)\n- [سياسة الاسترداد](${origin}/refund)\n`;
}

export function robots(origin) {
  return `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /leads\nDisallow: /api/\nDisallow: /lib/\n\nSitemap: ${origin}/sitemap.xml\n`;
}

// يولّد بروفايل PDF لكل خدمة في الموقع (profiles/<id>.pdf) من بيانات الموقع وشاشاته نفسها.
// يحتاج الموقع شغال محليًا (BASE) عشان الخطوط والتنسيق: node catalog/profiles.cjs http://localhost:8787 [id ...]
const { chromium } = require('playwright');
const path = require('path');
const BASE = process.argv[2] || 'http://localhost:8787';
const ONLY = process.argv.slice(3);
const OUT = path.join(__dirname, '..', 'profiles');

const PAGE_CSS = `
@page{size:A4;margin:0}
*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff}
.pf{font-family:var(--ar);direction:rtl;color:#1D1D1F}
.pg{width:794px;height:1123px;position:relative;overflow:hidden;page-break-after:always;background:#F5F5F7;padding:56px 60px}
.pg:last-child{page-break-after:auto}
.brand{display:flex;align-items:center;justify-content:space-between}
.brand .lg{display:flex;align-items:center;gap:10px;direction:ltr;font:400 15px/1 Georgia,serif;letter-spacing:.3em}
.brand .lg svg{width:30px;height:30px}
.brand .pn{font-size:12px;color:#86868B}
.ey{display:inline-flex;align-items:center;gap:8px;font-size:15px;font-weight:600;color:var(--acc);margin-top:54px}
.ey i{width:8px;height:8px;border-radius:50%;background:var(--acc)}
h1{font-size:50px;line-height:1.15;margin:12px 0 10px;font-weight:700;letter-spacing:-.01em}
.hook{font-size:22px;color:#6E6E73;margin:0}
.hero{position:absolute;left:46px;right:46px;top:430px;height:459px;border-radius:28px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.05),0 40px 80px -40px rgba(0,0,0,.35);overflow:hidden}
.hero .sc{position:absolute;top:0;left:0;width:520px;height:340px;transform:scale(1.35);transform-origin:top left}
.tiles{position:absolute;left:60px;right:60px;bottom:96px;display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.tile{background:#fff;border-radius:18px;padding:16px 18px;box-shadow:0 1px 2px rgba(0,0,0,.04)}
.tile b{display:block;font-size:20px}.tile span{font-size:13px;color:#6E6E73}
.foot{position:absolute;left:60px;right:60px;bottom:40px;display:flex;justify-content:space-between;font-size:12px;color:#86868B}
h2{font-size:28px;margin:0 0 14px;letter-spacing:-.01em}
h2 small{font-size:15px;color:#86868B;font-weight:500;margin-inline-start:8px}
.lead{font-size:17px;line-height:1.85;color:#3A3A3C;margin:0 0 14px}
.who{display:inline-flex;gap:8px;align-items:center;background:#fff;border-radius:999px;padding:8px 16px;font-size:14px;color:#3A3A3C;box-shadow:0 1px 2px rgba(0,0,0,.04)}
.who b{color:var(--acc)}
.inc{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:26px 0 34px}
.inc div{background:#fff;border-radius:18px;padding:16px 18px;display:flex;gap:12px;align-items:flex-start;font-size:15px;line-height:1.6;box-shadow:0 1px 2px rgba(0,0,0,.04)}
.inc svg{width:22px;height:22px;flex:none;color:var(--acc);margin-top:1px}
.shots{display:flex;gap:18px;align-items:flex-start;justify-content:center}
.shot{background:#fff;border-radius:24px;box-shadow:0 0 0 1px rgba(0,0,0,.05),0 30px 60px -36px rgba(0,0,0,.35);overflow:hidden;position:relative}
.cap{font-size:12px;color:#86868B;text-align:center;margin-top:8px}
.tiers{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:30px}
.tr{background:#fff;border-radius:20px;padding:20px 18px;box-shadow:0 1px 2px rgba(0,0,0,.04);position:relative}
.tr.rec{box-shadow:0 0 0 2px var(--acc)}
.tr .rb{position:absolute;top:-11px;right:16px;background:var(--acc);color:#fff;font-size:11px;font-weight:600;border-radius:999px;padding:3px 10px}
.tr h3{font-size:20px;margin:0 0 4px}.tr p{font-size:12.5px;color:#6E6E73;margin:0 0 10px;line-height:1.6}
.tr .mt{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}.tr .mt span{font-size:11.5px;background:#F2F2F4;border-radius:999px;padding:3px 9px}
.tr ul{margin:0;padding:0;list-style:none}.tr li{font-size:13px;line-height:1.55;padding:5px 0;border-top:1px solid #F0F0F3}
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:30px}
.st{background:#fff;border-radius:18px;padding:16px}.st b{display:grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--acc);color:#fff;font-size:14px;margin-bottom:10px}
.st h4{margin:0 0 4px;font-size:15px}.st p{margin:0;font-size:12px;color:#6E6E73;line-height:1.6}
.cta{background:#1D1D1F;color:#fff;border-radius:24px;padding:26px 28px;display:flex;justify-content:space-between;align-items:center;gap:20px}
.cta h3{font-size:24px;margin:0 0 6px}.cta p{margin:0;color:#C7C7CC;font-size:14px;line-height:1.7}
.cta .qr{width:112px;height:112px;background:#fff;border-radius:14px;padding:8px;flex:none}.cta .qr svg{width:100%;height:100%}
.note{font-size:12px;color:#86868B;margin:-16px 0 26px}
`;

(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 794, height: 1123 } });
  await page.goto(BASE + '/');
  await page.waitForTimeout(800);
  const src = require('fs').readFileSync(path.join(__dirname, '..', 'lib', 'site.html'), 'utf8');
  const grab = (name, close) => { const a = src.indexOf('var ' + name + '='); return src.slice(a, src.indexOf(close, a) + close.length); };
  const ctx = {}; require('vm').runInNewContext(grab('CATS', '};') + grab('TIERS_BY', '\n};') + grab('PRODUCTS', '\n];') + ';this.C=CATS;this.T=TIERS_BY;this.P=PRODUCTS;', ctx);
  const products = ctx.P.map((p) => ({ id: p.id, name: p.name, full: p.full, hook: p.hook, desc: p.desc, who: p.who || '', cat: ctx.C[p.cat], inc: p.inc, feats: p.feats, sw: p.sw, mock: p.mock,
    tiers: (ctx.T[p.id] || []).map((t, i) => ({ name: t[0], days: t[2], sub: t[3], items: t[4], support: t[5], rec: i === 1 })) }));
  const list = ONLY.length ? products.filter((p) => ONLY.includes(p.id)) : products;
  require('fs').mkdirSync(OUT, { recursive: true });
  for (const p of list) {
    await page.goto(BASE + '/');
    await page.waitForTimeout(300);
    await page.addScriptTag({ url: BASE + '/vendor/qrcode.js' });
    await page.evaluate(({ p, CSS, BASEURL }) => {
      const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const keep = [...document.querySelectorAll('svg')].filter((s) => s.querySelector('symbol')).map((s) => s.outerHTML).join('');
      const tpl = document.getElementById('t-' + p.mock).innerHTML;
      const acc = (p.sw && p.sw[0] && p.sw[0] !== '#1D1D1F') ? p.sw[0] : '#9A7440';
      const isW = /m-wd/.test(tpl);
      const chk = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/></svg>';
      const head = `<div class="brand"><span class="lg">SHAHEEN<svg><use href="#falcon" fill="#1D1D1F"/></svg></span><span class="pn">بروفايل الخدمة · ${esc(p.name)}</span></div>`;
      const foot = (n) => `<div class="foot"><span>شاهين ديزاين · جدة · shaheendesign.sa</span><span>صفحة ${n} من ٣</span></div>`;
      let shots;
      if (isW) {
        shots = `<div class="shots"><div><div class="shot" style="width:320px;height:552px"><div style="position:absolute;top:0;left:0;width:213px;height:368px;transform:scale(1.5);transform-origin:top left">${tpl.replace('class="mock m-wd', 'class="mock m-wd only-ph')}</div></div><p class="cap">شاشة التطبيق</p></div>`
          + `<div><div class="shot" style="width:330px;height:552px;background:#F2F2F4"><div style="position:absolute;top:0;left:0;width:520px;height:340px;transform:scale(1.62);transform-origin:top left">${tpl.replace('class="mock m-wd', 'class="mock m-wd only-side')}</div></div><p class="cap">التنبيهات والمؤشرات</p></div></div>`;
      } else {
        shots = `<div class="shots"><div><div class="shot" style="width:674px;height:441px"><div style="position:absolute;top:0;left:0;width:520px;height:340px;transform:scale(1.296);transform-origin:top left">${tpl}</div></div><p class="cap">لقطة من النظام</p></div></div>`;
      }
      const tiers = p.tiers.map((t) => `<div class="tr${t.rec ? ' rec' : ''}">${t.rec ? '<span class="rb">الأنسب لأغلب العملاء</span>' : ''}<h3>${esc(t.name)}</h3><p>${esc(t.sub)}</p><div class="mt"><span>${esc(t.days)}</span><span>${esc(t.support)}</span></div><ul>${t.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('');
      const steps = [['استشارة مجانية', '١٥ دقيقة نفهم فيها شغلك واحتياجك.'], ['عرض سعر مكتوب', 'السعر والمدة والأعمال قبل أي دفعة.'], ['التنفيذ', 'تشوف الشاشات وتعتمدها قبل البرمجة.'], ['التسليم والتدريب', 'نسلّم ونشرح لفريقك ونكون معك بالدعم.']].map((s, i) => `<div class="st"><b>${i + 1}</b><h4>${s[0]}</h4><p>${s[1]}</p></div>`).join('');
      const url = BASEURL + '/' + p.id;
      let qr = ''; try { const q = qrcode(0, 'M'); q.addData(url); q.make(); qr = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch (e) {}
      document.body.innerHTML = keep + `<style>${CSS}.m-wd .glow{display:none}.only-side .ph,.only-side .glow{display:none}.only-ph{width:213px!important;height:368px!important;background:#F7F7F9!important}.only-ph .side,.only-ph .glow{display:none}.only-ph .ph{top:4px!important;right:auto!important;left:2px!important;box-shadow:none!important;height:360px!important}.only-side .side{inset:0!important}.only-side .w1{top:16px!important;left:8px!important;right:auto!important;width:186px!important}.only-side .w2{top:132px!important;left:8px!important;right:auto!important;width:186px!important}.only-side .wpill{top:262px!important;left:8px!important;right:auto!important}</style>
<div class="pf" style="--acc:${acc}">
 <section class="pg">${head}<div class="ey"><i></i>${esc(p.cat)}</div><h1>${esc(p.full)}</h1><p class="hook">${esc(p.hook)}</p>
  <div class="hero"><div class="sc">${tpl}</div></div>
  <div class="tiles">${p.feats.map((f) => `<div class="tile"><b>${esc(f[0])}</b><span>${esc(f[1])}</span></div>`).join('')}</div>${foot(1)}</section>
 <section class="pg">${head}<h2 style="margin-top:44px">عن الخدمة</h2><p class="lead">${esc(p.desc)}</p>${p.who ? `<span class="who"><b>تناسب:</b> ${esc(p.who)}</span>` : ''}
  <div class="inc">${p.inc.map((i) => `<div>${chk}<span>${esc(i)}</span></div>`).join('')}</div>
  <h2>لقطات من النظام <small>نماذج توضيحية</small></h2>${shots}${foot(2)}</section>
 <section class="pg">${head}<h2 style="margin-top:44px">الباقات</h2><p class="note">السعر النهائي يوصلك بعرض سعر مكتوب حسب احتياجك، قبل أي دفعة.</p><div class="tiers">${tiers}</div>
  <h2>كيف نشتغل</h2><div class="steps">${steps}</div>
  <div class="cta"><div><h3>نبدأ؟</h3><p>احجز استشارة مجانية ١٥ دقيقة أو اطلب عرض سعر من صفحة الخدمة.<br>${esc(url.replace('https://www.', ''))}</p></div><div class="qr">${qr}</div></div>${foot(3)}</section>
</div>`;
    }, { p, CSS: PAGE_CSS, BASEURL: 'https://www.shaheendesign.sa' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(250);
    await page.pdf({ path: path.join(OUT, p.id + '.pdf'), width: '794px', height: '1123px', printBackground: true, preferCSSPageSize: true });
    process.stdout.write(p.id + ' ');
  }
  await b.close();
  console.log('\ndone', list.length);
})();

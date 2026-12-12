// يحقن الخدمات الخمسين في lib/site.html: التصنيفات، الباقات، المنتجات، الأيقونات، شاشات البطاقات وتنسيقها.
// تشغيل: node catalog/build.mjs   (آمن يتكرر: يستبدل الحقن السابق بين العلامات)
import { readFileSync, writeFileSync } from 'node:fs';
import { SERVICES, CATS_NEW, ACC } from './services.mjs';
import { ICONS } from './icons.mjs';

const FILE = new URL('../lib/site.html', import.meta.url);
let s = readFileSync(FILE, 'utf8');
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const js = (v) => JSON.stringify(v).replace(/"/g, "'").replace(/\\'/g, "\\'");
const q = (t) => "'" + String(t).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const acc = (x) => x.acc || ACC[x.cat];

function put(src, start, end, body, anchor) {
  const a = src.indexOf(start);
  if (a > -1) { const b = src.indexOf(end, a); return src.slice(0, a) + start + body + end + src.slice(b + end.length); }
  const i = anchor(src); return src.slice(0, i) + start + body + end + src.slice(i);
}

// ── التصنيفات ──
s = s.replace(/var CATS=\{[^}]*\};/, (m) => {
  const base = m.replace(/,\s*biz:.*$/, '').replace(/\s*\};$/, '').replace(/ \};$/, '');
  const keep = m.slice(0, m.indexOf('}')).split(/,\s*(?=(?:biz|sales|ops|people|fin|sector):)/)[0];
  return keep + ', ' + Object.entries(CATS_NEW).map(([k, v]) => `${k}:${q(v)}`).join(', ') + ' };';
});

// ── الباقات ──
const SUP = ['شهر دعم', '٣ شهور دعم', '٦ شهور دعم'];
const tiers = SERVICES.map((x) => {
  const names = ['أساسي', 'أعمال', 'مؤسسات'];
  const subs = ['للبداية بشكل مرتب.', 'الأنسب لأغلب الشركات.', 'للشركات بأكثر من فرع أو فريق.'];
  const t1 = x.inc.slice(0, 3).concat([x.cat === 'people' || x.cat === 'ops' ? 'حتى ٢٠ مستخدم' : 'فرع واحد']);
  const t2 = ['كل مزايا أساسي', x.inc[3], ...x.x2];
  const t3 = ['كل مزايا أعمال', ...x.x3, 'تدريب الفريق'];
  const row = (i, items) => `    [${q(names[i])},${x.p[i]},${q(x.d[i])},${q(subs[i])},[${items.map(q).join(',')}],${q(SUP[i])}]`;
  return `  ${x.id}:[\n${row(0, t1)},\n${row(1, t2)},\n${row(2, t3)}]`;
}).join(',\n');
s = put(s, '/*CAT50-T*/', '/*/CAT50-T*/', ',\n' + tiers + '\n', (t) => t.indexOf('\n};', t.indexOf('var TIERS_BY=')));

// ── المنتجات ──
const prods = SERVICES.map((x) => `  { id:${q(x.id)}, mock:${q(x.id)}, icon:${q('c-' + x.id)}, cat:${q(x.cat)}, name:${q(x.name)}, full:${q(x.full)}, price:${x.p[0]}, days:${q(x.d[0] + '–' + x.d[2])}, support:${q('دعم وتدريب')}, card:'light', sw:[${q(acc(x))},'#1D1D1F','#E8E8ED'],
    short:${q(x.short)}, hook:${q(x.hook)}, desc:${q(x.desc)}, who:${q(x.for)},
    inc:[${x.inc.map(q).join(',')}], feats:[${x.feats.map((f) => `[${q(f[0])},${q(f[1])}]`).join(',')}] }`).join(',\n');
s = put(s, '/*CAT50-P*/', '/*/CAT50-P*/', ',\n' + prods + '\n', (t) => t.indexOf('\n];', t.indexOf('var PRODUCTS=')));

// ── الأيقونات: رموز خطية للشاشات + أيقونة كل منتج ──
const li = Object.entries(ICONS).map(([k, p]) => `  <symbol id="li-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</symbol>`).join('\n');
const cs = SERVICES.map((x) => `  <symbol id="c-${x.id}" viewBox="0 0 64 60"><rect x="8" y="5" width="48" height="50" rx="14" fill="${acc(x)}"/><g transform="translate(20 18) scale(1)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[x.ico] || ICONS.check}</g></symbol>`).join('\n');
s = put(s, '<!--CAT50-S-->', '<!--/CAT50-S-->', '\n' + li + '\n' + cs + '\n', (t) => { const k = t.indexOf('<symbol id="c-quote"'); return t.indexOf('</symbol>', k) + '</symbol>'.length; });

// ── شاشات البطاقات (نمط جديد: جوال بتصميم نظيف + ويدجتات طايرة) ──
const ic = (k, c) => `<svg class="ic"${c ? ` style="color:${c}"` : ''}><use href="#li-${k}"/></svg>`;
export function screen(x) {
  const [hk, hv, hu, hs, hp] = x.hero; const A = acc(x);
  const rows = x.rows.map(([k, a, b]) => `<div class="r">${ic(k)}<span class="l">${esc(a)}${b ? `<small>${esc(b)}</small>` : ''}</span>${ic('chev')}</div>`).join('');
  return `<div class="ph"><div class="sb"><b>9:41</b><i></i></div><div class="ah"><b style="color:${A}">${esc(x.app)}</b>${ic('bell')}</div>`
    + `<div class="hc"><small>${esc(hk)}</small><div class="hv"><b>${esc(hv)}</b>${hu ? `<span>${esc(hu)}</span>` : ''}</div><small>${esc(hs)}</small>${hp != null ? `<div class="pbar"><u style="width:${hp}%;background:${A}"></u></div>` : ''}</div>`
    + `<div class="rl">${rows}</div></div>`;
}
export function widgets(x) {
  const A = acc(x); const [k1, v1, s1] = x.w1;
  const w1 = `<div class="w w1"><span class="k"><i style="background:${A}"></i>${esc(k1)}</span><b>${esc(v1)}</b><small>${esc(s1)}</small></div>`;
  let w2;
  if (x.w2.bars && x._v === 2) { const m = Math.max(...x.w2.bars, 1); const pc = x.hero[4] != null ? x.hero[4] : Math.round(x.w2.bars[x.w2.bars.length - 1] / m * 100);
    w2 = `<div class="w w2 ring"><span class="k">${esc(x.w2.k)}</span><div class="dn" style="background:conic-gradient(${A} ${pc}%,${A}22 0)"><b>${pc}%</b></div></div>`; }
  else if (x.w2.bars) { const m = Math.max(...x.w2.bars, 1); w2 = `<div class="w w2"><span class="k">${esc(x.w2.k)}</span><div class="bars">${x.w2.bars.map((b, i, a) => `<i style="height:${Math.max(6, Math.round(b / m * 100))}%;background:${i === a.length - 1 ? A : A + '33'}"></i>`).join('')}</div></div>`; }
  else w2 = `<div class="w w2"><span class="k">${esc(x.w2.k)}</span>${x.w2.list.map(([a, b]) => `<p><span>${esc(a)}</span><b>${esc(b)}</b></p>`).join('')}</div>`;
  const pill = `<div class="wpill" style="background:${A}">${ic(x.ico)}${esc(x.pill)}</div>`;
  return w1 + w2 + pill;
}
SERVICES.forEach((x, i) => { x._v = i % 3; });
const tpl = SERVICES.map((x) => `<template id="t-${x.id}"><div class="mock m-wd v${x._v}" style="--wa:${acc(x)}"><div class="glow"></div>${screen(x)}<div class="side">${widgets(x)}</div></div></template>`).join('\n');
s = put(s, '<!--CAT50-M-->', '<!--/CAT50-M-->', '\n' + tpl + '\n', (t) => { const k = t.indexOf('<template id="t-quote">'); return t.indexOf('</template>', k) + '</template>'.length; });

const CSS = `
.m-wd{background:#F2F2F4;overflow:hidden}
.m-wd .glow{position:absolute;width:300px;height:300px;border-radius:50%;background:var(--wa);opacity:.10;filter:blur(40px);left:40px;top:40px}
.m-wd .ic{width:13px;height:13px;color:#86868B;flex:none}
.m-wd .ph{position:absolute;top:20px;right:34px;width:208px;height:360px;border-radius:30px;background:#F7F7F9;box-shadow:0 0 0 5px #fff,0 0 0 6px #E3E3E8,0 24px 50px -18px rgba(0,0,0,.28);padding:10px 11px;overflow:hidden}
.m-wd .sb{display:flex;justify-content:space-between;align-items:center;font-family:var(--mono);font-size:8px;direction:ltr;padding:0 6px 6px}.m-wd .sb i{width:22px;height:7px;border-radius:3px;background:#1D1D1F}
.m-wd .ah{display:flex;justify-content:space-between;align-items:center;padding:2px 2px 8px}.m-wd .ah b{font-size:12.5px;font-weight:700;max-width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-wd .hc{background:#fff;border-radius:14px;padding:10px 11px;box-shadow:0 1px 2px rgba(0,0,0,.04)}
.m-wd .hc small{display:block;font-size:7.5px;color:#86868B;line-height:1.5}
.m-wd .hv{display:flex;align-items:baseline;gap:4px;margin:1px 0}.m-wd .hv b{font-size:22px;font-weight:700;letter-spacing:-.02em;line-height:1.15}.m-wd .hv span{font-size:9px;font-weight:600}
.m-wd .pbar{height:4px;border-radius:2px;background:#ECECF0;margin-top:7px;overflow:hidden}.m-wd .pbar u{display:block;height:100%;border-radius:2px}
.m-wd .rl{background:#fff;border-radius:14px;margin-top:8px;padding:2px 9px;box-shadow:0 1px 2px rgba(0,0,0,.04)}
.m-wd .r{display:flex;align-items:center;gap:7px;padding:7px 0;border-bottom:1px solid #F0F0F3}.m-wd .r:last-child{border-bottom:0}
.m-wd .r .l{flex:1;font-size:8.5px;font-weight:500;line-height:1.35;min-width:0}.m-wd .r .l small{display:block;font-size:7px;color:#86868B;font-weight:400;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m-wd .r .ic:last-child{width:9px;height:9px;color:#C7C7CC}
.m-wd .side{position:absolute;inset:0 262px 0 0}
.m-wd .w{position:absolute;background:#fff;border-radius:16px;box-shadow:0 1px 2px rgba(0,0,0,.05),0 16px 34px -16px rgba(0,0,0,.22);padding:11px 13px}
.m-wd .w .k{display:flex;align-items:center;gap:5px;font-size:8px;color:#86868B}.m-wd .w .k i{width:6px;height:6px;border-radius:50%}
.m-wd .w1{top:34px;left:26px;width:176px;transform:rotate(-2deg)}.m-wd .w1 b{display:block;font-size:24px;font-weight:700;letter-spacing:-.02em;line-height:1.2;margin-top:2px}.m-wd .w1 small{font-size:8px;color:#5F5F66}
.m-wd .w2{top:148px;left:52px;width:180px}
.m-wd .w2 .bars{display:flex;align-items:flex-end;gap:5px;height:58px;margin-top:8px}.m-wd .w2 .bars i{flex:1;border-radius:4px}
.m-wd .w2 p{display:flex;justify-content:space-between;font-size:8.5px;padding:5px 0;border-bottom:1px solid #F0F0F3;margin:0}.m-wd .w2 p:last-child{border:0}.m-wd .w2 p b{font-weight:600}
.m-wd.v1 .ph{right:auto;left:34px}.m-wd.v1 .side{inset:0 0 0 262px}.m-wd.v1 .glow{left:auto;right:40px}
.m-wd.v1 .w1{left:auto;right:26px;transform:rotate(2deg);background:#1D1D1F;color:#fff}.m-wd.v1 .w1 .k,.m-wd.v1 .w1 small{color:#A1A1A6}
.m-wd.v1 .w2{left:auto;right:48px}.m-wd.v1 .wpill{left:auto;right:30px}
.m-wd.v2 .w1{background:var(--wa);color:#fff;transform:rotate(-1deg)}.m-wd.v2 .w1 .k,.m-wd.v2 .w1 small{color:rgba(255,255,255,.82)}.m-wd.v2 .w1 .k i{background:#fff!important}
.m-wd.v2 .w2{top:146px;left:70px;width:150px}.m-wd.v2 .wpill{background:#1D1D1F!important;box-shadow:0 10px 24px -10px rgba(0,0,0,.4)}
.m-wd .ring{text-align:center}.m-wd .dn{width:84px;height:84px;border-radius:50%;margin:8px auto 2px;display:grid;place-items:center;position:relative}.m-wd .dn:after{content:'';position:absolute;inset:11px;border-radius:50%;background:#fff}.m-wd .dn b{position:relative;z-index:1;font-size:16px;font-weight:700;direction:ltr}
.m-wd .wpill{position:absolute;top:276px;left:26px;display:flex;align-items:center;gap:6px;color:#fff;font-size:9px;font-weight:600;border-radius:999px;padding:7px 12px 8px;box-shadow:0 10px 24px -10px var(--wa)}.m-wd .wpill .ic{color:#fff;width:12px;height:12px}`;
s = put(s, '/*CAT50-C*/', '/*/CAT50-C*/', CSS + '\n', (t) => { const k = t.indexOf('.m-qt .btn2{'); return t.indexOf('\n', k) + 1; });

writeFileSync(FILE, s);
console.log('injected', SERVICES.length, 'services');

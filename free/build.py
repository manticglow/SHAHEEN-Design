# يبني صفحات الأدوات المجانية (/free/*) من قالب واحد: python3 free/build.py
# كل صفحة: أداة شغالة في المتصفح بدون تسجيل، شرح، أسئلة شائعة، وبيانات منظمة لمحركات البحث
import json, html, pathlib

ORIGIN = 'https://www.shaheendesign.sa'
OUT = pathlib.Path(__file__).parent
FALCON = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="falcon" viewBox="0 0 232 220"><g transform="translate(4,10)" fill-rule="evenodd"><path d="M 50 40 C 80 18 132 18 158 30 C 174 38 180 52 180 72 L 180 90 C 178 100 172 106 160 110 L 146 118 C 130 126 110 126 94 122 C 74 118 58 130 48 148 C 40 164 32 186 28 200 L 10 200 L 6 184 C 4 140 10 90 26 62 C 32 52 40 46 50 40 Z M 143.5 62 A 5.5 5.5 0 1 0 132.5 62 A 5.5 5.5 0 1 0 143.5 62 Z"/><path d="M 158 68 C 188 74 214 88 224 112 L 216 106 C 202 100 180 102 162 104 L 150 116 Z"/></g></symbol></svg>'

CSS = """
:root{--ink:#1D1D1F;--sub:#6E6E73;--line:#E5E1D8;--bg:#FAF8F4;--card:#fff;--gold:#9A7440;--gold2:#CDA670;--ok:#1F8A5B;--ar:'IBM Plex Sans Arabic',system-ui,sans-serif}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--ar);line-height:1.7;font-size:16px}
a{color:inherit}
.wrap{max-width:860px;margin:0 auto;padding:0 18px}
header{border-bottom:1px solid var(--line);background:#fff}
header .wrap{display:flex;align-items:center;justify-content:space-between;height:60px}
.logo{display:flex;align-items:center;gap:10px;text-decoration:none;font-weight:700}
.logo svg{width:28px;height:28px}
header nav a{text-decoration:none;color:var(--sub);font-size:14px;margin-inline-start:16px}
header nav a:hover{color:var(--ink)}
.crumb{font-size:13px;color:var(--sub);margin:22px 0 0}.crumb a{text-decoration:none}
h1{font-size:clamp(30px,6vw,44px);line-height:1.2;margin:8px 0 10px;letter-spacing:-.01em}
.lead{color:var(--sub);font-size:18px;margin:0 0 22px}
.card{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:22px;margin:0 0 22px}
label{display:block;font-weight:600;font-size:14px;margin:0 0 6px}
textarea,input,select{width:100%;font:inherit;font-size:16px;border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:#fff;color:var(--ink)}
textarea{min-height:170px;resize:vertical}
textarea:focus,input:focus,select:focus{outline:2px solid var(--gold2);outline-offset:1px;border-color:transparent}
.row{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0}
@media(max-width:560px){.row{grid-template-columns:1fr}}
.chk{display:flex;align-items:center;gap:8px;font-weight:400;font-size:14px;margin:10px 0 0}.chk input{width:auto}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:999px;padding:13px 26px;font:inherit;font-weight:600;font-size:16px;cursor:pointer;text-decoration:none;background:var(--ink);color:#fff}
.btn.line{background:#fff;color:var(--ink);box-shadow:0 0 0 1px var(--line) inset}
.btn:disabled{opacity:.5;cursor:default}
.acts{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}
.muted{color:var(--sub);font-size:14px}
.out{margin-top:18px}
.big{font-size:clamp(28px,7vw,46px);font-weight:700;line-height:1.2}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;direction:ltr;unicode-bidi:isolate}
h2{font-size:24px;margin:34px 0 12px}
ol.steps{padding-inline-start:20px;margin:0}ol.steps li{margin:6px 0}
details{border-top:1px solid var(--line);padding:12px 0}details:last-child{border-bottom:1px solid var(--line)}
summary{cursor:pointer;font-weight:600}
details p{margin:8px 0 0;color:var(--sub)}
.cta{background:var(--ink);color:#fff;border-radius:22px;padding:26px;margin:34px 0}
.cta h2{margin:0 0 6px;color:#fff}.cta p{color:#C9C5BC;margin:0 0 16px}
.cta .btn{background:#fff;color:var(--ink)}.cta .btn.line{background:transparent;color:#fff;box-shadow:0 0 0 1px rgba(255,255,255,.3) inset}
.tools{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.tool{display:block;text-decoration:none;background:#fff;border:1px solid var(--line);border-radius:18px;padding:18px}
.tool b{display:block;font-size:17px}.tool span{color:var(--sub);font-size:14px}
.tool:hover{border-color:var(--gold2)}
footer{border-top:1px solid var(--line);margin-top:40px;padding:22px 0 40px;color:var(--sub);font-size:13px}
footer a{margin-inline-start:12px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
"""

HIT = "<script>(function(){try{if(!/shaheendesign\\.sa$/.test(location.hostname)||!navigator.sendBeacon)return;var f=false,d=new Date().toDateString();try{if(localStorage.getItem('sd-v')!==d){localStorage.setItem('sd-v',d);f=true}}catch(e){}var r='';try{r=document.referrer?new URL(document.referrer).hostname:''}catch(e){}try{if(!sessionStorage.getItem('sd-ref')){var q=new URLSearchParams(location.search);sessionStorage.setItem('sd-ref',JSON.stringify({r:/shaheendesign/.test(r)?'':r,s:(q.get('utm_source')||'').slice(0,30),l:location.pathname.slice(0,60)}))}}catch(e){}navigator.sendBeacon('/api/hit',new Blob([JSON.stringify({p:location.pathname,r:f?r:'',u:f?1:0})],{type:'application/json'}))}catch(e){}})();</script>"

TOOLS = [
  ('raffle', 'قرعة إلكترونية', 'اختر أسماء عشوائية بعدل لحفلك أو مسابقتك'),
  ('vat', 'حاسبة الضريبة ١٥٪', 'أضف ضريبة القيمة المضافة أو استخرجها من المبلغ'),
  ('whatsapp', 'رابط واتساب مباشر', 'رابط ورمز QR يفتح محادثة مع رقمك برسالة جاهزة'),
]

def esc(s): return html.escape(s, quote=True)

def page(slug, title, desc, h1, lead, body, faq, steps, cta, app_name=None, extra_js=''):
    url = f'{ORIGIN}/free' + (f'/{slug}' if slug else '')
    graph = [
      {'@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': 1, 'name': 'شاهين ديزاين', 'item': f'{ORIGIN}/'},
        {'@type': 'ListItem', 'position': 2, 'name': 'أدوات مجانية', 'item': f'{ORIGIN}/free'}] + ([{'@type': 'ListItem', 'position': 3, 'name': h1, 'item': url}] if slug else [])},
    ]
    if app_name:
      graph.append({'@type': 'WebApplication', 'name': app_name, 'url': url, 'applicationCategory': 'UtilitiesApplication', 'operatingSystem': 'Any', 'inLanguage': 'ar', 'isAccessibleForFree': True,
                    'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'SAR'}, 'description': desc, 'provider': {'@type': 'ProfessionalService', '@id': f'{ORIGIN}/#business', 'name': 'شاهين ديزاين'}})
    if faq:
      graph.append({'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in faq]})
    ld = json.dumps({'@context': 'https://schema.org', '@graph': graph}, ensure_ascii=False).replace('<', '\\u003c')
    others = ''.join(f'<a class="tool" href="/free/{s}"><b>{esc(n)}</b><span>{esc(d)}</span></a>' for s, n, d in TOOLS if s != slug)
    crumb = f'<p class="crumb"><a href="/">شاهين ديزاين</a> / <a href="/free">أدوات مجانية</a></p>' if slug else '<p class="crumb"><a href="/">شاهين ديزاين</a> / أدوات مجانية</p>'
    steps_html = (f'<h2>طريقة الاستخدام</h2><ol class="steps">' + ''.join(f'<li>{esc(x)}</li>' for x in steps) + '</ol>') if steps else ''
    faq_html = ('<h2>أسئلة شائعة</h2>' + ''.join(f'<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>' for q, a in faq)) if faq else ''
    cta_html = f'<section class="cta"><h2>{esc(cta[0])}</h2><p>{esc(cta[1])}</p><div class="acts"><a class="btn" href="{cta[2]}">{esc(cta[3])}</a><a class="btn line" href="/book">احجز استشارة مجانية</a></div></section>' if cta else ''
    return f'''<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="شاهين ديزاين">
<meta property="og:locale" content="ar_SA">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{ORIGIN}/og/free{'-' + slug if slug else ''}.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#FAF8F4">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/fonts/site/fonts.css">
<style>{CSS}</style>
<script type="application/ld+json">{ld}</script>
</head>
<body>
{FALCON}
<header><div class="wrap"><a class="logo" href="/"><svg aria-hidden="true"><use href="#falcon" fill="currentColor"/></svg>شاهين ديزاين</a><nav><a href="/free">أدوات مجانية</a><a href="/book">استشارة مجانية</a></nav></div></header>
<main class="wrap">
{crumb}
<h1>{esc(h1)}</h1>
<p class="lead">{esc(lead)}</p>
{body}
{steps_html}
{faq_html}
{cta_html}
<h2>{'أدوات ثانية' if slug else 'وش نقدر نبني لك'}</h2>
<div class="tools">{others if slug else '<a class="tool" href="/raffle"><b>نظام قرعة للفعاليات</b><span>بهوية شركتك وسجل لكل سحب</span></a><a class="tool" href="/quote"><b>نظام عروض الأسعار والفواتير</b><span>فاتورة ضريبية برمز QR</span></a><a class="tool" href="/bot"><b>بوت واتساب للطلبات</b><span>يرد على عملائك ٢٤ ساعة</span></a>'}</div>
</main>
<footer><div class="wrap">© شاهين ديزاين، جدة · الأداة تشتغل في متصفحك، وما نحفظ أي بيانات تكتبها فيها.<br><a href="/">الرئيسية</a><a href="/privacy">الخصوصية</a><a href="/terms">الشروط</a></div></footer>
{extra_js}
{HIT}
</body>
</html>
'''

# ---------- القرعة ----------
raffle_body = '''<section class="card" aria-labelledby="rfL">
<label id="rfL" for="names">أسماء المشاركين (اسم في كل سطر)</label>
<textarea id="names" placeholder="سارة العتيبي&#10;خالد الحربي&#10;نورة الشهري&#10;فهد الزهراني"></textarea>
<p class="muted" id="cnt" aria-live="polite">٠ مشارك</p>
<div class="row">
<div><label for="n">عدد الفائزين</label><input id="n" type="number" inputmode="numeric" min="1" max="100" value="1"></div>
<div><label for="title">اسم السحب (اختياري)</label><input id="title" type="text" maxlength="60" placeholder="جائزة الحفل السنوي"></div>
</div>
<label class="chk"><input id="dedupe" type="checkbox" checked> احذف الأسماء المكررة</label>
<label class="chk"><input id="excl" type="checkbox"> استبعد الفائزين في السحوبات السابقة</label>
<div class="acts"><button class="btn" id="go" type="button">اسحب الفائز</button><button class="btn line" id="copy" type="button" disabled>انسخ النتيجة</button><button class="btn line" id="reset" type="button">ابدأ من جديد</button></div>
<div class="out" aria-live="polite"><div class="big" id="show"></div><ol id="win"></ol><div id="log" class="muted"></div></div>
</section>'''
raffle_js = '''<script>
(function(){var $=function(i){return document.getElementById(i)},past=[],last='';
function list(){var a=$('names').value.split(/\\n|،|,/).map(function(x){return x.trim()}).filter(Boolean);if($('dedupe').checked){var s={};a=a.filter(function(x){var k=x.toLowerCase();if(s[k])return false;s[k]=1;return true})}if($('excl').checked)a=a.filter(function(x){return past.indexOf(x)<0});return a}
function ar(n){return String(n).replace(/\\d/g,function(d){return '٠١٢٣٤٥٦٧٨٩'[d]})}
function cnt(){$('cnt').textContent=ar(list().length)+' مشارك'}
function rnd(n){var u=new Uint32Array(1),lim=Math.floor(4294967296/n)*n;do{crypto.getRandomValues(u)}while(u[0]>=lim);return u[0]%n}
['names','dedupe','excl'].forEach(function(i){$(i).addEventListener('input',cnt);$(i).addEventListener('change',cnt)});
$('go').addEventListener('click',function(){var a=list(),k=Math.max(1,Math.min(+$('n').value||1,a.length));if(a.length<2){$('show').textContent='اكتب اسمين على الأقل';return}
 var pool=a.slice(),w=[];for(var i=0;i<k;i++){w.push(pool.splice(rnd(pool.length),1)[0])}
 var b=$('go');b.disabled=true;var t=0,steps=reduce()?1:22;
 (function spin(){if(t<steps){$('show').textContent=a[rnd(a.length)];t++;setTimeout(spin,40+t*9);return}
  $('show').textContent=w.length===1?'الفائز: '+w[0]:'الفائزين';var ol=$('win');ol.textContent='';w.forEach(function(x){var li=document.createElement('li');li.textContent=x;ol.appendChild(li)});
  past=past.concat(w);var when=new Date().toLocaleString('ar-SA-u-ca-gregory',{dateStyle:'medium',timeStyle:'short'});
  last=($('title').value.trim()||'نتيجة القرعة')+' · '+when+'\\n'+w.map(function(x,i){return (i+1)+'. '+x}).join('\\n')+'\\nمن بين '+a.length+' مشارك · shaheendesign.sa/free/raffle';
  $('log').textContent='السحب تم '+when+' من بين '+ar(a.length)+' مشارك.';b.disabled=false;$('copy').disabled=false;b.textContent='اسحب مرة ثانية'})()});
function reduce(){try{return matchMedia('(prefers-reduced-motion: reduce)').matches}catch(e){return false}}
$('copy').addEventListener('click',function(){(navigator.clipboard?navigator.clipboard.writeText(last):Promise.reject()).then(function(){$('copy').textContent='انسخت'},function(){prompt('انسخ النتيجة:',last)})});
$('reset').addEventListener('click',function(){past=[];$('win').textContent='';$('show').textContent='';$('log').textContent='';$('copy').disabled=true;$('go').textContent='اسحب الفائز';cnt()});
cnt()})();
</script>'''
raffle_faq = [
  ('هل القرعة عادلة؟', 'نعم. الاختيار يتم بمولّد أرقام عشوائية آمن من متصفحك (crypto.getRandomValues)، وكل مشارك له نفس الفرصة بالضبط.'),
  ('هل تنحفظ الأسماء عندكم؟', 'لا. الأداة تشتغل بالكامل في جهازك، والأسماء ما تنرسل لأي خادم.'),
  ('أقدر أسحب أكثر من فائز؟', 'نعم، حدد عدد الفائزين، ولو فعّلت خيار الاستبعاد ما يتكرر نفس الفائز في السحوبات اللي بعدها.'),
  ('أبي قرعة بهوية شركتي على شاشة الحفل، تقدرون؟', 'نعم، نبني نظام قرعة بهويتكم مع تسجيل المشاركين برابط أو QR وسجل رسمي لكل سحب. شوف صفحة نظام القرعة للفعاليات.'),
]

# ---------- الضريبة ----------
vat_body = '''<section class="card" aria-labelledby="vL">
<div class="row">
<div><label id="vL" for="amt">المبلغ (ريال)</label><input id="amt" type="text" inputmode="decimal" placeholder="1000" autocomplete="off"></div>
<div><label for="mode">المبلغ اللي كتبته</label><select id="mode"><option value="ex">قبل الضريبة (أضف ١٥٪)</option><option value="in">شامل الضريبة (استخرج الضريبة)</option></select></div>
</div>
<div class="out" aria-live="polite">
<div class="row" style="margin:0">
<div class="card" style="margin:0;padding:16px"><div class="muted">قبل الضريبة</div><div class="big mono" id="ex">0.00</div></div>
<div class="card" style="margin:0;padding:16px"><div class="muted">الضريبة ١٥٪</div><div class="big mono" id="tx">0.00</div></div>
</div>
<div class="card" style="margin:12px 0 0;padding:16px;background:#1D1D1F;color:#fff;border:0"><div style="color:#C9C5BC;font-size:14px">الإجمالي شامل الضريبة</div><div class="big mono" id="in">0.00</div></div>
<div class="acts"><button class="btn line" id="copy" type="button">انسخ التفاصيل</button></div>
</div>
</section>'''
vat_js = '''<script>
(function(){var $=function(i){return document.getElementById(i)},R=0.15;
function num(s){s=String(s).replace(/[٠-٩]/g,function(d){return '٠١٢٣٤٥٦٧٨٩'.indexOf(d)}).replace(/[٫]/g,'.').replace(/[^0-9.]/g,'');var v=parseFloat(s);return isFinite(v)?v:0}
function f(v){return (Math.round(v*100)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}
var cur={ex:0,tx:0,inc:0};
function calc(){var a=num($('amt').value),ex,tx,inc;if($('mode').value==='ex'){ex=a;tx=a*R;inc=a+tx}else{inc=a;ex=a/(1+R);tx=inc-ex}cur={ex:ex,tx:tx,inc:inc};$('ex').textContent=f(ex);$('tx').textContent=f(tx);$('in').textContent=f(inc)}
$('amt').addEventListener('input',calc);$('mode').addEventListener('change',calc);
$('copy').addEventListener('click',function(){var t='قبل الضريبة: '+f(cur.ex)+' ر.س\\nضريبة القيمة المضافة ١٥٪: '+f(cur.tx)+' ر.س\\nالإجمالي: '+f(cur.inc)+' ر.س';(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){$('copy').textContent='انسخت'},function(){prompt('انسخ:',t)})});
calc()})();
</script>'''
vat_faq = [
  ('كم نسبة ضريبة القيمة المضافة في السعودية؟', 'النسبة ١٥٪ على أغلب السلع والخدمات، وهي النسبة المعتمدة من يوليو ٢٠٢٠.'),
  ('كيف أحسب الضريبة من مبلغ شامل؟', 'اقسم المبلغ الشامل على ١٫١٥ تطلع لك القيمة قبل الضريبة، والفرق بينهم هو الضريبة. مثلًا ١١٥٠ ريال شامل = ١٠٠٠ ريال + ١٥٠ ضريبة.'),
  ('كيف أضيف الضريبة على السعر؟', 'اضرب السعر في ١٫١٥. مثلًا ٢٠٠٠ ريال تصير ٢٣٠٠ ريال شامل الضريبة.'),
  ('هل الحاسبة تغني عن الفاتورة الضريبية؟', 'لا، هي للحساب السريع بس. الفاتورة الضريبية تحتاج بيانات المنشأة والرقم الضريبي ورمز QR، ونقدر نبني لك نظام فواتير يطلعها تلقائيًا.'),
]

# ---------- واتساب ----------
wa_body = '''<section class="card" aria-labelledby="wL">
<div class="row">
<div><label id="wL" for="ph">رقم الواتساب</label><input id="ph" type="tel" inputmode="tel" placeholder="05xxxxxxxx" autocomplete="off"></div>
<div><label for="msg">رسالة جاهزة (اختياري)</label><input id="msg" type="text" maxlength="300" placeholder="السلام عليكم، أبي أستفسر عن…"></div>
</div>
<p class="muted" id="err" role="alert"></p>
<div class="out" id="res" hidden>
<label for="lnk">رابطك</label><input id="lnk" class="mono" type="text" readonly>
<div class="acts"><button class="btn" id="copy" type="button">انسخ الرابط</button><a class="btn line" id="open" href="#" target="_blank" rel="noopener">جرّبه</a><a class="btn line" id="dl" href="#" download="whatsapp-qr.svg">نزّل رمز QR</a></div>
<div id="qr" style="margin-top:18px;width:220px;max-width:100%;background:#fff;padding:12px;border:1px solid var(--line);border-radius:16px" aria-label="رمز QR للرابط" role="img"></div>
</div>
</section>'''
wa_js = '''<script src="/vendor/qrcode.js"></script>
<script>
(function(){var $=function(i){return document.getElementById(i)};
function phone(v){var d=String(v).replace(/[٠-٩]/g,function(c){return '٠١٢٣٤٥٦٧٨٩'.indexOf(c)}).replace(/\\D/g,'');if(/^05\\d{8}$/.test(d))return '966'+d.slice(1);if(/^5\\d{8}$/.test(d))return '966'+d;if(/^00/.test(d))d=d.slice(2);return d.length>=10&&d.length<=15?d:''}
function make(){var p=phone($('ph').value),m=$('msg').value.trim();if(!$('ph').value.trim()){$('res').hidden=true;$('err').textContent='';return}
 if(!p){$('res').hidden=true;$('err').textContent='اكتب رقم صحيح، مثل 0551234567 أو رقم دولي بمفتاح الدولة.';return}
 $('err').textContent='';var u='https://wa.me/'+p+(m?'?text='+encodeURIComponent(m):'');$('lnk').value=u;$('open').href=u;$('res').hidden=false;
 try{var q=qrcode(0,'M');q.addData(u);q.make();var svg=q.createSvgTag({cellSize:6,margin:2,scalable:true});$('qr').innerHTML=svg;$('dl').href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)}catch(e){$('qr').textContent=''}}
['ph','msg'].forEach(function(i){$(i).addEventListener('input',make)});
$('copy').addEventListener('click',function(){var t=$('lnk').value;(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){$('copy').textContent='انسخت'},function(){$('lnk').select()})});
})();
</script>'''
wa_faq = [
  ('وش هو رابط الواتساب المباشر؟', 'رابط يبدأ بـ wa.me يفتح محادثة مع رقمك مباشرة بدون ما العميل يحفظ الرقم، ويقدر يكون فيه رسالة جاهزة.'),
  ('وين أستخدم الرابط ورمز QR؟', 'في بايو إنستقرام وتيك توك، على المنيو والفواتير، على باب المحل، وفي إعلاناتك.'),
  ('هل الرقم ينحفظ عندكم؟', 'لا، الرابط والرمز يتكونون في متصفحك وما نحفظ أي شي.'),
  ('أبي بوت يرد على العملاء تلقائيًا', 'نبني بوت واتساب يستقبل الطلبات والحجوزات ويرد على الأسئلة ٢٤ ساعة. شوف صفحة بوت واتساب للطلبات.'),
]

pages = {
  'raffle.html': page('raffle', 'قرعة إلكترونية مجانية: اختيار اسم عشوائي أونلاين | شاهين ديزاين',
     'قرعة إلكترونية مجانية بالعربي: اكتب الأسماء واختر فائز أو أكثر عشوائيًا وبعدل، بدون تسجيل وبدون ما تنحفظ الأسماء. مناسبة للحفلات والمسابقات.',
     'قرعة إلكترونية مجانية', 'اكتب أسماء المشاركين واسحب فائز أو أكثر بعدل كامل. بدون تسجيل، والأسماء ما تطلع من جهازك.',
     raffle_body, raffle_faq, ['اكتب أو الصق أسماء المشاركين، كل اسم في سطر.', 'حدد عدد الفائزين واسم السحب لو تبي.', 'اضغط «اسحب الفائز» وانسخ النتيجة وشاركها مع المشاركين.'],
     ('قرعة بهوية شركتك على شاشة الحفل', 'تسجيل المشاركين برابط أو QR، سحب على الشاشة قدام الكل، وسجل رسمي لكل سحب.', '/raffle', 'شوف نظام القرعة'), 'قرعة إلكترونية', raffle_js),
  'vat.html': page('vat', 'حاسبة ضريبة القيمة المضافة ١٥٪ في السعودية | شاهين ديزاين',
     'حاسبة ضريبة القيمة المضافة ١٥٪: أضف الضريبة على السعر أو استخرجها من مبلغ شامل في ثانية. مجانية وبدون تسجيل.',
     'حاسبة ضريبة القيمة المضافة ١٥٪', 'اكتب المبلغ واختر هل هو قبل الضريبة أو شاملها، ويطلع لك التفصيل مباشرة.',
     vat_body, vat_faq, ['اكتب المبلغ بالريال.', 'اختر هل المبلغ قبل الضريبة أو شامل الضريبة.', 'انسخ التفاصيل وحطها في عرض السعر أو الفاتورة.'],
     ('فواتير ضريبية تطلع لحالها', 'نظام عروض أسعار وفواتير بهويتك برمز QR، يوافق عليها العميل برابط وتتحول لفاتورة بضغطة.', '/quote', 'شوف نظام الفواتير'), 'حاسبة ضريبة القيمة المضافة', vat_js),
  'whatsapp.html': page('whatsapp', 'إنشاء رابط واتساب مباشر ورمز QR مجانًا | شاهين ديزاين',
     'أنشئ رابط واتساب مباشر wa.me لرقمك مع رسالة جاهزة ورمز QR للطباعة، مجانًا وبدون تسجيل. مناسب للبايو والمنيو والإعلانات.',
     'رابط واتساب مباشر ورمز QR', 'اكتب رقمك ورسالة جاهزة، وخذ رابط يفتح محادثة معك مباشرة، ورمز QR تطبعه.',
     wa_body, wa_faq, ['اكتب رقم الواتساب (مثل 0551234567).', 'اكتب رسالة جاهزة لو تبي العميل يبدأ فيها.', 'انسخ الرابط أو نزّل رمز QR وحطه في البايو أو المنيو.'],
     ('بوت واتساب يرد عنك ٢٤ ساعة', 'يستقبل الطلبات والحجوزات ويرد على الأسئلة المتكررة، وينبهك بالطلبات المهمة.', '/bot', 'شوف بوت الواتساب'), 'منشئ رابط واتساب', wa_js),
  'index.html': page('', 'أدوات مجانية للأعمال: قرعة، حاسبة ضريبة، رابط واتساب | شاهين ديزاين',
     'أدوات مجانية بالعربي لأصحاب الأعمال في السعودية: قرعة إلكترونية، حاسبة ضريبة القيمة المضافة ١٥٪، ورابط واتساب مباشر مع رمز QR.',
     'أدوات مجانية لشغلك', 'أدوات بسيطة تشتغل في متصفحك، بدون تسجيل وبدون ما نحفظ بياناتك.',
     '<div class="tools">' + ''.join(f'<a class="tool" href="/free/{s}"><b>{esc(n)}</b><span>{esc(d)}</span></a>' for s, n, d in TOOLS) + '</div>',
     [], [], ('تحتاج نظام كامل لشغلك؟', 'نبني مواقع وأنظمة وأتمتة بهوية شركتك، ونبدأ باستشارة مجانية ١٥ دقيقة.', '/', 'شوف كل الخدمات')),
}
for name, content in pages.items():
    (OUT / name).write_text(content, encoding='utf-8')
print('built', ', '.join(pages))

/* نظام الانتداب — الصيانة والبلاغات */
'use strict';

/* ================= SHA-256 (works offline and on any origin) ================= */
function sha256(str){
  const s = unescape(encodeURIComponent(str));
  const rr = (v,a) => (v>>>a) | (v<<(32-a));
  const maxWord = 4294967296, K = [], H0 = [];
  const comp = {};
  for(let cand=2, n=0; n<64; cand++){
    if(!comp[cand]){
      for(let i=0;i<313;i+=cand) comp[i]=cand;
      if(n<8) H0[n] = (Math.pow(cand,.5)*maxWord)|0;
      K[n++] = (Math.pow(cand,1/3)*maxWord)|0;
    }
  }
  let ascii = s + '\x80';
  while(ascii.length % 64 - 56) ascii += '\x00';
  const words = [];
  for(let i=0;i<ascii.length;i++) words[i>>2] |= ascii.charCodeAt(i) << ((3-i)%4)*8;
  const bitLen = s.length*8;
  words[words.length] = (bitLen/maxWord)|0;
  words[words.length] = bitLen;
  let hash = H0.slice();
  for(let j=0;j<words.length;){
    const w = words.slice(j, j+=16), old = hash;
    hash = hash.slice(0,8);
    for(let i=0;i<64;i++){
      const w15=w[i-15], w2=w[i-2], a=hash[0], e=hash[4];
      const t1 = hash[7] + (rr(e,6)^rr(e,11)^rr(e,25)) + ((e&hash[5])^((~e)&hash[6])) + K[i]
        + (w[i] = (i<16) ? w[i] : (w[i-16] + (rr(w15,7)^rr(w15,18)^(w15>>>3)) + w[i-7] + (rr(w2,17)^rr(w2,19)^(w2>>>10)))|0);
      const t2 = (rr(a,2)^rr(a,13)^rr(a,22)) + ((a&hash[1])^(a&hash[2])^(hash[1]&hash[2]));
      hash = [(t1+t2)|0].concat(hash);
      hash[4] = (hash[4]+t1)|0;
    }
    for(let i=0;i<8;i++) hash[i] = (hash[i]+old[i])|0;
  }
  let out = '';
  for(let i=0;i<8;i++) for(let j=3;j+1;j--){ const b=(hash[i]>>(j*8))&255; out += (b<16?'0':'') + b.toString(16); }
  return out;
}

/* ================= STORAGE ================= */
const K_USERS='ent.users', K_STAFF='ent.staff', K_ASG='ent.asg', K_ME='ent.me', K_AUTH='ent.auth';
// local cache; shared keys are synced to the server (/api/entidab) so every device sees the same data
const store = {
  get(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } },
  raw(k, v){ try{ if(v === undefined || v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); }catch(e){} },
  set(k, v){ store.raw(k, v); if(SYNC[k] && ME){ markDirty(k); schedulePush(); } }
};

/* ================= SERVER SYNC ================= */
const API = '/api/entidab/';
const SYNC = { 'ent.staff':['staff','items'], 'ent.asg':['asg','items'], 'ent.tasks':['tasks','items'], 'ent.reports':['reports','items'], 'ent.round':['round','obj'], 'ent.remote':['remote','obj'] };
const syncMeta = () => store.get('ent.sync', { snap:{}, vers:{}, dirty:[] });
function saveMeta(m){ store.raw('ent.sync', m); }
function markDirty(k){ const m = syncMeta(); if(!m.dirty.includes(k)) m.dirty.push(k); saveMeta(m); }
let pushTimer = null, pushing = Promise.resolve(), OFFLINE = false, RENDER_PENDING = false;
async function api(path, body){
  let r;
  try{ r = await fetch(API + path, { method: body ? 'POST' : 'GET', cache:'no-store', credentials:'same-origin', headers:{ 'content-type':'application/json', 'x-ent':'1' }, body: body ? JSON.stringify(body) : undefined }); }
  catch(e){ setOffline(true); return { s:0, j:{} }; }
  setOffline(false);
  let j = {}; try{ j = await r.json(); }catch(e){}
  if(r.status === 401 && path !== 'login' && ME){ toast('انتهت الجلسة، سجّل دخول مرة ثانية'); clearSession(); showLogin(); }
  return { s:r.status, j };
}
function setOffline(v){ if(OFFLINE === v) return; OFFLINE = v; const el = document.getElementById('netState'); if(el) el.hidden = !v; if(v) toast('غير متصل — التعديلات تنحفظ وتنرسل لما يرجع الاتصال'); }
function schedulePush(){ clearTimeout(pushTimer); pushTimer = setTimeout(() => { pushing = pushing.then(pushAll).catch(() => {}); }, 200); }
async function pushAll(){
  const m = syncMeta();
  for(const k of m.dirty.slice()) await pushKey(k);
}
const sameJ = (x,y) => JSON.stringify(x) === JSON.stringify(y);
async function pushKey(k){
  const [name, kind] = SYNC[k];
  let m = syncMeta(); m.dirty = m.dirty.filter(x => x !== k); saveMeta(m);
  const local = store.get(k, kind === 'items' ? [] : null);
  let r;
  if(kind === 'items'){
    const snap = m.snap[k] || [], sById = new Map(snap.map(x => [x.id, x])), lIds = new Set((local||[]).map(x => x.id));
    const upserts = (local||[]).filter(x => !sameJ(sById.get(x.id), x));
    const deletes = snap.filter(x => !lIds.has(x.id)).map(x => x.id);
    if(!upserts.length && !deletes.length) return;
    r = await api('items', { key:name, upserts, deletes });
  } else {
    if(local == null || sameJ(m.snap[k], local)) return;
    r = await api('obj', { key:name, value:local, ver: m.vers[name] || null });
  }
  m = syncMeta();
  if(r.s === 0){ if(!m.dirty.includes(k)) m.dirty.push(k); saveMeta(m); return; }          // offline: retry later
  if(r.s === 200 || r.s === 409){
    const val = kind === 'items' ? (r.j.value || []) : r.j.value;
    m.snap[k] = val; m.vers[name] = r.j.ver || null; saveMeta(m);
    if(!m.dirty.includes(k) && !sameJ(store.get(k), val)){ store.raw(k, val); refresh(); }
    if(r.s === 409) toast('تحدّثت البيانات من جهاز ثاني');
    if(r.j.denied) toast('بعض التعديلات ما انحفظت لأنها خارج صلاحيتك');
    return;
  }
  if(r.s === 403){ toast('ما عندك صلاحية لهذا التعديل'); m.snap[k] = m.snap[k] || null; saveMeta(m); return pull(true); }
  toast(r.j.error || 'تعذر الحفظ، جرّب مرة ثانية');
}
// pull everything from the server; local edits that are still waiting to be sent win until they are sent
async function pull(force){
  const r = await api('state');
  if(r.s !== 200) return false;
  const m = syncMeta(); let changed = false;
  if(!sameJ(store.get(K_USERS), r.j.users)){ store.raw(K_USERS, r.j.users); changed = true; }
  ME = r.j.me; store.raw(K_ME, ME);
  for(const [k, [name]] of Object.entries(SYNC)){
    m.vers[name] = r.j.vers[name] || null;
    if(m.dirty.includes(k)) continue;
    const v = r.j.data[name];
    m.snap[k] = v;
    if(v == null){ if(store.get(k) != null){ store.raw(k, null); changed = true; } continue; }
    if(!sameJ(store.get(k), v)){ store.raw(k, v); changed = true; }
  }
  saveMeta(m);
  if(changed || force) refresh();
  return true;
}
function refresh(){
  if(!ME || $('app').hidden) return;
  if($('modal').classList.contains('on')){ RENDER_PENDING = true; return; }
  render();
}
function clearSession(){
  ['ent.token','ent.auth','ent.me','ent.sync','ent.users','ent.staff','ent.asg','ent.tasks','ent.reports','ent.round','ent.remote'].forEach(k => localStorage.removeItem(k));
  ME = null;
}

const ROLES = { admin:'مدير النظام', supervisor:'مشرف', editor:'مسجّل', viewer:'موظف' };
const can = {
  add:   () => ME && ['admin','supervisor','editor'].includes(ME.role),
  del:   () => ME && ['admin','supervisor','editor'].includes(ME.role),
  admin: () => ME && ME.role==='admin',
  task:  () => ME && ['admin','supervisor'].includes(ME.role),
  all:   () => ME && ME.role !== 'viewer'   // يشوف بيانات الفريق كامل
};

const DEFAULT_STAFF = [
  ['SUP-01','محمد عبد المحسن الحربي','sup','AWOS / Wind Backup / LLWAS'],
  ['SUP-02','خطاب سالم الثقفي','sup','AWS / SSWM'],
  ['SUP-03','عبد الرحمن محمد الجهمي','sup','MOS / SAOS'],
  ['SUP-04','سلطان طارش الحربي','sup','IMS / SODAR / NAVTEX'],
  ['SUP-05','صالح عمرو الصيعري','sup','DWRS / CODAR / LIDAR / SAT'],
  ['SUP-06','رضوان عبد الحميد بخاري','sup','UAOS / BUOYS'],
  ['TEC-01','عبد الرحمن محسن معشي','tec','AWOS / Wind Backup / LLWAS'],
  ['TEC-02','عبد الرحمن فهد شاهين','tec','AWOS / Wind Backup / LLWAS'],
  ['TEC-03','سلطان عبد الله الشهري','tec','AWS / SSWM'],
  ['TEC-04','زهير أحمد النخلي','tec','AWS / SSWM'],
  ['TEC-05','منصور محمد هزازي','tec','AWS / SSWM'],
  ['TEC-06','مهند حمد الحريقي','tec','AWS / SSWM'],
  ['TEC-07','فهد سالم الصليمي','tec','MOS / SAOS'],
  ['TEC-08','محمد تاسع فلاته','tec','MOS / SAOS'],
  ['TEC-09','ناصر محمد العلي','tec','IMS / SODAR / NAVTEX'],
  ['TEC-10','خالد سعيد القحطاني','tec','IMS / SODAR / NAVTEX'],
  ['RPT-01','تهاني عاضه البقمي','rpt','البلاغات'],
  ['RPT-02','ماهر عزمي بنجر','rpt','البلاغات']
].map(([id,name,role,team]) => ({id,name,role,team,active:true}));

function seed(){
  // first admin login sets up the team on the server; everyone else sees the defaults until then
  if(!store.get(K_STAFF)){ if(ME && ME.role === 'admin') store.set(K_STAFF, DEFAULT_STAFF); else store.raw(K_STAFF, can.all() ? DEFAULT_STAFF : []); }
  if(!store.get(K_ASG)) store.raw(K_ASG, []);
}

let USERS, STAFF, ASG, ME = null;
let VIEW = 'overview', PERIOD = 'all', RANK_FILTER = 'all', RANK_Q = '', LOG_Q = '', LOG_FILTER = 'all';
function loadAll(){ USERS = store.get(K_USERS, []); STAFF = store.get(K_STAFF, []); ASG = store.get(K_ASG, []); }

/* ================= HELPERS ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ic = (n, cls='') => `<svg class="i ${cls}"><use href="#i-${n}"/></svg>`;
const pad = n => String(n).padStart(2,'0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const today = () => isoOf(new Date());
const fmt = iso => { if(!iso) return '—'; const [y,m,d] = iso.split('-'); return `${d}/${m}/${y}`; };
const calcDays = (s,e) => (!s||!e) ? 0 : Math.round((new Date(e+'T00:00:00') - new Date(s+'T00:00:00'))/86400000) + 1;
const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const DAYS_AR = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const roleName = r => r==='sup' ? 'مشرف' : (r==='rpt' ? 'بلاغات' : 'فني');
const ROLE_CHIPS = [['all','الكل'],['sup','مشرفون'],['tec','فنيون'],['rpt','بلاغات']];
const daysWord = n => n===1 ? 'يوم' : (n===2 ? 'يومان' : (n>=3 && n<=10 ? 'أيام' : 'يوماً'));
const shortName = n => { const w = (n||'').trim().split(/\s+/); const first = (w[0]==='عبد' && w[1]) ? w[0]+' '+w[1] : w[0]; return w.length>1 ? first + ' ' + w[w.length-1] : first; };
const initials = name => (name||'?').trim().split(/\s+/).map(w=>w[0]).slice(0,2).join(' ');
const uid = () => 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const activeStaff = () => STAFF.filter(s => s.active !== false);

function inPeriod(a, p = PERIOD){
  if(p==='all') return true;
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const s = a.startDate || '';
  if(p==='year') return s.startsWith(String(y));
  if(p==='month') return s.startsWith(`${y}-${pad(m+1)}`);
  return true;
}
const periodAsg = () => ASG.filter(a => inPeriod(a));
const PERIOD_NAME = { all:'الكل', year:'هذه السنة', month:'هذا الشهر' };

function stats(list = periodAsg()){
  return activeStaff().map(s => {
    const items = list.filter(a => a.staffId === s.id);
    const days = items.reduce((n,a) => n + (+a.days||0), 0);
    const last = items.map(a => a.endDate || a.startDate).sort().pop() || null;
    return { ...s, count: items.length, days, last };
  }).sort((a,b) => a.count - b.count || a.days - b.days || (a.last||'').localeCompare(b.last||'') || a.id.localeCompare(b.id));
}
/* ---- priority engine: random draw in rounds (everyone gets a turn before anyone repeats) ---- */
const K_ROUND = 'ent.round';
function rndInt(n){ if(n <= 1) return 0; const lim = Math.floor(4294967296 / n) * n, b = new Uint32Array(1);
  do { crypto.getRandomValues(b); } while(b[0] >= lim); return b[0] % n; }
function shuffle(arr){ const a = arr.slice(); for(let i=a.length-1;i>0;i--){ const j = rndInt(i+1); [a[i],a[j]] = [a[j],a[i]]; } return a; }
function newRound(no){ return { no, order: shuffle(activeStaff().map(s=>s.id)), startedAt: new Date().toISOString() }; }
function getRound(){
  if(!can.all()){ const r = store.get(K_ROUND) || {}; return { no:r.no||1, order:[], remaining:[], done:[], next:!!r.next, doneThisRound:!!r.doneThisRound }; }
  const act = activeStaff().map(s => s.id);
  let r = store.get(K_ROUND); const before = JSON.stringify(r);
  if(r && !Array.isArray(r.order) && Array.isArray(r.remaining)) r = { no:r.no, order:(r.done||[]).concat(r.remaining), startedAt:r.startedAt };
  if(!r || !Array.isArray(r.order)) r = newRound(1);
  const roundAsg = ASG.filter(a => a.round === r.no).sort((x,y) => (x.createdAt||x.recordedAt||'').localeCompare(y.createdAt||y.recordedAt||''));
  const doneSet = new Set(roundAsg.map(a => a.staffId));
  r.order = r.order.filter(id => act.includes(id));
  // staff added mid-round get a random slot among those still waiting
  act.filter(id => !r.order.includes(id)).forEach(id => {
    const rem = r.order.map((x,i) => [x,i]).filter(([x]) => !doneSet.has(x)), k = rndInt(rem.length + 1);
    if(k >= rem.length) r.order.push(id); else r.order.splice(rem[k][1], 0, id);
  });
  let remaining = r.order.filter(id => !doneSet.has(id));
  let done = [...new Set(roundAsg.map(a => a.staffId))].filter(id => act.includes(id));
  if(!remaining.length && act.length){ r = newRound((r.no||0) + 1); remaining = r.order.slice(); done = []; }
  const keep = { no:r.no, order:r.order, startedAt:r.startedAt, log:r.log };
  if(JSON.stringify(keep) !== before){ if(can.add()) store.set(K_ROUND, keep); else store.raw(K_ROUND, keep); }
  return { ...keep, remaining, done };
}
function roundConsume(){ return getRound().no; }
function roundRelease(){}
function reshuffleRemaining(){
  if(!can.admin()) return;
  if(!confirm('إعادة القرعة لترتيب المتبقين في هذا الدور؟ من انتُدب في الدور يبقى كما هو.')) return;
  const r = getRound();
  store.set(K_ROUND, { no:r.no, order: r.done.concat(shuffle(r.remaining)), startedAt:r.startedAt, log:(r.log||[]).concat({ at:new Date().toISOString(), by:ME.name, act:'reshuffle' }) });
  closeModal(); render(); toast('تمت إعادة القرعة');
}
function systemRank(){
  const r = getRound(), st = stats(ASG), byId = new Map(st.map(s => [s.id, s]));
  const q = r.remaining.map((id,i) => ({ ...byId.get(id), done:false, pos:i+1 }));
  const d = r.done.map(id => ({ ...byId.get(id), done:true, pos:null }));
  return q.concat(d).filter(s => s.id);
}
function systemPick(){ return systemRank().find(s => !s.done) || null; }
const PRIORITY_RULES = [
  ['zap','قرعة عشوائية','في بداية كل دور يرتّب النظام الفريق كله ترتيباً عشوائياً آمناً، بدون تدخل أحد.'],
  ['users','الكل يطلع قبل ما يتكرر أحد','ما أحد ينتدب مرتين في نفس الدور. لما ينتدب الجميع مرة، يبدأ دور جديد بقرعة جديدة.'],
  ['clock','المتجاوَز يبقى أول','إذا تجاوزت اختيار النظام، يبقى صاحب الدور أول القائمة للانتداب الجاي.'],
  ['shield','كل شيء موثّق','أي تجاوز يُسجَّل مع سببه ومن سجّله، ويظهر للمدير.']
];
function explainPriority(){
  const p = systemPick(), r = getRound(), total = r.remaining.length + r.done.length;
  openModal('كيف يحدد النظام الأولوية؟', `
    <div class="sys-banner">${ic('zap')}<div><b>قرعة عشوائية بالدور</b><span>الدور ${r.no}: انتدب ${r.done.length} من ${total} · تبقى ${r.remaining.length}</span></div></div>
    <div class="round-bar"><i style="--w:${total ? Math.round(r.done.length/total*100) : 0}%"></i></div>
    <div class="rules">${PRIORITY_RULES.map((x,i) => `<div class="rule" style="--d:${i*70}ms"><span class="rule-n">${i+1}</span><div><b>${x[1]}</b><span>${x[2]}</span></div></div>`).join('')}</div>
    ${p ? `<div class="days-prev">اختيار النظام الآن: <b>${esc(p.name)}</b></div>` : ''}
  `, `<button class="btn dark" onclick="closeModal()">تمام</button>${can.admin() && r.remaining.length > 1 ? `<button class="btn ghost" onclick="reshuffleRemaining()">${ic('restore','sm')} إعادة القرعة للمتبقين</button>` : ''}`);
}
function roundProgress(){
  const r = getRound(), t = r.remaining.length + r.done.length;
  return `<div class="round-meta"><span>انتدب <b>${r.done.length}</b> من ${t}</span><span>تبقى <b>${r.remaining.length}</b> حتى دور جديد</span></div>
    <div class="round-bar"><i style="--w:${t ? Math.round(r.done.length/t*100) : 0}%"></i></div>`;
}
const heatCls = (c, max) => c===0 ? 'h0' : (c/max >= .66 ? 'h2' : (c/max >= .34 ? 'h1' : 'h0'));

/* ================= UI PRIMITIVES ================= */
let toastT;
function toast(msg){ const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
function openModal(title, body, foot){ $('mTitle').textContent = title; $('mBody').innerHTML = body; $('mFoot').innerHTML = foot || ''; $('modal').classList.add('on'); }
function closeModal(){ $('modal').classList.remove('on'); if(RENDER_PENDING){ RENDER_PENDING = false; setTimeout(() => { if(ME && !$('app').hidden) render(); }, 0); } }
$('modal').addEventListener('click', e => { if(e.target.id==='modal') closeModal(); });
function togglePw(id){ const el = $(id); el.type = el.type==='password' ? 'text' : 'password'; }
function dots(n, total, filled){ let h=''; for(let i=0;i<total;i++){ const on = i >= total-filled; h += `<i class="${on ? 'on':''}" style="--i:${on ? i-(total-filled) : 0}"></i>`; } return h; }

/* ================= AUTH ================= */
function currentUser(){ return localStorage.getItem(K_AUTH) ? store.get(K_ME, null) : null; }
async function logout(){
  try{ if(pushSupported() && localStorage.getItem('ent.push')){ const reg = await navigator.serviceWorker.getRegistration('/entidab/'); const sub = reg && await reg.pushManager.getSubscription(); if(sub) await api('push/unsub', { endpoint: sub.endpoint }); } }catch(e){}
  localStorage.removeItem('ent.push'); api('logout', {}); clearSession(); showLogin();
}

$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; $('lgErr').textContent = '';
  const r = await api('login', { u: $('lgUser').value.trim(), p: $('lgPass').value });
  btn.disabled = false;
  if(r.s !== 200){ $('lgErr').textContent = r.s === 0 ? 'ما فيه اتصال بالإنترنت' : (r.j.error || 'تعذر الدخول'); return; }
  clearSession();
  localStorage.setItem(K_AUTH, '1'); ME = r.j.me; store.raw(K_ME, ME);
  $('lgPass').value = '';
  await pull();
  boot();
});

function showLogin(){
  $('app').hidden = true; $('login').hidden = false;
  let h=''; const on = new Set([3,17,18,30,31,32,44,45,46,47,58,59,60,61,62,71,72,73,74,75,76,85,86,87,88,89,90,91,99,100,101,102,103,104,105,106]);
  let k=0; for(let i=0;i<112;i++) h += on.has(i) ? `<i class="on" style="--i:${k++}"></i>` : '<i></i>';
  $('artDots').innerHTML = h;
  setTimeout(() => $('lgUser').focus(), 50);
}

/* ================= NAV ================= */
const NAV_MAIN = [
  { id:'overview', t:'نظرة عامة', i:'layers' },
  { id:'log', t:'سجل الانتدابات', i:'file' },
  { id:'team', t:'الفريق', i:'users' },
  { id:'remote', t:'العمل عن بعد', i:'house', short:'عن بعد' },
  { id:'tasks', t:'المهام', i:'check' },
  { id:'reports', t:'تقارير عن بعد', i:'clipboard', short:'التقارير' }
];
const NAV_ADMIN = [
  { id:'manager', t:'لوحة المدير', i:'grid', admin:true },
  { id:'users', t:'المستخدمون', i:'shield', admin:true },
  { id:'settings', t:'الإعدادات', i:'sliders' }
];
function moreMenu(){
  const items = [...NAV_MAIN, ...NAV_ADMIN].filter(n => !['overview','tasks','reports'].includes(n.id) && (!n.admin || can.admin()) && (can.all() || n.id !== 'team'));
  openModal('القائمة', `<div class="set-list">${items.map(n => `<button class="set-item" onclick="closeModal();go('${n.id}')"><span class="circ">${ic(n.i)}</span><div><b>${n.t}</b></div></button>`).join('')}</div>`, '');
}
function renderNav(){
  const badge = n => n.id==='tasks' && myOpenTasks() ? `<span class="nbadge">${myOpenTasks()}</span>` : n.id==='reports' && repBadge() ? `<span class="nbadge">${repBadge()}</span>` : '';
  const link = n => `<a class="${VIEW===n.id?'active':''}" onclick="go('${n.id}')">${ic(n.i)}<span>${n.t}</span>${badge(n)}</a>`;
  $('nav').innerHTML = NAV_MAIN.filter(n => can.all() || n.id !== 'team').map(link).join('');
  $('nav2').innerHTML = NAV_ADMIN.filter(n => !n.admin || can.admin()).map(link).join('');
  const b = n => `<a class="${VIEW===n.id?'active':''}" onclick="go('${n.id}')"><span class="bn-i">${ic(n.i)}${badge(n)}</span><span>${n.short || n.t}</span></a>`;
  const NB = ['overview','tasks','reports'];
  const moreOn = !NB.includes(VIEW);
  $('bottomnav').innerHTML = b(NAV_MAIN[0]) + b(NAV_MAIN[4]) +
    (can.add() ? `<span class="fab-b" onclick="addAssignment()" role="button" aria-label="تسجيل انتداب">${ic('plus')}</span>` : '') +
    b(NAV_MAIN[5]) + `<a class="${moreOn?'active':''}" onclick="moreMenu()"><span class="bn-i">${ic('menu')}</span><span>المزيد</span></a>`;
  // side CTA = next in line (الموظف يشوف حالته هو بس)
  if(!can.all()){ const r = getRound();
    $('sideCta').innerHTML = `<div class="lbl">${ic('zap','sm')} قرعة النظام</div><div class="nm">${r.next ? 'الانتداب الجاي عليك' : r.doneThisRound ? 'انتدبت في هذا الدور' : 'الدور الجاي مو عليك'}</div>`
      + (deferredPrompt ? `<button class="btn light sm" onclick="installApp()">${ic('install','sm')} تثبيت التطبيق</button>` : ''); return; }
  const n = systemPick();
  $('sideCta').innerHTML = n ? `<div class="lbl">${ic('zap','sm')} قرعة النظام · الدور ${getRound().no}</div><div class="nm">${esc(n.name)}</div>
    <span class="pill-acc">تبقى ${getRound().remaining.length} في الدور</span>
    ${can.add() ? `<button class="btn dark sm" onclick="addAssignment('${n.id}')">${ic('plus','sm')} تسجيل انتداب</button>` : ''}
    ${deferredPrompt ? `<button class="btn light sm" onclick="installApp()">${ic('install','sm')} تثبيت التطبيق</button>` : ''}` : '';
}
function go(v){
  if((v==='users' || v==='manager') && !can.admin()) v='overview';
  VIEW = v; render(); window.scrollTo({top:0});
  history.replaceState(null, '', '#' + v);
}

/* ================= HEADER ================= */
function renderHeader(){
  const d = new Date();
  $('dDay').textContent = d.getDate();
  $('dTxt').innerHTML = `${DAYS_AR[d.getDay()]}،<br>${MONTHS[d.getMonth()]}`;
  $('meAv').textContent = initials(ME.name);
  $('meName').textContent = ME.name;
  $('meRole').textContent = ME.title || ROLES[ME.role];
  $('helloName').textContent = 'أهلاً، ' + ME.name.split(' ')[0];
  $('helloRole').textContent = ME.title || ROLES[ME.role];
}
$('globalSearch').addEventListener('input', e => {
  LOG_Q = e.target.value; if(VIEW !== 'log'){ VIEW='log'; render(); const s = $('logSearch'); if(s){ s.value = LOG_Q; s.focus(); } } else renderLogBody();
});

function periodSeg(){
  return `<div class="seg">${['all','year','month'].map(p => `<button class="${PERIOD===p?'on':''}" onclick="setPeriod('${p}')">${PERIOD_NAME[p]}</button>`).join('')}</div>`;
}
function setPeriod(p){ PERIOD = p; render(); }
function pageHead(title, crumb, actions=''){
  return `<div class="ph"><div><h1>${title}</h1><div class="crumb">الرئيسية › <b>${crumb}</b></div></div><div class="ph-actions">${actions}</div></div>`;
}

/* ================= OVERVIEW ================= */
function viewOverview(){
  const st = stats(), list = periodAsg();
  const total = list.length, totalDays = list.reduce((n,a) => n + (+a.days||0), 0);
  const counts = st.map(s => s.count);
  const max = Math.max(...counts, 0), min = Math.min(...counts, 0);
  // fairness = 100 × (1 − Gini coefficient of assignment counts)
  const sum = counts.reduce((a,b)=>a+b,0);
  let gsum = 0; counts.forEach(a => counts.forEach(b => gsum += Math.abs(a-b)));
  const fairness = sum === 0 ? 100 : Math.max(0, Math.round((1 - gsum / (2 * counts.length * sum)) * 100));
  const next = systemPick();
  const avg = total ? (totalDays / total) : 0;
  const nextLast = next ? ASG.filter(a => a.staffId===next.id).map(a => a.endDate||a.startDate).sort().pop() : null;

  // dot grids
  const cap = 65;
  const fillA = Math.min(cap, total ? Math.max(1, Math.round(total / Math.max(total, st.length * 3) * cap)) : 0);
  const fillD = Math.min(cap, totalDays ? Math.max(1, Math.round(totalDays / Math.max(totalDays, st.length * 9) * cap)) : 0);

  // month compare
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const prev = new Date(y, m-1, 1);
  const thisKey = `${y}-${pad(m+1)}`, prevKey = `${prev.getFullYear()}-${pad(prev.getMonth()+1)}`;
  const thisN = ASG.filter(a => (a.startDate||'').startsWith(thisKey)).length;
  const prevN = ASG.filter(a => (a.startDate||'').startsWith(prevKey)).length;
  const cmpMax = Math.max(thisN, prevN, 1);

  // bars
  const barsH = st.slice().sort((a,b)=>a.id.localeCompare(b.id)).map(s => {
    const h = max ? 10 + Math.round((s.count / max) * 38) : 10;
    return `<i class="${s.count===max && max>0 ? 'on':''}" style="height:${h}px" title="${esc(s.name)}: ${s.count}"></i>`;
  }).join('');

  return pageHead('نظرة عامة', 'نظرة عامة',
    periodSeg() + `<button class="icon-btn" onclick="printReport()" title="طباعة التقرير" aria-label="طباعة">${ic('print')}</button>`) + `
  <div class="g-top">
    <div class="card">
      <div class="next-inner">
        <div class="row"><span class="tag dark sys-tag">${ic('zap','sm')} قرعة النظام · الدور ${getRound().no}</span><button class="sys-why" onclick="explainPriority()">${ic('info','sm')} كيف يحددها؟</button></div>
        <div class="next-lbl">الأولوية القادمة ${next ? `<span class="role ${next.role}">${roleName(next.role)}</span>` : ''}</div>
        ${next ? `<div class="next-name" id="nextName">${esc(next.name)}</div><div class="next-meta"><span class="mono">${next.id} · ${esc(next.team)}</span> · ${next.count} انتداب · ${next.days} ${daysWord(next.days)}</div>
        <div class="next-btns">
          ${can.add() ? `<button class="btn dark" onclick="addAssignment('${next.id}')">تسجيل انتداب</button>` : `<span></span>`}
          <button class="btn light" onclick="openStaff('${next.id}')">السجل</button>
        </div>` : `<div class="next-name">لا يوجد موظفون</div>`}
      </div>
      <div class="next-foot">
        <div><div class="lbl">آخر انتداب له</div><div class="v mono">${fmt(nextLast)}</div></div>
        <button class="link-circ" onclick="document.getElementById('rankCard').scrollIntoView({behavior:'smooth'})"><span class="icon-btn acc">${ic('arrow','sm')}</span><span>ترتيب<br>الفريق</span></button>
      </div>
    </div>

    <div class="card">
      <div class="card-h"><span class="circ">${ic('info')}</span><span class="tag">${PERIOD_NAME[PERIOD]}</span></div>
      <div class="dots">${dots(0,cap,fillA)}</div>
      <div class="lbl">إجمالي الانتدابات</div>
      <div class="big"><span class="u">#</span><span data-count="${total}">${total}</span></div>
    </div>

    <div class="card">
      <div class="card-h"><span class="circ">${ic('calendar')}</span><span class="tag">${PERIOD_NAME[PERIOD]}</span></div>
      <div class="dots">${dots(0,cap,fillD)}</div>
      <div class="lbl">إجمالي أيام الانتداب</div>
      <div class="big"><span data-count="${totalDays}">${totalDays}</span> <span class="lbl" style="font-size:13px;font-weight:500">${daysWord(totalDays)}</span></div>
    </div>

    <div class="stack">
      <div class="card mini-c">${ic('users')}<div style="font-weight:600;font-size:13px">${st.length} موظف</div><div class="lbl">${st.filter(s=>s.role==='sup').length} مشرف · ${st.filter(s=>s.role==='tec').length} فني · ${st.filter(s=>s.role==='rpt').length} بلاغات</div></div>
      <div class="card mini-c"><div class="big"><span data-count="${fairness}" data-suffix="%">${fairness}%</span></div><div class="lbl">مؤشر العدالة</div><div class="bars">${barsH}</div></div>
    </div>
  </div>

  <div class="g-bot">
    <div class="stack">
      <div class="g2">
        <div class="card">
          <span class="circ">${ic('clock')}</span>
          <div class="big" style="margin-top:14px">${avg ? (Math.round(avg*10)/10) : 0} <span style="font-size:17px">${daysWord(Math.round(avg))}</span></div>
          <div class="lbl">متوسط مدة الانتداب</div>
          <div class="dots sm">${dots(0,20,Math.min(20, Math.round(avg*2)))}</div>
        </div>
        <div class="card">
          <span class="circ">${ic('bar')}</span>
          <div class="cmp">
            <div class="ln" style="right:30%;top:${84 - Math.round(prevN/cmpMax*70)}px"></div>
            <span class="pl off" style="right:30%;top:${Math.max(0, 54 - Math.round(prevN/cmpMax*40))}px">${MONTHS[prev.getMonth()]} · ${prevN}</span>
            <div class="ln on" style="right:72%;top:${84 - Math.round(thisN/cmpMax*70)}px"></div>
            <span class="pl on" style="right:72%;top:${Math.max(0, 54 - Math.round(thisN/cmpMax*40))}px">${MONTHS[m]} · ${thisN}</span>
          </div>
        </div>
      </div>
      ${remoteTodayCard()}
      <div class="card trend">
        <div class="card-h"><span class="circ">${ic('trend')}</span><div class="big"><span class="u">#</span>${ASG.filter(a => (a.startDate||'') >= isoOf(new Date(y-1, m+1, 1))).length}</div></div>
        ${trendSvg()}
        <div class="trend-foot"><div><b>الانتدابات الشهرية</b><span class="lbl">آخر 12 شهراً</span></div>${deltaTag(thisN, prevN)}</div>
      </div>
    </div>

    <div class="card" id="rankCard">
      <div class="card-h"><h3>قائمة الدور ${getRound().no}</h3><button class="tag dark sys-tag" onclick="explainPriority()">${ic('zap','sm')} قرعة النظام</button></div>
      ${roundProgress()}
      <div class="rank-tools">
        <label class="search">${ic('search','sm')}<input id="rankSearch" placeholder="ابحث في الفريق..." value="${esc(RANK_Q)}"></label>
        <div class="chips">
          ${ROLE_CHIPS.map(([k,t]) => `<button class="${RANK_FILTER===k?'on':''}" onclick="RANK_FILTER='${k}';renderRank()">${t}</button>`).join('')}
        </div>
      </div>
      <div class="rank" id="rankList"></div>
    </div>
  </div>`;
}
function remoteTodayCard(){
  const list = remoteToday(), wd = new Date().getDay(), c = remoteCfg();
  return `<div class="card rtoday" onclick="go('remote')" style="cursor:pointer">
    <div class="card-h"><span class="circ">${ic('house')}</span><span class="tag">${WD[wd]}</span></div>
    <div class="lbl">عن بعد اليوم</div>
    ${weekIndex(c, sundayOf(new Date())) < 0 && !list.length ? `<div class="rn" style="margin-top:4px">الخطة تبدأ ${fmtShort(new Date(c.start+'T00:00:00'))}</div>` : !WORKDAYS.includes(wd) ? '<div class="rn" style="margin-top:4px">إجازة نهاية الأسبوع</div>' :
      list.length ? `<div class="rlist row">${list.map(m => `<span class="rchip static"><span class="avatar sm">${esc(initials(m.name))}</span>${esc(shortName(m.name))}</span>`).join('')}</div>` : '<div class="rn" style="margin-top:4px">لا أحد</div>'}
  </div>`;
}
function deltaTag(a, b){
  if(!b && !a) return `<span class="tag">بدون تغيير</span>`;
  if(!b) return `<span class="tag acc">جديد هذا الشهر</span>`;
  const p = Math.round((a - b) / b * 100);
  return `<span class="tag ${p>0?'acc':''}">${p>0?'+':''}${p}% عن الشهر الماضي</span>`;
}
function trendSvg(){
  const d = new Date(), pts = [];
  for(let i=11;i>=0;i--){
    const t = new Date(d.getFullYear(), d.getMonth()-i, 1);
    const k = `${t.getFullYear()}-${pad(t.getMonth()+1)}`;
    pts.push(ASG.filter(a => (a.startDate||'').startsWith(k)).length);
  }
  const W=600, H=110, mx = Math.max(...pts, 1);
  // RTL: newest on the left side
  const xy = pts.map((v,i) => [W - (i/(pts.length-1))*W, H - 12 - (v/mx)*(H-28)]);
  let path = `M${xy[0][0]},${xy[0][1]}`;
  for(let i=1;i<xy.length;i++){
    const [x0,y0] = xy[i-1], [x1,y1] = xy[i], cx = (x0+x1)/2;
    path += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
  }
  return `<svg class="tsvg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="الانتدابات الشهرية">
    <defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2563EB" stop-opacity=".22"/><stop offset="1" stop-color="#2563EB" stop-opacity="0"/></linearGradient></defs>
    <path class="t-area" d="${path} L0,${H} L${W},${H} Z" fill="url(#tg)"/>
    <path class="t-line" pathLength="1" d="${path}" fill="none" stroke="#2563EB" stroke-width="2.2" vector-effect="non-scaling-stroke"/>
  </svg>`;
}
function renderRank(){
  const el = $('rankList'); if(!el) return;
  const st = systemRank(), max = Math.max(...st.map(s=>s.count), 1);
  const q = RANK_Q.trim();
  const rows = st.map((s,i) => ({...s, rank:i+1}))
    .filter(s => RANK_FILTER==='all' || s.role===RANK_FILTER)
    .filter(s => !q || s.name.includes(q) || s.id.toLowerCase().includes(q.toLowerCase()) || s.team.toLowerCase().includes(q.toLowerCase()));
  document.querySelectorAll('#rankCard .chips button').forEach((b,i) => b.classList.toggle('on', ROLE_CHIPS[i][0]===RANK_FILTER));
  el.innerHTML = rows.length ? rows.map((s,i) => `
    <div class="rank-row ${s.rank===1 && !s.done ?'first':''} ${s.done?'done':''}" onclick="openStaff('${s.id}')" style="cursor:pointer;--d:${Math.min(i,14)*35}ms">
      <span class="rk">${s.done ? ic('check','sm') : s.pos}</span>
      <div><div class="rn">${esc(s.name)} <span class="role ${s.role}">${roleName(s.role)}</span></div><div class="rm mono">${s.id} · ${esc(s.team)}</div></div>
      <div class="rc days"><b>${s.days}</b><span>${daysWord(s.days)}</span></div>
      <div class="rc"><span class="heat ${heatCls(s.count, max)}">${s.count}</span></div>
    </div>`).join('') : `<div class="empty">لا توجد نتائج</div>`;
}

/* ================= LOG ================= */
function viewLog(){
  return pageHead(can.all() ? 'سجل الانتدابات' : 'انتداباتي', 'سجل الانتدابات',
    periodSeg() + (can.add() ? `<button class="btn dark" onclick="addAssignment()">${ic('plus','sm')} تسجيل انتداب</button>` : '')) + `
  <div class="card flat-m">
    <div class="rank-tools">
      <label class="search">${ic('search','sm')}<input id="logSearch" placeholder="ابحث بالاسم أو الموقع أو السبب..." value="${esc(LOG_Q)}"></label>
      ${can.all() ? `<div class="chips">${ROLE_CHIPS.map(([k,t]) => `<button class="${LOG_FILTER===k?'on':''}" onclick="LOG_FILTER='${k}';render()">${t}</button>`).join('')}</div>` : ''}
      <button class="btn light sm" onclick="exportCSV()">${ic('download','sm')} Excel</button>
    </div>
    <div id="logBody"></div>
  </div>`;
}
function renderLogBody(){
  const el = $('logBody'); if(!el) return;
  const q = LOG_Q.trim().toLowerCase();
  const rows = periodAsg().map(a => ({ a, s: STAFF.find(x => x.id === a.staffId) }))
    .filter(({s}) => LOG_FILTER==='all' || (s && s.role===LOG_FILTER))
    .filter(({a,s}) => !q || [s && s.name, a.staffId, a.location, a.reason].join(' ').toLowerCase().includes(q))
    .sort((x,y) => (y.a.startDate||'').localeCompare(x.a.startDate||'') || (y.a.recordedAt||'').localeCompare(x.a.recordedAt||''));
  if(!rows.length){
    el.innerHTML = `<div class="empty">${ic('inbox','lg')}<h4>${ASG.length ? 'لا توجد نتائج' : 'لا توجد انتدابات بعد'}</h4><div>${ASG.length ? 'جرّب تغيير الفترة أو البحث' : (can.add() ? 'اضغط «تسجيل انتداب» للبدء' : '')}</div></div>`;
    return;
  }
  el.innerHTML = `<table class="tbl resp"><thead><tr>
    <th>الموظف</th><th class="c">من</th><th class="c">إلى</th><th class="c">الأيام</th><th>الموقع</th><th>السبب</th><th class="c">سُجّل بواسطة</th>${can.del()?'<th class="c"></th>':''}
  </tr></thead><tbody>${rows.map(({a,s}) => `<tr>
    <td class="first"><div class="nm">${esc(s ? s.name : a.staffId)} ${a.followed === false ? `<span class="tag warn" title="${esc(a.overrideReason)}">${ic('alert','sm')} تجاوز</span>` : (a.followed ? `<span class="tag ok">${ic('cpu','sm')} النظام</span>` : '')}</div><div class="sub mono">${a.staffId}${s ? ' · ' + roleName(s.role) : ''}</div></td>
    <td class="c mono" data-l="من">${fmt(a.startDate)}</td>
    <td class="c mono" data-l="إلى">${fmt(a.endDate)}</td>
    <td class="c" data-l="الأيام"><b>${a.days}</b></td>
    <td data-l="الموقع">${esc(a.location) || '—'}</td>
    <td data-l="السبب"><span class="sub">${esc(a.reason) || '—'}</span></td>
    <td class="c" data-l="سُجّل بواسطة"><span class="sub">${esc(a.by || '—')} · <span class="mono">${fmt(a.recordedAt)}</span></span></td>
    ${can.del() ? `<td class="c" data-l=""><div class="row-acts">
      <button class="icon-btn sm" onclick="addAssignment(null,'${a.id}')" title="تعديل" aria-label="تعديل">${ic('edit','sm')}</button>
      <button class="icon-btn sm" onclick="delAssignment('${a.id}')" title="حذف" aria-label="حذف">${ic('trash','sm')}</button></div></td>` : ''}
  </tr>`).join('')}</tbody></table>`;
}

/* ================= TEAM ================= */
function viewTeam(){
  const st = stats(), max = Math.max(...st.map(s=>s.count), 1);
  const order = new Map(systemRank().map(s => [s.id, s.done ? '✓' : s.pos]));
  const inactive = STAFF.filter(s => s.active === false);
  return pageHead('الفريق', 'الفريق', periodSeg() + (can.admin() ? `<button class="btn dark" onclick="editStaff()">${ic('plus','sm')} إضافة موظف</button>` : '')) + `
  <div class="staff-grid">${STAFF.filter(s => s.active !== false).sort((a,b)=>a.id.localeCompare(b.id)).map(s0 => {
    const s = st.find(x => x.id === s0.id);
    return `<div class="card staff-card">
      <div class="top-r"><span class="avatar">${esc(initials(s.name))}</span>
        <div style="flex:1;min-width:0"><div class="rn">${esc(s.name)}</div><div class="rm mono">${s.id} · ${esc(s.team)}</div></div>
        <span class="role ${s.role}">${roleName(s.role)}</span></div>
      <div class="nums"><div><b>${order.get(s.id)==='✓' ? '✓' : '#' + order.get(s.id)}</b><span>${order.get(s.id)==='✓' ? 'انتدب بالدور' : 'دوره'}</span></div><div><b><span class="heat ${heatCls(s.count,max)}">${s.count}</span></b><span>انتداب</span></div><div><b>${s.days}</b><span>${daysWord(s.days)}</span></div></div>
      <div style="display:flex;gap:6px">
        <button class="btn light sm" style="flex:1" onclick="openStaff('${s.id}')">السجل</button>
        ${can.add() ? `<button class="btn dark sm" style="flex:1" onclick="addAssignment('${s.id}')">انتداب</button>` : ''}
        ${can.admin() ? `<button class="icon-btn sm" onclick="editStaff('${s.id}')" aria-label="تعديل">${ic('edit','sm')}</button>` : ''}
      </div></div>`;
  }).join('')}</div>
  ${inactive.length && can.admin() ? `<h3 style="margin:26px 0 10px;font-size:15px">موظفون موقوفون</h3><div class="staff-grid">${inactive.map(s => `<div class="card staff-card"><div class="top-r"><span class="avatar">${esc(initials(s.name))}</span><div style="flex:1"><div class="rn">${esc(s.name)}</div><div class="rm mono">${s.id}</div></div><button class="btn light sm" onclick="editStaff('${s.id}')">تعديل</button></div></div>`).join('')}</div>` : ''}`;
}
function openStaff(id){
  const s = STAFF.find(x => x.id === id); if(!s) return;
  const items = ASG.filter(a => a.staffId === id).sort((a,b) => (b.startDate||'').localeCompare(a.startDate||''));
  const days = items.reduce((n,a)=>n+(+a.days||0),0);
  openModal(s.name, `
    <div class="row2"><div class="card" style="background:var(--soft);box-shadow:none"><div class="lbl">عدد الانتدابات</div><div class="big">${items.length}</div></div>
    <div class="card" style="background:var(--soft);box-shadow:none"><div class="lbl">إجمالي الأيام</div><div class="big">${days}</div></div></div>
    <div class="lbl mono">${s.id} · ${roleName(s.role)} · ${esc(s.team)} · كل الفترات</div>
    ${items.length ? `<div class="rank">${items.map(a => `<div class="rank-row" style="grid-template-columns:1fr auto"><div><div class="rn">${ic('pin','sm')} ${esc(a.location)}</div><div class="rm"><span class="mono">${fmt(a.startDate)} ← ${fmt(a.endDate)}</span>${a.reason ? ' · ' + esc(a.reason) : ''}</div></div><div class="rc"><b>${a.days}</b><span>${daysWord(+a.days)}</span></div></div>`).join('')}</div>` : `<div class="empty" style="padding:24px">لا توجد انتدابات مسجلة</div>`}
  `, (can.add() ? `<button class="btn dark" onclick="addAssignment('${id}')">${ic('plus','sm')} تسجيل انتداب</button>` : '') + `<button class="btn ghost" onclick="closeModal()">إغلاق</button>`);
}
function editStaff(id){
  if(!can.admin()) return;
  const s = id ? STAFF.find(x => x.id === id) : null;
  openModal(s ? 'تعديل موظف' : 'إضافة موظف', `
    <div class="row2">
      <label class="fld"><span>الرقم الوظيفي *</span><input id="sfId" dir="ltr" value="${esc(s ? s.id : '')}" ${s?'disabled':''} placeholder="TEC-11"></label>
      <label class="fld"><span>الفئة *</span><select id="sfRole"><option value="tec" ${s&&s.role==='tec'?'selected':''}>فني</option><option value="sup" ${s&&s.role==='sup'?'selected':''}>مشرف</option><option value="rpt" ${s&&s.role==='rpt'?'selected':''}>أخصائي بلاغات</option></select></label>
    </div>
    <label class="fld"><span>الاسم الكامل *</span><input id="sfName" value="${esc(s ? s.name : '')}"></label>
    <label class="fld"><span>الفريق / الأنظمة</span><input id="sfTeam" dir="ltr" value="${esc(s ? s.team : '')}" placeholder="AWS / SSWM"></label>
    ${s ? `<label class="fld"><span>الحالة</span><select id="sfActive"><option value="1" ${s.active!==false?'selected':''}>نشط (يدخل في الترتيب)</option><option value="0" ${s.active===false?'selected':''}>موقوف (يُستبعد من الترتيب)</option></select></label>` : ''}
  `, `<button class="btn dark" onclick="saveStaff('${s ? s.id : ''}')">حفظ</button><button class="btn ghost" onclick="closeModal()">إلغاء</button>`);
}
function saveStaff(id){
  const name = $('sfName').value.trim(), role = $('sfRole').value, team = $('sfTeam').value.trim();
  if(!name) return toast('أدخل الاسم');
  if(id){
    const s = STAFF.find(x => x.id === id);
    Object.assign(s, { name, role, team, active: $('sfActive').value === '1' });
    const rc = remoteCfg(), rm = rc.members.find(m => m.staffId === id); if(rm){ rm.name = name; store.set(K_REMOTE, rc); }
  } else {
    const nid = $('sfId').value.trim().toUpperCase();
    if(!nid) return toast('أدخل الرقم الوظيفي');
    if(STAFF.some(x => x.id === nid)) return toast('الرقم الوظيفي مستخدم');
    STAFF.push({ id:nid, name, role, team, active:true });
  }
  store.set(K_STAFF, STAFF); closeModal(); render(); toast('تم الحفظ');
}

/* ================= ASSIGNMENT CRUD ================= */
function addAssignment(staffId, editId){
  if(!can.add()) return;
  const ed = editId ? ASG.find(a => a.id === editId) : null;
  const st = systemRank();
  const pick = st[0];
  const sel = ed ? ed.staffId : (staffId || (pick ? pick.id : ''));
  openModal(ed ? 'تعديل انتداب' : 'تسجيل انتداب جديد', `
    <label class="fld"><span>الموظف *</span>
      <select id="fStaff"><option value="">اختر الموظف</option>${st.map((s,i) => `<option value="${s.id}" ${s.id===sel?'selected':''}>${i===0 && !s.done ?'★ اختيار النظام — ':(s.done?'✓ انتدب في الدور — ':'')}${esc(s.name)} — ${roleName(s.role)} — ${s.count} انتداب</option>`).join('')}</select></label>
    <div id="pickNote" class="pick-note"></div>
    <label class="fld" id="ovWrap" hidden><span>سبب تجاوز أولوية النظام *</span><input id="fOver" value="${esc(ed && ed.overrideReason || '')}" placeholder="مثلاً: الموظف في إجازة / يتطلب تخصص معيّن"><span class="hint">يظهر هذا السبب للمدير في تقرير التجاوزات</span></label>
    <div class="row2">
      <label class="fld"><span>من *</span><input type="date" id="fStart" value="${ed ? ed.startDate : today()}"></label>
      <label class="fld"><span>إلى *</span><input type="date" id="fEnd" value="${ed ? ed.endDate : today()}"></label>
    </div>
    <div class="days-prev" id="daysPrev"></div>
    <label class="fld"><span>الموقع / المحطة *</span><input id="fLoc" value="${esc(ed ? ed.location : '')}" placeholder="مثلاً: مطار الملك عبدالعزيز · جدة"></label>
    <label class="fld"><span>السبب / الملاحظات</span><textarea id="fReason" placeholder="مثلاً: عطل طارئ في مستشعر الرياح">${esc(ed ? ed.reason : '')}</textarea></label>
  `, `<button class="btn dark" onclick="saveAssignment('${ed ? ed.id : ''}')">${ic('save','sm')} حفظ</button><button class="btn ghost" onclick="closeModal()">إلغاء</button>`);
  const upd = () => {
    const s = $('fStart').value, e = $('fEnd').value, p = $('daysPrev');
    if(!s || !e){ p.textContent = 'حدد التاريخين'; p.className='days-prev'; return; }
    if(e < s){ p.textContent = 'تاريخ النهاية قبل البداية'; p.className='days-prev bad'; return; }
    const n = calcDays(s,e); p.textContent = `المدة: ${n} ${daysWord(n)}`; p.className='days-prev';
  };
  $('fStart').addEventListener('change', () => { if($('fEnd').value < $('fStart').value) $('fEnd').value = $('fStart').value; upd(); });
  $('fEnd').addEventListener('change', upd); upd();
  const pickId = ed ? ed.priorityId : (pick && pick.id);
  const updPick = () => {
    const v = $('fStaff').value, note = $('pickNote');
    const follows = !v || !pickId || v === pickId;
    $('ovWrap').hidden = follows;
    const pn = STAFF.find(x => x.id === pickId);
    note.className = 'pick-note ' + (follows ? 'ok' : 'warn');
    const rem = v && remoteOnDate(v, $('fStart').value) ? ` <span class="tag">${ic('house','sm')} عن بعد في هذا اليوم</span>` : '';
    note.innerHTML = (!pn ? '' : follows
      ? `${ic('check','sm')} مطابق لاختيار النظام: <b>${esc(pn.name)}</b>`
      : `${ic('alert','sm')} اختيار النظام كان <b>${esc(pn.name)}</b> — اكتب سبب التجاوز`) + rem;
  };
  $('fStaff').addEventListener('change', updPick); $('fStart').addEventListener('change', updPick); updPick();
}
function saveAssignment(editId){
  const staffId = $('fStaff').value, startDate = $('fStart').value, endDate = $('fEnd').value;
  const location = $('fLoc').value.trim(), reason = $('fReason').value.trim();
  const overrideReason = $('ovWrap').hidden ? '' : $('fOver').value.trim();
  if(!staffId) return toast('اختر الموظف');
  if(!startDate || !endDate) return toast('أدخل التاريخين');
  if(endDate < startDate) return toast('تاريخ النهاية قبل البداية');
  if(!location) return toast('أدخل الموقع');
  if(!$('ovWrap').hidden && !overrideReason) return toast('اكتب سبب تجاوز أولوية النظام');
  const days = calcDays(startDate, endDate);
  const overlap = ASG.find(a => a.staffId===staffId && a.id!==editId && a.startDate <= endDate && a.endDate >= startDate);
  if(overlap && !confirm(`هذا الموظف عنده انتداب متداخل (${fmt(overlap.startDate)} - ${fmt(overlap.endDate)}). تحفظ على كل حال؟`)) return;
  if(editId){
    const it = ASG.find(a => a.id === editId);
    if(it.staffId !== staffId && it.round){ roundRelease(it); const cur = getRound(); if(it.round === cur.no) roundConsume(staffId); }
    Object.assign(it, { staffId, startDate, endDate, days, location, reason, editedBy: ME.name, editedAt: new Date().toISOString(),
      followed: it.priorityId ? staffId === it.priorityId : it.followed, overrideReason });
  } else {
    const pick = systemPick();
    const round = roundConsume(staffId);
    ASG.push({ id: uid(), staffId, startDate, endDate, days, location, reason, recordedAt: today(), createdAt: new Date().toISOString(), by: ME.name,
      priorityId: pick ? pick.id : null, followed: !pick || pick.id === staffId, overrideReason, round });
    sessionStorage.setItem('ent.drawAnim', '1');
  }
  store.set(K_ASG, ASG); closeModal(); render();
  toast(editId ? 'تم تحديث الانتداب' : `تم تسجيل الانتداب — ${days} ${daysWord(days)}`);
}
function delAssignment(id){
  if(!can.del()) return;
  const a = ASG.find(x => x.id === id); const s = a && STAFF.find(x => x.id === a.staffId);
  if(!confirm(`حذف انتداب ${s ? s.name : ''} (${fmt(a.startDate)})؟`)) return;
  roundRelease(a);
  ASG = ASG.filter(x => x.id !== id); store.set(K_ASG, ASG); render(); toast('تم الحذف');
}


/* ================= MANAGER ================= */
function viewManager(){
  const list = periodAsg(), all = ASG;
  const st = systemRank();
  const tracked = list.filter(a => typeof a.followed === 'boolean');
  const followedN = tracked.filter(a => a.followed).length;
  const compliance = tracked.length ? Math.round(followedN / tracked.length * 100) : 100;
  const overrides = list.filter(a => a.followed === false).sort((x,y) => (y.createdAt||y.recordedAt||'').localeCompare(x.createdAt||x.recordedAt||''));
  const totalDays = list.reduce((n,a)=>n+(+a.days||0),0);
  const counts = stats(list).map(s=>s.count), sum = counts.reduce((x,y)=>x+y,0);
  let g=0; counts.forEach(x=>counts.forEach(y=>g+=Math.abs(x-y)));
  const fairness = sum ? Math.max(0, Math.round((1 - g/(2*counts.length*sum))*100)) : 100;
  const pick = st[0];

  // per team/system
  const teams = {};
  activeStaff().forEach(s => { const k = s.team || '—'; teams[k] = teams[k] || { n:0, days:0, staff:0 }; teams[k].staff++; });
  list.forEach(a => { const s = STAFF.find(x=>x.id===a.staffId); const k = s ? (s.team||'—') : '—'; teams[k] = teams[k] || {n:0,days:0,staff:0}; teams[k].n++; teams[k].days += (+a.days||0); });
  const tArr = Object.entries(teams).sort((x,y)=>y[1].n-x[1].n);
  const tMax = Math.max(...tArr.map(t=>t[1].n), 1);

  // heatmap: staff × last 6 months
  const d = new Date(), months = [];
  for(let i=5;i>=0;i--){ const t = new Date(d.getFullYear(), d.getMonth()-i, 1); months.push({k:`${t.getFullYear()}-${pad(t.getMonth()+1)}`, n:MONTHS[t.getMonth()]}); }
  const hm = activeStaff().slice().sort((x,y)=>x.id.localeCompare(y.id)).map(s => ({ s, v: months.map(m => all.filter(a => a.staffId===s.id && (a.startDate||'').startsWith(m.k)).length) }));
  const hmMax = Math.max(1, ...hm.flatMap(r=>r.v));

  // recent activity
  const feed = all.slice().sort((x,y) => (y.editedAt||y.createdAt||y.recordedAt||'').localeCompare(x.editedAt||x.createdAt||x.recordedAt||'')).slice(0,8);
  const most = stats(list).slice().sort((x,y)=>y.count-x.count||y.days-x.days)[0];

  return pageHead('لوحة المدير', 'لوحة المدير', periodSeg() +
    `<button class="btn light" onclick="exportCSV()">${ic('download','sm')} Excel</button><button class="btn dark" onclick="printReport()">${ic('print','sm')} تقرير</button>`) + `
  <div class="mgr-hero card">
    <div class="mgr-hero-main">
      <span class="tag dark sys-tag">${ic('zap','sm')} قرعة النظام · الدور ${getRound().no}</span>
      <h2>${pick ? `الانتداب القادم من نصيب <b>${esc(pick.name)}</b>` : 'لا يوجد موظفون نشطون'}</h2>
      <p class="lbl">النظام يرتّب الفريق بقرعة عشوائية في كل دور، وما يتكرر أحد قبل ما ينتدب الجميع، ويسجّل أي تجاوز مع سببه.</p>
      ${roundProgress()}
      <div class="mgr-hero-acts">${pick ? `<button class="btn acc" onclick="addAssignment('${pick.id}')">${ic('plus','sm')} تسجيل انتداب له</button>` : ''}<button class="btn light" onclick="explainPriority()">${ic('info','sm')} قواعد النظام</button></div>
    </div>
    <div class="ring" style="--p:${compliance}">
      <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="52" class="ring-bg"/><circle cx="60" cy="60" r="52" class="ring-fg" style="stroke-dashoffset:${(326.7*(1-compliance/100)).toFixed(1)}"/></svg>
      <div class="ring-c"><b data-count="${compliance}" data-suffix="%">${compliance}%</b><span>الالتزام بالنظام</span></div>
    </div>
  </div>

  <div class="kpis">
    ${kpi('file','الانتدابات', list.length, PERIOD_NAME[PERIOD])}
    ${kpi('calendar','أيام الانتداب', totalDays, daysWord(totalDays))}
    ${kpi('scale','مؤشر العدالة', fairness, 'من 100', '%')}
    ${kpi('alert','تجاوزات الأولوية', overrides.length, tracked.length ? `من ${tracked.length} انتداب` : 'لا توجد', '', overrides.length ? 'warn' : '')}
  </div>

  <div class="g-mgr">
    <div class="card">
      <div class="card-h"><h3>التوزيع حسب الأنظمة</h3><span class="tag">${PERIOD_NAME[PERIOD]}</span></div>
      <div class="teams">${tArr.map(([k,t],i) => `<div class="team-row" style="--d:${i*60}ms">
        <div class="team-top"><span class="mono">${esc(k)}</span><span class="lbl">${t.staff} موظف · ${t.days} ${daysWord(t.days)}</span><b>${t.n}</b></div>
        <div class="hbar"><i style="--w:${Math.round(t.n/tMax*100)}%"></i></div></div>`).join('')}</div>
    </div>
    <div class="card">
      <div class="card-h"><h3>حِمل الفريق — آخر 6 أشهر</h3><span class="lbl">${most && most.count ? `الأعلى: ${esc(shortName(most.name))} (${most.count})` : ''}</span></div>
      <div class="hm-wrap"><table class="hm"><thead><tr><th></th>${months.map(m=>`<th>${m.n}</th>`).join('')}</tr></thead>
      <tbody>${hm.map((r,ri) => `<tr><td class="hm-n">${esc(shortName(r.s.name))}</td>${r.v.map((v,ci) => `<td><i class="hm-c" style="--a:${v ? (.18 + .82*v/hmMax).toFixed(2) : 0};--d:${(ri*6+ci)*12}ms" title="${esc(r.s.name)} · ${months[ci].n}: ${v}">${v||''}</i></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    </div>
  </div>

  <div class="g-mgr">
    <div class="card">
      <div class="card-h"><h3>تجاوزات أولوية النظام</h3><span class="tag ${overrides.length?'warn':'ok'}">${overrides.length}</span></div>
      ${overrides.length ? `<div class="feed">${overrides.slice(0,8).map(a => { const s = STAFF.find(x=>x.id===a.staffId), p = STAFF.find(x=>x.id===a.priorityId);
        return `<div class="feed-row"><span class="feed-ic warn">${ic('alert','sm')}</span><div><div class="rn">${esc(s?s.name:a.staffId)} <span class="lbl">بدلاً من</span> ${esc(p?p.name:'—')}</div>
        <div class="rm">${esc(a.overrideReason || 'بدون سبب')} · ${esc(a.by||'—')} · <span class="mono">${fmt(a.startDate)}</span></div></div></div>`; }).join('')}</div>`
      : `<div class="empty" style="padding:30px">${ic('check','lg')}<h4>لا توجد تجاوزات</h4><div>كل الانتدابات التزمت باختيار النظام</div></div>`}
    </div>
    <div class="card">
      <div class="card-h"><h3>آخر النشاطات</h3><button class="btn ghost sm" onclick="go('log')">السجل</button></div>
      ${feed.length ? `<div class="feed">${feed.map(a => { const s = STAFF.find(x=>x.id===a.staffId);
        return `<div class="feed-row"><span class="feed-ic">${ic(a.editedAt ? 'edit' : 'plus','sm')}</span><div><div class="rn">${esc(a.editedAt ? (a.editedBy||'—') : (a.by||'—'))} <span class="lbl">${a.editedAt ? 'عدّل انتداب' : 'سجّل انتداب'}</span> ${esc(s?s.name:a.staffId)}</div>
        <div class="rm">${esc(a.location)} · ${a.days} ${daysWord(+a.days)} · <span class="mono">${fmt((a.editedAt||a.createdAt||a.recordedAt||'').slice(0,10))}</span></div></div></div>`; }).join('')}</div>`
      : `<div class="empty" style="padding:30px">${ic('activity','lg')}<h4>لا يوجد نشاط بعد</h4></div>`}
    </div>
  </div>

  <div class="quick">
    <button class="set-item" onclick="go('users')"><span class="circ">${ic('shield')}</span><div><b>المستخدمون</b><span>${USERS.length} حساب</span></div></button>
    <button class="set-item" onclick="go('team')"><span class="circ">${ic('users')}</span><div><b>الفريق</b><span>${activeStaff().length} موظف نشط</span></div></button>
    <button class="set-item" onclick="go('tasks')"><span class="circ">${ic('check')}</span><div><b>المهام</b><span>${getTasks().filter(t=>t.status==='new'||t.status==='progress').length} مفتوحة · ${getTasks().filter(t=>t.status==='done').length} بانتظار الاعتماد</span></div></button>
  </div>`;
}
function kpi(icon, label, val, sub, suffix='', cls=''){
  return `<div class="card kpi ${cls}"><span class="circ">${ic(icon)}</span><div class="lbl">${label}</div>
    <div class="big"><span data-count="${val}" data-suffix="${suffix}">${val}${suffix}</span></div><div class="lbl">${sub}</div></div>`;
}


/* ================= REMOTE WORK (weekly rotating day) ================= */
const K_REMOTE = 'ent.remote';
const WD = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const WORKDAYS = [0,1,2,3,4]; // الجمعة والسبت إجازة
let REMOTE_WEEK = 0; // offset from current week in the remote view
const sundayOf = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - x.getDay()); return x; };
const addDays = (d,n) => { const x = new Date(d); x.setDate(x.getDate()+n); return x; };
const mod = (n,m) => ((n % m) + m) % m;
// current plan (خطة العمل عن بعد لإدارة صيانة أنظمة الأرصاد) — week 1 columns: Mon / Tue / Wed
const REMOTE_PLAN = [
  [1, [['MGR-01','محمد عبدالحميد بخاري',null,'مدير الصيانة والبلاغات'],['TEC-07'],['TEC-02'],['TEC-03'],['EXT-01','علي عيسى سبعي',null,''],['TEC-10']]],
  [2, [['SUP-03'],['TEC-01'],['SUP-05'],['TEC-04'],['EXT-02','صالح عبدالله الغامدي',null,''],['RPT-01','تهاني عاضه البقمي',null,'أخصائية بلاغات'],['RPT-02','ماهر عزمي بنجر',null,'أخصائي بلاغات']]],
  [3, [['SUP-01'],['TEC-08'],['TEC-09'],['TEC-06'],['TEC-05'],['EXT-03','عبدالله محمد المجنوني',null,'']]]
];
const PLAN_START = '2026-12-13';
function remoteDefault(){
  const days = REMOTE_PLAN.map(p => p[0]);
  // the plan's week 1 is the week after the plan was set up (starts Sunday 13 Dec 2026)
  const c = { v:3, days, start: PLAN_START, members:[], exceptions:{} };
  REMOTE_PLAN.forEach(([day, list], pos) => list.forEach(([id, name, , title]) => {
    const st = STAFF.find(x => x.id === id);
    if(st) c.members.push({ id, name: st.name, staffId: id, offset: pos });
    else if(name) c.members.push({ id, name, staffId: null, title: title || '', offset: pos });
  }));
  return c;
}
function remoteSave_(c){ if(can.admin()) store.set(K_REMOTE, c); else store.raw(K_REMOTE, c); }
function remoteCfg(){
  let c = store.get(K_REMOTE);
  if(!can.all()){ c = c && Array.isArray(c.members) ? c : { v:3, days:[1,2,3], start:PLAN_START, members:[], exceptions:{} }; c.exceptions = c.exceptions || {}; return c; }
  if(c && c.v === 2){ c.start = PLAN_START; c.v = 3; remoteSave_(c); }
  if(!c || !Array.isArray(c.members) || c.v !== 3){ c = remoteDefault(); remoteSave_(c); }
  let linked = false;
  c.members.forEach(m => { if(!m.staffId){ const s = STAFF.find(x => x.id === m.id); if(s){ m.staffId = s.id; m.name = s.name; linked = true; } } });
  if(linked) remoteSave_(c);
  c.exceptions = c.exceptions || {};
  return c;
}
function remoteResetToPlan(){
  if(!confirm('إرجاع الجدول للتقسيمة الأصلية (الأسبوع الأول يبدأ 13 ديسمبر)؟ ستُحذف التعديلات.')) return;
  store.set(K_REMOTE, remoteDefault()); closeModal(); render(); toast('رجع الجدول للتقسيمة الأصلية');
}
function weekIndex(c, sunday){ return Math.round((sunday - new Date(c.start+'T00:00:00')) / (7*86400000)); }
function remoteAutoPlace(c, person){
  // put the new person on the least crowded day of the current week, keep everyone rotating together
  const D = c.days.length, w = weekIndex(c, sundayOf(new Date()));
  const load = Array(D).fill(0);
  c.members.forEach(m => load[mod(m.offset + w, D)]++);
  const min = Math.min(...load), opts = load.map((v,i) => v===min ? i : -1).filter(i => i>=0);
  const pos = opts[rndInt(opts.length)];
  c.members.push({ ...person, offset: mod(pos - w, D) });
}
function remoteDayOf(c, m, sunday){
  const wk = isoOf(sunday), ex = c.exceptions[wk] && c.exceptions[wk][m.id];
  if(ex !== undefined && WORKDAYS.includes(ex)) return { day: ex, ex:true };
  if(weekIndex(c, sunday) < 0) return { day: null, ex:false, before:true };
  return { day: c.days[mod(m.offset + weekIndex(c, sunday), c.days.length)], ex:false };
}
function remoteWeek(c, sunday){
  const map = {}; c.days.forEach(d => map[d] = []);
  c.members.forEach(m => { const r = remoteDayOf(c, m, sunday); if(r.day === null) return; (map[r.day] = map[r.day] || []).push({ ...m, ex:r.ex }); });
  return map;
}
function remoteToday(){
  const c = remoteCfg(), now = new Date(), wd = now.getDay();
  if(!WORKDAYS.includes(wd)) return [];
  return remoteWeek(c, sundayOf(now))[wd] || [];
}
function remoteOnDate(staffId, iso){
  if(!iso) return false;
  const c = remoteCfg(), d = new Date(iso+'T00:00:00'), m = c.members.find(x => x.staffId === staffId);
  return !!m && remoteDayOf(c, m, sundayOf(d)).day === d.getDay();
}
function fmtShort(d){ return `${d.getDate()} ${MONTHS[d.getMonth()]}`; }

let REMOTE_JUMPED = false;
function viewRemote(){
  const c0 = remoteCfg(), pre = weekIndex(c0, sundayOf(new Date()));
  if(!REMOTE_JUMPED){ REMOTE_JUMPED = true; if(pre < 0) REMOTE_WEEK = -pre; }
  const c = c0, base = addDays(sundayOf(new Date()), REMOTE_WEEK*7);
  const week = remoteWeek(c, base), todayIso = today(), wIdx = weekIndex(c, base);
  const thu = addDays(base, 4);
  const shown = WORKDAYS.filter(d => c.days.includes(d) || (week[d] && week[d].length));
  const cols = shown.map(d => {
    const date = addDays(base, d), iso = isoOf(date), list = week[d] || [];
    return `<div class="card rday ${iso===todayIso?'today':''}">
      <div class="rday-h"><div><b>${WD[d]}${c.days.includes(d) ? '' : ' <span class="tag warn">استثناء</span>'}</b><span class="mono">${fmtShort(date)}</span></div>${iso===todayIso ? '<span class="tag ok">اليوم</span>' : `<span class="rcount">${list.length}</span>`}</div>
      <div class="rlist">${list.length ? list.map((m,i) => `<button class="rchip ${m.ex?'ex':''}" style="--d:${i*40}ms" onclick="remotePerson('${m.id}')">
        <span class="avatar sm">${esc(initials(m.name))}</span><span>${esc(shortName(m.name))}</span>${m.ex ? ic('edit','sm') : ''}</button>`).join('') : '<div class="lbl" style="padding:8px 2px">لا أحد</div>'}</div>
    </div>`;
  }).join('');

  // next 6 weeks matrix
  const weeks = Array.from({length:6}, (_,i) => addDays(sundayOf(new Date()), (REMOTE_WEEK + i)*7));
  const members = c.members.slice().sort((x,y) => x.name.localeCompare(y.name,'ar'));
  const mx = `<div class="hm-wrap"><table class="tbl rmx"><thead><tr><th>الاسم</th>${weeks.map(w => `<th class="c">${fmtShort(w)}</th>`).join('')}</tr></thead>
    <tbody>${members.map(m => `<tr><td class="nm">${esc(shortName(m.name))}</td>${weeks.map(w => { const r = remoteDayOf(c, m, w);
      return r.day === null ? '<td class="c lbl">—</td>' : `<td class="c"><span class="dchip d${r.day} ${r.ex?'ex':''}">${WD[r.day]}</span></td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;

  return pageHead('العمل عن بعد', 'العمل عن بعد',
    `<div class="weeknav"><button class="icon-btn" onclick="REMOTE_WEEK--;render()" aria-label="الأسبوع السابق">${ic('chev-r')}</button>
      <button class="btn light sm" onclick="REMOTE_WEEK=0;render()">هذا الأسبوع</button>
      <button class="icon-btn" onclick="REMOTE_WEEK++;render()" aria-label="الأسبوع التالي">${ic('chev-l')}</button></div>` +
    (can.admin() ? `<button class="btn dark" onclick="remoteManage()">${ic('users','sm')} الأسماء والأيام</button>` : '')) + `
  <div class="card rhero">
    <div><span class="tag dark">${ic('house','sm')} أسبوع ${fmtShort(base)} – ${fmtShort(thu)}</span>
      <h2>${c.members.length} موظف · ${c.days.length} مجموعات · يوم عن بعد في الأسبوع</h2>
      <p class="lbl">كل مجموعة تاخذ يوم واحد، وكل أسبوع تتقدم يوم (${c.days.map(d=>WD[d]).join(' ← ')} ثم ترجع). ${WORKDAYS.filter(d=>!c.days.includes(d)).map(d=>WD[d]).join(' و')} بدون عمل عن بعد إلا باستثناء من المدير، والجمعة والسبت إجازة.</p></div>
    ${wIdx < 0 ? `<div class="rhero-stat"><b>قبل بداية الخطة</b><span>تبدأ أسبوع ${fmtShort(new Date(c.start+'T00:00:00'))}</span></div>` : `<div class="rhero-stat"><b>${REMOTE_WEEK===0 ? 'الأسبوع الحالي' : (REMOTE_WEEK>0 ? 'بعد ' + REMOTE_WEEK + ' أسبوع' : 'قبل ' + (-REMOTE_WEEK) + ' أسبوع')}</b><span>${wIdx===0 ? 'الأسبوع الأول في الخطة' : 'الأسبوع ' + (wIdx+1) + ' من بداية الخطة'}</span></div>`}
  </div>
  <div class="rgrid" style="--cols:${shown.length}">${cols}</div>
  <div class="card" style="margin-top:16px">
    <div class="card-h"><h3>الأسابيع القادمة</h3><button class="btn light sm" onclick="remoteExport()">${ic('download','sm')} Excel</button></div>
    ${mx}
  </div>`;
}
function remotePerson(id){
  const c = remoteCfg(), m = c.members.find(x => x.id === id); if(!m) return;
  const base = addDays(sundayOf(new Date()), REMOTE_WEEK*7);
  const rows = Array.from({length:8}, (_,i) => { const w = addDays(sundayOf(new Date()), i*7), r = remoteDayOf(c, m, w);
    if(r.day === null) return `<div class="rank-row" style="grid-template-columns:1fr auto"><div><div class="rn lbl">قبل بداية الخطة</div></div><span class="lbl">${i===0?'هذا الأسبوع':'بعد '+i+' أسبوع'}</span></div>`;
    return `<div class="rank-row" style="grid-template-columns:1fr auto"><div><div class="rn">${WD[r.day]} ${r.ex ? '<span class="tag warn">معدّل</span>' : ''}</div><div class="rm mono">${fmtShort(addDays(w, r.day))}</div></div><span class="lbl">${i===0?'هذا الأسبوع':'بعد '+i+' أسبوع'}</span></div>`; }).join('');
  const cur = remoteDayOf(c, m, base);
  openModal(m.name, `
    <div class="lbl">${m.title ? esc(m.title) + ' · ' : ''}جدول العمل عن بعد للأسابيع القادمة</div>
    <div class="rank">${rows}</div>
    ${can.admin() ? `<label class="fld"><span>تغيير يومه لأسبوع ${fmtShort(base)} فقط</span>
      <select id="rpDay">${cur.day === null ? '<option value="">بدون عمل عن بعد</option>' : ''}${WORKDAYS.map(d => `<option value="${d}" ${d===cur.day?'selected':''}>${WD[d]}${c.days.includes(d) ? '' : ' (استثناء)'}</option>`).join('')}</select>
      <span class="hint">استثناء لهذا الأسبوع فقط، والجدول يكمل طبيعي بعده</span></label>` : ''}
  `, (can.admin() ? `<button class="btn dark" onclick="remoteSetException('${id}')">حفظ</button>${cur.ex ? `<button class="btn light" onclick="remoteClearException('${id}')">إلغاء الاستثناء</button>` : ''}` : '') + `<button class="btn ghost" onclick="closeModal()">إغلاق</button>`);
}
function remoteSetException(id){
  const c = remoteCfg(), base = addDays(sundayOf(new Date()), REMOTE_WEEK*7), wk = isoOf(base);
  const m = c.members.find(x => x.id === id), raw = $('rpDay').value, day = raw === '' ? null : +raw;
  const normal = weekIndex(c, base) < 0 ? null : c.days[mod(m.offset + weekIndex(c, base), c.days.length)];
  c.exceptions[wk] = c.exceptions[wk] || {};
  if(day === normal || day === null) delete c.exceptions[wk][id]; else c.exceptions[wk][id] = day;
  store.set(K_REMOTE, c); closeModal(); render(); toast('تم الحفظ');
}
function remoteClearException(id){
  const c = remoteCfg(), wk = isoOf(addDays(sundayOf(new Date()), REMOTE_WEEK*7));
  if(c.exceptions[wk]) delete c.exceptions[wk][id];
  store.set(K_REMOTE, c); closeModal(); render(); toast('رجع ليومه الأصلي');
}
function remoteManage(){
  if(!can.admin()) return;
  const c = remoteCfg(), inIds = new Set(c.members.map(m => m.id));
  const custom = c.members.filter(m => !m.staffId);
  openModal('الأسماء والأيام', `
    <div class="fld"><span>أيام العمل عن بعد</span>
      <div class="chips">${WORKDAYS.map(d => `<label class="daychk"><input type="checkbox" value="${d}" ${c.days.includes(d)?'checked':''}><span>${WD[d]}</span></label>`).join('')}</div>
      <span class="hint">الأيام اللي تتدور عليها المجموعات. الجمعة والسبت إجازة، وأي يوم غير مختار يصير بالاستثناء فقط</span></div>
    <label class="fld"><span>الأسبوع الأول في الجدول يبدأ</span><input type="date" id="rmStart" value="${c.start}"><span class="hint">أي يوم في الأسبوع، والنظام يعتبر أحده بداية الأسبوع الأول</span></label>
    <div class="fld"><span>من الفريق</span>
      <div class="pick-list">${STAFF.filter(s => s.active !== false).map(s => `<label class="pick-item"><input type="checkbox" class="rmStaff" value="${s.id}" ${inIds.has(s.id)?'checked':''}><span>${esc(s.name)}</span><span class="role ${s.role}">${roleName(s.role)}</span></label>`).join('')}</div></div>
    <div class="fld"><span>أسماء إضافية</span>
      <div class="pick-list">${custom.map(m => `<label class="pick-item"><input type="checkbox" class="rmCustom" value="${m.id}" checked><span>${esc(m.name)}</span>${m.title ? `<span class="role tec">${esc(m.title)}</span>` : ''}</label>`).join('') || '<div class="lbl">لا يوجد</div>'}</div>
      <div class="addname"><input id="rmNew" placeholder="أضف اسم، والنظام يجدول له تلقائياً"><input id="rmTitle" placeholder="المسمى (اختياري)" style="max-width:150px"><button class="btn dark sm" type="button" onclick="remoteAddName()">${ic('plus','sm')} إضافة</button></div></div>
  `, `<button class="btn dark" onclick="remoteSave()">حفظ</button><button class="btn light" onclick="remoteRebalance()">${ic('restore','sm')} إعادة التوزيع بالتساوي</button><button class="btn ghost" onclick="remoteResetToPlan()">التقسيمة الأصلية</button><button class="btn ghost" onclick="closeModal()">إلغاء</button>`);
}
function remoteAddName(){
  const name = $('rmNew').value.trim(); if(!name) return toast('اكتب الاسم');
  const c = remoteCfg();
  if(c.members.some(m => m.name === name)) return toast('الاسم موجود');
  const p = { id:'EXT-' + Date.now().toString(36), name, staffId:null, title: $('rmTitle').value.trim() };
  remoteAutoPlace(c, p); store.set(K_REMOTE, c);
  const m = c.members[c.members.length-1];
  toast(`تمت الإضافة — يومه هذا الأسبوع: ${WD[remoteDayOf(c, m, sundayOf(new Date())).day]}`);
  remoteManage();
}
function remoteSave(){
  const c = remoteCfg();
  const days = [...document.querySelectorAll('.daychk input:checked')].map(i => +i.value).sort((x,y)=>x-y);
  if(!days.length) return toast('اختر يوماً واحداً على الأقل');
  const wantStaff = new Set([...document.querySelectorAll('.rmStaff:checked')].map(i => i.value));
  const keepCustom = new Set([...document.querySelectorAll('.rmCustom:checked')].map(i => i.value));
  const daysChanged = days.join() !== c.days.join();
  const st = $('rmStart').value; if(st) c.start = isoOf(sundayOf(new Date(st+'T00:00:00')));
  c.members = c.members.filter(m => m.staffId ? wantStaff.has(m.staffId) : keepCustom.has(m.id));
  c.days = days;
  if(daysChanged) remoteRebalanceCfg(c);
  STAFF.filter(s => wantStaff.has(s.id) && !c.members.some(m => m.staffId === s.id))
    .forEach(s => remoteAutoPlace(c, { id:s.id, name:s.name, staffId:s.id }));
  store.set(K_REMOTE, c); closeModal(); render(); toast('تم حفظ الجدول');
}
function remoteRebalanceCfg(c){
  const D = c.days.length, w = weekIndex(c, sundayOf(new Date()));
  shuffle(c.members.map((_,i)=>i)).forEach((mi, k) => { c.members[mi].offset = mod((k % D) - w, D); });
}
function remoteRebalance(){
  if(!confirm('إعادة توزيع الأسماء على الأيام بالتساوي من هذا الأسبوع؟')) return;
  const c = remoteCfg(); remoteRebalanceCfg(c); store.set(K_REMOTE, c); closeModal(); render(); toast('تمت إعادة التوزيع');
}
function remoteExport(){
  const c = remoteCfg(), weeks = Array.from({length:12}, (_,i) => addDays(sundayOf(new Date()), (REMOTE_WEEK + i)*7));
  let csv = '﻿' + q('جدول العمل عن بعد') + '\n' + [q('الاسم')].concat(weeks.map(w => q('أسبوع ' + fmt(isoOf(w))))).join(',') + '\n';
  c.members.forEach(m => { csv += [q(m.name)].concat(weeks.map(w => { const r = remoteDayOf(c, m, w); return q(WD[r.day] + ' ' + fmt(isoOf(addDays(w, r.day)))); })).join(',') + '\n'; });
  download(`Remote-${today()}.csv`, csv, 'text/csv;charset=utf-8'); toast('تم التصدير');
}


/* ================= WORK TASKS ================= */
const K_TASKS = 'ent.tasks';
const T_STATUS = { new:['جديدة','tnew'], progress:['قيد التنفيذ','tprog'], done:['منجزة','tdone'], closed:['معتمدة','tclosed'], cancelled:['ملغاة','tcanc'] };
const T_PRIO = { normal:['عادية',''], high:['مهمة','warn'], urgent:['عاجلة','bad'] };
let TASK_TAB = null, TASK_Q = '';
const getTasks = () => store.get(K_TASKS, []);
const saveTasks = t => store.set(K_TASKS, t);
const userBy = u => USERS.find(x => x.u === u);
const uName = u => { const x = userBy(u); return x ? x.name : u; };
function myOpenTasks(){ if(!ME) return 0; return getTasks().filter(t => t.to === ME.u && (t.status==='new' || t.status==='progress')).length; }
function taskOverdue(t){ return t.due && t.due < today() && (t.status==='new' || t.status==='progress'); }
function mailto(to, subject, body){ return `mailto:${encodeURIComponent(to||'')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`; }
function taskMailBody(t){
  return `${t.title}\n\n${t.details || ''}\n\nالأولوية: ${T_PRIO[t.priority][0]}${t.due ? '\nالموعد: ' + fmt(t.due) : ''}\nمن: ${uName(t.from)}\n\nرقم المهمة: ${t.no}\n— نظام الانتداب · الصيانة والبلاغات`;
}

function viewTasks(){
  const all = getTasks();
  if(!TASK_TAB) TASK_TAB = can.task() ? 'sent' : 'inbox';
  const inbox = all.filter(t => t.to === ME.u), sent = all.filter(t => t.from === ME.u);
  const tabs = [['inbox','الواردة', inbox.filter(t=>t.status==='new'||t.status==='progress').length]]
    .concat(can.task() ? [['sent','المرسلة', sent.filter(t=>t.status==='done').length]] : [])
    .concat(can.admin() ? [['all','الكل', 0]] : []);
  let list = TASK_TAB==='inbox' ? inbox : TASK_TAB==='sent' ? sent : all;
  const q = TASK_Q.trim();
  if(q) list = list.filter(t => [t.title, t.details, uName(t.to), uName(t.from), t.no].join(' ').includes(q));
  const order = { new:0, progress:1, done:2, closed:3, cancelled:4 };
  list = list.slice().sort((x,y) => order[x.status]-order[y.status] || (y.createdAt||'').localeCompare(x.createdAt||''));
  const cnt = s => list.filter(t => t.status===s).length;
  return pageHead('المهام', 'المهام', can.task() ? `<button class="btn dark" onclick="newTask()">${ic('plus','sm')} مهمة جديدة</button>` : '') + `
  <div class="kpis tk">
    ${kpi('inbox','جديدة', cnt('new'), 'بانتظار البدء')}
    ${kpi('clock','قيد التنفيذ', cnt('progress'), 'جاري العمل عليها')}
    ${kpi('check','منجزة', cnt('done') + cnt('closed'), 'تم الرد عليها')}
    ${kpi('alert','متأخرة', list.filter(taskOverdue).length, 'تجاوزت الموعد', '', list.some(taskOverdue) ? 'warn' : '')}
  </div>
  <div class="card flat-m">
    <div class="rank-tools">
      <div class="seg">${tabs.map(([k,t,n]) => `<button class="${TASK_TAB===k?'on':''}" onclick="TASK_TAB='${k}';render()">${t}${n ? ` <span class="seg-n">${n}</span>` : ''}</button>`).join('')}</div>
      <label class="search">${ic('search','sm')}<input id="taskSearch" placeholder="ابحث في المهام..." value="${esc(TASK_Q)}"></label>
    </div>
    <div class="tasks">${list.length ? list.map((t,i) => taskCard(t,i)).join('') :
      `<div class="empty">${ic('inbox','lg')}<h4>لا توجد مهام</h4><div>${TASK_TAB==='inbox' ? 'أي مهمة تنرسل لك تطلع هنا' : (can.task() ? 'اضغط «مهمة جديدة» لإرسال مهمة لموظف' : '')}</div></div>`}</div>
  </div>`;
}
function taskCard(t, i){
  const [sl, sc] = T_STATUS[t.status], [pl, pc] = T_PRIO[t.priority];
  const od = taskOverdue(t);
  return `<button class="card task ${sc}" style="--d:${Math.min(i,10)*40}ms" onclick="openTask('${t.id}')">
    <div class="task-top"><span class="tag ${sc}">${sl}</span>${t.priority!=='normal' ? `<span class="tag ${pc}">${pl}</span>` : ''}${od ? `<span class="tag bad">${ic('alert','sm')} متأخرة</span>` : ''}<span class="task-no mono">${t.no}</span></div>
    <div class="task-title">${esc(t.title)}</div>
    ${t.details ? `<div class="task-det">${esc(t.details)}</div>` : ''}
    <div class="task-meta"><span>${ic('user','sm')} ${esc(uName(t.from))} ← ${esc(uName(t.to))}</span>${t.due ? `<span class="mono">${ic('calendar','sm')} ${fmt(t.due)}</span>` : ''}${t.response ? `<span>${ic(t.replyMode==='email'?'file':'edit','sm')} ${t.replyMode==='email' ? 'أُرسل بالإيميل' : 'فيه رد'}</span>` : ''}</div>
  </button>`;
}
function newTask(prefillTo){
  if(!can.task()) return;
  const targets = USERS.filter(u => !u.disabled && u.u !== ME.u);
  openModal('مهمة عمل جديدة', `
    <label class="fld"><span>إلى *</span><select id="tkTo"><option value="">اختر الشخص</option>${targets.map(u => `<option value="${u.u}" ${u.u===prefillTo?'selected':''}>${esc(u.name)} — ${ROLES[u.role]}${u.email ? '' : ' (بدون إيميل)'}</option>`).join('')}</select>
      <span class="hint">${targets.length ? 'المهمة توصل لحساب الشخص في النظام' : 'أضف حسابات للموظفين من صفحة المستخدمين'}</span></label>
    <label class="fld"><span>عنوان المهمة *</span><input id="tkTitle" placeholder="مثلاً: تقرير أعطال محطات منطقة مكة"></label>
    <label class="fld"><span>المطلوب بالتفصيل</span><textarea id="tkDet" placeholder="اكتب المطلوب والمخرجات المتوقعة"></textarea></label>
    <div class="row2">
      <label class="fld"><span>الأولوية</span><select id="tkPrio">${Object.entries(T_PRIO).map(([k,v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select></label>
      <label class="fld"><span>الموعد النهائي</span><input type="date" id="tkDue" min="${today()}"></label>
    </div>
    <label class="fld"><span>طريقة الرد المطلوبة</span><select id="tkMode"><option value="any">بالإيميل أو في الملاحظات</option><option value="email">على الإيميل</option><option value="notes">في الملاحظات</option></select></label>
    <label class="pick-item" style="padding:0"><input type="checkbox" id="tkMail" checked><span>أرسل له تنبيه بالإيميل بعد الحفظ</span></label>
  `, `<button class="btn dark" onclick="saveTask()">${ic('save','sm')} إرسال المهمة</button><button class="btn ghost" onclick="closeModal()">إلغاء</button>`);
}
function saveTask(){
  const to = $('tkTo').value, title = $('tkTitle').value.trim();
  if(!to) return toast('اختر الشخص'); if(!title) return toast('اكتب عنوان المهمة');
  const notify = $('tkMail').checked;
  const all = getTasks();
  const no = 'T-' + String(all.reduce((m,t) => Math.max(m, +(t.no||'').replace(/\D/g,'')||0), 0) + 1).padStart(4,'0');
  const t = { id: uid(), no, title, details: $('tkDet').value.trim(), to, from: ME.u, priority: $('tkPrio').value, due: $('tkDue').value || null,
    wantMode: $('tkMode').value, status:'new', createdAt: new Date().toISOString(), log:[{ at:new Date().toISOString(), by:ME.u, text:'أرسل المهمة' }] };
  all.push(t); saveTasks(all); closeModal(); TASK_TAB = 'sent'; render();
  const target = userBy(to);
  toast(`تم إرسال المهمة ${no}`);
  if(notify && target && target.email) window.location.href = mailto(target.email, `مهمة عمل ${no}: ${title}`, taskMailBody(t));
  else if(notify && target) toast(`تم إرسال المهمة ${no} — ما عنده إيميل مسجّل`);
}
function openTask(id){
  const t = getTasks().find(x => x.id === id); if(!t) return;
  const isTo = t.to === ME.u, isFrom = t.from === ME.u || can.admin();
  const [sl, sc] = T_STATUS[t.status], [pl, pc] = T_PRIO[t.priority];
  const sender = userBy(t.from), target = userBy(t.to);
  const modeTxt = { any:'بالإيميل أو في الملاحظات', email:'على الإيميل', notes:'في الملاحظات' }[t.wantMode || 'any'];
  let actions = '';
  if(isTo && (t.status==='new' || t.status==='progress')){
    actions = `
      <div class="reply-box">
        <div class="lbl">الرد المطلوب: <b style="color:var(--ink)">${modeTxt}</b></div>
        ${t.wantMode !== 'email' ? `<label class="fld"><span>ردك / الملاحظات</span><textarea id="tkResp" placeholder="اكتب المطلوب أو نتيجة التنفيذ">${esc(t.response || '')}</textarea></label>` : ''}
        <div class="reply-acts">
          ${t.wantMode !== 'email' ? `<button class="btn dark" onclick="taskReply('${t.id}','notes')">${ic('check','sm')} إنجاز وإرسال الرد</button>` : ''}
          ${t.wantMode !== 'notes' ? `<button class="btn acc" onclick="taskReply('${t.id}','email')">${ic('file','sm')} أرسلته على الإيميل</button>` : ''}
          ${t.status==='new' ? `<button class="btn light" onclick="taskSet('${t.id}','progress','بدأ التنفيذ')">بدء التنفيذ</button>` : ''}
        </div>
      </div>`;
  }
  openModal(t.title, `
    <div class="task-top"><span class="tag ${sc}">${sl}</span><span class="tag ${pc}">${pl}</span>${taskOverdue(t) ? `<span class="tag bad">متأخرة</span>` : ''}<span class="task-no mono">${t.no}</span></div>
    <div class="tk-grid">
      <div><span class="lbl">من</span><b>${esc(uName(t.from))}</b></div>
      <div><span class="lbl">إلى</span><b>${esc(uName(t.to))}</b></div>
      <div><span class="lbl">الموعد</span><b class="mono">${fmt(t.due)}</b></div>
      <div><span class="lbl">طريقة الرد</span><b>${modeTxt}</b></div>
    </div>
    ${t.details ? `<div class="tk-det">${esc(t.details)}</div>` : ''}
    ${t.response || t.replyMode ? `<div class="tk-resp"><div class="lbl">${ic(t.replyMode==='email'?'file':'edit','sm')} رد ${esc(uName(t.to))}${t.respondedAt ? ' · <span class="mono">' + fmt(t.respondedAt.slice(0,10)) + '</span>' : ''}</div>
      <div>${t.replyMode==='email' && !t.response ? 'تم إرسال المطلوب على الإيميل' : esc(t.response || '')}</div></div>` : ''}
    ${actions}
    <div class="tk-log">${(t.log||[]).map(l => `<div><span class="mono">${fmt(l.at.slice(0,10))}</span> · ${esc(uName(l.by))}: ${esc(l.text)}</div>`).join('')}</div>
  `, [
    isFrom && t.status==='done' ? `<button class="btn dark" onclick="taskSet('${t.id}','closed','اعتمد المهمة')">${ic('check','sm')} اعتماد</button><button class="btn light" onclick="taskReopen('${t.id}')">إعادة للتنفيذ</button>` : '',
    isFrom && (t.status==='new' || t.status==='progress') && target && target.email ? `<a class="btn light" href="${mailto(target.email, 'تذكير بمهمة ' + t.no + ': ' + t.title, taskMailBody(t))}">${ic('file','sm')} تذكير بالإيميل</a>` : '',
    isTo && t.wantMode !== 'notes' && sender && sender.email && (t.status==='new'||t.status==='progress') ? `<a class="btn light" href="${mailto(sender.email, 'رد على المهمة ' + t.no + ': ' + t.title, '')}">${ic('file','sm')} فتح الإيميل</a>` : '',
    isFrom && (t.status==='new' || t.status==='progress') ? `<button class="btn ghost" onclick="taskSet('${t.id}','cancelled','ألغى المهمة')">إلغاء المهمة</button>` : '',
    can.admin() || (t.from === ME.u && t.status==='cancelled') ? `<button class="icon-btn" onclick="taskDelete('${t.id}')" aria-label="حذف">${ic('trash','sm')}</button>` : '',
    `<button class="btn ghost" onclick="closeModal()">إغلاق</button>`
  ].join(''));
}
function taskUpdate(id, fn){ const all = getTasks(), t = all.find(x => x.id === id); if(!t) return; fn(t); saveTasks(all); closeModal(); render(); }
function taskSet(id, status, text){
  taskUpdate(id, t => { t.status = status; (t.log = t.log || []).push({ at:new Date().toISOString(), by:ME.u, text }); });
  toast(text);
}
function taskReply(id, mode){
  const resp = $('tkResp') ? $('tkResp').value.trim() : '';
  if(mode === 'notes' && !resp) return toast('اكتب ردك في الملاحظات');
  taskUpdate(id, t => {
    t.status = 'done'; t.replyMode = mode; t.response = resp; t.respondedAt = new Date().toISOString();
    (t.log = t.log || []).push({ at:t.respondedAt, by:ME.u, text: mode==='email' ? 'أنجز المهمة وأرسلها على الإيميل' : 'أنجز المهمة ورد في الملاحظات' });
  });
  toast('تم إرسال الرد');
}
function taskReopen(id){
  const note = prompt('سبب الإعادة (يظهر للموظف):', '');
  if(note === null) return;
  taskUpdate(id, t => { t.status = 'progress'; (t.log = t.log || []).push({ at:new Date().toISOString(), by:ME.u, text:'أعاد المهمة للتنفيذ' + (note ? ': ' + note : '') }); });
}
function taskDelete(id){ if(!confirm('حذف المهمة نهائياً؟')) return; saveTasks(getTasks().filter(t => t.id !== id)); closeModal(); render(); toast('تم الحذف'); }



/* ================= EMPLOYEE (viewer): own data only ================= */
function myMember(){ const c = remoteCfg(); return c.members.find(m => (ME.staffId && (m.staffId === ME.staffId || m.id === ME.staffId)) || m.name === ME.name) || null; }
function myRemoteWeeks(n = 8){
  const c = remoteCfg(), m = myMember(); if(!m) return [];
  const out = []; let base = sundayOf(new Date());
  for(let i = 0; i < n; i++){
    const sun = addDays(base, i*7), r = remoteDayOf(c, m, sun);
    if(r.before){ n++; if(n > 40) break; continue; }
    if(r.day === null || r.day === undefined) continue;
    out.push({ date: addDays(sun, r.day), day: r.day, ex: r.ex, sun });
  }
  return out;
}
function viewMine(){
  const r = getRound(), mine = ASG.slice().sort((a,b) => (b.startDate||'').localeCompare(a.startDate||''));
  const days = mine.reduce((n,a) => n + (+a.days||0), 0), last = mine[0];
  const wk = myRemoteWeeks(6), next = wk.find(w => isoOf(w.date) >= today());
  const isToday = next && isoOf(next.date) === today();
  const open = getTasks().filter(t => t.to === ME.u && (t.status === 'new' || t.status === 'progress')).length;
  const hero = r.next
    ? { cls:'on', t:'الانتداب الجاي عليك', s:'حسب قرعة النظام، أنت التالي في هذا الدور. المدير بيسجل لك الانتداب القادم.' }
    : r.doneThisRound ? { cls:'', t:'انتدبت في هذا الدور', s:'دورك يرجع في الدور الجاي بعد ما ينتدب الجميع.' }
    : { cls:'', t:'الدور الجاي مو عليك', s:'يوصلك إشعار أول ما يصير الانتداب الجاي عليك.' };
  return pageHead('مساحتي', 'مساحتي') + `
  <div class="card mine-hero ${hero.cls}">
    <span class="tag dark sys-tag">${ic('zap','sm')} قرعة النظام · الدور ${r.no}</span>
    <h2>${hero.t}</h2><p>${hero.s}</p>
  </div>
  <div class="kpis tk">
    ${kpi('file','انتداباتي', mine.length, 'الكل')}
    ${kpi('calendar','أيام الانتداب', days, daysWord(days))}
    ${kpi('house','يومي عن بعد', next ? (isToday ? 'اليوم' : DAYS_AR[next.day]) : '—', next ? fmt(isoOf(next.date)) : 'ما فيه يوم مجدول')}
    ${kpi('check','مهامي المفتوحة', open, open ? 'تحتاج رد' : 'ما عليك شي', '', open ? 'warn' : '')}
  </div>
  <div class="g2">
    <div class="card"><div class="card-h"><h3>${ic('house','sm')} أيامي عن بعد</h3><button class="btn light sm" onclick="go('remote')">الجدول</button></div>
      ${wk.length ? `<div class="my-weeks">${wk.map(w => `<div class="mw ${isoOf(w.date)===today()?'today':''}"><b>${DAYS_AR[w.day]}</b><span>${fmt(isoOf(w.date))}</span>${w.ex ? '<span class="tag">استثناء</span>' : ''}</div>`).join('')}</div>` : '<div class="lbl">ما لك أيام عمل عن بعد في الجدول</div>'}
    </div>
    <div class="card"><div class="card-h"><h3>${ic('file','sm')} آخر انتداباتي</h3><button class="btn light sm" onclick="go('log')">الكل</button></div>
      ${mine.length ? `<div class="my-weeks">${mine.slice(0,5).map(a => `<div class="mw"><b>${esc(a.location || '')}</b><span>${fmt(a.startDate)}${a.endDate && a.endDate !== a.startDate ? ' – ' + fmt(a.endDate) : ''} · ${a.days || 1} ${daysWord(+a.days || 1)}</span></div>`).join('')}</div>` : '<div class="lbl">ما سجّل لك انتداب للحين</div>'}
    </div>
  </div>
  ${last ? '' : ''}`;
}
function viewMyRemote(){
  const wk = myRemoteWeeks(10), m = myMember();
  return pageHead('أيامي عن بعد', 'العمل عن بعد') + `
  <div class="sys-banner">${ic('house')}<div><b>جدولك أنت بس</b><span>يوم واحد عن بعد كل أسبوع، ويتنقل بين الاثنين والثلاثاء والأربعاء. يوصلك تذكير قبل يومك بيوم.</span></div></div>
  <div class="card" style="margin-top:14px">${!m ? '<div class="empty">' + ic('house','lg') + '<h4>ما لك أيام عمل عن بعد</h4><div>لو تتوقع إن لك أيام، كلّم المدير</div></div>' : `
    <div class="my-weeks big">${wk.map(w => { const iso = isoOf(w.date), past = iso < today();
      return `<div class="mw ${iso===today()?'today':''} ${past?'past':''}"><b>${DAYS_AR[w.day]}</b><span>${fmt(iso)}</span><span class="lbl">أسبوع ${fmtShort(w.sun)}</span>${w.ex ? '<span class="tag">استثناء من المدير</span>' : ''}${iso===today() ? '<span class="tag tdone">اليوم</span>' : ''}</div>`; }).join('')}</div>`}
  </div>`;
}

/* ================= REMOTE-DAY REPORTS ================= */
const K_REPORTS = 'ent.reports';
const R_ACTS = { visit:'زيارة محطات متنقلة', letter:'خطاب', follow:'متابعة', meeting:'اجتماع', report:'تقرير / بلاغ', other:'أخرى' };
const R_STATUS = { pending:['بانتظار الاعتماد','tprog'], approved:['معتمد','tdone'], returned:['مرجّع للتعديل','bad'] };
let REP_TAB = null, REP_DRAFT = null;
const getReports = () => store.get(K_REPORTS, []) || [];
const saveReports = r => store.set(K_REPORTS, r);
function myRemoteOn(iso){
  const c = remoteCfg(); if(!c || !c.members) return false;
  const m = c.members.find(x => (ME.staffId && x.staffId === ME.staffId) || x.name === ME.name); if(!m) return false;
  const d = new Date(iso + 'T00:00:00'); return remoteDayOf(c, m, sundayOf(d)).day === d.getDay();
}
function repBadge(){
  if(!ME) return 0;
  const all = getReports();
  if(can.admin()) return all.filter(r => r.status === 'pending' && r.u !== ME.u).length;
  return all.filter(r => r.u === ME.u && r.status === 'returned').length + (myRemoteOn(today()) && !all.some(r => r.u === ME.u && r.date === today()) ? 1 : 0);
}
function viewReports(){
  const all = getReports(), admin = can.admin();
  if(!REP_TAB) REP_TAB = admin ? 'pending' : 'mine';
  const tabs = admin ? [['pending','بانتظار الاعتماد', all.filter(r => r.status==='pending' && r.u !== ME.u).length], ['approved','المعتمدة',0], ['returned','المرجّعة',0], ['mine','تقاريري',0], ['all','الكل',0]] : [];
  let list = REP_TAB==='mine' ? all.filter(r => r.u === ME.u) : REP_TAB==='all' ? all : all.filter(r => r.status === REP_TAB && (REP_TAB !== 'pending' || r.u !== ME.u));
  list = list.slice().sort((a,b) => (b.date||'').localeCompare(a.date||'') || (b.createdAt||'').localeCompare(a.createdAt||''));
  const todayDue = myRemoteOn(today()) && !all.some(r => r.u === ME.u && r.date === today());
  const mine = all.filter(r => r.u === ME.u);
  return pageHead('تقارير العمل عن بعد', 'تقارير عن بعد', `<button class="btn dark" onclick="editReport()">${ic('plus','sm')} رفع تقرير</button>`) + `
  ${todayDue ? `<div class="sys-banner" style="cursor:pointer" onclick="editReport()">${ic('house')}<div><b>اليوم يومك عن بعد</b><span>ارفع تقرير يومك: وش سويت اليوم</span></div></div>` : ''}
  <div class="kpis tk">
    ${admin ? kpi('clock','بانتظار الاعتماد', all.filter(r => r.status==='pending' && r.u !== ME.u).length, 'تحتاج مراجعتك') : kpi('clock','بانتظار الاعتماد', mine.filter(r => r.status==='pending').length, 'عند المدير')}
    ${kpi('check','معتمدة', (admin ? all : mine).filter(r => r.status==='approved').length, admin ? 'كل الفريق' : 'تقاريرك')}
    ${kpi('restore','مرجّعة', (admin ? all : mine).filter(r => r.status==='returned').length, 'تحتاج تعديل', '', (admin ? all : mine).some(r => r.status==='returned') ? 'warn' : '')}
    ${kpi('clipboard','كل التقارير', (admin ? all : mine).length, admin ? 'كل الفريق' : 'تقاريرك')}
  </div>
  <div class="card flat-m">
    ${tabs.length ? `<div class="rank-tools"><div class="seg">${tabs.map(([k,t,n]) => `<button class="${REP_TAB===k?'on':''}" onclick="REP_TAB='${k}';render()">${t}${n ? ` <span class="seg-n">${n}</span>` : ''}</button>`).join('')}</div></div>` : ''}
    <div class="tasks">${list.length ? list.map((r,i) => reportCard(r,i)).join('') :
      `<div class="empty">${ic('clipboard','lg')}<h4>لا توجد تقارير</h4><div>${admin && REP_TAB==='pending' ? 'أي تقرير يرفعه موظف يطلع هنا للاعتماد' : 'اضغط «رفع تقرير» وسجّل وش سويت في يومك عن بعد'}</div></div>`}</div>
  </div>`;
}
function reportCard(r, i){
  const [sl, sc] = R_STATUS[r.status] || R_STATUS.pending;
  const d = new Date(r.date + 'T00:00:00');
  return `<button class="card task" style="--d:${Math.min(i,10)*40}ms" onclick="openReport('${r.id}')">
    <div class="task-top"><span class="tag ${sc}">${sl}</span><span class="task-no mono">${WD[d.getDay()] || ''} ${fmt(r.date)}</span></div>
    <div class="task-title">${esc(uName(r.u))}</div>
    ${(r.acts||[]).length ? `<div class="chips">${r.acts.map(a => `<span class="tag">${R_ACTS[a] || ''}</span>`).join('')}</div>` : ''}
    ${r.details ? `<div class="task-det">${esc(r.details)}</div>` : ''}
    ${r.status==='returned' && r.note ? `<div class="task-meta"><span>${ic('alert','sm')} ${esc(r.note)}</span></div>` : ''}
  </button>`;
}
function openReport(id){
  const r = getReports().find(x => x.id === id); if(!r) return;
  const [sl, sc] = R_STATUS[r.status] || R_STATUS.pending, d = new Date(r.date + 'T00:00:00');
  const reviewer = can.admin() && r.u !== ME.u, own = r.u === ME.u;
  const remoteDay = (() => { const c = remoteCfg(), u = userBy(r.u), m = c && c.members && c.members.find(x => (u && u.staffId && x.staffId === u.staffId) || (u && x.name === u.name)); return !!m && remoteDayOf(c, m, sundayOf(d)).day === d.getDay(); })();
  openModal('تقرير ' + uName(r.u), `
    <div class="task-top" style="margin-bottom:10px"><span class="tag ${sc}">${sl}</span><span class="tag">${WD[d.getDay()] || ''} ${fmt(r.date)}</span>${remoteDay ? `<span class="tag tdone">${ic('house','sm')} يومه عن بعد</span>` : `<span class="tag warn">مو يومه عن بعد</span>`}</div>
    ${(r.acts||[]).length ? `<div class="fld"><span>وش سوّى</span><div class="chips">${r.acts.map(a => `<span class="tag">${R_ACTS[a]}</span>`).join('')}</div></div>` : ''}
    ${r.details ? `<div class="fld"><span>التفاصيل</span><div style="white-space:pre-wrap;line-height:1.8">${esc(r.details)}</div></div>` : ''}
    ${r.note ? `<div class="reply-box"><div class="lbl">ملاحظة المدير${r.reviewBy ? ' · ' + esc(uName(r.reviewBy)) : ''}</div><div>${esc(r.note)}</div></div>` : ''}
    ${reviewer && r.status !== 'approved' ? `<label class="fld"><span>ملاحظتك (تنرسل للموظف)</span><textarea id="repNote" placeholder="اختياري عند الاعتماد، ومطلوبة عند الإرجاع">${esc(r.note || '')}</textarea></label>` : ''}
    <div class="lbl" style="margin-top:8px">رُفع ${r.createdAt ? new Date(r.createdAt).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { dateStyle:'medium', timeStyle:'short' }) : ''}${r.reviewAt ? ' · راجعه ' + esc(uName(r.reviewBy)) + ' ' + new Date(r.reviewAt).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { dateStyle:'medium', timeStyle:'short' }) : ''}</div>
  `, (reviewer && r.status !== 'approved' ? `<button class="btn dark" onclick="reviewReport('${r.id}','approved')">${ic('check','sm')} اعتماد</button><button class="btn light" onclick="reviewReport('${r.id}','returned')">${ic('restore','sm')} إرجاع للتعديل</button>` : '')
    + (reviewer && r.status === 'approved' ? `<button class="btn light" onclick="reviewReport('${r.id}','pending')">إلغاء الاعتماد</button>` : '')
    + (own && r.status !== 'approved' ? `<button class="btn ${reviewer ? 'light' : 'dark'}" onclick="editReport('${r.id}')">${ic('edit','sm')} تعديل</button><button class="btn ghost" onclick="deleteReport('${r.id}')">${ic('trash','sm')} حذف</button>` : '')
    + (can.admin() && !own ? `<button class="btn ghost" onclick="deleteReport('${r.id}')">${ic('trash','sm')}</button>` : '')
    + `<button class="btn ghost" onclick="closeModal()">إغلاق</button>`);
}
function reviewReport(id, status){
  const note = $('repNote') ? $('repNote').value.trim() : '';
  if(status === 'returned' && !note) return toast('اكتب ملاحظة للموظف وش يعدّل');
  const all = getReports(), r = all.find(x => x.id === id); if(!r) return;
  r.status = status; r.note = status === 'pending' ? r.note : note; r.reviewBy = ME.u; r.reviewAt = new Date().toISOString();
  saveReports(all); closeModal(); render();
  toast(status === 'approved' ? 'تم الاعتماد، ووصله إشعار' : status === 'returned' ? 'رجع التقرير للموظف' : 'تم إلغاء الاعتماد');
}
function deleteReport(id){
  if(!confirm('حذف التقرير؟')) return;
  saveReports(getReports().filter(x => x.id !== id)); closeModal(); render(); toast('تم الحذف');
}
function editReport(id){
  const r = id ? getReports().find(x => x.id === id) : null;
  if(r && r.status === 'approved') return toast('التقرير معتمد وما يتعدّل');
  REP_DRAFT = { id: r ? r.id : uid() };
  const acts = new Set(r ? r.acts : []);
  openModal(r ? 'تعديل التقرير' : 'رفع تقرير عمل عن بعد', `
    ${r && r.status === 'returned' && r.note ? `<div class="reply-box"><div class="lbl">ملاحظة المدير</div><div>${esc(r.note)}</div></div>` : ''}
    <label class="fld"><span>اليوم *</span><input type="date" id="repDate" value="${r ? r.date : today()}" max="${today()}" onchange="repDateHint()"><span class="hint" id="repDateHint"></span></label>
    <div class="fld"><span>وش سويت؟ (اختر اللي ينطبق)</span>
      <div class="chips">${Object.entries(R_ACTS).map(([k,t]) => `<label class="daychk"><input type="checkbox" class="repAct" value="${k}" ${acts.has(k)?'checked':''}><span>${t}</span></label>`).join('')}</div></div>
    <label class="fld"><span>التفاصيل</span><textarea id="repDet" rows="4" maxlength="3000" placeholder="مثلاً: زرت محطة المتنقلة في الليث وبدلت الحساس، وتابعت بلاغ رقم ...">${esc(r ? r.details || '' : '')}</textarea></label>
    <div class="hint">${ic('lock','sm')} التقرير نص بس، وما يشوفه إلا أنت والمدير</div>
  `, `<button class="btn dark" id="repSave" onclick="saveReport()">${ic('save','sm')} ${r ? 'حفظ وإرسال' : 'إرسال للمدير'}</button><button class="btn ghost" onclick="closeModal()">إلغاء</button>`);
  repDateHint();
}
function repDateHint(){ const el = $('repDateHint'); if(!el) return; const v = $('repDate').value; el.textContent = v ? (myRemoteOn(v) ? 'هذا يومك عن بعد' : 'تنبيه: هذا اليوم مو يومك عن بعد حسب الجدول') : ''; }
async function saveReport(){
  const date = $('repDate').value, acts = [...document.querySelectorAll('.repAct:checked')].map(x => x.value), details = $('repDet').value.trim();
  if(!date) return toast('اختر اليوم');
  if(!acts.length && !details) return toast('اختر وش سويت أو اكتب التفاصيل');
  const all = getReports(), i = all.findIndex(x => x.id === REP_DRAFT.id), prev = i >= 0 ? all[i] : null;
  const r = { ...(prev || {}), id: REP_DRAFT.id, u: prev ? prev.u : ME.u, date, acts, details, status:'pending', createdAt: prev ? prev.createdAt : new Date().toISOString() };
  if(i >= 0) all[i] = r; else all.push(r);
  saveReports(all); REP_DRAFT = null; closeModal(); REP_TAB = 'mine'; render();
  toast(prev ? 'تم الحفظ وانرسل للمدير' : 'انرسل التقرير للمدير');
}

/* ================= USERS ================= */
function viewUsers(){
  return pageHead('المستخدمون', 'المستخدمون', `<button class="btn dark" onclick="editUser()">${ic('plus','sm')} مستخدم جديد</button>`) + `
  <div class="card flat-m"><table class="tbl resp"><thead><tr><th>المستخدم</th><th>اسم الدخول</th><th class="c">الصلاحية</th><th class="c">الحالة</th><th class="c"></th></tr></thead><tbody>
  ${USERS.map(u => `<tr>
    <td class="first"><div style="display:flex;align-items:center;gap:10px"><span class="avatar">${esc(initials(u.name))}</span><div><div class="nm">${esc(u.name)}</div><div class="sub">${esc(u.title || '')}${u.u===ME.u ? (u.title ? ' · ' : '') + 'أنت' : ''}</div></div></div></td>
    <td data-l="اسم الدخول"><span class="mono">${esc(u.u)}</span>${u.email ? `<div class="sub mono">${esc(u.email)}</div>` : ''}</td>
    <td class="c" data-l="الصلاحية"><span class="tag ${u.role==='admin'?'dark':''}">${ROLES[u.role]}</span></td>
    <td class="c" data-l="الحالة">${u.disabled ? '<span class="tag acc">موقوف</span>' : '<span class="tag">نشط</span>'}</td>
    <td class="c" data-l=""><div class="row-acts">
      <button class="icon-btn sm" onclick="editUser('${u.u}')" title="تعديل" aria-label="تعديل">${ic('edit','sm')}</button>
      ${u.u!==ME.u ? `<button class="icon-btn sm" onclick="delUser('${u.u}')" title="حذف" aria-label="حذف">${ic('trash','sm')}</button>` : ''}</div></td>
  </tr>`).join('')}</tbody></table></div>
  <div class="card" style="margin-top:16px"><div class="card-h"><h3>الصلاحيات</h3></div>
    <div class="lbl" style="line-height:2"><b style="color:var(--ink)">مدير النظام:</b> كل شيء، بما فيها المستخدمون والفريق ومسح البيانات.<br>
    <b style="color:var(--ink)">مشرف:</b> يرسل مهام عمل للموظفين ويتابعها، ويسجّل الانتدابات.<br>
    <b style="color:var(--ink)">مسجّل:</b> يسجّل ويعدّل ويحذف الانتدابات.<br><b style="color:var(--ink)">موظف:</b> يستلم المهام ويرد عليها، ويشوف الجداول.</div></div>
  <div class="card" style="margin-top:16px"><div class="card-h"><h3>${ic('shield','sm')} سجل الأمان</h3><button class="btn light sm" onclick="loadAudit()">${ic('restore','sm')} تحديث</button></div>
    <div id="auditBox" class="lbl">يحمّل…</div></div>`;
}
const AUDIT_ACT = { login:'دخول', login_fail:'محاولة دخول فاشلة', password_change:'غيّر كلمة المرور', user_create:'أضاف مستخدم', user_edit:'عدّل مستخدم', user_reset:'غيّر كلمة مرور مستخدم', user_delete:'حذف مستخدم', delete_asg:'حذف انتدابات', delete_staff:'حذف من الفريق' };
async function loadAudit(){
  const box = $('auditBox'); if(!box) return;
  const r = await api('audit');
  if(r.s !== 200){ box.textContent = 'تعذر تحميل السجل'; return; }
  const log = (r.j.log || []).slice(0, 80);
  if(!log.length){ box.textContent = 'ما فيه أحداث للحين'; return; }
  box.innerHTML = `<table class="tbl resp"><thead><tr><th>الوقت</th><th>المستخدم</th><th>الحدث</th><th>تفاصيل</th></tr></thead><tbody>${log.map(e => {
    const d = new Date(e.at); const when = isNaN(d) ? '' : d.toLocaleString('ar-SA-u-nu-latn', { dateStyle:'short', timeStyle:'short' });
    const bad = e.act === 'login_fail';
    return `<tr><td class="mono" data-l="الوقت">${esc(when)}</td><td data-l="المستخدم">${esc(uName(e.u) || e.u)}</td><td data-l="الحدث">${bad ? '<span class="tag acc">' : '<span class="tag">'}${esc(AUDIT_ACT[e.act] || e.act)}</span></td><td class="mono" data-l="تفاصيل">${esc([e.target ? uName(e.target) || e.target : '', e.n ? e.n + ' عنصر' : '', e.ip || ''].filter(Boolean).join(' · '))}</td></tr>`;
  }).join('')}</tbody></table>`;
}
function editUser(un){
  const u = un ? USERS.find(x => x.u === un) : null;
  openModal(u ? 'تعديل مستخدم' : 'مستخدم جديد', `
    <label class="fld"><span>الاسم *</span><input id="ufName" value="${esc(u ? u.name : '')}"></label>
    <label class="fld"><span>المسمى الوظيفي</span><input id="ufTitle" value="${esc(u && u.title || '')}" placeholder="مثلاً: مدير الصيانة والبلاغات · فني صيانة"></label>
    <div class="row2">
      <label class="fld"><span>اسم الدخول *</span><input id="ufU" dir="ltr" autocapitalize="none" value="${esc(u ? u.u : '')}" ${u?'disabled':''}></label>
      <label class="fld"><span>الصلاحية</span><select id="ufRole" ${u && u.u===ME.u ? 'disabled':''}>${Object.entries(ROLES).map(([k,v]) => `<option value="${k}" ${u&&u.role===k?'selected':''}>${v}</option>`).join('')}</select></label>
    </div>
    <div class="row2">
      <label class="fld"><span>البريد الإلكتروني</span><input id="ufMail" type="email" dir="ltr" value="${esc(u && u.email || '')}" placeholder="name@example.com"><span class="hint">لإرسال المهام والردود</span></label>
      <label class="fld"><span>مرتبط بموظف</span><select id="ufStaff"><option value="">—</option>${STAFF.map(s => `<option value="${s.id}" ${u && u.staffId===s.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label>
    </div>
    <label class="fld"><span>${u ? 'كلمة مرور جديدة (اتركها فارغة بدون تغيير)' : 'كلمة المرور *'}</span><input id="ufPw" type="text" dir="ltr" autocomplete="new-password"><span class="hint">8 أحرف على الأقل</span></label>
    ${u && u.u!==ME.u ? `<label class="fld"><span>الحالة</span><select id="ufDis"><option value="0" ${!u.disabled?'selected':''}>نشط</option><option value="1" ${u.disabled?'selected':''}>موقوف</option></select></label>` : ''}
  `, `<button class="btn dark" onclick="saveUser('${u ? u.u : ''}')">حفظ</button><button class="btn ghost" onclick="closeModal()">إلغاء</button>`);
}
async function saveUser(un){
  const name = $('ufName').value.trim(), role = $('ufRole').value, pw = $('ufPw').value;
  const email = $('ufMail').value.trim(), staffId = $('ufStaff').value || null, title = $('ufTitle').value.trim();
  if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast('البريد الإلكتروني غير صحيح');
  if(!name) return toast('أدخل الاسم');
  if(pw && pw.length < 8) return toast('كلمة المرور 8 أحرف على الأقل');
  const u = un || $('ufU').value.trim().toLowerCase();
  if(!un && !/^[a-z0-9._-]{3,}$/.test(u)) return toast('اسم الدخول: حروف إنجليزية وأرقام، 3 على الأقل');
  if(!un && !pw) return toast('أدخل كلمة المرور');
  const r = await api('users', { action:'save', isNew: !un, u, name, title, role, email, staffId, password: pw || undefined, disabled: $('ufDis') ? $('ufDis').value === '1' : false });
  if(r.s !== 200) return toast(r.j.error || 'تعذر الحفظ');
  store.raw(K_USERS, r.j.users); closeModal(); render(); toast('تم الحفظ');
}
async function delUser(un){
  if(un === ME.u) return;
  if(!confirm('حذف هذا المستخدم؟')) return;
  const r = await api('users', { action:'delete', u:un });
  if(r.s !== 200) return toast(r.j.error || 'تعذر الحذف');
  store.raw(K_USERS, r.j.users); render(); toast('تم الحذف');
}
function changeMyPassword(forced){
  openModal(forced ? 'غيّر كلمة المرور' : 'تغيير كلمة المرور', `
    ${forced ? '<div class="days-prev">لحماية حسابك، غيّر كلمة المرور المبدئية قبل المتابعة.</div>' : ''}
    <label class="fld"><span>كلمة المرور الحالية</span><input id="cpOld" type="password" dir="ltr" autocomplete="current-password"></label>
    <label class="fld"><span>كلمة المرور الجديدة</span><input id="cpNew" type="password" dir="ltr" autocomplete="new-password"><span class="hint">8 أحرف على الأقل</span></label>
    <label class="fld"><span>تأكيد كلمة المرور</span><input id="cpNew2" type="password" dir="ltr" autocomplete="new-password"></label>
  `, `<button class="btn dark" onclick="saveMyPassword()">حفظ</button>${forced ? `<button class="btn ghost" onclick="logout();closeModal()">خروج</button>` : `<button class="btn ghost" onclick="closeModal()">إلغاء</button>`}`);
}
async function saveMyPassword(){
  const o = $('cpOld').value, n = $('cpNew').value, n2 = $('cpNew2').value;
  if(n.length < 8) return toast('كلمة المرور 8 أحرف على الأقل');
  if(n !== n2) return toast('كلمتا المرور غير متطابقتين');
  const r = await api('password', { old:o, new:n });
  if(r.s !== 200) return toast(r.j.error || 'تعذر التغيير');
  ME = r.j.me; store.raw(K_ME, ME); closeModal(); pull(); toast('تم تغيير كلمة المرور');
}


/* ================= PUSH NOTIFICATIONS ================= */
const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const pushOn = () => pushSupported() && Notification.permission === 'granted' && localStorage.getItem('ent.push') === (ME && ME.u);
function b64ToBytes(s){ const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g,'+').replace(/_/g,'/')); return Uint8Array.from(b, c => c.charCodeAt(0)); }
async function registerPush(silent){
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if(!sub){ const k = await api('push/key'); if(k.s !== 200) throw 0; sub = await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey: b64ToBytes(k.j.key) }); }
  const r = await api('push/sub', { sub: sub.toJSON() });
  if(r.s !== 200) throw 0;
  localStorage.setItem('ent.push', ME.u);
  if(!silent){ toast('تم تفعيل الإشعارات'); api('push/test', {}); }
}
async function enablePush(){
  if(isIOS() && !isStandalone()){
    return openModal('فعّل الإشعارات', `
      <div class="sys-banner">${ic('install')}<div><b>أضف التطبيق للشاشة الرئيسية أول</b><span>الآيفون ما يرسل إشعارات إلا للتطبيق المضاف للشاشة الرئيسية</span></div></div>
      <div class="rules">
        <div class="rule"><span class="rule-n">1</span><div><b>اضغط زر المشاركة في سفاري</b><span>المربع اللي فيه سهم لفوق، أسفل الشاشة</span></div></div>
        <div class="rule"><span class="rule-n">2</span><div><b>اختر «إضافة إلى الشاشة الرئيسية»</b><span>بيظهر باسم Shaheen Solution</span></div></div>
        <div class="rule"><span class="rule-n">3</span><div><b>افتحه من الشاشة الرئيسية</b><span>وادخل حسابك، واضغط «تفعيل الإشعارات»</span></div></div>
      </div>`, `<button class="btn dark" onclick="closeModal()">تمام</button>`);
  }
  if(!pushSupported()) return toast('المتصفح هذا ما يدعم الإشعارات');
  const perm = await Notification.requestPermission();
  if(perm !== 'granted') return toast('ما تم السماح بالإشعارات — فعّلها من إعدادات الجوال');
  try{ await registerPush(false); }catch(e){ return toast('تعذر تفعيل الإشعارات، جرّب مرة ثانية'); }
  render();
}
function pushBanner(){
  if(pushOn() || localStorage.getItem('ent.pushHide') === '1') return '';
  if(!pushSupported() && !isIOS()) return '';
  return `<div class="card push-cta">${ic('zap')}<div class="push-txt"><b>فعّل الإشعارات</b><span>يوصلك تذكير قبل يوم العمل عن بعد، ولما يكون الانتداب الجاي عليك، ولما تجيك مهمة.</span></div>
    <button class="btn dark sm" onclick="enablePush()">تفعيل</button><button class="icon-btn sm" onclick="localStorage.setItem('ent.pushHide','1');render()" aria-label="إخفاء">${ic('x','sm')}</button></div>`;
}

/* ================= SETTINGS ================= */
function viewSettings(){
  const item = (icon, t, s, fn, cls='') => `<button class="set-item ${cls}" onclick="${fn}"><span class="circ">${ic(icon)}</span><div><b>${t}</b><span>${s}</span></div></button>`;
  return pageHead('الإعدادات', 'الإعدادات') + `
  <div class="set-grid">
    <div class="card"><div class="card-h"><h3>حسابي</h3></div><div class="set-list">
      ${item('key','تغيير كلمة المرور','حدّث كلمة مرور حسابك','changeMyPassword()')}
      ${item('zap','الإشعارات', pushOn() ? 'مفعّلة على هذا الجهاز · اضغط لإرسال تجربة' : 'تذكير العمل عن بعد والانتداب والمهام', pushOn() ? "api('push/test',{});toast('أرسلنا إشعار تجربة')" : 'enablePush()')}
      ${item('users','الفريق','بطاقات الموظفين وسجلاتهم',"go('team')")}
      ${item('file','سجل الانتدابات','كل الانتدابات المسجلة',"go('log')")}
      ${deferredPrompt ? item('install','تثبيت التطبيق','أضفه لشاشة الجهاز ويفتح كتطبيق','installApp()') : ''}
      ${item('logout','تسجيل الخروج', esc(ME.name) + ' · ' + ROLES[ME.role],'logout()')}
    </div></div>
    <div class="card"><div class="card-h"><h3>التقارير</h3></div><div class="set-list">
      ${item('download','تصدير Excel','الترتيب وسجل الانتدابات (' + PERIOD_NAME[PERIOD] + ')','exportCSV()')}
      ${item('print','طباعة / PDF','تقرير جاهز للطباعة أو الحفظ PDF','printReport()')}
    </div></div>
    ${can.admin() ? `<div class="card"><div class="card-h"><h3>مدير النظام</h3></div><div class="set-list">
      ${item('zap','إرسال إشعار','رسالة تنزل على جوالات الفريق','sendPushModal()')}
      ${item('save','النسخ الاحتياطية','نسخة تلقائية كل يوم · تنزيل واسترجاع','backupsModal()')}
      ${item('trash','مسح الانتدابات','حذف كل سجل الانتدابات','clearAll()','danger')}
    </div></div>` : ''}
  </div>
  <div class="card" style="margin-top:16px"><div class="lbl" style="line-height:1.9">${ic('info','sm')} البيانات محفوظة على الخادم وتتزامن بين كل الأجهزة، وفيه نسخة احتياطية تلقائية كل يوم.</div></div>`;
}
async function sendPushModal(){
  const who = await api('push/who');
  const on = new Set((who.j && who.j.users) || []);
  const list = USERS.filter(u => !u.disabled);
  openModal('إرسال إشعار', `
    <label class="fld"><span>العنوان</span><input id="psTitle" maxlength="80" placeholder="مثال: اجتماع الفريق"></label>
    <label class="fld"><span>النص</span><textarea id="psBody" maxlength="300" rows="3" placeholder="اكتب الرسالة"></textarea></label>
    <div class="fld"><span>المستلمين · ${on.size} من ${list.length} مفعّلين الإشعارات</span>
      <label class="pick-item"><input type="checkbox" id="psAll" checked onchange="document.querySelectorAll('.psU').forEach(x => x.checked = this.checked)"><span><b>الكل</b></span></label>
      <div class="pick-list">${list.map(u => `<label class="pick-item"><input type="checkbox" class="psU" value="${esc(u.u)}" checked onchange="$('psAll').checked = [...document.querySelectorAll('.psU')].every(x => x.checked)"><span>${esc(u.name)}</span><span class="role ${on.has(u.u) ? 'tec' : ''}">${on.has(u.u) ? 'مفعّل' : 'غير مفعّل'}</span></label>`).join('')}</div>
      <span class="hint">يوصل بس للي فعّل الإشعارات من جواله</span></div>
  `, `<button class="btn dark" onclick="sendPush()">${ic('zap','sm')} إرسال</button><button class="btn ghost" onclick="closeModal()">إلغاء</button>`);
}
async function sendPush(){
  const title = $('psTitle').value.trim(), body = $('psBody').value.trim();
  if(!title || !body) return toast('اكتب العنوان والنص');
  const sel = [...document.querySelectorAll('.psU:checked')].map(x => x.value);
  if(!sel.length) return toast('اختر المستلمين');
  const r = await api('push/send', { title, body, to: $('psAll').checked ? 'all' : sel });
  if(r.s !== 200) return toast(r.j.error || 'تعذر الإرسال');
  closeModal(); toast(`انرسل لـ ${r.j.sent} جهاز`);
}
async function backupsModal(){
  const r = await api('backups');
  const list = (r.j && r.j.list) || [];
  openModal('النسخ الاحتياطية', `
    <div class="lbl" style="line-height:1.9;margin-bottom:10px">النظام ياخذ نسخة كاملة كل يوم الساعة 6 المساء ويحتفظ فيها ${(r.j && r.j.keepDays) || 30} يوم. ونزّل نسخة على جهازك كل فترة عشان تكون عندك نسخة برا الخادم.</div>
    <div class="pick-list" style="max-height:300px">${list.map(b => `<div class="pick-item"><span><b>${b.id.startsWith('manual-') ? 'يدوية' : b.id.startsWith('pre-restore-') ? 'قبل الاسترجاع' : 'تلقائية'}</b> <span class="lbl" dir="rtl">${esc(new Date(b.at).toLocaleString('ar-SA-u-nu-latn-ca-gregory', { dateStyle:'medium', timeStyle:'short' }))}</span></span><span class="lbl">${b.n ? b.n.asg + ' انتداب · ' + b.n.tasks + ' مهمة' : ''}</span>
      <a class="icon-btn sm" href="/api/entidab/backup?id=${encodeURIComponent(b.id)}" title="تنزيل" aria-label="تنزيل">${ic('download','sm')}</a>
      <button class="icon-btn sm" onclick="restoreBackup('${encodeURIComponent(b.id)}')" title="استرجاع" aria-label="استرجاع">${ic('restore','sm')}</button></div>`).join('') || '<div class="lbl">ما فيه نسخ للحين. أول نسخة تلقائية الليلة، أو اضغط "نسخة الحين".</div>'}</div>
  `, `<button class="btn dark" onclick="backupNow()">${ic('save','sm')} نسخة الحين</button><a class="btn light" href="/api/entidab/backup">${ic('download','sm')} تنزيل نسخة على جهازي</a><button class="btn light" onclick="$('restoreFile').click()">${ic('upload','sm')} استرجاع من ملف</button>`);
}
async function backupNow(){ const r = await api('backup/now', {}); if(r.s !== 200) return toast(r.j.error || 'تعذر'); toast('انحفظت نسخة'); backupsModal(); }
async function restoreBackup(idEnc){
  const id = decodeURIComponent(idEnc);
  if(!confirm(`استرجاع نسخة ${id}؟ البيانات الحالية تتبدل (والنظام ياخذ نسخة منها قبل الاسترجاع). كل المستخدمين غيرك بيسجلون دخول من جديد.`)) return;
  const r = await api('restore', { id });
  if(r.s !== 200) return toast(r.j.error || 'تعذر الاسترجاع');
  closeModal(); await pull(true); render(); toast('تم الاسترجاع');
}
function download(name, content, type){
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
const q = v => `"${String(v ?? '').replace(/"/g,'""')}"`;
function exportCSV(){
  let csv = '﻿' + [q('نظام الانتداب — الصيانة والبلاغات'), q('الفترة: ' + PERIOD_NAME[PERIOD]), q('تاريخ التصدير: ' + fmt(today()))].join(',') + '\n\n';
  csv += ['الترتيب','الرقم الوظيفي','الاسم','الفئة','الفريق','عدد الانتدابات','إجمالي الأيام','آخر انتداب'].map(q).join(',') + '\n';
  stats().forEach((s,i) => csv += [i+1, s.id, s.name, roleName(s.role), s.team, s.count, s.days, fmt(s.last)].map(q).join(',') + '\n');
  csv += '\n' + q('سجل الانتدابات') + '\n' + ['الرقم الوظيفي','الموظف','من','إلى','الأيام','الموقع','السبب','سُجّل بواسطة','تاريخ التسجيل'].map(q).join(',') + '\n';
  periodAsg().sort((a,b) => (b.startDate||'').localeCompare(a.startDate||'')).forEach(a => {
    const s = STAFF.find(x => x.id === a.staffId);
    csv += [a.staffId, s ? s.name : '', fmt(a.startDate), fmt(a.endDate), a.days, a.location, a.reason, a.by || '', fmt(a.recordedAt)].map(q).join(',') + '\n';
  });
  download(`Entidab-${today()}.csv`, csv, 'text/csv;charset=utf-8');
  toast('تم التصدير — يفتح في Excel');
}
$('restoreFile').addEventListener('change', function(){
  const f = this.files[0]; if(!f || !can.admin()) return;
  const rd = new FileReader();
  rd.onload = async () => {
    this.value = '';
    let d; try{ d = JSON.parse(rd.result); }catch(e){ return toast('الملف غير صالح'); }
    if(!d || d.app !== 'shaheen-solution' || !d.data) return toast('هذا مو ملف نسخة من النظام');
    const n = d.data; if(!confirm(`استرجاع نسخة ${String(d.at||'').slice(0,10)} (${(n.asg||[]).length} انتداب، ${(n.tasks||[]).length} مهمة، ${(n.users||[]).length} مستخدم)؟ البيانات الحالية تتبدل، والنظام ياخذ نسخة منها قبل.`)) return;
    const r = await api('restore', { backup: d });
    if(r.s !== 200) return toast(r.j.error || 'تعذر الاسترجاع');
    closeModal(); await pull(true); render(); toast('تم الاسترجاع');
  };
  rd.readAsText(f);
});
function clearAll(){
  if(!can.admin()) return;
  if(!ASG.length) return toast('لا توجد انتدابات');
  if(!confirm(`سيتم حذف ${ASG.length} انتداب. هل أنت متأكد؟`)) return;
  if(!confirm('تأكيد أخير: لا يمكن التراجع إلا من نسخة احتياطية.')) return;
  ASG = []; store.set(K_ASG, ASG); render(); toast('تم مسح الانتدابات');
}
function printReport(){
  const st = stats(), list = periodAsg().sort((a,b) => (b.startDate||'').localeCompare(a.startDate||''));
  $('printArea').innerHTML = `<h1>نظام الانتداب — الصيانة والبلاغات</h1>
    <div class="pm">الفترة: ${PERIOD_NAME[PERIOD]} · تاريخ الطباعة: ${fmt(today())} · بواسطة: ${esc(ME.name)}</div>
    <h2>ترتيب الأولوية</h2>
    <table><thead><tr><th>#</th><th>الرقم</th><th>الاسم</th><th>الفئة</th><th>الفريق</th><th>الانتدابات</th><th>الأيام</th><th>آخر انتداب</th></tr></thead>
    <tbody>${st.map((s,i) => `<tr><td>${i+1}</td><td>${s.id}</td><td>${esc(s.name)}</td><td>${roleName(s.role)}</td><td>${esc(s.team)}</td><td>${s.count}</td><td>${s.days}</td><td>${fmt(s.last)}</td></tr>`).join('')}</tbody></table>
    <h2>سجل الانتدابات (${list.length})</h2>
    ${list.length ? `<table><thead><tr><th>الموظف</th><th>من</th><th>إلى</th><th>الأيام</th><th>الموقع</th><th>السبب</th></tr></thead>
    <tbody>${list.map(a => { const s = STAFF.find(x => x.id === a.staffId); return `<tr><td>${esc(s ? s.name : a.staffId)}</td><td>${fmt(a.startDate)}</td><td>${fmt(a.endDate)}</td><td>${a.days}</td><td>${esc(a.location)}</td><td>${esc(a.reason)}</td></tr>`; }).join('')}</tbody></table>` : '<p>لا توجد انتدابات في هذه الفترة.</p>'}`;
  setTimeout(() => window.print(), 50);
}

/* ================= RENDER ================= */
function render(){
  loadAll();
  ME = USERS.find(x => x.u === (ME && ME.u)) || ME;
  renderHeader(); renderNav();
  const v = $('view');
  if(!can.all() && VIEW==='team') VIEW = 'overview';
  if(VIEW==='overview' && !can.all()) v.innerHTML = pushBanner() + viewMine();
  else if(VIEW==='remote' && !can.all()) v.innerHTML = pushBanner() + viewMyRemote();
  else if(VIEW==='overview'){ v.innerHTML = pushBanner() + viewOverview(); renderRank(); bindSearch('rankSearch', val => { RANK_Q = val; renderRank(); }); }
  else if(VIEW==='log'){ v.innerHTML = viewLog(); renderLogBody(); bindSearch('logSearch', val => { LOG_Q = val; renderLogBody(); }); }
  else if(VIEW==='team') v.innerHTML = viewTeam();
  else if(VIEW==='users' && can.admin()){ v.innerHTML = viewUsers(); loadAudit(); }
  else if(VIEW==='manager' && can.admin()) v.innerHTML = viewManager();
  else if(VIEW==='settings') v.innerHTML = viewSettings();
  else if(VIEW==='remote') v.innerHTML = pushBanner() + viewRemote();
  else if(VIEW==='reports') v.innerHTML = pushBanner() + viewReports();
  else if(VIEW==='tasks'){ v.innerHTML = pushBanner() + viewTasks(); bindSearch('taskSearch', val => { TASK_Q = val; const p = $('taskSearch').selectionStart; render(); const s = $('taskSearch'); s.focus(); s.setSelectionRange(p,p); }); }
  else { VIEW='overview'; return render(); }
  animateIn(v);
  drawAnim();
}
function drawAnim(){
  const el = $('nextName'); if(!el || REDUCED || !sessionStorage.getItem('ent.drawAnim')) return;
  sessionStorage.removeItem('ent.drawAnim');
  const final = el.textContent, pool = activeStaff().map(s => s.name);
  let i = 0, n = 14; el.classList.add('drawing');
  const tick = () => {
    if(i++ < n){ el.textContent = pool[rndInt(pool.length)]; setTimeout(tick, 40 + i*i*1.6); }
    else { el.textContent = final; el.classList.remove('drawing'); el.classList.add('drawn'); }
  };
  tick();
}
const REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
function animateIn(root){
  root.classList.remove('enter'); void root.offsetWidth; root.classList.add('enter');
  root.querySelectorAll('.card, .set-item, .kpi').forEach((el,i) => el.style.setProperty('--d', Math.min(i,12)*45 + 'ms'));
  root.querySelectorAll('.bars i').forEach((el,i) => el.style.setProperty('--i', i));
  if(REDUCED) return;
  root.querySelectorAll('[data-count]').forEach(el => {
    const to = +el.dataset.count, suf = el.dataset.suffix || '';
    if(!isFinite(to) || to === 0) return;
    const dur = 900, t0 = performance.now() + 120;
    el.textContent = '0' + suf;
    const step = t => {
      const p = Math.min(1, Math.max(0, (t - t0) / dur)), e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(to * e) + suf;
      if(p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
function bindSearch(id, fn){ const el = $(id); if(el) el.addEventListener('input', e => fn(e.target.value)); }

let POLL = null;
window.addEventListener('hashchange', () => { const h = location.hash.replace('#',''); if(ME && h && h !== VIEW) go(h); });
function boot(){
  ME = currentUser();
  if(!ME){ showLogin(); return; }
  if(localStorage.getItem('ent.scope') !== '2' && !(syncMeta().dirty || []).length){ // كل جهاز يبدأ من نسخة الخادم بعد تحديث الصلاحيات
    ['ent.asg','ent.staff','ent.round','ent.remote','ent.tasks','ent.reports','ent.users','ent.sync'].forEach(k => localStorage.removeItem(k));
    localStorage.setItem('ent.scope','2');
  }
  seed(); loadAll();
  $('login').hidden = true; $('app').hidden = false;
  const h = location.hash.replace('#','');
  VIEW = h || (ME.role === 'admin' ? 'manager' : 'overview');
  render();
  if(ME.mustChange) changeMyPassword(true);
  if(pushSupported() && Notification.permission === 'granted' && 'serviceWorker' in navigator) registerPush(true).catch(() => {});
  clearInterval(POLL); POLL = setInterval(() => { if(ME && !document.hidden){ if(syncMeta().dirty.length) schedulePush(); pull(); } }, 15000);
}
document.addEventListener('visibilitychange', () => { if(!document.hidden && ME) pull(); });
window.addEventListener('online', () => { if(ME){ schedulePush(); pull(); } });

// sync across tabs
window.addEventListener('storage', e => { if(e.key && e.key.startsWith('ent.') && ME) render(); });
document.addEventListener('keydown', e => {
  if(e.key === 'Escape') closeModal();
  if((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='k'){ const s = $('globalSearch'); if(s && !$('app').hidden){ e.preventDefault(); s.focus(); } }
});

/* ================= PWA ================= */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; if(ME) renderNav(); });
window.addEventListener('appinstalled', () => { deferredPrompt = null; if(ME) render(); toast('تم تثبيت التطبيق'); });
async function installApp(){
  if(!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null; if(ME) render();
}
if('serviceWorker' in navigator && location.protocol !== 'file:'){
  window.addEventListener('load', () => navigator.serviceWorker.register('/entidab/sw.js', { scope:'/entidab/' }).catch(() => {}));
}

(async () => {
  if(localStorage.getItem(K_AUTH)){ ME = store.get(K_ME, null); if(ME){ boot(); const ok = await pull(true); if(!ok && !OFFLINE) return; if(syncMeta().dirty.length) schedulePush(); } else showLogin(); }
  else showLogin();
})();

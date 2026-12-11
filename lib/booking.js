import { pushLead } from './push.js';
// حجز الاستشارة المجانية من الموقع: GET /api/slots و POST /api/booking
// الأوقات بتوقيت السعودية. الإعدادات من متغيرات Vercel (اختيارية) ولازم تطابق BOOK في index.html
import { makeId } from './flow.js';
import { attribution } from './owner.js';
import { kvAdd, listAdd, mapSet } from './saas/core.js';
import { getStore, bookFromStore } from './store.js';

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const p2 = (n) => String(n).padStart(2, '0');
const DN = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MN = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function bookCfg(env) {
  return {
    days: String(env.BOOK_DAYS ?? env.WORK_DAYS ?? '0,1,2,3,4').split(',').map(Number),
    from: Number(env.BOOK_FROM ?? 17), to: Number(env.BOOK_TO ?? 22), step: Number(env.BOOK_STEP ?? 30),
    len: Number(env.BOOK_LEN ?? 15), ahead: Number(env.BOOK_AHEAD ?? 14), leadHours: Number(env.BOOK_LEAD_HOURS ?? 3),
  };
}

// "2026-11-16T17:30" (الرياض) → وقت UTC بالملي ثانية
export function slotMs(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(key));
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) - 3 * 3600e3 : NaN;
}

export function validSlot(cfg, key, now) {
  const t = slotMs(key);
  if (!Number.isFinite(t)) return false;
  const local = new Date(t + 3 * 3600e3);
  const mins = local.getUTCHours() * 60 + local.getUTCMinutes();
  if (!cfg.days.includes(local.getUTCDay())) return false;
  if ((cfg.closed || []).includes(String(key).slice(0, 10))) return false;
  if (mins < cfg.from * 60 || mins + cfg.len > cfg.to * 60 || (mins - cfg.from * 60) % cfg.step) return false;
  if (t < now + cfg.leadHours * 3600e3) return false;
  if (t > now + (cfg.ahead + 1) * 86400e3) return false;
  return true;
}

export function whenLabel(key) {
  const d = new Date(slotMs(key) + 3 * 3600e3);
  const h = d.getUTCHours(), hh = h % 12 || 12;
  return `${DN[d.getUTCDay()]} ${d.getUTCDate()} ${MN[d.getUTCMonth()]}، ${hh}:${p2(d.getUTCMinutes())} ${h >= 12 ? 'م' : 'ص'}`;
}

function phoneOf(v) {
  const d = String(v ?? '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
  if (/^05\d{8}$/.test(d)) return '966' + d.slice(1);
  if (/^5\d{8}$/.test(d)) return '966' + d;
  if (/^009665\d{8}$/.test(d)) return d.slice(2);
  if (/^9665\d{8}$/.test(d)) return d;
  return ''; // الحجز من الموقع لأرقام الجوال السعودية بس (الأرقام الدولية الوهمية كانت تحجز المواعيد وترسل رسائل)
}

async function takenMap(kv, now) {
  const m = (await kv.get('book:taken', 'json')) || {};
  for (const k of Object.keys(m)) if (slotMs(k) < now - 86400e3) delete m[k];
  return m;
}

// أقرب المواعيد المتاحة (للبوت): مفاتيح بصيغة 2026-11-23T17:30
export async function openSlots(kv, cfg, now, n = 9) {
  const taken = await takenMap(kv, now);
  const out = [];
  for (let d = 0; d <= cfg.ahead && out.length < n; d++) {
    const day = new Date(now + 3 * 3600e3 + d * 86400e3);
    const ymd = `${day.getUTCFullYear()}-${p2(day.getUTCMonth() + 1)}-${p2(day.getUTCDate())}`;
    for (let m = cfg.from * 60; m + cfg.len <= cfg.to * 60 && out.length < n; m += cfg.step) {
      const key = `${ymd}T${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
      if (!taken[key] && validSlot(cfg, key, now)) out.push(key);
    }
  }
  return out;
}

// يثبت الموعد ويسجل الطلب (من الموقع أو البوت). يرجع null إذا الوقت غير متاح أو انحجز
export async function reserveSlot(kv, cfg, { name, wa, slot, topic, way, note, source = 'حجز استشارة من الموقع', ref, now }) {
  if (!validSlot(cfg, slot, now)) return null;
  const taken = await takenMap(kv, now);
  if (taken[slot]) return null;
  const id = makeId(now);
  // حجز الموعد خطوة ذرّية في قاعدة البيانات: لو اثنين ضغطوا بنفس اللحظة واحد بس ياخذه
  const hold = Math.max(3600, Math.ceil((slotMs(slot) - now) / 1000) + 2 * 86400);
  if (!(await kvAdd(kv, 'book:slot:' + slot, id, { expirationTtl: hold }))) return null;
  await mapSet(kv, 'book:taken', slot, id, (m) => { for (const k of Object.keys(m)) if (slotMs(k) < now - 86400e3) delete m[k]; });
  const lead = {
    id, at: new Date(now).toISOString(), source, kind: 'booking',
    name: clip(name, 60), wa, slot, timeline: whenLabel(slot),
    serviceName: `استشارة مجانية${topic ? ' · ' + clip(topic, 40) : ''}`,
    pref: clip(way || 'مكالمة واتساب', 30), details: clip(note, 400),
    ...(ref ? attribution(ref) : {}),
  };
  await kv.put(`lead:${id}`, JSON.stringify(lead));
  await listAdd(kv, 'leads:index', id, (x) => x === id, 200);
  return lead;
}

export async function handleBooking(request, env, url, { notify, now = Date.now() } = {}) {
  const kv = env.BOT_KV, cfg = bookFromStore(bookCfg(env), await getStore(kv));

  if (url.pathname === '/api/slots' && request.method === 'GET') {
    const m = await takenMap(kv, now);
    return json({ taken: Object.keys(m).filter((k) => slotMs(k) > now), cfg });
  }

  if (url.pathname === '/api/booking' && request.method === 'POST') {
    // حد بسيط: ٥ حجوزات بالساعة لكل جهاز
    const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || 'x').split(',')[0].trim();
    const rlKey = `rl:book:${ip}`;
    const count = Number((await kv.get(rlKey)) || 0);
    if (count >= 5) return json({ ok: false, error: 'محاولات كثيرة، جرّب بعد ساعة' }, 429);

    const raw = await request.text();
    if (raw.length > 4000) return json({ ok: false, error: 'too large' }, 413);
    let b; try { b = JSON.parse(raw); } catch { return json({ ok: false, error: 'bad json' }, 400); }

    const name = clip(b.name, 60), phone = phoneOf(b.phone), slot = String(b.slot || '');
    if (name.length < 2) return json({ ok: false, error: 'الاسم ناقص' }, 400);
    if (!phone) return json({ ok: false, error: 'رقم الجوال غير صحيح' }, 400);
    if (!validSlot(cfg, slot, now)) return json({ ok: false, error: 'الوقت غير متاح' }, 400);
    // كل حجز يرسل رسالة واتساب للرقم المكتوب: حد لكل رقم (٢ باليوم) وحد عام (٤٠ باليوم) عشان ما يستغل أحد رقمنا للإزعاج
    const day = new Date(now + 3 * 3600e3).toISOString().slice(0, 10), pk = `rl:book:ph:${phone}:${day}`, gk = `rl:book:all:${day}`;
    const pc = Number((await kv.get(pk)) || 0), gc = Number((await kv.get(gk)) || 0);
    if (pc >= 2) return json({ ok: false, error: 'هذا الرقم حجز اليوم، كلمنا واتساب لو تبي تغيّر الموعد' }, 429);
    if (gc >= 40) return json({ ok: false, error: 'الحجز ممتلئ اليوم، كلمنا واتساب' }, 429);

    const lead = await reserveSlot(kv, cfg, { name, wa: phone, slot, topic: b.topic, way: b.way, note: b.note, ref: b.ref, now });
    if (!lead) return json({ ok: false, error: 'هالوقت انحجز' }, 409);
    await kv.put(rlKey, String(count + 1), { expirationTtl: 3600 });
    await kv.put(pk, String(pc + 1), { expirationTtl: 2 * 86400 }); await kv.put(gk, String(gc + 1), { expirationTtl: 2 * 86400 });
    const { id, timeline: when } = lead;

    if (notify) { try { await notify(lead); } catch (e) { console.log('booking alert failed', String(e)); } }
    await pushLead(kv, lead);
    return json({ ok: true, id, when });
  }

  return json({ ok: false, error: 'not found' }, 404);
}

// تنبيه صاحب الموقع على الواتساب: رسالة عادية لو كلمت البوت آخر ٢٣ ساعة، وإلا قالب التنبيه
export function bookingNotifier({ kv, api, cfg, now = () => Date.now() }) {
  return async (lead) => {
    if (!cfg.admins.length) return;
    const text = `📅 حجز استشارة جديد ${lead.id}\nالموعد: ${lead.timeline}\nالاسم: ${lead.name}\nالطريقة: ${lead.pref}\nالموضوع: ${lead.serviceName}${lead.details ? '\nملاحظة: ' + lead.details : ''}\nرقم العميل: +${lead.wa}\nhttps://wa.me/${lead.wa}`;
    const lastSeen = Number((await kv.get('owner:lastSeen')) || 0);
    if (now() - lastSeen < 23 * 3600e3) { for (const a of cfg.admins) await api.text(a, text); return; }
    if (cfg.alertTemplate) {
      for (const a of cfg.admins) await api.template(a, cfg.alertTemplate, cfg.templateLang, [lead.name, clip(`استشارة ${lead.timeline}`, 60), lead.id, '+' + lead.wa]);
    }
  };
}

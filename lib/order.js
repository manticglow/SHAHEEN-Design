// طلب الحقيبة من الموقع: ينحفظ عندنا قبل ما ينفتح الواتساب، فلو العميل ما ضغط "إرسال" الطلب ما يضيع
import { json, kvAdd, listAdd, limited } from './saas/core.js';
import { pushLead } from './push.js';
import { attribution } from './owner.js';

const ID = /^SD-\d{6}-[A-Z2-9]{4}$/;
const clip = (s, n) => String(s ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
function phoneOf(v) {
  const d = String(v ?? '').replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/\D/g, '');
  if (/^05\d{8}$/.test(d)) return '966' + d.slice(1);
  if (/^5\d{8}$/.test(d)) return '966' + d;
  if (/^9665\d{8}$/.test(d)) return d;
  return '';
}

export async function handleOrder(request, env, { sameOrigin, now = Date.now() } = {}) {
  if (request.method !== 'POST') return json({ error: 'method' }, 405);
  if (sameOrigin && !sameOrigin(request)) return json({ error: 'origin' }, 403);
  const kv = env.BOT_KV, ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || 'x').split(',')[0].trim();
  const raw = await request.text(); if (raw.length > 4000) return json({ error: 'too large' }, 413);
  let b; try { b = JSON.parse(raw); } catch { return json({ error: 'bad json' }, 400); }
  if (!b || typeof b !== 'object' || b.website) return json({ ok: true }); // فخ البوتات
  const id = String(b.id || ''), name = clip(b.name, 60);
  if (!ID.test(id) || name.length < 2) return json({ error: 'بيانات ناقصة' }, 400);
  if (await limited(kv, 'order:ip:' + ip, 6, 3600e3, now) || await limited(kv, 'order:all', 200, 86400e3, now)) return json({ error: 'طلبات كثيرة، كلمنا واتساب' }, 429);
  const services = (Array.isArray(b.services) ? b.services : []).slice(0, 12).map((x) => clip(x, 80)).filter(Boolean);
  const lead = {
    id, name, org: clip(b.org, 60), wa: phoneOf(b.phone), services: services.join('، '), serviceName: services[0] || '',
    timeline: clip(b.timeline, 40), budget: b.total > 0 ? 'تقدير داخلي حسب الباقات: ' + Math.round(Math.min(Number(b.total), 10_000_000)).toLocaleString('en-US') + ' ر.س' : '',
    details: clip(b.note, 600), status: 'جديد', source: 'متجر الموقع', webOrder: true, at: new Date(now).toISOString(), reason: 'web-order',
    ...attribution(b.ref),
  };
  if (!(await kvAdd(kv, `lead:${id}`, JSON.stringify(lead)))) return json({ ok: true, id }); // نفس الطلب انحفظ قبل
  await listAdd(kv, 'leads:index', id, (x) => x === id, 200);
  try { await pushLead(kv, lead); } catch (e) { console.log('order push failed', String(e)); }
  return json({ ok: true, id });
}

// حالة النظام للمالك: آخر تشغيل يومي (الكرون) وآخر الأخطاء، عشان أي عطل يبين في اللوحة بدل ما يضيع في السجلات
const ERR_KEY = 'ops:errors', CRON_KEY = 'ops:cron', MAX = 50;
const short = (e) => String((e && (e.message || e)) || '').replace(/(token|secret|key|password)=[^&\s]+/gi, '$1=***').slice(0, 300);

export async function opsError(kv, where, err, now = Date.now()) {
  try {
    console.log(where + ' failed', short(err));
    if (!kv) return;
    const list = (await kv.get(ERR_KEY, 'json')) || [];
    list.unshift({ at: new Date(now).toISOString(), where: String(where).slice(0, 60), msg: short(err) });
    await kv.put(ERR_KEY, JSON.stringify(list.slice(0, MAX)), { expirationTtl: 7 * 86400 });
  } catch {}
}
export async function cronDone(kv, summary, errors, now = Date.now()) {
  try { await kv.put(CRON_KEY, JSON.stringify({ at: new Date(now).toISOString(), ok: !errors.length, errors, summary })); } catch {}
}
export async function opsStatus(kv, now = Date.now()) {
  const cron = (await kv.get(CRON_KEY, 'json')) || null, errors = (await kv.get(ERR_KEY, 'json')) || [];
  const stale = !cron || now - Date.parse(cron.at) > 26 * 3600e3;
  return { cron, cronStale: stale, errors: errors.slice(0, 30), errors24h: errors.filter((e) => now - Date.parse(e.at) < 86400e3).length };
}

// تخزين Supabase: جدول kv للمحتوى والمحادثات والطلبات، وحاوية media للصور
// يتكلم مع Supabase عبر REST مباشرة، بدون مكتبات إضافية

function headers(key, extra = {}) {
  const h = { apikey: key, ...extra };
  // المفاتيح الجديدة (sb_secret_...) تنرسل في apikey فقط، والمفتاح القديم (service_role) ينرسل في الاثنين
  if (!String(key).startsWith('sb_')) h.authorization = `Bearer ${key}`;
  return h;
}

// كل طلب لقاعدة البيانات له مهلة: لو Supabase بطيء أو نايم ما نعلّق الزائر لين تنتهي الدالة (٣٠ ثانية)
const TIMEOUT_MS = 6000;
function timed(fetchImpl) {
  return (u, o = {}) => fetchImpl(u, { ...o, signal: o.signal || (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined) });
}
export function supabaseKV({ url, key, fetchImpl: rawFetch = fetch }) {
  const fetchImpl = timed(rawFetch);
  const base = `${url.replace(/\/$/, '')}/rest/v1/kv`;
  let puts = 0;
  return {
    async get(k, type) {
      const u = `${base}?key=eq.${encodeURIComponent(k)}&select=value,expires_at`;
      let r; try { r = await fetchImpl(u, { headers: headers(key) }); } catch { r = await fetchImpl(u, { headers: headers(key) }); } // محاولة ثانية وحدة لو انقطع الاتصال
      if (!r.ok) throw new Error(`Supabase get ${r.status}: ${await r.text()}`);
      const row = (await r.json())[0];
      if (!row) return null;
      if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return null;
      return type === 'json' ? JSON.parse(row.value) : row.value;
    },
    async put(k, value, opts = {}) {
      const row = {
        key: k,
        value: typeof value === 'string' ? value : JSON.stringify(value),
        expires_at: opts.expirationTtl ? new Date(Date.now() + opts.expirationTtl * 1000).toISOString() : null,
        updated_at: new Date().toISOString(),
      };
      const r = await fetchImpl(base, {
        method: 'POST',
        headers: headers(key, { 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' }),
        body: JSON.stringify(row),
      });
      if (!r.ok) throw new Error(`Supabase put ${r.status}: ${await r.text()}`);
      // تنظيف خفيف للسجلات المنتهية، مرة كل ٢٠٠ كتابة تقريبًا
      if (++puts % 200 === 0) fetchImpl(`${base}?expires_at=lt.${encodeURIComponent(new Date().toISOString())}`, { method: 'DELETE', headers: headers(key) }).catch(() => {});
    },
    // يكتب المفتاح بس إذا ما كان موجود (ذرّي في قاعدة البيانات): يرجع true لو انكتب، false لو كان موجود
    // نستخدمه للأشياء اللي ما تتكرر أبدًا: رقم فاتورة، دفعة انحسبت، رابط محجوز
    async add(k, value, opts = {}) {
      const row = () => ({ key: k, value: typeof value === 'string' ? value : JSON.stringify(value), expires_at: opts.expirationTtl ? new Date(Date.now() + opts.expirationTtl * 1000).toISOString() : null, updated_at: new Date().toISOString() });
      for (let i = 0; i < 2; i++) {
        const r = await fetchImpl(base, { method: 'POST', headers: headers(key, { 'content-type': 'application/json', prefer: 'resolution=ignore-duplicates,return=representation' }), body: JSON.stringify(row()) });
        if (!r.ok) throw new Error(`Supabase add ${r.status}: ${await r.text()}`);
        if ((await r.json()).length) return true;
        // موجود: إذا كان منتهي نشيله ونحاول مرة وحدة
        const d = await fetchImpl(`${base}?key=eq.${encodeURIComponent(k)}&expires_at=lt.${encodeURIComponent(new Date().toISOString())}`, { method: 'DELETE', headers: headers(key, { prefer: 'return=representation' }) });
        if (!d.ok || !(await d.json()).length) return false;
      }
      return false;
    },
    // قراءة مع رقم النسخة (وقت آخر تعديل)، وكتابة مشروطة: تنكتب بس لو ما أحد عدّل بعدنا. نستخدمها لبيانات المحلات المشتركة
    async getVer(k) {
      const u = `${base}?key=eq.${encodeURIComponent(k)}&select=value,expires_at,updated_at`;
      let r; try { r = await fetchImpl(u, { headers: headers(key) }); } catch { r = await fetchImpl(u, { headers: headers(key) }); }
      if (!r.ok) throw new Error(`Supabase get ${r.status}: ${await r.text()}`);
      const row = (await r.json())[0];
      if (!row) return { value: null, ver: null };
      if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return { value: null, ver: row.updated_at };
      return { value: row.value, ver: row.updated_at };
    },
    async putIf(k, value, ver) {
      const v = typeof value === 'string' ? value : JSON.stringify(value);
      if (ver == null) return this.add(k, v);
      const r = await fetchImpl(`${base}?key=eq.${encodeURIComponent(k)}&updated_at=eq.${encodeURIComponent(ver)}`, {
        method: 'PATCH', headers: headers(key, { 'content-type': 'application/json', prefer: 'return=representation' }),
        body: JSON.stringify({ value: v, expires_at: null, updated_at: new Date().toISOString() }),
      });
      if (!r.ok) throw new Error(`Supabase putIf ${r.status}: ${await r.text()}`);
      return (await r.json()).length > 0;
    },
    // نسخة احتياطية: كل المفاتيح (ماعدا المؤقتة مثل عدادات المحاولات) على دفعات
    async dump(skip = /^(rl:|login:|m:|pin|pub:|wal|otp)/) {
      const out = {};
      for (let from = 0; from < 200000; from += 1000) {
        const r = await rawFetch(`${base}?select=key,value,expires_at,updated_at&order=key.asc`, { headers: headers(key, { range: `${from}-${from + 999}`, 'range-unit': 'items' }), signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined });
        if (!r.ok) throw new Error(`Supabase dump ${r.status}: ${await r.text()}`);
        const rows = await r.json();
        for (const x of rows) { if (skip.test(x.key) || (x.expires_at && Date.parse(x.expires_at) <= Date.now())) continue; out[x.key] = { value: x.value, updated_at: x.updated_at, ...(x.expires_at ? { expires_at: x.expires_at } : {}) }; }
        if (rows.length < 1000) break;
      }
      return out;
    },
    async getWithMetadata() { return { value: null, metadata: null }; }, // الصور في Storage مو هنا
  };
}

export function supabaseMedia({ url, key, bucket = 'media', fetchImpl: rawFetch = fetch }) {
  const fetchImpl = (u, o = {}) => rawFetch(u, { ...o, signal: o.signal || (AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined) });
  const base = url.replace(/\/$/, '');
  return {
    async put(id, buf, type) {
      const r = await fetchImpl(`${base}/storage/v1/object/${bucket}/${id}`, {
        method: 'POST',
        headers: headers(key, { 'content-type': type, 'x-upsert': 'true', 'cache-control': '31536000' }),
        body: buf,
      });
      if (!r.ok) throw new Error(`Supabase storage ${r.status}: ${await r.text()}`);
      return `${base}/storage/v1/object/public/${bucket}/${id}`;
    },
  };
}

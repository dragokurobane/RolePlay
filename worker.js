import { DurableObject } from 'cloudflare:workers';
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';

let db, storage, ADMIN_USER, ADMIN_PASS, SECRET, saved = new Map();

// ---------- router เล็กๆ แทน express ----------
const routes = [];
const on = (method, path, h) => routes.push({ method, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), h });
const app = { get: (p, h) => on('GET', p, h), post: (p, h) => on('POST', p, h) };

// ---------- storage: Durable Object (ใบสมัครเก็บแยกคีย์ละคน) ----------
const migrate = d => {
  // ย้ายคิวแบบเก่า (slot) ที่จองไว้แล้ว มาเป็นเวลาในใบสมัคร
  for (const p of d.projects) {
    for (const sl of p.slots || []) { const a = d.apps.find(x => x.id === sl.appId); if (a) a.slotAt = sl.at; }
    delete p.slots;
  }
  return d;
};
async function load() {
  const all = await storage.list();
  saved = new Map(all);
  db = { projects: [], apps: [], settings: { siteName: 'AbyssProject', webhook: '' } };
  for (const [k, v] of all) {
    if (k.startsWith('a:')) db.apps.push(JSON.parse(v));
    else db[k] = JSON.parse(v);
  }
}
function save() {
  const next = new Map([['settings', JSON.stringify(db.settings)], ['projects', JSON.stringify(db.projects)], ...db.apps.map(a => ['a:' + a.id, JSON.stringify(a)])]);
  const jobs = [];
  for (const [k, v] of next) if (saved.get(k) !== v) jobs.push(storage.put(k, v));
  for (const k of saved.keys()) if (!next.has(k)) jobs.push(storage.delete(k));
  saved = next;
  return Promise.all(jobs);
}

// ---------- helpers ----------
const id = () => crypto.randomBytes(4).toString('hex');
const code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[crypto.randomInt(31)]).join('');
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('hex');
const mkToken = () => { const e = Date.now() + 7 * 864e5; return e + '.' + sign('' + e); };
const okToken = t => { if (!t) return false; const [e, s] = t.split('.'); return +e > Date.now() && s && s.length === 64 && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(sign(e))); };
const cookies = r => Object.fromEntries((r.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(a => a[0]));
const auth = (q, s, n) => okToken(cookies(q).adm) ? n() : s.status(401).json({ error: 'unauthorized' });
const hook = async (url, body) => {
  if (!url) return false;
  try { return (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).ok; } catch { return false; }
};
const hookUrl = (p, k) => p?.hooks?.[k] || p?.webhook || db.settings.hooks?.[k] || db.settings.webhook;
const cleanHooks = h => ({ apply: String(h?.apply || ''), book: String(h?.book || ''), result: String(h?.result || '') });
const mention = d => /^\d{15,25}$/.test(d) ? `<@${d}>` : `**${d}**`;
const ST = { pending: 'รอตรวจใบสมัคร', interview: 'รอสัมภาษณ์', passed: 'ผ่านการคัดเลือก', waitlist: 'อยู่ในรายชื่อสำรอง', failed: 'ไม่ผ่านการคัดเลือก' };
const when = t => new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'full', timeStyle: 'short' });
const findApp = c => db.apps.find(x => x.code === String(c || '').toUpperCase());
const projOf = a => db.projects.find(x => x.id === a.projectId) || { fields: [] };
const canBook = (a, p) => a.status === 'interview' || (p.bookAny && a.status === 'pending');

// ---------- จองคิว (เวลาไทย) ----------
const ts = (d, t) => Date.parse(`${d}T${t}:00+07:00`);
const bkk = t => new Date(t + 7 * 36e5).toISOString();
const dayOf = t => bkk(t).slice(0, 10), timeOf = t => bkk(t).slice(11, 16);
function bookInfo(p, a) {
  const b = p.booking, now = Date.now();
  if (!b?.on) return { closed: 'ยังไม่เปิดให้จองคิว', days: [] };
  if (b.openFrom && now < Date.parse(b.openFrom + '+07:00')) return { closed: 'จะเปิดให้จองตั้งแต่ ' + when(Date.parse(b.openFrom + '+07:00')), days: [] };
  if (b.openTo && now > Date.parse(b.openTo + '+07:00')) return { closed: 'หมดเวลาจองคิวแล้ว', days: [] };
  const days = [], last = ts(b.to, '00:00');
  for (let t = Math.max(ts(b.from, '00:00'), ts(dayOf(now), '00:00')), n = 0; t <= last && n < 90; t += 864e5, n++) {
    const d = dayOf(t);
    if (!b.days.includes(new Date(d + 'T00:00Z').getUTCDay()) || ts(d, b.end) <= now) continue;
    const taken = db.apps.filter(x => x.id !== a.id && x.projectId === p.id && x.slotAt && dayOf(x.slotAt) === d).map(x => x.slotAt).sort();
    const left = (b.over[d] ?? b.perDay) - taken.length;
    if (left > 0) days.push({ d, left, taken: taken.map(timeOf) });
  }
  return { start: b.start, end: b.end, mins: b.mins, days, closed: days.length ? '' : 'คิวเต็มหรือยังไม่มีวันที่เปิดรับ' };
}
function cleanBooking(b = {}) {
  const date = v => /^\d{4}-\d\d-\d\d$/.test(v) ? v : '', time = (v, d) => /^\d\d:\d\d$/.test(v) ? v : d;
  const stamp = v => /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) ? v : '';
  const num = v => Math.max(0, Math.floor(+v) || 0);
  return {
    on: !!b.on && !!date(b.from) && !!date(b.to), from: date(b.from), to: date(b.to), openFrom: stamp(b.openFrom), openTo: stamp(b.openTo),
    start: time(b.start, '18:00'), end: time(b.end, '22:00'), perDay: num(b.perDay), mins: num(b.mins),
    days: (b.days || []).map(Number), over: Object.fromEntries(Object.entries(b.over || {}).filter(([d]) => date(d)).map(([d, n]) => [d, num(n)]))
  };
}

// ---------- public ----------
app.get('/api/projects', (q, s) => s.json({
  siteName: db.settings.siteName,
  projects: db.projects.filter(p => p.open).map(p => ({ id: p.id, title: p.title, description: p.description, fields: p.fields }))
}));

app.post('/api/apply', async (q, s) => {
  const { projectId, name, discord, answers = {} } = q.body;
  const p = db.projects.find(x => x.id === projectId && x.open);
  if (!p) return s.status(400).json({ error: 'โปรเจคนี้ปิดรับสมัครแล้ว' });
  if (!String(name || '').trim() || !String(discord || '').trim()) return s.status(400).json({ error: 'กรุณากรอกชื่อและ Discord ให้ครบ' });
  const clean = {};
  for (const f of p.fields) {
    clean[f.id] = String(answers[f.id] ?? '').slice(0, 3000);
    if (f.required && !clean[f.id].trim()) return s.status(400).json({ error: `กรุณากรอก "${f.label}"` });
  }
  const a = { id: id(), code: code(), projectId, name: String(name).slice(0, 100), discord: String(discord).slice(0, 100), answers: clean, status: 'pending', scores: {}, notes: '', result: '', published: false, slotAt: null, at: Date.now() };
  db.apps.push(a);
  await save();
  await hook(hookUrl(p, 'apply'), { content: `📝 ใบสมัครใหม่ **${p.title}** — ${a.name} (${a.discord}) รหัส ${a.code}` });
  s.json({ code: a.code });
});

app.get('/api/status/:code', (q, s) => {
  const a = findApp(q.params.code);
  if (!a) return s.status(404).json({ error: 'ไม่พบรหัสใบสมัครนี้' });
  const p = projOf(a);
  const decided = ['passed', 'waitlist', 'failed'].includes(a.status);
  s.json({
    name: a.name, project: p.title,
    status: decided && !a.published ? 'hold' : a.status,
    slotAt: a.slotAt || null,
    result: a.published ? a.result : '',
    booking: canBook(a, p) ? bookInfo(p, a) : null
  });
});

app.post('/api/book', async (q, s) => {
  const a = findApp(q.body.code);
  if (!a) return s.status(404).json({ error: 'ไม่พบรหัสใบสมัคร' });
  const p = projOf(a);
  if (!canBook(a, p)) return s.status(400).json({ error: 'ยังไม่เปิดให้จองคิว' });
  const { date, time } = q.body, info = bookInfo(p, a);
  const fail = error => s.status(400).json({ error });
  if (info.closed) return fail(info.closed);
  const day = info.days.find(x => x.d === date);
  if (!day) return fail('วันนี้เต็มแล้วหรือไม่เปิดรับ ลองเลือกวันอื่น');
  if (!/^\d\d:\d\d$/.test(time) || time < info.start || time > info.end) return fail(`เลือกเวลาระหว่าง ${info.start}–${info.end} น.`);
  const at = ts(date, time);
  if (!(at > Date.now())) return fail('เวลานี้ผ่านไปแล้ว');
  if (day.taken.some(t => Math.abs(ts(date, t) - at) < info.mins * 6e4)) return fail(`เวลานี้ชนกับคิวอื่น ต้องห่างกันอย่างน้อย ${info.mins} นาที`);
  a.slotAt = at;
  await save();
  await hook(hookUrl(p, 'book'), { content: `📅 ${a.name} (${a.discord}) จองสัมภาษณ์ ${p.title} — ${when(at)}` });
  s.json({ ok: 1 });
});

// ---------- admin ----------
app.post('/api/login', async (q, s) => {
  const { user, pass } = q.body || {};
  const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  if (ADMIN_PASS && eq(user, ADMIN_USER) && eq(pass, ADMIN_PASS)) {
    const secure = q.secure ? '; Secure' : '';
    s.setHeader('Set-Cookie', `adm=${mkToken()}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secure}`);
    return s.json({ ok: 1 });
  }
  await new Promise(r => setTimeout(r, 800));
  s.status(401).json({ error: 'bad login' });
});

const admin = m => (path, h) => on(m, '/api/admin' + path, (q, s) => auth(q, s, () => h(q, s)));
const A = { get: admin('GET'), post: admin('POST'), put: admin('PUT'), patch: admin('PATCH'), delete: admin('DELETE') };
A.get('/data', (q, s) => s.json(db));
A.put('/settings', async (q, s) => { db.settings = { siteName: String(q.body.siteName || '').slice(0, 80) || 'AbyssProject', webhook: String(q.body.webhook || ''), hooks: cleanHooks(q.body.hooks) }; await save(); s.json({ ok: 1 }); });
A.post('/test', async (q, s) => s.json({ sent: await hook(String(q.body?.url || db.settings.webhook), { content: '✅ ทดสอบ webhook จากหลังบ้านสำเร็จ' }) }));
A.post('/projects', async (q, s) => {
  const b = q.body; let p = db.projects.find(x => x.id === b.id);
  if (!p) { p = { id: id() }; db.projects.push(p); }
  Object.assign(p, {
    title: String(b.title || 'ไม่มีชื่อ'), description: String(b.description || ''), open: !!b.open, bookAny: !!b.bookAny, webhook: String(b.webhook || ''), hooks: cleanHooks(b.hooks), booking: cleanBooking(b.booking),
    criteria: (b.criteria || []).map(String).filter(Boolean),
    fields: (b.fields || []).map(f => ({ id: f.id || id(), label: String(f.label || ''), type: f.type || 'text', required: !!f.required, options: (f.options || []).map(String) }))
  });
  await save(); s.json(p);
});
A.delete('/projects/:id', async (q, s) => { db.projects = db.projects.filter(x => x.id !== q.params.id); db.apps = db.apps.filter(x => x.projectId !== q.params.id); await save(); s.json({ ok: 1 }); });
A.patch('/apps/:id', async (q, s) => {
  const a = db.apps.find(x => x.id === q.params.id); if (!a) return s.sendStatus(404);
  for (const k of ['status', 'notes', 'result', 'published', 'scores', 'slotAt']) if (k in q.body) a[k] = q.body[k];
  await save(); s.json(a);
});
A.delete('/apps/:id', async (q, s) => { db.apps = db.apps.filter(x => x.id !== q.params.id); await save(); s.json({ ok: 1 }); });
A.post('/apps/:id/discord', async (q, s) => {
  const a = db.apps.find(x => x.id === q.params.id); if (!a) return s.sendStatus(404);
  const p = projOf(a);
  Object.assign(a, { status: q.body.status || a.status, result: q.body.result ?? a.result, published: true });
  await save();
  const sent = await hook(hookUrl(p, 'result'), {
    content: `${mention(a.discord)}`,
    allowed_mentions: { parse: ['users'] },
    embeds: [{ title: `ผลการสมัคร: ${p.title}`, description: `**สถานะ:** ${ST[a.status]}\n\n${a.result || ''}`, color: a.status === 'passed' ? 0x5fd08a : a.status === 'failed' ? 0xef6b73 : 0xe9b44c }]
  });
  s.json({ sent });
});
// นำเข้าข้อมูลเดิมจาก Neon (แทนที่ข้อมูลปัจจุบันทั้งหมด)
A.post('/import', async (q, s) => {
  let d = Array.isArray(q.body) ? q.body[0] : q.body;
  d = d?.data ?? d;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch {} }
  if (!Array.isArray(d?.projects) || !Array.isArray(d?.apps)) return s.status(400).json({ error: 'ไฟล์ไม่ใช่ข้อมูลของเว็บนี้' });
  db = migrate({ projects: d.projects, apps: d.apps, settings: { ...db.settings, ...d.settings } });
  await save(); s.json({ ok: 1, apps: db.apps.length });
});


// ---------- Durable Object + Worker ----------
export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    storage = ctx.storage;
    ADMIN_USER = env.ADMIN_USER || 'admin';
    ADMIN_PASS = env.ADMIN_PASS || '';
    SECRET = env.SECRET || ADMIN_PASS + '-rp-secret';
    ctx.blockConcurrencyWhile(load);
  }
  async fetch(req) {
    const url = new URL(req.url);
    for (const r of routes) {
      const m = r.method === req.method && r.re.exec(url.pathname);
      if (!m) continue;
      const q = { params: m.groups || {}, headers: { cookie: req.headers.get('cookie') || '' }, secure: url.protocol === 'https:', body: {} };
      if (req.method !== 'GET' && req.method !== 'DELETE') q.body = await req.json().catch(() => ({})) || {};
      let code = 200, data = null;
      const headers = {};
      const s = {
        status: c => (code = c, s),
        json: d => { data = d; },
        sendStatus: c => { code = c; },
        setHeader: (k, v) => { headers[k] = v; }
      };
      try { await r.h(q, s); } catch (e) { console.error(e); return Response.json({ error: 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง' }, { status: 500 }); }
      return data === null ? new Response(null, { status: code, headers }) : Response.json(data, { status: code, headers });
    }
    return new Response('not found', { status: 404 });
  }
}

export default {
  fetch: (req, env) => env.STORE.get(env.STORE.idFromName('main')).fetch(req)
};

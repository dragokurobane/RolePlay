const express = require('express'), crypto = require('crypto'), fs = require('fs'), path = require('path');
const { ADMIN_USER = 'admin', ADMIN_PASS = 'changeme', DATABASE_URL, PORT = 3000 } = process.env;
const SECRET = process.env.SECRET || ADMIN_PASS + '-rp-secret';
const app = express();
app.use(express.json({ limit: '1mb' }));

// ---------- storage: Postgres (DATABASE_URL) หรือไฟล์ data.json ตอนรันในเครื่อง ----------
let db = { projects: [], apps: [], settings: { siteName: 'โปรเจคโรลเพลย์', webhook: '' } };
const FILE = path.join(__dirname, 'data.json');
let pool = null, chain = Promise.resolve();
async function load() {
  if (DATABASE_URL) {
    const { Pool } = require('pg');
    pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
    await pool.query('create table if not exists store(id int primary key, data jsonb)');
    const r = await pool.query('select data from store where id=1');
    if (r.rows[0]) db = r.rows[0].data;
  } else if (fs.existsSync(FILE)) db = JSON.parse(fs.readFileSync(FILE));
}
function save() {
  chain = chain.then(async () => {
    if (pool) await pool.query('insert into store(id,data) values(1,$1::jsonb) on conflict(id) do update set data=$1::jsonb', [JSON.stringify(db)]);
    else fs.writeFileSync(FILE, JSON.stringify(db));
  }).catch(e => console.error('save error', e));
  return chain;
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
const hookUrl = p => (p && p.webhook) || db.settings.webhook;
const mention = d => /^\d{15,25}$/.test(d) ? `<@${d}>` : `**${d}**`;
const ST = { pending: 'รอตรวจใบสมัคร', interview: 'รอสัมภาษณ์', passed: 'ผ่านการคัดเลือก', waitlist: 'อยู่ในรายชื่อสำรอง', failed: 'ไม่ผ่านการคัดเลือก' };
const when = t => new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'full', timeStyle: 'short' });
const findApp = c => db.apps.find(x => x.code === String(c || '').toUpperCase());
const projOf = a => db.projects.find(x => x.id === a.projectId) || { slots: [], fields: [] };
const canBook = (a, p) => a.status === 'interview' || (p.bookAny && a.status === 'pending');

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
  const a = { id: id(), code: code(), projectId, name: String(name).slice(0, 100), discord: String(discord).slice(0, 100), answers: clean, status: 'pending', scores: {}, notes: '', result: '', published: false, slotId: null, at: Date.now() };
  db.apps.push(a);
  await save();
  hook(hookUrl(p), { content: `📝 ใบสมัครใหม่ **${p.title}** — ${a.name} (${a.discord}) รหัส ${a.code}` });
  s.json({ code: a.code });
});

app.get('/api/status/:code', (q, s) => {
  const a = findApp(q.params.code);
  if (!a) return s.status(404).json({ error: 'ไม่พบรหัสใบสมัครนี้' });
  const p = projOf(a), slot = p.slots.find(x => x.id === a.slotId);
  const decided = ['passed', 'waitlist', 'failed'].includes(a.status);
  s.json({
    name: a.name, project: p.title,
    status: decided && !a.published ? 'hold' : a.status,
    slotAt: slot ? slot.at : null,
    result: a.published ? a.result : '',
    freeSlots: canBook(a, p) ? p.slots.filter(x => !x.appId && x.at > Date.now()).sort((x, y) => x.at - y.at).map(({ id, at }) => ({ id, at })) : []
  });
});

app.post('/api/book', async (q, s) => {
  const a = findApp(q.body.code);
  if (!a) return s.status(404).json({ error: 'ไม่พบรหัสใบสมัคร' });
  const p = projOf(a);
  if (!canBook(a, p)) return s.status(400).json({ error: 'ยังไม่เปิดให้จองคิว' });
  const sl = p.slots.find(x => x.id === q.body.slotId);
  if (!sl || sl.appId || sl.at < Date.now()) return s.status(400).json({ error: 'คิวนี้ถูกจองไปแล้ว ลองเลือกเวลาอื่น' });
  const old = p.slots.find(x => x.id === a.slotId);
  if (old) old.appId = null;
  sl.appId = a.id; a.slotId = sl.id;
  await save();
  hook(hookUrl(p), { content: `📅 ${a.name} (${a.discord}) จองสัมภาษณ์ ${p.title} — ${when(sl.at)}` });
  s.json({ ok: 1 });
});

// ---------- admin ----------
app.post('/api/login', async (q, s) => {
  const { user, pass } = q.body || {};
  const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  if (eq(user, ADMIN_USER) && eq(pass, ADMIN_PASS)) {
    const secure = q.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    s.setHeader('Set-Cookie', `adm=${mkToken()}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secure}`);
    return s.json({ ok: 1 });
  }
  await new Promise(r => setTimeout(r, 800));
  s.status(401).json({ error: 'bad login' });
});

const A = express.Router();
A.use(auth);
A.get('/data', (q, s) => s.json(db));
A.put('/settings', async (q, s) => { db.settings = { siteName: String(q.body.siteName || '').slice(0, 80) || 'โปรเจคโรลเพลย์', webhook: String(q.body.webhook || '') }; await save(); s.json({ ok: 1 }); });
A.post('/test', async (q, s) => s.json({ sent: await hook(db.settings.webhook, { content: '✅ ทดสอบ webhook จากหลังบ้านสำเร็จ' }) }));
A.post('/projects', async (q, s) => {
  const b = q.body; let p = db.projects.find(x => x.id === b.id);
  if (!p) { p = { id: id(), slots: [] }; db.projects.push(p); }
  Object.assign(p, {
    title: String(b.title || 'ไม่มีชื่อ'), description: String(b.description || ''), open: !!b.open, bookAny: !!b.bookAny, webhook: String(b.webhook || ''),
    criteria: (b.criteria || []).map(String).filter(Boolean),
    fields: (b.fields || []).map(f => ({ id: f.id || id(), label: String(f.label || ''), type: f.type || 'text', required: !!f.required, options: (f.options || []).map(String) }))
  });
  await save(); s.json(p);
});
A.delete('/projects/:id', async (q, s) => { db.projects = db.projects.filter(x => x.id !== q.params.id); db.apps = db.apps.filter(x => x.projectId !== q.params.id); await save(); s.json({ ok: 1 }); });
A.post('/projects/:id/slots', async (q, s) => {
  const p = db.projects.find(x => x.id === q.params.id); if (!p) return s.sendStatus(404);
  for (const at of q.body.ats || []) if (+at) p.slots.push({ id: id(), at: +at, appId: null });
  await save(); s.json({ ok: 1 });
});
A.delete('/projects/:id/slots/:sid', async (q, s) => {
  const p = db.projects.find(x => x.id === q.params.id); if (!p) return s.sendStatus(404);
  db.apps.forEach(a => { if (a.slotId === q.params.sid) a.slotId = null; });
  p.slots = p.slots.filter(x => x.id !== q.params.sid);
  await save(); s.json({ ok: 1 });
});
A.patch('/apps/:id', async (q, s) => {
  const a = db.apps.find(x => x.id === q.params.id); if (!a) return s.sendStatus(404);
  for (const k of ['status', 'notes', 'result', 'published', 'scores']) if (k in q.body) a[k] = q.body[k];
  await save(); s.json(a);
});
A.delete('/apps/:id', async (q, s) => {
  const a = db.apps.find(x => x.id === q.params.id);
  if (a) projOf(a).slots.forEach(x => { if (x.appId === a.id) x.appId = null; });
  db.apps = db.apps.filter(x => x.id !== q.params.id); await save(); s.json({ ok: 1 });
});
A.post('/apps/:id/discord', async (q, s) => {
  const a = db.apps.find(x => x.id === q.params.id); if (!a) return s.sendStatus(404);
  const p = projOf(a);
  Object.assign(a, { status: q.body.status || a.status, result: q.body.result ?? a.result, published: true });
  await save();
  const sent = await hook(hookUrl(p), {
    content: `${mention(a.discord)}`,
    allowed_mentions: { parse: ['users'] },
    embeds: [{ title: `ผลการสมัคร: ${p.title}`, description: `**สถานะ:** ${ST[a.status]}\n\n${a.result || ''}`, color: a.status === 'passed' ? 0x5fd08a : a.status === 'failed' ? 0xef6b73 : 0xe9b44c }]
  });
  s.json({ sent });
});
app.use('/api/admin', A);

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
load().then(() => app.listen(PORT, () => console.log('running on', PORT)));

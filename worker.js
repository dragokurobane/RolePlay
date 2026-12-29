import { DurableObject } from 'cloudflare:workers';
import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import * as bot from './bot.js';
import { embed, KINDS } from './public/messages.js';

let db, storage, ADMIN_USER, ADMIN_PASS, SECRET, saved = new Map();
let DISCORD_ID, DISCORD_SECRET, SESSION_KEY, BOT_TOKEN, PUBLIC_KEY;

// ---------- router เล็กๆ แทน express ----------
const routes = [];
const on = (method, path, h) => routes.push({ method, re: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), h });
const app = { get: (p, h) => on('GET', p, h), post: (p, h) => on('POST', p, h) };

// ---------- storage: Durable Object (ใบสมัครเก็บแยกคีย์ละคน) ----------
async function load() {
  // รูป banner (คีย์ b:) ไม่โหลดเข้า db และห้ามอยู่ใน saved ไม่งั้น save() จะลบทิ้ง
  const all = new Map([...await storage.get(['settings', 'projects']), ...await storage.list({ prefix: 'a:' })]);
  saved = new Map(all);
  db = { projects: [], apps: [], settings: { siteName: 'AbyssProject', webhook: '' } };
  for (const [k, v] of all) {
    if (k.startsWith('a:')) db.apps.push(JSON.parse(v));
    else db[k] = JSON.parse(v);
  }
  // ค่าเดิมที่ผูกบอทได้เซิร์ฟเวอร์เดียว
  const old = db.settings.bot;
  if (old?.guildId) db.settings.bot = { guilds: { [old.guildId]: { name: '', staffRole: old.staffRole || '', projects: [] } } };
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
const okToken = t => { if (!t || !ADMIN_PASS) return false; const [e, s] = t.split('.'); return +e > Date.now() && s && s.length === 64 && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(sign(e))); };
const cookies = r => Object.fromEntries((r.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(a => a[0]));
const auth = (q, s, n) => okToken(cookies(q).adm) ? n() : s.status(401).json({ error: 'unauthorized' });
const hook = async (url, body) => {
  if (!url) return false;
  try { return (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(2500) })).ok; } catch { return false; }
};
const hookUrl = (p, k) => p?.hooks?.[k] || p?.webhook || db.settings.hooks?.[k] || db.settings.webhook;
const cleanHooks = h => ({ apply: String(h?.apply || ''), book: String(h?.book || ''), result: String(h?.result || '') });
const NO_PING = { parse: [] };
const ST = { pending: 'รอตรวจใบสมัคร', interview: 'รอสัมภาษณ์', passed: 'ผ่านการคัดเลือก', waitlist: 'อยู่ในรายชื่อสำรอง', failed: 'ไม่ผ่านการคัดเลือก' };
const when = t => new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'full', timeStyle: 'short' });

const projOf = a => db.projects.find(x => x.id === a.projectId) || { fields: [] };
const canBook = (a, p) => a.status === 'interview' || (p.bookAny && a.status === 'pending');

// ---------- การแจ้งเตือน (ใช้ร่วมกันทั้งเว็บและบอท) ----------
// ping ได้เฉพาะเจ้าของใบสมัคร ชื่อที่กรอกมาจะ ping คนอื่นไม่ได้
const toApplicant = (a, card) => /^\d{15,25}$/.test(a.userId || '')
  ? { content: `<@${a.userId}>`, embeds: [card], allowed_mentions: { users: [a.userId] } }
  : { embeds: [card], allowed_mentions: NO_PING };
// ชื่อที่ผู้สมัครกรอกเองต้องไม่กลายเป็นลิงก์หรือการจัดรูปแบบในการ์ด
const plain = v => String(v || '').replace(/[\\`*_~|<>\[\]()#]/g, '\\$&');
const card = (kind, a, p, more) => embed(kind, db.settings.notify?.[kind], {
  name: plain(a.name), project: p.title, code: a.code, user: /^\d{15,25}$/.test(a.userId || '') ? `<@${a.userId}>` : plain(a.discord), ...more
});
const notifyApply = (p, a) => hook(hookUrl(p, 'apply'), { embeds: [card('apply', a, p)], allowed_mentions: NO_PING });
async function publish(a, status, result) {
  const p = projOf(a);
  Object.assign(a, { status: status || a.status, result: result ?? a.result, published: true });
  await save();
  const kind = ['passed', 'failed'].includes(a.status) ? a.status : 'other';
  return hook(hookUrl(p, 'result'), toApplicant(a, card(kind, a, p, { status: ST[a.status], note: String(a.result || '').slice(0, 1500) })));
}
async function createApp(p, u, name, answers = {}) {
  if (db.apps.some(x => x.projectId === p.id && x.userId === u.id)) return { status: 409, error: 'คุณสมัครโปรเจคนี้แล้ว ดูได้ที่คลังโปรเจค' };
  if (!String(name || '').trim()) return { status: 400, error: 'กรุณากรอกชื่อ' };
  const clean = {};
  for (const f of p.fields) {
    clean[f.id] = String(answers[f.id] ?? '').slice(0, 3000);
    if (f.required && !clean[f.id].trim()) return { status: 400, error: `กรุณากรอก "${f.label}"` };
  }
  const a = { id: id(), code: code(), projectId: p.id, userId: u.id, name: String(name).slice(0, 100), discord: u.username, answers: clean, status: 'pending', scores: {}, notes: '', result: '', published: false, slotAt: null, at: Date.now() };
  db.apps.push(a);
  await save();
  return { app: a };
}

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
    room: String(b.room || '').trim().slice(0, 80), late: num(b.late ?? 15),
    days: (b.days || []).map(Number), over: Object.fromEntries(Object.entries(b.over || {}).filter(([d]) => date(d)).map(([d, n]) => [d, num(n)]))
  };
}

// ---------- ล็อกอินด้วย Discord ----------
const hmac = v => crypto.createHmac('sha256', SESSION_KEY).update('user:' + v).digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const loginOn = () => !!(DISCORD_ID && DISCORD_SECRET);
const cookie = (q, name, value, age, path = '/') => `${name}=${value}; HttpOnly; SameSite=Lax; Path=${path}; Max-Age=${age}${q.secure ? '; Secure' : ''}`;
const redirect = (to, cookies = []) => {
  const headers = new Headers({ Location: to, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
};
// รับเฉพาะเส้นทางในเว็บเราเอง กันการพาไปเว็บอื่นหลังล็อกอิน
const safeNext = v => /^#\/[\w\/-]*$/.test(v || '') ? v : '#/';
const mkSession = u => { const v = Buffer.from(JSON.stringify(u)).toString('base64url'); return v + '.' + hmac(v); };
function readSession(q) {
  if (!loginOn()) return null;
  const [v, sig] = String(cookies(q).sess || '').split('.');
  if (!v || !sig || !same(sig, hmac(v))) return null;
  const u = JSON.parse(Buffer.from(v, 'base64url').toString());
  return u.exp > Date.now() ? u : null;
}
const member = h => (q, s) => {
  const u = readSession(q);
  return u ? h(q, s, u) : s.status(401).json({ error: 'กรุณาเข้าสู่ระบบด้วย Discord' });
};

app.get('/auth/discord', q => {
  if (!loginOn()) return redirect('/#/login-off');
  const state = crypto.randomBytes(16).toString('hex');
  const next = safeNext(q.url.searchParams.get('next'));
  const url = 'https://discord.com/oauth2/authorize?' + new URLSearchParams({
    response_type: 'code', client_id: DISCORD_ID, scope: 'identify', state, prompt: 'none',
    redirect_uri: q.url.origin + '/auth/discord/callback'
  });
  return redirect(url, [cookie(q, 'oauth', state + '|' + encodeURIComponent(next), 600, '/auth')]);
});

async function exchange(q, code) {
  const t = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(DISCORD_ID + ':' + DISCORD_SECRET).toString('base64') },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: q.url.origin + '/auth/discord/callback' })
  });
  if (t.ok) return t.json();
  console.error('discord token', t.status, await t.text());
  return null;
}

// ---------- เชื่อมบอท: กดจากหลังบ้าน เลือกเซิร์ฟเวอร์ใน Discord แล้วกลับมาเอง ----------
const botCookie = (q, value, age) => cookie(q, 'botlink', value, age, '/auth');

// ตั้ง Public Key และ Interactions Endpoint URL ให้เอง ไม่ทับ URL ที่ชี้ไปที่อื่นอยู่แล้ว
async function wireEndpoint(origin) {
  try {
    const url = origin + '/discord/interactions', info = await bot.appInfo(BOT_TOKEN);
    db.settings.botKey = info.verify_key;
    await save(); // ต้องบันทึกก่อน เพราะ Discord ยิงมาตรวจทันทีที่ตั้ง URL
    if (!info.interactions_endpoint_url) await bot.setEndpoint(BOT_TOKEN, url);
    return !info.interactions_endpoint_url || info.interactions_endpoint_url === url;
  } catch (e) { console.error(e); return false; }
}

async function connectBot(q) {
  const done = result => redirect('/admin#bot-' + result, [botCookie(q, '', 0)]);
  if (!okToken(cookies(q).adm)) return done('login');
  try {
    const code = q.url.searchParams.get('code');
    // เชื่อเซิร์ฟเวอร์จาก token response เท่านั้น ค่า guild_id ใน URL ปลอมได้
    const guild = code && (await exchange(q, code))?.guild;
    if (!guild?.id) return done('failed');
    const cfg = db.settings.bot ||= { guilds: {} };
    cfg.guilds[guild.id] = { staffRole: '', projects: [], ...cfg.guilds[guild.id], name: String(guild.name || '') };
    await save();
    const wired = await wireEndpoint(q.url.origin);
    try { await bot.register(BOT_TOKEN, DISCORD_ID, guild.id); } catch (e) { console.error(e); return done('commands'); }
    return done(wired ? 'ok' : 'endpoint');
  } catch (e) { console.error(e); return done('failed'); }
}

app.get('/auth/discord/callback', async q => {
  const link = cookies(q).botlink;
  if (link && same(link, q.url.searchParams.get('state'))) return connectBot(q);
  const [state, next = ''] = String(cookies(q).oauth || '').split('|');
  const clear = cookie(q, 'oauth', '', 0, '/auth');
  const code = q.url.searchParams.get('code');
  const failed = () => redirect('/#/login-failed', [clear]);
  if (!loginOn() || !code || !state || !same(state, q.url.searchParams.get('state'))) return failed();
  try {
    const t = await exchange(q, code);
    if (!t) return failed();
    const { access_token } = t;
    const r = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: 'Bearer ' + access_token } });
    if (!r.ok) { console.error('discord me', r.status); return failed(); }
    const d = await r.json();
    const avatar = d.avatar
      ? `https://cdn.discordapp.com/avatars/${d.id}/${d.avatar}.png?size=128`
      : `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(d.id) >> 22n) % 6n)}.png`;
    const sess = mkSession({ id: d.id, username: d.username, name: d.global_name || d.username, avatar, exp: Date.now() + 30 * 864e5 });
    return redirect('/' + safeNext(decodeURIComponent(next)), [clear, cookie(q, 'sess', sess, 30 * 86400)]);
  } catch (e) { console.error(e); return failed(); }
});

app.post('/auth/logout', q => new Response(null, { status: 204, headers: { 'Set-Cookie': cookie(q, 'sess', '', 0) } }));

// ---------- public ----------
const banner = p => p?.bannerAt ? `/api/banner/${p.id}?v=${p.bannerAt}` : '';

app.get('/api/me', (q, s) => {
  const u = readSession(q);
  s.json({ loginOn: loginOn(), user: u && { id: u.id, username: u.username, name: u.name, avatar: u.avatar } });
});

app.get('/api/projects', (q, s) => s.json({
  siteName: db.settings.siteName,
  projects: db.projects.filter(p => p.open).map(p => ({ id: p.id, title: p.title, description: p.description, fields: p.fields, banner: banner(p) }))
}));

app.get('/api/banner/:id', async (q, s) => {
  const img = await storage.get('b:' + q.params.id);
  if (!img) return s.sendStatus(404);
  return new Response(img.bytes, { headers: { 'Content-Type': img.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
});

// ---------- สมาชิก (ต้องล็อกอิน) ----------
// ส่งเฉพาะข้อมูลที่เจ้าของใบสมัครดูได้ — ห้ามส่ง notes / scores / ผลที่ยังไม่ประกาศ
function mine(a) {
  const p = projOf(a);
  const decided = ['passed', 'waitlist', 'failed'].includes(a.status);
  const roleField = p.fields.find(f => f.label.includes('บทบาท'));
  return {
    id: a.id, code: a.code, projectId: a.projectId, project: p.title || '(โปรเจคถูกลบ)', banner: banner(p), at: a.at,
    name: a.name, role: roleField ? a.answers[roleField.id] || '' : null,
    answers: p.fields.map(f => ({ label: f.label, value: a.answers[f.id] || '' })),
    status: decided && !a.published ? 'hold' : a.status,
    slotAt: a.slotAt || null,
    result: a.published ? a.result : '',
    booking: canBook(a, p) ? bookInfo(p, a) : null
  };
}

app.get('/api/me/apps', member((q, s, u) => s.json(db.apps.filter(a => a.userId === u.id).sort((x, y) => y.at - x.at).map(mine))));

app.post('/api/apply', member(async (q, s, u) => {
  const { projectId, name, answers = {} } = q.body;
  const p = db.projects.find(x => x.id === projectId && x.open);
  if (!p) return s.status(400).json({ error: 'โปรเจคนี้ปิดรับสมัครแล้ว' });
  const made = await createApp(p, u, name, answers);
  if (made.error) return s.status(made.status).json({ error: made.error });
  await notifyApply(p, made.app);
  s.json({ id: made.app.id });
}));

// ผูกใบสมัครที่สมัครไว้ก่อนมีระบบล็อกอิน เข้ากับบัญชี Discord
app.post('/api/book', member(async (q, s, u) => {
  const a = db.apps.find(x => x.id === q.body.appId && x.userId === u.id);
  if (!a) return s.status(404).json({ error: 'ไม่พบใบสมัคร' });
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
  const room = p.booking.room, clock = (t, o) => new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', ...o }) + ' น.';
  await hook(hookUrl(p, 'book'), toApplicant(a, card('book', a, p, {
    channel: /^\d{15,25}$/.test(room) ? `<#${room}>` : room || 'รอทีมงานแจ้ง',
    time: clock(at, { dateStyle: 'medium', timeStyle: 'short' }), deadline: clock(at + (p.booking.late ?? 15) * 6e4, { timeStyle: 'short' })
  })));
  s.json({ ok: 1 });
}));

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

const BAD_IMAGE = 'ใช้รูป JPG, PNG หรือ WebP ขนาดไม่เกิน 900 KB';
function readImage(data) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data);
  const bytes = m && new Uint8Array(Buffer.from(m[2], 'base64'));
  return bytes && bytes.length <= 900_000 ? { type: m[1], bytes } : null;
}
const admin = m => (path, h) => on(m, '/api/admin' + path, (q, s) => auth(q, s, () => h(q, s)));
const A = { get: admin('GET'), post: admin('POST'), put: admin('PUT'), patch: admin('PATCH'), delete: admin('DELETE') };
A.get('/data', (q, s) => s.json({ ...db, botEnv: { appId: DISCORD_ID, secret: !!DISCORD_SECRET, token: !!BOT_TOKEN } }));
A.put('/settings', async (q, s) => { db.settings = { ...db.settings, siteName: String(q.body.siteName || '').slice(0, 80) || 'AbyssProject', webhook: String(q.body.webhook || ''), hooks: cleanHooks(q.body.hooks) }; await save(); s.json({ ok: 1 }); });
A.get('/bot/connect', q => {
  if (!loginOn() || !BOT_TOKEN) return redirect('/admin#bot-missing');
  const state = crypto.randomBytes(16).toString('hex');
  return redirect('https://discord.com/oauth2/authorize?' + new URLSearchParams({
    // ขอ identify ด้วยเพื่อให้เป็น code grant เต็ม จะได้ข้อมูลเซิร์ฟเวอร์ที่ Discord ยืนยันแล้วกลับมา
    response_type: 'code', client_id: DISCORD_ID, scope: 'bot applications.commands identify', permissions: '536923136', state,
    redirect_uri: q.url.origin + '/auth/discord/callback'
  }), [botCookie(q, state, 600)]);
});
const snowflake = v => /^\d{15,25}$/.test(v);
const guildOf = gid => snowflake(gid) ? db.settings.bot?.guilds?.[gid] : null;
A.put('/bot/:guild', async (q, s) => {
  const g = guildOf(q.params.guild), role = String(q.body.staffRole || '').trim();
  if (!g) return s.status(404).json({ error: 'ไม่พบเซิร์ฟเวอร์นี้' });
  if (role && !snowflake(role)) return s.status(400).json({ error: 'Role ID ต้องเป็นตัวเลข 15-25 หลัก' });
  const wanted = Array.isArray(q.body.projects) ? q.body.projects : [];
  const picked = db.projects.map(p => p.id).filter(x => wanted.includes(x));
  if (wanted.length && !picked.length) return s.status(400).json({ error: 'ไม่พบโปรเจคที่เลือก โหลดหน้าใหม่แล้วลองอีกครั้ง' }); // ว่าง = ทุกโปรเจค ห้ามกว้างขึ้นเอง
  Object.assign(g, { staffRole: role, projects: picked });
  await save();
  try { await bot.register(BOT_TOKEN, DISCORD_ID, q.params.guild); }
  catch (e) { console.error(e); return s.status(400).json({ error: 'บันทึกแล้ว แต่ติดตั้งคำสั่งไม่สำเร็จ ตรวจว่าบอทยังอยู่ในเซิร์ฟเวอร์' }); }
  s.json({ ok: 1 });
});
A.delete('/bot/:guild', async (q, s) => {
  if (!guildOf(q.params.guild)) return s.status(404).json({ error: 'ไม่พบเซิร์ฟเวอร์นี้' });
  delete db.settings.bot.guilds[q.params.guild];
  await save();
  await bot.register(BOT_TOKEN, DISCORD_ID, q.params.guild, []).catch(e => console.error(e)); // เตะบอทออกไปแล้วจะลบคำสั่งไม่ได้ ไม่เป็นไร
  s.json({ ok: 1 });
});
// shortcut: รูปเก่าที่ถูกเปลี่ยนยังค้างใน storage (ข้อความเก่าใน Discord ยังอ้างถึง) ลบเมื่อพื้นที่เริ่มเป็นปัญหา
A.post('/image', async (q, s) => {
  const img = readImage(String(q.body.data || ''));
  if (!img) return s.status(400).json({ error: BAD_IMAGE });
  const key = 'n' + id();
  await storage.put('b:' + key, img);
  s.json({ path: '/api/banner/' + key });
});
A.put('/notify', async (q, s) => {
  const web = v => { try { return ['https:', 'http:'].includes(new URL(v).protocol) ? new URL(v).href : ''; } catch { return ''; } };
  db.settings.notify = Object.fromEntries(Object.keys(KINDS).map(k => {
    const t = q.body[k] || {}, body = String(t.body || '').slice(0, 4000);
    return [k, {
      title: String(t.title ?? '').slice(0, 256), ...(body.trim() && { body }), image: web(t.image), footer: String(t.footer || '').slice(0, 200),
      ...(/^[0-9a-f]{6}$/i.test(t.color) && { color: t.color })
    }];
  }));
  await save(); s.json({ ok: 1 });
});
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
A.post('/projects/:id/banner', async (q, s) => {
  const p = db.projects.find(x => x.id === q.params.id); if (!p) return s.sendStatus(404);
  const data = String(q.body.data || '');
  if (!data) { await storage.delete('b:' + p.id); delete p.bannerAt; await save(); return s.json({ ok: 1 }); }
  const img = readImage(data);
  if (!img) return s.status(400).json({ error: BAD_IMAGE });
  await storage.put('b:' + p.id, img);
  p.bannerAt = Date.now();
  await save(); s.json({ ok: 1 });
});
A.delete('/projects/:id', async (q, s) => { await storage.delete('b:' + q.params.id); db.projects = db.projects.filter(x => x.id !== q.params.id); db.apps = db.apps.filter(x => x.projectId !== q.params.id); await save(); s.json({ ok: 1 }); });
A.patch('/apps/:id', async (q, s) => {
  const a = db.apps.find(x => x.id === q.params.id); if (!a) return s.sendStatus(404);
  for (const k of ['status', 'notes', 'result', 'published', 'scores', 'slotAt']) if (k in q.body) a[k] = q.body[k];
  await save(); s.json(a);
});
A.delete('/apps/:id', async (q, s) => { db.apps = db.apps.filter(x => x.id !== q.params.id); await save(); s.json({ ok: 1 }); });
A.post('/apps/:id/discord', async (q, s) => {
  const a = db.apps.find(x => x.id === q.params.id); if (!a) return s.sendStatus(404);
  s.json({ sent: await publish(a, q.body.status, q.body.result) });
});
// ---------- Durable Object + Worker ----------
export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    storage = ctx.storage;
    ADMIN_USER = env.ADMIN_USER || 'admin';
    ADMIN_PASS = env.ADMIN_PASS || '';
    SECRET = env.SECRET || ADMIN_PASS + '-rp-secret';
    DISCORD_ID = env.DISCORD_CLIENT_ID || '';
    DISCORD_SECRET = env.DISCORD_CLIENT_SECRET || '';
    SESSION_KEY = env.SECRET || DISCORD_SECRET;
    BOT_TOKEN = env.DISCORD_BOT_TOKEN || '';
    PUBLIC_KEY = env.DISCORD_PUBLIC_KEY || '';
    ctx.blockConcurrencyWhile(load);
  }
  async interaction(req, url) {
    const body = await req.text();
    if (!await bot.verify(PUBLIC_KEY || db.settings.botKey, req.headers, body)) return new Response('bad signature', { status: 401 });
    const i = JSON.parse(body);
    try {
      return Response.json(await bot.handle(i, {
        db, save, storage, createApp, notifyApply, publish, mine,
        origin: url.origin, token: BOT_TOKEN, appId: DISCORD_ID, waitUntil: p => this.ctx.waitUntil(p)
      }));
    } catch (e) {
      console.error(e);
      return Response.json({ type: 4, data: { content: 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง', flags: 64 } });
    }
  }
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/discord/interactions' && req.method === 'POST') return this.interaction(req, url);
    for (const r of routes) {
      const m = r.method === req.method && r.re.exec(url.pathname);
      if (!m) continue;
      const q = { url, params: m.groups || {}, headers: { cookie: req.headers.get('cookie') || '' }, secure: url.protocol === 'https:', body: {} };
      if (req.method !== 'GET' && req.method !== 'DELETE') q.body = await req.json().catch(() => ({})) || {};
      let code = 200, data = null;
      const headers = {};
      const s = {
        status: c => (code = c, s),
        json: d => { data = d; },
        sendStatus: c => { code = c; },
        setHeader: (k, v) => { headers[k] = v; }
      };
      let out;
      try { out = await r.h(q, s); } catch (e) { console.error(e); return Response.json({ error: 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง' }, { status: 500 }); }
      if (out instanceof Response) return out;
      return data === null ? new Response(null, { status: code, headers }) : Response.json(data, { status: code, headers });
    }
    return new Response('not found', { status: 404 });
  }
}

export default {
  fetch: (req, env) => env.STORE.get(env.STORE.idFromName('main')).fetch(req)
};

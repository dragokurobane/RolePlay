// บอท Discord แบบ HTTP Interactions: Discord ยิงมาที่ /discord/interactions ไม่ต้องมีเครื่องรันบอทค้างไว้
import { Buffer } from 'node:buffer';

const API = 'https://discord.com/api/v10';
const PICK = ['select', 'radio', 'checkbox'];
const ST = { pending: 'รอตรวจใบสมัคร', interview: 'รอสัมภาษณ์', hold: 'รอประกาศผล', passed: 'ผ่าน', waitlist: 'สำรอง', failed: 'ไม่ผ่าน' };
const DECIDED = ['passed', 'waitlist', 'failed'];
const KINDS = { apply: 'ใบสมัครใหม่', book: 'นัดสัมภาษณ์', result: 'ประกาศผล', all: 'ทุกการแจ้งเตือน', room: 'ช่องสัมภาษณ์ (ที่แสดงในข้อความนัด)' };

const cut = (s, n) => { s = String(s ?? ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const when = t => t ? new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' }) : '-';
const row = (...components) => ({ type: 1, components });
const btn = (custom_id, label, style = 2) => ({ type: 2, style, custom_id, label });
const link = (url, label) => ({ type: 2, style: 5, url, label });
const select = (custom_id, placeholder, options) => row({ type: 3, custom_id, placeholder, options });
const option = (value, label, description) => ({ value, label: cut(label, 100) || '-', ...(description && { description: cut(description, 100) }) });
const labelled = (label, component) => ({ type: 18, label: cut(label, 45) || '-', ...(label.length > 45 && { description: cut(label, 100) }), component });
const textInput = (custom_id, style, required, value, max_length) => ({ type: 4, custom_id, style, required, max_length, ...(value !== '' && value != null && { value: cut(value, max_length) }) });
const modal = (custom_id, title, components) => ({ type: 9, data: { custom_id, title: cut(title, 45), components } });
const pages = items => Array.from({ length: Math.ceil(items.length / 5) || 1 }, (_, i) => items.slice(i * 5, i * 5 + 5)); // ฟอร์มป๊อปอัปได้ครั้งละ 5 ช่อง
const submitted = i => Object.fromEntries(i.data.components.map(x => x.component || x.components[0]).map(f => [f.custom_id, f.values ?? f.value]));

// ตอบแบบเห็นคนเดียว: ถ้ากดจากข้อความที่เห็นคนเดียวอยู่แล้วให้แก้ข้อความเดิม
const say = (i, content, components = []) => ({ type: i.message?.flags & 64 ? 7 : 4, data: { content: cut(content, 2000), components, embeds: [], flags: 64, allowed_mentions: { parse: [] } } });

export async function verify(publicKey, headers, body) {
  const sig = headers.get('x-signature-ed25519'), time = headers.get('x-signature-timestamp');
  if (!publicKey || !time || !/^[0-9a-f]{128}$/i.test(sig || '')) return false;
  try {
    const key = await crypto.subtle.importKey('raw', Buffer.from(publicKey, 'hex'), { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, Buffer.from(sig, 'hex'), Buffer.from(time + body));
  } catch { return false; }
}

async function rest(token, method, path, body) {
  const form = body instanceof FormData;
  const r = await fetch(API + path, {
    method, body: form ? body : body && JSON.stringify(body), signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bot ' + token, 'User-Agent': 'DiscordBot (rp-recruit, 1.0)', ...(!form && { 'Content-Type': 'application/json' }) }
  });
  if (!r.ok) throw new Error(`discord ${method} ${path} ${r.status} ${await r.text()}`);
  return r.json();
}

const COMMANDS = [
  {
    name: 'panel', description: 'ออกแบบข้อความการ์ด แล้วส่งไปห้องที่เลือก', default_member_permissions: '32', options: [
      { type: 7, name: 'channel', description: 'ห้องที่จะแสดง', required: true, channel_types: [0, 5] },
      { type: 3, name: 'buttons', description: 'ปุ่มใต้ข้อความ (ไม่เลือก = ไม่มีปุ่ม)', choices: [{ name: 'ไม่มีปุ่ม', value: 'none' }, { name: 'รับสมัคร', value: 'apply' }, { name: 'ทีมงาน', value: 'staff' }] },
      { type: 6, name: 'user', description: 'สมาชิกที่จะใส่แทน {user} ในข้อความ' },
      { type: 11, name: 'image', description: 'แนบรูปใต้ข้อความ' }]
  },
  { name: 'admin', description: 'เมนูทีมงาน: ให้คะแนน ตั้งห้องแจ้งเตือน เปิดหลังบ้าน' }
];
export const register = (token, appId, guildId, commands = COMMANDS) => rest(token, 'PUT', `/applications/${appId}/guilds/${guildId}/commands`, commands);
export const appInfo = token => rest(token, 'GET', '/applications/@me');
export const setEndpoint = (token, url) => rest(token, 'PATCH', '/applications/@me', { interactions_endpoint_url: url });

const staffButtons = origin => [row(btn('sc:list', '📝 ให้คะแนนสัมภาษณ์', 1), btn('wh:list', '🔔 ตั้งห้องแจ้งเตือน'), link(origin + '/admin', 'เปิดหลังบ้าน'))];

export async function handle(i, c) {
  if (i.type === 1) return { type: 1 };
  const { db } = c, cfg = db.settings.bot?.guilds?.[i.guild_id];
  // ใครก็เชิญบอทไปเซิร์ฟตัวเองได้ จึงใช้ได้เฉพาะเซิร์ฟเวอร์ที่แอดมินกดเชื่อมจากหลังบ้าน
  if (!cfg) return say(i, 'บอทยังไม่ได้ตั้งค่าให้ใช้ในเซิร์ฟเวอร์นี้ (หลังบ้าน → ตั้งค่า → บอท Discord)');
  const manager = (BigInt(i.member?.permissions || 0) & 0x28n) !== 0n; // Administrator | Manage Server
  const staff = manager || !!(cfg.staffRole && i.member?.roles?.includes(cfg.staffRole));
  const user = i.member.user;
  // เซิร์ฟเวอร์ที่จำกัดโปรเจคจะเห็นและแตะได้เฉพาะโปรเจคของตัวเอง
  const all = !cfg.projects?.length, inScope = id => all || cfg.projects.includes(id);
  c = { ...c, all, inScope, projects: db.projects.filter(p => inScope(p.id)) };

  if (i.type === 2) {
    if (i.data.name === 'admin') return staff ? say(i, '**เมนูทีมงาน**', staffButtons(c.origin)) : say(i, 'เมนูนี้สำหรับทีมงานเท่านั้น');
    return manager ? startCard(i, c) : say(i, 'ต้องมีสิทธิ์ Manage Server');
  }

  const [area, act, a1, a2] = i.data.custom_id.split(':');
  const value = i.data.values?.[0];
  if (area === 'em') return manager ? editCard(i, c, act, a1, a2) : say(i, 'ต้องมีสิทธิ์ Manage Server');
  if (area === 'ap') return apply(i, c, user, act, a1, a2, value);
  if (area === 'sc') return staff ? score(i, c, act, a1, a2, value) : say(i, 'เฉพาะทีมงานเท่านั้น');
  if (area === 'wh') return manager ? rooms(i, c, act, a1, a2, value) : say(i, 'การตั้งห้องต้องมีสิทธิ์ Manage Server');
  return say(i, 'ปุ่มนี้ใช้ไม่ได้แล้ว');
}

// ---------- ข้อความการ์ด (/panel) ----------
const panelButtons = (type, origin) => type === 'apply' ? [row(btn('ap:list', '📩 สมัครในดิส', 1), btn('ap:my', '📋 ใบสมัครของฉัน'), link(origin + '/', 'เข้าเว็บสมัคร'))]
  : type === 'staff' ? staffButtons(origin) : [];
const defaults = (type, site) => ({
  none: { title: `Goodbye ${site}`, body: 'goodbye : {user}\n\n**ลาก่อน**\n\n**ไว้เจอกันใหม่นะ ขอให้เดินทางปลอดภัย\nหวังว่าที่อื่นจะดีกว่าที่นี่นะ**\n\nขอให้ปลอดภัย' },
  apply: { title: `รับสมัคร ${site}`, body: 'กดปุ่มด้านล่างเพื่อสมัครหรือเช็คสถานะ' },
  staff: { title: `ทีมงาน ${site}`, body: 'ให้คะแนน ตั้งห้องแจ้งเตือน และเปิดหลังบ้าน' }
})[type];
const httpsUrl = v => { try { return new URL(v).protocol === 'https:' ? v : ''; } catch { return ''; } };

function embedOf(d, image) {
  const text = d.body.replaceAll('{user}', d.user ? `<@${d.user}>` : '');
  return {
    ...(d.title && { title: d.title }), description: cut(text, 4096), color: parseInt(d.color || 'c8323f', 16), timestamp: new Date().toISOString(),
    ...(image && { image: { url: image } }), ...(d.footer && { footer: { text: d.footer } })
  };
}

const cardForm = (type, d) => modal(`em:save:${type}`, 'ออกแบบข้อความ', [
  labelled('หัวข้อ', textInput('title', 1, false, d.title, 256)),
  labelled('ข้อความ ({user} = สมาชิกที่เลือก)', textInput('body', 2, true, d.body, 4000)),
  labelled('ลิงก์รูปภาพ (ถ้าไม่ได้แนบรูป)', textInput('image', 1, false, d.image, 500)),
  labelled('ข้อความท้ายการ์ด', textInput('footer', 1, false, d.footer, 200)),
  labelled('สีแถบข้าง เช่น #c8323f', textInput('color', 1, false, d.color && '#' + d.color, 7))
]);

function preview(i, type, d, warning = '') {
  return {
    type: i.message?.flags & 64 ? 7 : 4, data: {
      flags: 64, allowed_mentions: { parse: [] }, embeds: [embedOf(d, d.upload?.url || d.image)],
      content: [`**พรีวิว** → จะส่งไปที่ <#${d.channel}>`, type !== 'none' && `มีปุ่มชุด${type === 'apply' ? 'รับสมัคร' : 'ทีมงาน'}`,
        !d.user && d.body.includes('{user}') && '⚠️ ยังไม่ได้เลือก user ใน /panel ตรง {user} จะว่าง', warning].filter(Boolean).join('\n'),
      components: [row(btn(`em:send:${type}:${d.n}`, 'ส่งเลย', 3), btn(`em:edit:${type}:${d.n}`, 'แก้ไข', 1), btn(`em:cancel:${type}:${d.n}`, 'ยกเลิก'))]
    }
  };
}

// ข้อความล่าสุดของแต่ละชุดปุ่มถูกจำไว้ ครั้งหน้าเปิดมาแก้ต่อได้เลย
const draftKey = (i, type) => `e:${i.guild_id}:${i.member.user.id}:${type}`;
async function startCard(i, c) {
  const args = Object.fromEntries((i.data.options || []).map(o => [o.name, o.value]));
  const type = ['apply', 'staff'].includes(args.buttons) ? args.buttons : 'none';
  const file = args.image && i.data.resolved.attachments[args.image];
  if (file && !/^image\/(png|jpeg|gif|webp)$/.test(file.content_type || '')) return say(i, 'ไฟล์แนบต้องเป็นรูป PNG, JPG, GIF หรือ WebP');
  const key = draftKey(i, type);
  const d = {
    ...defaults(type, c.db.settings.siteName), image: '', footer: '', color: '', ...await c.storage.get(key) || await c.storage.get(`e:${i.member.user.id}:${type}`), // คีย์หลังคือของเดิมก่อนมีหลายเซิร์ฟ
    n: i.id, channel: args.channel, user: args.user || '', upload: file ? { url: file.url, type: file.content_type } : null
  };
  await c.storage.put(key, d);
  return cardForm(type, d);
}

async function editCard(i, c, act, type, n) {
  const key = draftKey(i, type), d = await c.storage.get(key);
  if (!d || (act !== 'save' && d.n !== n)) return say(i, 'พรีวิวนี้ใช้ไม่ได้แล้ว พิมพ์ /panel ใหม่');
  if (act === 'cancel') return say(i, 'ยกเลิกแล้ว');
  if (act === 'edit') return cardForm(type, d);
  if (act === 'save') {
    const got = submitted(i), typed = String(got.image || '').trim(), color = String(got.color || '').trim().replace('#', '');
    const okColor = /^[0-9a-f]{6}$/i.test(color);
    Object.assign(d, { title: String(got.title || '').trim(), body: String(got.body || ''), footer: String(got.footer || '').trim(), image: httpsUrl(typed), color: okColor ? color : '', n: d.n || i.id });
    await c.storage.put(key, d);
    return preview(i, type, d, [typed && !d.image && '⚠️ ลิงก์รูปต้องขึ้นต้นด้วย https:// (ยังไม่ใส่รูป)', color && !okColor && '⚠️ รหัสสีไม่ถูกต้อง ใช้สีเดิมของเว็บ'].filter(Boolean).join('\n'));
  }
  // ล้าง n ก่อนส่ง กันกดซ้ำได้สองข้อความ
  await c.storage.put(key, { ...d, n: null });
  c.waitUntil(sendCard(i, c, type, d));
  return { type: 6 }; // ดาวน์โหลด+อัปโหลดรูปอาจเกิน 3 วินาที จึงตอบรับก่อนแล้วค่อยแก้ข้อความ
}

async function sendCard(i, c, type, d) {
  let done;
  try {
    const payload = { allowed_mentions: { parse: [] }, components: panelButtons(type, c.origin) };
    let body = { ...payload, embeds: [embedOf(d, d.image)] };
    if (d.upload) {
      // ลิงก์ไฟล์แนบของ Discord หมดอายุได้ จึงอัปโหลดรูปไปกับข้อความเลย
      const r = await fetch(d.upload.url);
      if (!r.ok) throw new Error('attachment ' + r.status);
      const name = 'image.' + d.upload.type.split('/')[1];
      body = new FormData();
      body.append('payload_json', JSON.stringify({ ...payload, embeds: [embedOf(d, 'attachment://' + name)] }));
      body.append('files[0]', await r.blob(), name);
    }
    await rest(c.token, 'POST', `/channels/${d.channel}/messages`, body);
    done = { content: `✅ ส่งไปที่ <#${d.channel}> แล้ว`, embeds: [], components: [] };
  } catch (e) {
    console.error(e);
    await c.storage.put(draftKey(i, type), d);
    done = { content: `⚠️ ส่งไม่สำเร็จ ตรวจว่าบอทเห็นห้อง <#${d.channel}> และมีสิทธิ์ Send Messages, Embed Links, Attach Files แล้วกดส่งอีกครั้ง` };
  }
  await rest(c.token, 'PATCH', `/webhooks/${c.appId}/${i.token}/messages/@original`, done).catch(e => console.error(e));
}

// ---------- ผู้สมัคร ----------
const formItems = p => [{ id: 'name', label: 'ชื่อ', type: 'text', required: true }, ...p.fields];
const choices = f => [...new Set(f.options.map(o => o.trim()).filter(Boolean))];
const fitsDiscord = p => p.fields.every(f => !PICK.includes(f.type) || (choices(f).length >= 1 && choices(f).length <= 25));

function formField(f, prev) {
  if (PICK.includes(f.type)) {
    const list = choices(f), many = f.type === 'checkbox';
    return labelled(f.label, {
      type: 3, custom_id: f.id, required: f.required, min_values: f.required ? 1 : 0, max_values: many ? list.length : 1,
      options: list.map((o, n) => ({ ...option(String(n), o), default: !!prev?.includes(o) }))
    });
  }
  const long = f.type === 'textarea';
  return labelled(f.label, textInput(f.id, long ? 2 : 1, f.required, prev, f.id === 'name' ? 100 : f.type === 'number' ? 20 : 3000));
}

async function apply(i, c, user, act, pid, page, value) {
  const { db } = c;
  if (act === 'my') {
    const list = db.apps.filter(a => a.userId === user.id && c.inScope(a.projectId)).sort((x, y) => y.at - x.at).map(c.mine);
    const text = list.map(a => `**${a.project}** — ${ST[a.status]}${a.slotAt ? `\nนัดสัมภาษณ์ ${when(a.slotAt)}` : ''}${a.result ? '\n' + cut(a.result, 300) : ''}`).join('\n\n');
    const canBook = list.some(a => a.booking && !a.booking.closed && !a.slotAt);
    return say(i, text || 'ยังไม่มีใบสมัคร', [row(...(canBook ? [link(c.origin + '/#/interview', 'จองคิวสัมภาษณ์')] : []), link(c.origin + '/#/library', 'ดูบนเว็บ'))]);
  }
  if (act === 'list') {
    const open = c.projects.filter(p => p.open).slice(0, 25);
    return open.length ? say(i, 'เลือกโปรเจคที่จะสมัคร', [select('ap:p', 'เลือกโปรเจค', open.map(p => option(p.id, p.title, p.description)))]) : say(i, 'ตอนนี้ยังไม่มีโปรเจคที่เปิดรับสมัคร');
  }
  const id = act === 'p' ? value : pid;
  const p = c.projects.find(x => x.id === id && x.open);
  if (!p) return say(i, 'โปรเจคนี้ปิดรับสมัครแล้ว');
  if (db.apps.some(a => a.projectId === p.id && a.userId === user.id)) return say(i, 'คุณสมัครโปรเจคนี้แล้ว', [row(btn('ap:my', 'ดูสถานะ'))]);
  const web = link(`${c.origin}/#/p/${p.id}`, 'สมัครบนเว็บ');
  if (!fitsDiscord(p)) return say(i, `**${p.title}** มีคำถามที่ตัวเลือกเยอะเกินกว่าฟอร์มใน Discord กรุณาสมัครบนเว็บ`, [row(web)]);
  if (act === 'p') return say(i, `**${p.title}**\n${cut(p.description, 1800)}`, [row(btn(`ap:m:${p.id}:0`, 'กรอกใบสมัคร', 1), web)]);

  const all = pages(formItems(p)), n = Math.min(+page || 0, all.length - 1);
  const key = `d:${user.id}:${p.id}`, draft = await c.storage.get(key) || {};
  if (act === 'm') return modal(`ap:s:${p.id}:${n}`, all.length > 1 ? `${cut(p.title, 36)} (${n + 1}/${all.length})` : p.title, all[n].map(f => formField(f, draft[f.id])));

  // act === 's' : รับคำตอบหนึ่งหน้า
  const got = submitted(i);
  for (const f of all[n]) draft[f.id] = PICK.includes(f.type) ? (got[f.id] || []).map(k => choices(f)[k]).filter(Boolean) : String(got[f.id] ?? '').trim();
  await c.storage.put(key, draft);
  const bad = all[n].find(f => f.type === 'number' && draft[f.id] && !Number.isFinite(Number(draft[f.id])));
  if (bad) return say(i, `"${bad.label}" ต้องเป็นตัวเลข`, [row(btn(`ap:m:${p.id}:${n}`, 'แก้ไข', 1))]);
  if (n + 1 < all.length) return say(i, `บันทึกหน้า ${n + 1}/${all.length} แล้ว`, [row(btn(`ap:m:${p.id}:${n + 1}`, 'กรอกหน้าถัดไป', 1), btn(`ap:m:${p.id}:${n}`, 'แก้หน้านี้'))]);
  const answers = Object.fromEntries(p.fields.map(f => [f.id, [draft[f.id] ?? ''].flat().join(', ')]));
  const made = await c.createApp(p, user, draft.name, answers);
  if (made.error) return say(i, made.error, [row(btn(`ap:m:${p.id}:0`, 'กรอกใหม่', 1))]);
  await c.storage.delete(key);
  c.waitUntil(c.notifyApply(p, made.app));
  return say(i, `✅ ส่งใบสมัคร **${p.title}** แล้ว\nรหัสใบสมัคร ${made.app.code}`, [row(btn('ap:my', 'ดูสถานะ'), link(c.origin + '/#/library', 'ดูบนเว็บ'))]);
}

// ---------- ทีมงาน: ให้คะแนนและประกาศผล ----------
const total = a => Object.values(a.scores || {}).reduce((s, v) => s + (+v || 0), 0);

function applicantList(i, c, pid, page) {
  const list = c.db.apps.filter(a => a.projectId === pid && c.inScope(pid))
    .sort((x, y) => DECIDED.includes(x.status) - DECIDED.includes(y.status) || (x.slotAt || Infinity) - (y.slotAt || Infinity) || x.at - y.at);
  if (!list.length) return say(i, 'โปรเจคนี้ยังไม่มีผู้สมัคร', [row(btn('sc:list', 'กลับ'))]);
  const last = Math.ceil(list.length / 25) - 1, n = Math.max(0, Math.min(+page || 0, last));
  return say(i, `เลือกผู้สมัคร (${list.length} คน)`, [
    select('sc:a', 'เลือกผู้สมัคร', list.slice(n * 25, n * 25 + 25).map(a => option(a.id, a.name, `${ST[a.status]} · ${a.slotAt ? 'นัด ' + when(a.slotAt) : a.discord}`))),
    row(btn('sc:list', 'กลับ'), ...(n > 0 ? [btn(`sc:pg:${pid}:${n - 1}`, '◀ ก่อนหน้า')] : []), ...(n < last ? [btn(`sc:pg:${pid}:${n + 1}`, 'ถัดไป ▶')] : []))
  ]);
}

function card(i, c, a, note = '') {
  const p = c.db.projects.find(x => x.id === a.projectId) || { fields: [], criteria: [] };
  const scores = Object.entries(a.scores || {}).map(([k, v]) => `${k} ${v}`).join(', ');
  const text = [note, `**${a.name}** (${a.discord}) · รหัส ${a.code}`, `สถานะ: ${ST[a.status]} · นัด: ${when(a.slotAt)}`,
    `คะแนนรวม: ${total(a)}${scores ? ` (${scores})` : ''}`, a.notes && `โน้ต: ${cut(a.notes, 300)}`, '',
    ...p.fields.map(f => `**${f.label}**: ${cut(a.answers[f.id] || '-', 300)}`)].filter(x => x !== false && x != null).join('\n').trim();
  return say(i, text, [
    row(btn(`sc:m:${a.id}:0`, '📝 ให้คะแนน / โน้ต', 1), btn(`sc:r:${a.id}:interview`, 'ให้รอสัมภาษณ์'), btn(`sc:pg:${a.projectId}:0`, 'กลับ')),
    row(btn(`sc:r:${a.id}:passed`, '✅ ผ่าน', 3), btn(`sc:r:${a.id}:waitlist`, 'สำรอง'), btn(`sc:r:${a.id}:failed`, 'ไม่ผ่าน', 4))
  ]);
}

async function score(i, c, act, id, arg, value) {
  const { db } = c;
  if (act === 'list') {
    const list = c.projects.slice(0, 25);
    return list.length ? say(i, 'เลือกโปรเจค', [select('sc:p', 'เลือกโปรเจค', list.map(p => option(p.id, p.title)))]) : say(i, 'ยังไม่มีโปรเจค');
  }
  if (act === 'p') return applicantList(i, c, value, 0);
  if (act === 'pg') return applicantList(i, c, id, arg);
  const a = db.apps.find(x => x.id === (act === 'a' ? value : id) && c.inScope(x.projectId));
  if (!a) return say(i, 'ไม่พบใบสมัคร (อาจถูกลบแล้ว)', [row(btn('sc:list', 'กลับ'))]);
  if (act === 'a') return card(i, c, a);
  const p = db.projects.find(x => x.id === a.projectId) || { fields: [], criteria: [] };

  if (act === 'm' || act === 's') {
    const all = pages([...(p.criteria || []).map((name, k) => ({ key: 'c' + k, name })), { key: 'notes' }]);
    const n = Math.min(+arg || 0, all.length - 1);
    if (act === 'm') return modal(`sc:s:${a.id}:${n}`, `ให้คะแนน ${a.name}`, all[n].map(f => f.name
      ? labelled(`${f.name} (0-10)`, textInput(f.key, 1, false, a.scores?.[f.name] ?? '', 5))
      : labelled('โน้ตภายใน (ผู้สมัครไม่เห็น)', textInput(f.key, 2, false, a.notes, 3000))));
    const got = submitted(i), scores = { ...a.scores };
    for (const f of all[n]) {
      if (!f.name) continue;
      const v = String(got[f.key] ?? '').trim();
      if (!v) delete scores[f.name];
      else if (Number(v) >= 0 && Number(v) <= 10) scores[f.name] = Number(v);
      else return say(i, `คะแนน "${f.name}" ต้องเป็นตัวเลข 0-10 (ยังไม่บันทึกหน้านี้)`, [row(btn(`sc:m:${a.id}:${n}`, 'กรอกใหม่', 1))]);
    }
    a.scores = scores;
    if (all[n].some(f => !f.name)) a.notes = String(got.notes ?? '');
    await c.save();
    if (n + 1 < all.length) return say(i, `บันทึกหน้า ${n + 1}/${all.length} แล้ว`, [row(btn(`sc:m:${a.id}:${n + 1}`, 'หน้าถัดไป', 1))]);
    return card(i, c, a, '✅ บันทึกคะแนนแล้ว');
  }

  if (!ST[arg] || arg === 'hold') return say(i, 'สถานะไม่ถูกต้อง');
  if (act === 'r' && DECIDED.includes(arg)) {
    return say(i, `ยืนยันประกาศผล **${ST[arg]}** ให้ ${a.name}?\nข้อความจะถูกส่งเข้าห้องประกาศผล และผู้สมัครจะเห็นผลบนเว็บ`,
      [row(btn(`sc:ok:${a.id}:${arg}`, 'ยืนยัน', arg === 'failed' ? 4 : 3), btn(`sc:pg:${a.projectId}:0`, 'ยกเลิก'))]);
  }
  if (act === 'ok') {
    const sent = await c.publish(a, arg);
    return card(i, c, a, sent ? '✅ ประกาศผลและส่งข้อความแล้ว' : '⚠️ บันทึกผลแล้ว แต่ส่งข้อความไม่สำเร็จ (ตรวจห้องประกาศผล)');
  }
  a.status = arg;
  await c.save();
  return card(i, c, a, `✅ เปลี่ยนสถานะเป็น ${ST[arg]} แล้ว`);
}

// ---------- ทีมงาน: ตั้งห้องแจ้งเตือนโดยไม่ต้องก๊อป Webhook ----------
// shortcut: เรียก Discord 2 ครั้งก่อนตอบ (ต้องทันใน 3 วินาที), ถ้าเจอ "การโต้ตอบล้มเหลว" บ่อยให้เปลี่ยนเป็นตอบแบบ deferred
async function channelWebhook(c, channel) {
  const mine = (await rest(c.token, 'GET', `/channels/${channel}/webhooks`)).find(h => h.application_id === c.appId && h.token);
  const h = mine || await rest(c.token, 'POST', `/channels/${channel}/webhooks`, { name: cut(c.db.settings.siteName.replace(/discord|clyde/gi, ''), 80).trim() || 'RP Recruit' });
  return `https://discord.com/api/webhooks/${h.id}/${h.token}`;
}

async function rooms(i, c, act, target, kind, value) {
  const { db } = c;
  // ค่าหลักมีผลกับทุกโปรเจค เซิร์ฟเวอร์ที่จำกัดโปรเจคจึงแก้ไม่ได้
  if (act === 'list') {
    const list = [...(c.all ? [option('_', 'ค่าหลักของทั้งเว็บ', 'ใช้กับโปรเจคที่ไม่ได้ตั้งแยก')] : []), ...c.projects.slice(0, 24).map(p => option(p.id, p.title))];
    return list.length ? say(i, 'ตั้งห้องของอะไร', [select('wh:p', 'เลือกโปรเจค', list)]) : say(i, 'ยังไม่มีโปรเจค');
  }
  const id = act === 'p' ? value : target;
  const p = c.projects.find(x => x.id === id);
  if (id === '_' ? !c.all : !p) return say(i, 'ไม่พบโปรเจค');
  if (act === 'p') {
    const kinds = Object.entries(KINDS).filter(([k]) => p || k !== 'room');
    return say(i, `**${p?.title || 'ค่าหลัก'}** — เลือกชนิด`, [select(`wh:k:${id}`, 'ชนิดการแจ้งเตือน', kinds.map(([k, v]) => option(k, v)))]);
  }
  const type = act === 'k' ? value : kind;
  if (!KINDS[type] || (type === 'room' && !p)) return say(i, 'ตัวเลือกไม่ถูกต้อง');
  if (act === 'k') return say(i, `เลือกห้องสำหรับ **${KINDS[type]}**`, [row({ type: 8, custom_id: `wh:c:${id}:${type}`, placeholder: 'เลือกห้อง', channel_types: type === 'room' ? [0, 2, 5, 13] : [0, 5] })]);

  if (type === 'room') p.booking = { ...p.booking, room: value };
  else {
    let url;
    try { url = await channelWebhook(c, value); } catch (e) { console.error(e); return say(i, `สร้าง Webhook ใน <#${value}> ไม่ได้ ตรวจว่าบอทเห็นห้องนี้และมีสิทธิ์ Manage Webhooks`, [row(btn('wh:list', 'ลองใหม่'))]); }
    const owner = p || db.settings;
    if (type === 'all') { owner.webhook = url; owner.hooks = { apply: '', book: '', result: '' }; }
    else owner.hooks = { ...owner.hooks, [type]: url };
  }
  await c.save();
  return say(i, `✅ ${p?.title || 'ค่าหลัก'}: **${KINDS[type]}** → <#${value}>`, [row(btn('wh:list', 'ตั้งห้องอื่นต่อ'))]);
}

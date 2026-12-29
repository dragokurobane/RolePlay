// เช็คเร็ว ๆ ว่าบอทยังล็อกสิทธิ์ถูกและเรียก Discord ถูกที่: npm test
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { verify, handle, register } from './bot.js';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
const headers = body => new Headers({ 'x-signature-timestamp': '1', 'x-signature-ed25519': sign(null, Buffer.from('1' + body), privateKey).toString('hex') });
assert.equal(await verify(pub, headers('{}'), '{}'), true);
assert.equal(await verify(pub, headers('{}'), '{"x":1}'), false);
assert.equal(await verify('', headers('{}'), '{}'), false);

const calls = [];
globalThis.fetch = async (url, o) => {
  calls.push(`${o.method} ${url.replace('https://discord.com/api/v10', '')}`);
  return Response.json(o.method === 'GET' ? [] : { id: '9', token: 't' });
};
const db = { settings: { siteName: 'Discord RP', bot: { guilds: { 1: { staffRole: '', projects: [] }, 2: { staffRole: '', projects: ['p2'] } } } },
  projects: [{ id: 'p1', title: 'P', open: true }, { id: 'p2', title: 'Q', open: true }], apps: [{ id: 'a', projectId: 'p1', userId: 'u', status: 'pending' }] };
const c = { db, save: async () => {}, origin: 'https://x', token: 'bot', appId: 'app' };
const press = (custom_id, permissions, guild_id = '1', values) => handle({ type: 3, guild_id, data: { custom_id, values }, member: { permissions, roles: [], user: { id: 'u' } } }, c);

assert.match((await press('wh:list', '8', '3')).data.content, /ยังไม่ได้ตั้งค่า/);
assert.match((await press('wh:c:p1:apply', '0', '1', ['5'])).data.content, /Manage Server/);
assert.match((await press('sc:ok:a:passed', '0')).data.content, /ทีมงาน/);
assert.equal(calls.length, 0);

// เซิร์ฟเวอร์ที่จำกัดโปรเจค (2 = เฉพาะ p2) ต้องเห็นและแตะของ p1 ไม่ได้
const ids = async (id, g, v) => (await press(id, '8', g, v)).data.components?.[0].components[0].options.map(o => o.value);
assert.deepEqual(await ids('sc:list', '1'), ['p1', 'p2']);
assert.deepEqual(await ids('sc:list', '2'), ['p2']);
assert.deepEqual(await ids('ap:list', '2'), ['p2']);
assert.deepEqual(await ids('wh:list', '2'), ['p2']);
assert.match((await press('sc:ok:a:passed', '8', '2')).data.content, /ไม่พบใบสมัคร/);
assert.match((await press('sc:p', '8', '2', ['p1'])).data.content, /ยังไม่มีผู้สมัคร/);
assert.match((await press('wh:c:_:apply', '8', '2', ['5'])).data.content, /ไม่พบโปรเจค/);
assert.match((await press('wh:c:p1:apply', '8', '2', ['5'])).data.content, /ไม่พบโปรเจค/);
assert.equal(db.apps[0].status, 'pending');
assert.equal(calls.length, 0);

await press('wh:c:p1:apply', '32', '1', ['5']);
assert.equal(db.projects[0].hooks.apply, 'https://discord.com/api/webhooks/9/t');
await register('bot', 'app', '1');
assert.deepEqual(calls, ['GET /channels/5/webhooks', 'POST /channels/5/webhooks', 'PUT /applications/app/guilds/1/commands']);
// /panel: เลือกห้อง -> ฟอร์ม -> พรีวิว -> ส่งพร้อมรูปแนบ
const store = new Map(), jobs = [], posts = [];
Object.assign(c, { storage: { get: async k => store.get(k), put: async (k, v) => store.set(k, v) }, waitUntil: p => jobs.push(p) });
globalThis.fetch = async (url, o = {}) => { posts.push({ url, ...o }); return new Response('{}'); };
const member = { permissions: '32', roles: [], user: { id: 'u' } };
const run = (type, data) => handle({ type, id: 'n1', token: 'tk', guild_id: '1', member, data, message: type === 2 ? undefined : { flags: 64 } }, c);
const form = await run(2, {
  name: 'panel', options: [{ name: 'channel', value: '77' }, { name: 'user', value: '88' }, { name: 'image', value: 'f' }],
  resolved: { attachments: { f: { url: 'https://cdn/x.png', content_type: 'image/png' } } }
});
assert.equal(form.type, 9);
assert.equal(form.data.components.length, 5);
const values = { title: 'T', body: 'bye {user}', image: 'javascript:1', footer: '', color: '#ff0000' };
const shown = await run(5, { custom_id: 'em:save:none', components: Object.entries(values).map(([custom_id, value]) => ({ type: 18, component: { type: 4, custom_id, value } })) });
assert.deepEqual([shown.data.embeds[0].description, shown.data.embeds[0].color, shown.data.embeds[0].image.url], ['bye <@88>', 0xff0000, 'https://cdn/x.png']);
assert.match(shown.data.content, /https/);
assert.equal(posts.length, 0);
assert.equal((await run(3, { custom_id: 'em:send:none:n1' })).type, 6);
assert.match((await run(3, { custom_id: 'em:send:none:n1' })).data.content, /ใช้ไม่ได้แล้ว/); // กดซ้ำ
await Promise.all(jobs);
const post = posts.find(p => p.url.endsWith('/channels/77/messages'));
assert.equal(JSON.parse(post.body.get('payload_json')).embeds[0].image.url, 'attachment://image.png');
assert(post.body.get('files[0]'));
assert.match(posts.at(-1).url, /webhooks\/app\/tk\/messages\/@original$/);
assert.match(JSON.parse(posts.at(-1).body).content, /ส่งไปที่/);
console.log('ok');

// ธีม: ตามเครื่อง → กดสลับแล้วจำ → สลับกลับให้ตรงเครื่องแล้วเลิกจำ
const { readFileSync } = await import('node:fs');
const root = { dataset: {} }, kept = {}, on = {};
const device = { matches: false, addEventListener: (_, f) => on.device = f };
new Function('document', 'matchMedia', 'localStorage', 'addEventListener', readFileSync(new URL('./public/theme.js', import.meta.url), 'utf8'))(
  { documentElement: root, querySelector: () => null }, () => device,
  { getItem: k => kept[k] ?? null, setItem: (k, v) => kept[k] = v, removeItem: k => delete kept[k] }, (type, f) => on[type] = f);
const tap = () => on.click({ target: { closest: () => true } });
assert.equal(root.dataset.theme, 'dark');
tap(); assert.deepEqual([root.dataset.theme, kept.theme], ['light', 'light']);
tap(); assert.deepEqual([root.dataset.theme, kept.theme], ['dark', undefined]);
device.matches = true; on.device(); assert.equal(root.dataset.theme, 'light');

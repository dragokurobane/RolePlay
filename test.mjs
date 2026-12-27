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
const db = { settings: { siteName: 'Discord RP', bot: { guildId: '1' } }, projects: [{ id: 'p1', title: 'P' }], apps: [] };
const c = { db, save: async () => {}, origin: 'https://x', token: 'bot', appId: 'app' };
const press = (custom_id, permissions, guild_id = '1', values) => handle({ type: 3, guild_id, data: { custom_id, values }, member: { permissions, roles: [], user: { id: 'u' } } }, c);

assert.match((await press('wh:list', '8', '2')).data.content, /ยังไม่ได้ตั้งค่า/);
assert.match((await press('wh:c:p1:apply', '0', '1', ['5'])).data.content, /Manage Server/);
assert.match((await press('sc:ok:a:passed', '0')).data.content, /ทีมงาน/);
assert.equal(calls.length, 0);

await press('wh:c:p1:apply', '32', '1', ['5']);
assert.equal(db.projects[0].hooks.apply, 'https://discord.com/api/webhooks/9/t');
await register('bot', 'app', '1');
assert.deepEqual(calls, ['GET /channels/5/webhooks', 'POST /channels/5/webhooks', 'PUT /applications/app/guilds/1/commands']);
console.log('ok');

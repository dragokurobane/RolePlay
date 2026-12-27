// ข้อความแจ้งเตือนแบบการ์ด ใช้ไฟล์เดียวกันทั้งตอนส่งจริง (worker.js) และพรีวิวในหลังบ้าน
export const KINDS = { apply: 'สมัครใหม่', book: 'นัดสัมภาษณ์', passed: 'ผ่าน', failed: 'ไม่ผ่าน', other: 'สำรอง / อื่น ๆ' };
export const VARS = {
  apply: ['name', 'user', 'project', 'code'],
  book: ['name', 'user', 'project', 'channel', 'time', 'deadline'],
  passed: ['name', 'user', 'project', 'note'], failed: ['name', 'user', 'project', 'note'], other: ['name', 'user', 'project', 'status', 'note']
};
export const VAR_LABELS = { name: 'ชื่อ', user: 'แท็กผู้สมัคร', project: 'โปรเจค', code: 'รหัสใบสมัคร', channel: 'ช่องสัมภาษณ์', time: 'เวลานัด', deadline: 'ห้ามเกิน', status: 'สถานะ', note: 'ข้อความจากทีมงาน' };
export const DEFAULTS = {
  apply: { title: '📩・แจ้งเตือนผู้สมัคร', body: 'คุณ {name} ได้สมัครเข้าร่วมโปรเจค {project} เรียบร้อยแล้ว' },
  book: { title: '🗓️・นัดสัมภาษณ์', body: 'คุณ {name}\n📍 ช่อง: {channel}\n⏰ เวลา: {time}\n⏳ ห้ามเกิน: {deadline}\nหากเกินกำหนดจะถือว่าสละสิทธิ์' },
  passed: { title: '🎉・ประกาศผล', body: 'ยินดีด้วยคุณ {name} ผ่านสัมภาษณ์โปรเจค {project} แล้ว\nโปรดรอแจ้งนัดสัมภาษณ์ได้เลย ✨' },
  failed: { title: '📋・ประกาศผล', body: 'เสียใจด้วยคุณ {name} ไม่ผ่านสัมภาษณ์โปรเจค {project}\nไว้โอกาสหน้านะครับ ♡ แอดมินเป็นกำลังใจให้😊' },
  other: { title: '📋・ประกาศผล', body: 'คุณ {name} โปรเจค {project}\nสถานะ: {status}' }
};
export const template = (kind, saved) => ({ image: '', footer: '', color: '7560f5', ...DEFAULTS[kind], ...saved });

export function embed(kind, saved, vars) {
  const t = template(kind, saved);
  const fill = s => s.replace(/\{(\w+)\}/g, (m, k) => Object.hasOwn(vars, k) ? vars[k] : m);
  let text = fill(t.body);
  if (vars.note && !t.body.includes('{note}')) text += '\n' + vars.note; // ข้อความจากทีมงานต้องไม่หาย
  return {
    ...(t.title && { title: fill(t.title).slice(0, 256) }), description: text.slice(0, 4096), color: parseInt(t.color, 16), timestamp: new Date().toISOString(),
    ...(t.image && { image: { url: t.image } }), ...(t.footer && { footer: { text: fill(t.footer).slice(0, 2048) } })
  };
}

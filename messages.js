// ข้อความแจ้งเตือนใน Discord (แก้ถ้อยคำได้ที่ไฟล์นี้ไฟล์เดียว)
const box = (title, ...lines) => [`╭─ ${title} ─╮`, ...lines.filter(Boolean), '╰──────────────╯'].join('\n');
const clock = (t, opt) => new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', ...opt });

export const applied = (name, project) =>
  box('📩・แจ้งเตือนผู้สมัคร', `คุณ ${name} ได้สมัครเข้าร่วมโปรเจค ${project} เรียบร้อยแล้ว`);

export function result(name, project, status, statusText, note) {
  const extra = note ? String(note).slice(0, 1500) : '';
  if (status === 'passed') return box('🎉・ประกาศผล', `ยินดีด้วยคุณ ${name} ผ่านสัมภาษณ์โปรเจค ${project} แล้ว`, 'โปรดรอแจ้งนัดสัมภาษณ์ได้เลย ✨', extra);
  if (status === 'failed') return box('📋・ประกาศผล', `เสียใจด้วยคุณ ${name} ไม่ผ่านสัมภาษณ์โปรเจค ${project}`, 'ไว้โอกาสหน้านะครับ ♡ แอดมินเป็นกำลังใจให้😊', extra);
  return box('📋・ประกาศผล', `คุณ ${name} โปรเจค ${project}`, `สถานะ: ${statusText}`, extra);
}

export function appointment(name, at, room, lateMinutes) {
  const channel = /^\d{15,25}$/.test(room) ? `<#${room}>` : room || 'รอทีมงานแจ้ง';
  return box('🗓️・นัดสัมภาษณ์', `คุณ ${name}`,
    `📍 ช่อง: ${channel}`,
    `⏰ เวลา: ${clock(at, { dateStyle: 'medium', timeStyle: 'short' })} น.`,
    `⏳ ห้ามเกิน: ${clock(at + lateMinutes * 6e4, { timeStyle: 'short' })} น.`,
    'หากเกินกำหนดจะถือว่าสละสิทธิ์');
}

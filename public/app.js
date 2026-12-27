const $ = s => document.querySelector(s), app = $('#app'), top_ = $('#top'), drawer = $('#drawer'), scrim = $('#scrim');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const M = (a, f) => a.map(f).join('');
const ST = { pending: 'รอตรวจใบสมัคร', interview: 'รอสัมภาษณ์', hold: 'รอประกาศผล', passed: 'ผ่าน', waitlist: 'รายชื่อสำรอง', failed: 'ไม่ผ่าน' };
const TZ = 'Asia/Bangkok';
const fmt = t => new Date(t).toLocaleString('th-TH', { timeZone: TZ, dateStyle: 'full', timeStyle: 'short' });
const dayLabel = d => new Date(d + 'T12:00+07:00').toLocaleDateString('th-TH', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });

const line = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
const icon = {
  home: line('M4 11 12 4l8 7M6 10v10h12V10M10 20v-6h4v6'),
  library: line('M4 7h16v13H4zM6 4h12M9 12h6'),
  interview: line('M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M9 15l2 2 4-4'),
  arrow: line('M5 12h14M13 6l6 6-6 6'),
  back: line('M19 12H5M11 6l-6 6 6 6'),
  check: line('M5 12l5 5 9-10'),
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" stroke-width="3" fill="none"/><path d="m16 16 5 5" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M10.3 2h3.4l.5 2.6 1.7.7 2.2-1.5 2.4 2.4-1.5 2.2.7 1.7 2.6.5v3.4l-2.6.5-.7 1.7 1.5 2.2-2.4 2.4-2.2-1.5-1.7.7-.5 2.6h-3.4l-.5-2.6-1.7-.7-2.2 1.5-2.4-2.4 1.5-2.2-.7-1.7-2.6-.5v-3.4l2.6-.5.7-1.7-1.5-2.2 2.4-2.4 2.2 1.5 1.7-.7zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z"/></svg>'
};

let S = { siteName: 'AbyssProject', projects: [], user: null, loginOn: false, apps: [] };
let renderId = 0, query = { home: '', library: '' };

const store = { // localStorage / sessionStorage อาจใช้ไม่ได้ในบางเบราว์เซอร์
  get(k, box = 'localStorage') { try { return JSON.parse(window[box].getItem(k)); } catch { return null; } },
  set(k, v, box = 'localStorage') { try { v === null ? window[box].removeItem(k) : window[box].setItem(k, JSON.stringify(v)); } catch {} }
};

async function api(url, body) {
  try {
    const r = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return { error: 'เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่' }; }
}

function toast(text, party) {
  const t = $('#toast'); t.innerHTML = (party ? icon.check : '') + esc(text); t.hidden = false;
  if (party) burst();
  clearTimeout(t.timer); t.timer = setTimeout(() => t.hidden = true, 3500);
}

const thumb = (x, title, cls = 'thumb') => x
  ? `<img class="${cls}" src="${esc(x)}" alt="" loading="lazy">`
  : `<span class="${cls} noimg" aria-hidden="true">${esc([...String(title).trim()].find(c => /[\p{L}\p{N}]/u.test(c)) || '?')}</span>`;
const cover = (x, title) => `<div class="coverbox">${thumb(x, title, 'cover')}</div>`;
const badge = st => `<span class="badge ${st}">${ST[st] || st}</span>`;
const loginBtn = next => S.loginOn
  ? `<a class="btn discord" href="/auth/discord?next=${encodeURIComponent(next)}">เข้าสู่ระบบด้วย Discord</a>`
  : '<p class="notice">ยังไม่ได้ตั้งค่าการเข้าสู่ระบบด้วย Discord กรุณาแจ้งทีมงาน</p>';
const gate = (text, next) => `<section class="empty"><p>${text}</p>${loginBtn(next)}</section>`;

// ---------- เมนูข้าง: เปิดค้างไว้ ปิดเมื่อกด "ย่อเมนู" / แตะนอกเมนู / Esc ----------
function setMenu(open) {
  drawer.classList.toggle('open', open);
  drawer.classList.toggle('intro', open);
  clearTimeout(drawer.timer); drawer.timer = setTimeout(() => drawer.classList.remove('intro'), 600);
  drawer.inert = !open;
  scrim.hidden = !open;
  top_.inert = app.inert = open;
  $('#menu')?.setAttribute('aria-expanded', open);
  if (open) drawer.querySelector('[aria-current],a,button')?.focus();
  else if (drawer.contains(document.activeElement) || document.activeElement === document.body) $('#menu')?.focus();
}
scrim.onclick = () => setMenu(false);
addEventListener('keydown', e => { if (e.key === 'Escape' && drawer.classList.contains('open')) setMenu(false); });

function paintDrawer(page) {
  const u = S.user;
  const waiting = S.apps.filter(a => a.booking && !a.booking.closed && !a.slotAt).length;
  const link = (href, key, label, i, extra = '') => `<a class="nav" style="--i:${i}" href="${href}" ${page === key ? 'aria-current="page"' : ''}>${icon[key]}${label}${extra}</a>`;
  drawer.innerHTML = `<div class="who">
    ${u ? `<img class="avatar" src="${esc(u.avatar)}" alt=""><p><b>${esc(u.name)}</b><span>@${esc(u.username)}</span></p>`
      : `<span class="avatar noimg" aria-hidden="true">?</span><p><b>ยังไม่เข้าสู่ระบบ</b></p>`}
  </div>
  ${!u && S.loginOn ? loginBtn(location.hash || '#/') : ''}
  <nav>${link('#/', 'home', 'หน้าแรก', 0)}${link('#/library', 'library', 'คลังโปรเจค', 1)}${link('#/interview', 'interview', 'นัดสัมภาษณ์', 2, waiting ? `<i class="dot">${waiting}</i>` : '')}</nav>
  <div class="foot"><a class="nav gear" href="#/settings" aria-label="ตั้งค่า" ${page === 'settings' ? 'aria-current="page"' : ''}>${icon.gear}</a><button class="nav" id="shut">ย่อเมนู</button></div>`;
  $('#shut').onclick = () => setMenu(false);
  if (drawer.classList.contains('open')) drawer.querySelector('[aria-current]')?.focus();
}

// ---------- หัวหน้าจอ ----------
function header({ title, search, banner, back }) {
  const open = drawer.classList.contains('open');
  top_.className = 'top' + (banner !== undefined ? ' has-banner' : '');
  top_.innerHTML = `<button class="sq" id="menu" aria-label="เปิดเมนู" aria-expanded="${open}" aria-controls="drawer">${icon.menu}</button>
    <h1>${esc(title)}</h1>
    ${search !== undefined ? `<label class="search"><input type="search" id="q" placeholder="ค้นหาโปรเจค" aria-label="ค้นหาโปรเจค" value="${esc(query[search])}">${icon.search}</label>` : ''}
    ${banner !== undefined ? thumb(banner, title, 'hero') : ''}
    ${back ? `<a class="btn soft back" href="${back}">${icon.back}กลับ</a>` : ''}`;
  $('#menu').onclick = () => setMenu(true);
}

// ---------- หน้าต่าง ๆ ----------
function home() {
  header({ title: S.siteName, search: 'home' });
  app.innerHTML = '<div class="grid enter" id="list"></div>';
  const paint = () => {
    const k = query.home.trim().toLowerCase();
    const list = S.projects.filter(p => (p.title + ' ' + p.description).toLowerCase().includes(k));
    $('#list').innerHTML = list.length ? list.map((p, i) => {
      const applied = S.apps.some(a => a.projectId === p.id);
      return `<a class="pcard glow" style="--i:${i}" href="#/p/${p.id}">${cover(p.banner, p.title)}
      ${applied ? `<span class="applied">${icon.check}สมัครแล้ว</span>` : ''}
      <div class="pbody"><h2>${esc(p.title)}</h2><p class="clamp">${esc(p.description)}</p><span class="btn">เพิ่มเติม${icon.arrow}</span></div></a>`;
    }).join('') : `<p class="empty">${k ? 'ไม่พบโปรเจคที่ค้นหา ลองใช้คำอื่น' : 'ตอนนี้ยังไม่มีโปรเจคที่เปิดรับสมัคร'}</p>`;
  };
  paint();
  $('#q').oninput = e => { $('#list').classList.remove('enter'); query.home = e.target.value; paint(); };
}

const closedView = () => {
  header({ title: 'ไม่พบโปรเจค', back: '#/' });
  app.innerHTML = '<p class="empty">โปรเจคนี้ปิดรับสมัครแล้ว</p>';
};

function detail(pid) {
  const p = S.projects.find(x => x.id === pid);
  if (!p) return closedView();
  const done = S.apps.find(a => a.projectId === p.id);
  header({ title: p.title, banner: p.banner, back: '#/' });
  app.innerHTML = `<p class="desc">${esc(p.description) || '<span class="mu">ยังไม่มีรายละเอียด</span>'}</p>
    <div class="actions">${done
      ? `<span>คุณสมัครแล้ว ${badge(done.status)}</span><a class="btn big" href="#/a/${done.id}">ดูใบสมัคร</a>`
      : `<a class="btn big" href="#/p/${p.id}/apply">สมัคร</a>`}</div>`;
}

const YES = ['ใช้', 'ใช่', 'ได้', 'มี', 'พร้อม', 'ยอมรับ'];
const yesNo = o => o.length === 2 && YES.includes(o[0].trim()) && o[1].trim().startsWith('ไม่');

function field(f) {
  const n = `name="f_${f.id}"`, r = f.required ? 'required' : '', idf = 'f_' + f.id;
  const label = `${esc(f.label)}${f.required ? ' <span class="req" title="จำเป็น">*</span>' : ''}`;
  if (f.type === 'radio' || f.type === 'checkbox') {
    const yn = f.type === 'radio' && yesNo(f.options);
    return `<fieldset class="q"><legend>${label}${f.type === 'checkbox' ? ' <small>เลือกได้หลายข้อ</small>' : ''}</legend>
      <div class="choices ${yn ? 'yn' : ''}">${M(f.options, o => `<label class="choice"><input type="${f.type}" ${n} value="${esc(o)}" ${f.type === 'radio' ? r : ''}><span>${esc(o)}</span></label>`)}</div></fieldset>`;
  }
  const input = f.type === 'textarea' ? `<textarea id="${idf}" ${n} ${r} maxlength="3000"></textarea>`
    : f.type === 'select' ? `<span class="selectbox"><select id="${idf}" ${n} ${r}><option value="">เลือก ${esc(f.label)}</option>${M(f.options, o => `<option>${esc(o)}</option>`)}</select>${icon.menu}</span>`
    : `<input id="${idf}" ${n} ${r} ${f.type === 'number' ? 'type="number" inputmode="numeric"' : 'type="text" maxlength="3000"'} placeholder="${esc(f.label)}">`;
  return `<div class="q"><label for="${idf}">${label}</label>${input}</div>`;
}

function applyForm(pid) {
  const p = S.projects.find(x => x.id === pid);
  if (!p) return closedView();
  const done = S.apps.find(a => a.projectId === p.id);
  if (done) return location.replace('#/a/' + done.id);
  header({ title: p.title, banner: p.banner, back: '#/p/' + p.id });
  if (!S.user) { app.innerHTML = gate('เข้าสู่ระบบก่อนสมัคร ทีมงานจะติดต่อคุณผ่านบัญชี Discord นี้', `#/p/${p.id}/apply`); return; }
  app.innerHTML = `<form class="form" id="fm">
    <p class="as"><img class="avatar sm" src="${esc(S.user.avatar)}" alt="">สมัครด้วยบัญชี @${esc(S.user.username)}</p>
    <div class="q"><label for="nm">ชื่อ <span class="req" title="จำเป็น">*</span></label><input id="nm" name="name" required maxlength="100" placeholder="ชื่อ"></div>
    ${M(p.fields, field)}
    <p class="bad" id="er" role="alert"></p>
    <div class="actions"><button class="btn big wide">ส่ง</button></div></form>`;
  const fm = $('#fm'), key = 'draft:' + S.user.id + ':' + p.id;
  // เก็บร่างคำตอบไว้ เผลอกดกลับแล้วเข้ามาใหม่ข้อมูลยังอยู่
  const draft = store.get(key, 'sessionStorage') || [];
  for (const el of fm.elements) {
    if (!el.name) continue;
    if (el.type === 'radio' || el.type === 'checkbox') el.checked = draft.some(([k, v]) => k === el.name && v === el.value);
    else { const hit = draft.find(([k]) => k === el.name); if (hit) el.value = hit[1]; }
  }
  fm.oninput = () => store.set(key, [...new FormData(fm)], 'sessionStorage');
  fm.onsubmit = async e => {
    e.preventDefault();
    const data = new FormData(fm), answers = {};
    for (const f of p.fields) {
      answers[f.id] = data.getAll('f_' + f.id).join(', ');
      if (f.required && !answers[f.id].trim()) { $('#er').textContent = `กรุณากรอก "${f.label}"`; return; }
    }
    const btn = fm.querySelector('button'); btn.disabled = true; btn.textContent = 'กำลังส่ง…';
    const r = await api('/api/apply', { projectId: p.id, name: data.get('name'), answers });
    if (r.error) { $('#er').textContent = r.error; btn.disabled = false; btn.textContent = 'ส่ง'; return; }
    store.set(key, null, 'sessionStorage');
    toast('ส่งใบสมัครแล้ว', true);
    location.hash = '#/a/' + r.id;
  };
}

function library() {
  header({ title: 'คลังโปรเจค', search: S.user ? 'library' : undefined });
  if (!S.user) { app.innerHTML = gate('เข้าสู่ระบบเพื่อดูโปรเจคที่คุณสมัครไว้', '#/library'); return; }
  const owned = new Set(S.apps.map(a => a.code));
  const old = (store.get('codes') || []).filter(c => !owned.has(c));
  app.innerHTML = `<div class="grid enter" id="list"></div>
    <details class="claim" ${old.length ? 'open' : ''}><summary>มีรหัสใบสมัครเดิม? เพิ่มเข้าบัญชีนี้</summary>
    <form id="cf" class="inline"><input id="cd" maxlength="6" placeholder="รหัส 6 ตัว" aria-label="รหัสใบสมัคร" autocapitalize="characters" autocomplete="off"><button class="btn">เพิ่ม</button></form>
    ${old.length ? `<p class="mu">พบรหัสที่เคยใช้ในเครื่องนี้ แตะเพื่อเติม: ${M(old, c => `<button class="chip" data-c="${esc(c)}">${esc(c)}</button>`)}</p>` : ''}
    <p class="bad" id="er" role="alert"></p></details>`;
  const paint = () => {
    const k = query.library.trim().toLowerCase();
    const list = S.apps.filter(a => [a.project, a.name, a.role].join(' ').toLowerCase().includes(k));
    $('#list').innerHTML = list.length ? list.map((a, i) => `<a class="pcard glow" style="--i:${i}" href="#/a/${a.id}">${cover(a.banner, a.project)}
      <div class="pbody"><h2>${esc(a.project)}</h2>
      <dl><div><dt>ชื่อโรล</dt><dd>${esc(a.name)}</dd></div>${a.role !== null ? `<div><dt>บทบาท</dt><dd>${esc(a.role || '-')}</dd></div>` : ''}<div><dt>สถานะ</dt><dd>${badge(a.status)}</dd></div></dl>
      <span class="btn">เพิ่มเติม${icon.arrow}</span></div></a>`).join('')
      : `<p class="empty">${k ? 'ไม่พบโปรเจคที่ค้นหา' : 'ยังไม่มีใบสมัคร <a href="#/">ดูโปรเจคที่เปิดรับ</a>'}</p>`;
  };
  paint();
  $('#q').oninput = e => { $('#list').classList.remove('enter'); query.library = e.target.value; paint(); };
  document.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { $('#cd').value = b.dataset.c; $('#cd').focus(); });
  $('#cf').onsubmit = async e => {
    e.preventDefault();
    const code = $('#cd').value.trim().toUpperCase(); if (!code) return;
    const r = await api('/api/claim', { code });
    if (r.error) { $('#er').textContent = r.error; return; }
    toast('เพิ่มใบสมัครแล้ว', true); route();
  };
}

function application(aid) {
  if (!S.user) { header({ title: 'ใบสมัคร', back: '#/' }); app.innerHTML = gate('เข้าสู่ระบบเพื่อดูใบสมัคร', '#/a/' + aid); return; }
  const a = S.apps.find(x => x.id === aid);
  if (!a) { header({ title: 'ไม่พบใบสมัคร', back: '#/library' }); app.innerHTML = '<p class="empty">ไม่พบใบสมัครนี้ในบัญชีของคุณ</p>'; return; }
  header({ title: a.project, banner: a.banner, back: '#/library' });
  const step = { pending: 0, interview: 1, hold: 2, passed: 2, waitlist: 2, failed: 2 }[a.status] ?? 0;
  app.innerHTML = `<section class="panel">
      <ol class="steps">${M(['ส่งใบสมัคร', 'สัมภาษณ์', 'ประกาศผล'], (t, i) => `<li class="${i <= step ? 'on' : ''}" ${i === step ? 'aria-current="step"' : ''}>${t}</li>`)}</ol>
      <p>สถานะตอนนี้ ${badge(a.status)}</p>
      ${a.slotAt ? `<p>นัดสัมภาษณ์ <b>${fmt(a.slotAt)}</b> (เวลาไทย)</p>` : ''}
      ${a.result ? `<h2>ข้อความจากทีมงาน</h2><p class="pre">${esc(a.result)}</p>` : ''}
      ${a.booking && !a.slotAt ? '<a class="btn" href="#/interview">จองคิวสัมภาษณ์</a>' : ''}
    </section>
    <section class="panel"><h2>คำตอบของคุณ</h2>
      <dl class="answers"><div><dt>ชื่อ</dt><dd>${esc(a.name)}</dd></div>${M(a.answers, x => `<div><dt>${esc(x.label)}</dt><dd class="pre">${esc(x.value || '-')}</dd></div>`)}</dl>
      <p class="mu">รหัสใบสมัคร ${esc(a.code)}</p></section>`;
}

function interview() {
  header({ title: 'นัดสัมภาษณ์' });
  if (!S.user) { app.innerHTML = gate('เข้าสู่ระบบเพื่อดูและจองคิวสัมภาษณ์', '#/interview'); return; }
  const list = S.apps.filter(a => a.slotAt || a.booking);
  app.innerHTML = list.length ? M(list, a => `<section class="panel slot" data-id="${a.id}">
      <div class="slothead">${thumb(a.banner, a.project)}<div><h2>${esc(a.project)}</h2><p class="mu">${esc(a.name)}${a.role ? ', ' + esc(a.role) : ''}</p></div></div>
      <div class="bk"></div></section>`)
    : '<p class="empty">ยังไม่มีคิวให้จอง เมื่อสถานะเป็น “รอสัมภาษณ์” จะเลือกวันและเวลาได้ที่หน้านี้</p>';
  document.querySelectorAll('.slot').forEach(el => booking(el.querySelector('.bk'), list.find(a => a.id === el.dataset.id)));
}

const toMin = t => +t.slice(0, 2) * 60 + +t.slice(3);
const toTime = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

function booking(box, a, changing = false) {
  const b = a.booking;
  if (a.slotAt && !changing) {
    box.innerHTML = `<p class="when">${fmt(a.slotAt)}</p><p class="mu">เวลาไทย</p>${b && !b.closed ? '<button class="btn soft">เปลี่ยนเวลา</button>' : ''}`;
    const change = box.querySelector('button'); if (change) change.onclick = () => booking(box, a, true);
    return;
  }
  if (b.closed) { box.innerHTML = `<p class="notice">${esc(b.closed)}</p>`; return; }
  box.innerHTML = `<h3>เลือกวัน</h3><div class="choices days">${M(b.days, x => `<button class="day" data-d="${x.d}" aria-pressed="false">${dayLabel(x.d)}<small>ว่าง ${x.left}</small></button>`)}</div>
    <div class="times" hidden><h3>เลือกเวลา <small>เวลาไทย</small></h3><div class="choices slots"></div>
      <details class="own"><summary>ใส่เวลาเอง</summary><input type="time" min="${b.start}" max="${b.end}" aria-label="เวลาที่สะดวก"><p class="mu"></p></details>
      <button class="btn big wide confirm" disabled>เลือกเวลาก่อน</button></div>
    <p class="bad" role="alert"></p>`;
  const times = box.querySelector('.times'), slots = box.querySelector('.slots'), own = box.querySelector('.own input');
  const ok = box.querySelector('.confirm'), er = box.querySelector('.bad');
  let date = '', time = '';
  const pick = t => {
    time = t;
    slots.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.t === t));
    ok.disabled = !t; ok.textContent = t ? `จอง ${dayLabel(date)} เวลา ${t} น.` : 'เลือกเวลาก่อน';
  };
  box.querySelectorAll('.day').forEach(c => c.onclick = () => {
    date = c.dataset.d; er.textContent = ''; times.hidden = false; own.value = '';
    box.querySelectorAll('.day').forEach(x => x.setAttribute('aria-pressed', x === c));
    const taken = b.days.find(x => x.d === date).taken;
    const list = [], gap = b.mins || 30;
    for (let m = toMin(b.start); m <= toMin(b.end); m += gap) {
      const busy = Date.parse(`${date}T${toTime(m)}:00+07:00`) <= Date.now() || taken.some(t => Math.abs(toMin(t) - m) < b.mins);
      list.push({ t: toTime(m), busy });
    }
    slots.innerHTML = M(list, x => `<button class="time" data-t="${x.t}" aria-pressed="false" ${x.busy ? 'disabled' : ''}>${x.t}</button>`);
    slots.querySelectorAll('button').forEach(x => x.onclick = () => { own.value = ''; er.textContent = ''; pick(x.dataset.t); });
    box.querySelector('.own p').textContent = `ระหว่าง ${b.start}–${b.end} น.` + (taken.length ? ` มีคนจองแล้ว ${taken.join(', ')}` : '') + (b.mins ? ` ต้องห่างกัน ${b.mins} นาที` : '');
    pick('');
  });
  own.oninput = () => pick(own.value);
  ok.onclick = async () => {
    ok.disabled = true;
    const r = await api('/api/book', { appId: a.id, date, time });
    if (r.error) { er.textContent = r.error; ok.disabled = false; return; }
    toast('จองคิวแล้ว', true); route();
  };
}

function settings() {
  header({ title: 'ตั้งค่า' });
  const u = S.user;
  app.innerHTML = `<section class="panel"><h2>บัญชี Discord</h2>
      ${u ? `<p class="as"><img class="avatar" src="${esc(u.avatar)}" alt=""><span><b>${esc(u.name)}</b><br>@${esc(u.username)}</span></p><button class="btn danger" id="out">ออกจากระบบ</button>`
        : `<p>ยังไม่ได้เข้าสู่ระบบ</p>${loginBtn('#/settings')}`}</section>
    <section class="panel"><h2>สำหรับทีมงาน</h2><a class="btn soft" href="/admin">เปิดหลังบ้าน</a></section>`;
  if (u) $('#out').onclick = async () => { await fetch('/auth/logout', { method: 'POST' }); toast('ออกจากระบบแล้ว'); route(); };
}

// ---------- router ----------
async function route() {
  const mineId = ++renderId;
  const [page = '', id, sub] = location.hash.replace(/^#\/?/, '').split('/');
  const [me, pr] = await Promise.all([api('/api/me'), api('/api/projects')]);
  if (mineId !== renderId) return;
  if (me.error || pr.error) { app.innerHTML = `<p class="empty">${esc(me.error || pr.error)}</p>`; return; }
  const apps = me.user ? await api('/api/me/apps') : [];
  if (mineId !== renderId) return;
  S = { siteName: pr.siteName, projects: pr.projects, user: me.user, loginOn: me.loginOn, apps: Array.isArray(apps) ? apps : [] };

  if (page === 'login-failed' || page === 'login-off') {
    toast(page === 'login-off' ? 'ยังไม่ได้ตั้งค่าการเข้าสู่ระบบ' : 'เข้าสู่ระบบไม่สำเร็จ ลองอีกครั้ง');
    history.replaceState(null, '', '#/');
  }
  const [view, navKey] = {
    p: [() => sub === 'apply' ? applyForm(id) : detail(id), 'home'],
    library: [library, 'library'], a: [() => application(id), 'library'],
    interview: [interview, 'interview'], settings: [settings, 'settings']
  }[page] || [home, 'home'];
  view();
  paintDrawer(navKey);
  document.title = page ? `${top_.querySelector('h1')?.textContent} · ${S.siteName}` : S.siteName;
}
addEventListener('hashchange', () => { scrollTo(0, 0); route(); });
route();

// ลูกเล่นที่ใช้ร่วมกันทั้งหน้าบ้านและหลังบ้าน — ปิดเองถ้าเครื่องตั้ง "ลดการเคลื่อนไหว"
(() => {
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  // ละอองเรืองแสงลอยขึ้นช้า ๆ เป็นฉากหลัง
  const canvas = document.createElement('canvas');
  canvas.className = 'motes'; canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const g = canvas.getContext('2d');
  const sprite = color => {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const x = c.getContext('2d'), r = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, color); r.addColorStop(.25, color + '99'); r.addColorStop(1, color + '00');
    x.fillStyle = r; x.fillRect(0, 0, 32, 32); return c;
  };
  const sprites = [sprite('#9d8cff'), sprite('#6ee7f0')];
  let W = 0, H = 0, dots = [], frame = 0, last = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);
  function size() {
    const newWidth = innerWidth !== W, ratio = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * ratio; canvas.height = H * ratio; g.setTransform(ratio, 0, 0, ratio, 0, 0);
    // แถบที่อยู่บนมือถือยุบ/ขยายจะเปลี่ยนแค่ความสูง ไม่ต้องสุ่มจุดใหม่
    if (newWidth) dots = Array.from({ length: Math.min(55, Math.round(W / 24)) }, (_, i) => ({ x: rnd(0, W), y: rnd(0, H), s: rnd(4, 16), v: rnd(6, 22), p: rnd(0, 6.3), k: i % 3 ? 0 : 1 }));
  }
  function paint(now) {
    const dt = Math.min((now - last) / 1000 || 0, .05); last = now;
    g.clearRect(0, 0, W, H);
    for (const d of dots) {
      d.y -= d.v * dt; if (d.y < -20) { d.y = H + 20; d.x = rnd(0, W); }
      g.globalAlpha = .28 + .22 * Math.sin(now / 900 + d.p);
      g.drawImage(sprites[d.k], d.x + Math.sin(now / 2200 + d.p) * 14, d.y, d.s, d.s);
    }
    frame = calm.matches ? 0 : requestAnimationFrame(paint);
  }
  const restart = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); };
  size(); restart();
  addEventListener('resize', () => { size(); restart(); });
  calm.addEventListener('change', restart);

  // คลื่นกระจายตรงจุดที่กดปุ่ม
  addEventListener('pointerdown', e => {
    const b = e.target.closest?.('button, .btn, .pcard, .nav');
    if (!b || b.disabled || calm.matches) return;
    const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2;
    const s = document.createElement('span'); s.className = 'ripple';
    Object.assign(s.style, { width: d + 'px', height: d + 'px', left: e.clientX - r.left - d / 2 + 'px', top: e.clientY - r.top - d / 2 + 'px' });
    b.append(s); s.onanimationend = () => s.remove();
  });

  // แสงตามเมาส์บนการ์ด
  addEventListener('pointermove', e => {
    const c = e.target.closest?.('.glow'); if (!c) return;
    const r = c.getBoundingClientRect();
    c.style.setProperty('--mx', e.clientX - r.left + 'px'); c.style.setProperty('--my', e.clientY - r.top + 'px');
  }, { passive: true });

  // ฟองแสงแตกกระจาย ใช้ตอนส่งใบสมัคร / จองคิวสำเร็จ
  window.burst = (x = innerWidth / 2, y = innerHeight - 90) => {
    if (calm.matches) return;
    for (let i = 0; i < 36; i++) {
      const s = document.createElement('i'), a = rnd(0, 6.3), far = rnd(60, 220), size = rnd(5, 12);
      s.className = 'spark';
      Object.assign(s.style, { left: x + 'px', top: y + 'px', width: size + 'px', height: size + 'px', background: ['#9d8cff', '#6ee7f0', '#ff9ed8', '#ffd479'][i % 4] });
      document.body.append(s);
      s.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${Math.cos(a) * far}px,${Math.sin(a) * far - 80}px) scale(0)`, opacity: 0 }],
        { duration: rnd(700, 1200), easing: 'cubic-bezier(.15,.7,.3,1)' }).onfinish = () => s.remove();
    }
  };
})();

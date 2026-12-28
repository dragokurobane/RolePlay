// ธีม: ตามเครื่องจนกว่าจะกดปุ่มสลับ ถ้าสลับกลับมาตรงกับเครื่องก็กลับไปตามเครื่องต่อ
(() => {
  const root = document.documentElement, device = matchMedia('(prefers-color-scheme: light)');
  const auto = () => device.matches ? 'light' : 'dark';
  let mine = null;
  try { mine = localStorage.getItem('theme'); } catch {}
  const paint = () => {
    root.dataset.theme = mine === 'light' || mine === 'dark' ? mine : auto();
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', root.dataset.theme === 'light' ? '#f5f7fa' : '#0b0d14');
  };
  addEventListener('click', e => {
    if (!e.target.closest?.('[data-theme-btn]')) return;
    const next = root.dataset.theme === 'light' ? 'dark' : 'light';
    mine = next === auto() ? null : next;
    try { mine ? localStorage.setItem('theme', mine) : localStorage.removeItem('theme'); } catch {}
    paint();
  });
  device.addEventListener('change', paint);
  paint();
})();

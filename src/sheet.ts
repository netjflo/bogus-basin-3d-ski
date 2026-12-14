// Native-feeling bottom sheets on phones: drag the grabber or header down to dismiss, rubber-band upward,
// velocity-aware release. Desktop keeps the floating side panel.
export function installSheetDrag(sheet: HTMLElement, close: () => void) {
  const handles = sheet.querySelectorAll<HTMLElement>('.grab, .sheet-head');
  let y0 = 0, t0 = 0, dy = 0, lastY = 0, lastT = 0, v = 0, active = false;
  const isPhone = () => innerWidth <= 760;
  const down = (e: PointerEvent) => {
    if (!isPhone() || (e.target as HTMLElement).closest('button')) return;
    active = true; y0 = lastY = e.clientY; t0 = lastT = performance.now(); dy = 0; v = 0;
    sheet.classList.add('dragging'); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!active) return;
    const raw = e.clientY - y0; dy = raw > 0 ? raw : -Math.sqrt(-raw) * 3; // rubber band when pulled up
    const now = performance.now(); v = (e.clientY - lastY) / Math.max(1, now - lastT); lastY = e.clientY; lastT = now;
    sheet.style.setProperty('--drag', dy + 'px');
  };
  const up = () => {
    if (!active) return; active = false; sheet.classList.remove('dragging');
    const h = sheet.getBoundingClientRect().height;
    const peek = sheet.classList.contains('peek');
    if (Math.abs(dy) < 6 && performance.now() - t0 < 300 && peek) sheet.classList.remove('peek');       // tap the grabber to expand
    else if (peek && (dy < -30 || v < -0.4)) sheet.classList.remove('peek');                            // pull up to expand
    else if (!peek && sheet.dataset.peekable === '1' && dy > 60 && dy < h * 0.6 && v < 1.2) sheet.classList.add('peek'); // settle into peek
    else if (dy > h * 0.33 || (v > 0.55 && dy > 24)) { sheet.classList.remove('peek'); close(); }
    sheet.style.setProperty('--drag', '0px');
    void t0;
  };
  handles.forEach((h) => { h.addEventListener('pointerdown', down); h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up); });
}

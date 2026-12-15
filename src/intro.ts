// v9 opening flyover: one gentle camera move, about 5 seconds, once per day.
// Skippable at any time (Skip, or any tap / drag / scroll on the map); "Don't show again" turns it off
// for good (the Settings toggle turns it back on).
// Note: MapLibre jumpTo can leave terrain elevation at 0 (camera ends up inside the mountain in
// headless GL), so the start view is set in the map constructor and skipping uses a short easeTo.
import type { Map as MLMap, FlyToOptions } from 'maplibre-gl';

const OFF = 'bb3d.intro.off', DAY = 'bb3d.intro.day';
const today = () => new Date().toLocaleDateString('en-CA');
export const introDisabled = () => localStorage.getItem(OFF) === '1';
export const setIntroDisabled = (off: boolean) => { if (off) localStorage.setItem(OFF, '1'); else localStorage.removeItem(OFF); };
export const introDue = () => !introDisabled() && localStorage.getItem(DAY) !== today() && !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Camera for the map constructor: a little higher, wider and turned, so the flyover starts from rest. */
export function introStart(target: FlyToOptions) {
  const c = target.center as [number, number];
  return { center: [c[0] + 0.003, c[1] - 0.0045] as [number, number], zoom: (target.zoom ?? 13.8) - 0.55, pitch: Math.max(34, (target.pitch ?? 62) - 14), bearing: (target.bearing ?? 0) - 12 };
}

const DUR = 4800;

export function playIntro(map: MLMap, target: FlyToOptions, onDone?: () => void) {
  localStorage.setItem(DAY, today());
  const el = document.createElement('div');
  el.className = 'intro glass'; el.id = 'intro';
  el.innerHTML = '<label class="intro-chk"><input type="checkbox" id="introOff" /><i></i><span>Don\'t show again</span></label><button class="intro-skip" id="introSkip">Skip</button>';
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  let ended = false;
  const settle = () => { const t = map.getTerrain(); if (t && !(map as any).getCameraTargetElevation?.()) { map.setTerrain(null); map.setTerrain(t); } };
  const end = (skip: boolean) => {
    if (ended) return; ended = true;
    if ((el.querySelector('#introOff') as HTMLInputElement).checked) setIntroDisabled(true);
    el.classList.remove('show'); window.setTimeout(() => el.remove(), 450);
    if (skip) { map.stop(); map.easeTo({ ...target, duration: 650, easing: (t: number) => 1 - Math.pow(1 - t, 3) } as any); }
    cleanup(); onDone?.();
    window.setTimeout(settle, skip ? 750 : 50);
  };
  const onUser = () => end(true);
  const canvas = map.getCanvasContainer();
  const cleanup = () => { for (const ev of ['pointerdown', 'wheel', 'touchstart']) canvas.removeEventListener(ev, onUser); window.removeEventListener('keydown', onUser); map.off('moveend', onMoveEnd); };
  const onMoveEnd = () => { if (!map.isMoving()) end(false); };
  (el.querySelector('#introSkip') as HTMLButtonElement).onclick = () => end(true);
  (el.querySelector('#introOff') as HTMLInputElement).onchange = (e) => { if ((e.target as HTMLInputElement).checked) end(true); };
  for (const ev of ['pointerdown', 'wheel', 'touchstart']) canvas.addEventListener(ev, onUser, { passive: true });
  window.addEventListener('keydown', onUser);

  window.setTimeout(() => {
    if (ended) return;
    map.on('moveend', onMoveEnd);
    map.flyTo({ ...target, duration: DUR, curve: 1.2, easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2), essential: true });
    window.setTimeout(() => end(false), DUR + 1500); // safety net
  }, 350);
}

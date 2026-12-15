import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import * as maplibregl from 'maplibre-gl';
import { Dem, M2FT, MPS2MPH, haversine, bearing as brg, compass8 } from './dem';
import { Gps, Recorder, Simulator, type Fix, type SimRoute } from './tracker';
import { addSession, deleteSession, loadSessions, thin, toGpx, download, type Session, type TrackPoint } from './storage';
import { I, diffIcon } from './icons';
import { buildStyle, addMarkerImages, MARKERS, GROUPS, groupOf, groupInfo, MAJOR_POIS, speedHex, type Group, applyLineScale, pitchK, SLOPE_URL } from './map';
import type { GoogleView } from './google';
import { installDemProtocol, sunAt, fmtHour } from './demsource';
import { installV8, type CardAct } from './features';
import { installSheetDrag } from './sheet';
import { playIntro, introDue, introStart, introDisabled, setIntroDisabled } from './intro';

const DATA = './data/';
const GKEY = 'bb3d.googleKey';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (t: any) => String(t ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string));
const fmtTime = (s: number) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const n0 = (v: number) => Math.round(v).toLocaleString('en-US');
let toastT = 0;
const toast = (m: string, ms = 2800) => { const t = $('toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = window.setTimeout(() => t.classList.add('hidden'), ms); };
const EMPTY: any = { type: 'FeatureCollection', features: [] };
const LODGE_LABEL: Record<string, string> = { 'J. R. Simplot Lodge': 'Simplot Lodge', 'Frontier Point Nordic Lodge': 'Frontier Point' };
let lastTap = { x: innerWidth / 2, y: innerHeight / 2 };
const haptic = (ms = 8) => { try { if ('vibrate' in navigator && matchMedia('(pointer: coarse)').matches) navigator.vibrate(ms); } catch { /* unsupported */ } };
document.addEventListener('pointerdown', (e) => { const b = (e.target as HTMLElement).closest('button, .chip, .mem, label.tgl'); if (b) haptic(b.classList.contains('rec') ? 14 : 7); }, { passive: true, capture: true });
const angDiff = (a: number, b: number) => ((b - a + 540) % 360) - 180;

function lineMid(coords: number[][]): [number, number] {
  let L = 0; const seg: number[] = [];
  for (let i = 1; i < coords.length; i++) { const d = haversine(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]); seg.push(d); L += d; }
  let acc = 0;
  for (let i = 0; i < seg.length; i++) { if (acc + seg[i] >= L / 2) { const t = (L / 2 - acc) / (seg[i] || 1); return [coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t, coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t]; } acc += seg[i]; }
  return [coords[0][0], coords[0][1]];
}

async function boot() {
  const [dem, trails, lifts, pois, sims, slopeMeta] = await Promise.all([
    Dem.load(DATA + 'bogus-dem.json'),
    fetch(DATA + 'bogus-trails.geojson').then((r) => r.json()),
    fetch(DATA + 'bogus-lifts.geojson').then((r) => r.json()),
    fetch(DATA + 'bogus-pois.geojson').then((r) => r.json()),
    fetch(DATA + 'sim-routes.json').then((r) => r.json()),
    fetch(DATA + 'bogus-slope-overlay.json').then((r) => r.json()),
  ]);
  const ribbons = await fetch(DATA + 'bogus-ribbons.geojson').then((r) => r.json()).catch(() => ({ type: 'FeatureCollection', features: [] }));
  ribbons.features.forEach((f: any) => { f.properties.group = groupOf(f.properties); });
  const routes: SimRoute[] = sims.routes;
  await installDemProtocol();

  // ---------------------------------------------------------------- data prep
  trails.features.forEach((f: any, i: number) => { f.id = i; f.properties.group = groupOf(f.properties); f.properties.name = f.properties.name || ''; });
  lifts.features.forEach((f: any, i: number) => { f.id = i; });
  const liftLines = lifts.features.filter((f: any) => f.geometry.type === 'LineString');
  // v9: lift names sit along the lift line when the view is flat, and at the top terminal when tilted.
  const shortLiftName = (n: string) => String(n).replace(/\s*Chair\s*/i, ' ').replace(/\s+#\d+$/, '').replace(/\s+/g, ' ').trim();
  const ends = (f: any) => { const c = f.geometry.coordinates; const a = c[0], z = c[c.length - 1]; return (a[2] ?? 0) <= (z[2] ?? 0) ? { base: a, top: z } : { base: z, top: a }; };
  const liftLabels = { type: 'FeatureCollection', features: [
    ...liftLines.map((f: any) => ({ type: 'Feature', properties: { name: f.properties.name, type: f.properties.type, short: shortLiftName(f.properties.name), kind: 'line' }, geometry: f.geometry })),
    ...liftLines.flatMap((f: any) => { const e = ends(f); return [
      { type: 'Feature', properties: { name: f.properties.name, type: f.properties.type, short: shortLiftName(f.properties.name), kind: 'top' }, geometry: { type: 'Point', coordinates: e.top } },
      { type: 'Feature', properties: { name: f.properties.name, type: f.properties.type, short: shortLiftName(f.properties.name), kind: 'base' }, geometry: { type: 'Point', coordinates: e.base } }]; }),
  ] };
  const liftLinesFC = { type: 'FeatureCollection', features: liftLines };
  const seen = new Set<string>();
  pois.features = pois.features.filter((f: any) => { const k = f.properties.name; if (seen.has(k)) return false; seen.add(k); return true; });
  pois.features.forEach((f: any) => { const p = f.properties; p.label = p.name.replace('J. R. Simplot Lodge', 'Simplot Lodge').replace('Frontier Point Nordic Lodge', 'Frontier Point'); p.elevTxt = p.kind === 'peak' && p.elev_ft ? n0(p.elev_ft) + ' ft' : ''; });

  // dominant fall-line of the front side -> camera looks uphill at it
  let gx = 0, gy = 0;
  const downhill = trails.features.filter((f: any) => f.properties.type === 'downhill' && f.geometry.type === 'LineString');
  for (const f of downhill) for (const c of f.geometry.coordinates) { if (c[0] > -116.085) continue; const a = dem.aspectAt(c[1], c[0]); if (a) { const m = Math.hypot(a.gx, a.gy) || 1; gx += a.gx / m; gy += a.gy / m; } }
  const faceAspect = ((Math.atan2(gx, gy) * 180) / Math.PI + 360) % 360;
  const VIEW_BEARING = (faceAspect + 180) % 360;
  const bb = new maplibregl.LngLatBounds();
  downhill.forEach((f: any) => f.geometry.coordinates.forEach((c: number[]) => bb.extend([c[0], c[1]])));
  const mobile = () => innerWidth < 600;
  const frontC = (() => { const ps = ['Shafer Butte', 'Deer Point', 'J. R. Simplot Lodge', 'Pioneer Lodge'].map((n) => pois.features.find((x: any) => x.properties.name === n)?.geometry.coordinates).filter(Boolean); return [ps.reduce((a: number, c: number[]) => a + c[0], 0) / ps.length, ps.reduce((a: number, c: number[]) => a + c[1], 0) / ps.length] as [number, number]; })();

  // ---------------------------------------------------------------- map
  const homeView = (): any => ({ center: mobile() ? [-116.0915, 43.7672] : frontC, offset: mobile() ? [0, 10] : [0, 20], zoom: mobile() ? 12.42 : 13.85, pitch: 63, bearing: VIEW_BEARING });
  const willIntro = introDue() && !new URLSearchParams(location.search).has('nointro');
  let introStarted = false;
  const map = new maplibregl.Map({
    container: 'map',
    style: buildStyle({ ribbons, trails, lifts, liftLabels, liftLines: liftLinesFC, pois, slopeBounds: slopeMeta.bounds }),
    ...(willIntro ? introStart(homeView()) : { center: bb.getCenter(), zoom: mobile() ? 13.4 : 13.9, pitch: 62, bearing: VIEW_BEARING }), maxPitch: 85, minZoom: 11.3, maxZoom: 18.5, maxBounds: [[-116.24, 43.69], [-115.94, 43.85]],
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2), attributionControl: false, canvasContextAttributes: { antialias: true }, fadeDuration: 220, dragRotate: true, pitchWithRotate: true, touchPitch: true,
  } as any);
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
  // v10 proto: an empty GeoJSON source still costs tile-pyramid work on every frame while its layers are visible.
  // route / track / replay are empty most of the time, so their layers stay hidden until setData gives them features.
  const GATED: Record<string, string[]> = { route: ['route-halo', 'route-casing', 'route-line', 'route-lift'], track: ['track-glow', 'track-core'], replay: ['replay-glow', 'replay-core'] };
  const gate = () => { for (const sid of Object.keys(GATED)) { const src = map.getSource(sid) as any; if (!src || src.__gated) continue; src.__gated = true; const o = src.setData.bind(src);
    src.setData = (d: any, ...rest: any[]) => { const on = !!(d && (d.features ? d.features.length : d.type)); for (const id of GATED[sid]) if (map.getLayer(id) && (map.getLayoutProperty(id, 'visibility') !== 'none') !== on) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); return o(d, ...rest); }; } };
  map.on('load', gate); map.on('style.load', gate);
  // v9.3: MapLibre v6 treats styleimagemissing as notify-only; the resolver loads marker images on demand
  map.setMissingStyleImageResolver(async (id: string) => { if (MARKERS.includes(id)) await addMarkerImages(map, id); });
  (window as any).bb3d = { map, dem };
  let v8: Awaited<ReturnType<typeof installV8>> | null = null;

  // ---------------------------------------------------------------- chrome icons
  $('brandMark').innerHTML = I.mountain; $('brandChev').innerHTML = I.chev; $('tCompass').innerHTML = I.compass;
  const stackIcons: Record<string, string> = { layers: I.layers, history: I.stats, settings: I.settings, wx: I.cloud };
  document.querySelectorAll<HTMLButtonElement>('.sbtn[data-panel]').forEach((b) => (b.innerHTML = stackIcons[b.dataset.panel!]));
  document.querySelectorAll('.x').forEach((b) => (b.innerHTML = I.close));
  $('gClose').innerHTML = I.close + '<span>Close Earth</span>';
  const setAct = (id: string, icon: string, label?: string) => { const b = $(id); b.querySelector('i')!.innerHTML = icon; if (label) b.querySelector('span')!.textContent = label; };
  setAct('aGps', I.gps); setAct('aFollow', I.follow); setAct('aRecord', I.record); setAct('aSave', I.save); setAct('aSim', I.stop); setAct('aGo', I.route); setAct('aGroup', I.users); $('tSlope').innerHTML = I.slope;
  $('sSim').innerHTML = I.play + 'Simulate a run';

  // legend
  $('legend').innerHTML = '<div class="lh">Slope</div>' + [...slopeMeta.classes].reverse().map((c: any) => '<div class="lg"><i style="background:rgb(' + c.rgba.slice(0, 3).join(',') + ')"></i>' + esc(c.label.replace(' ', '')) + '</div>').join('');

  // ---------------------------------------------------------------- compass / badge / pitch
  const syncChrome = () => {
    const b = map.getBearing(), c = map.getCenter();
    ($('tCompass').querySelector('.ic') as HTMLElement).style.transform = 'rotate(' + -b + 'deg)';
    const e = dem.elevation(c.lat, c.lng);
    $('bElev').textContent = e !== undefined ? n0(e * M2FT) + ' ft' : (map.getZoom().toFixed(1) + 'z');
    const hd = ((b % 360) + 360) % 360; $('bHdg').textContent = compass8(hd) + ' ' + Math.round(hd) + '°';
    $('tPitch').textContent = map.getPitch() > 8 ? '2D' : '3D';
  };
  map.on('move', syncChrome);
  // keep line weights consistent across camera tilt (see LINE_WIDTHS in map.ts)
  let lastK = -1;
  const relines = () => { const k = Math.round(pitchK(map.getPitch()) * 40) / 40; if (k !== lastK) { lastK = k; applyLineScale(map, map.getPitch()); } };
  map.on('pitch', relines);
  // v9: lift names follow the lift line in flat views and move to the top terminal when the view is tilted
  let liftMode = '';
  const liftLabelMode = () => {
    const m = map.getPitch() >= 35 ? 'top' : 'line'; if (m === liftMode || !map.getLayer('lift-label-top')) return; liftMode = m;
    const on = $<HTMLInputElement>('lLabels').checked;
    map.setLayoutProperty('lift-label', 'visibility', on && m === 'line' ? 'visible' : 'none');
    map.setLayoutProperty('lift-label-top', 'visibility', on && m === 'top' ? 'visible' : 'none');
  };
  map.on('pitch', liftLabelMode); map.on('load', liftLabelMode); map.on('style.load', liftLabelMode);
  $<HTMLInputElement>('lLabels').addEventListener('change', () => { liftMode = ''; liftLabelMode(); });
  // v9.3: keep labels out from under the UI panels again (v9.2 removed the v9.1 check because it caused lag).
  // MapLibre has no collision inset, so once the camera has settled we check which labels are drawn beneath
  // each panel and hide those names. Cheap version: no idle trigger, never while the map is moving, 250 ms
  // settle, and ONE queryRenderedFeatures per panel rect covering all label layers. At most 3 passes per settle.
  const CHROME = ['#brand', '#badge', '#wxPill', '#stack', '#dock', '#telemetry', '.sheet.open', '#card', '#views:not(.hidden)', '#legend.on', '#intro'];
  const CHROME_LAYERS = ['lift-label', 'lift-label-top', 'poi-minor', 'trail-label', 'nordic-label', 'contour-label', 'poi-major'];
  const EDGE_LAYERS = ['lift-label-top', 'poi-minor', 'poi-major'];
  const chromeHidden: Record<string, Set<string>> = {}; const chromeApplied: Record<string, any> = {};
  const chromeStats = { runs: 0, queries: 0, ms: 0 }; (window as any).bb3dChrome = chromeStats;
  const chromeRects = () => { const mr = map.getContainer().getBoundingClientRect(); const out: [number, number, number, number][] = [];
    for (const sel of CHROME) for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) continue;
      const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
      if (r.width > innerWidth * 0.95 && r.height > innerHeight * 0.95) continue;
      if (r.right < mr.left || r.left > mr.right || r.bottom < mr.top || r.top > mr.bottom) continue;
      out.push([r.left - mr.left - 3, r.top - mr.top - 3, r.right - mr.left + 3, r.bottom - mr.top + 3]);
    } return out; };
  // base filter = whatever is on the layer now, unless that is the filter this check applied itself
  const chromeBaseOf = (id: string) => { const cur = map.getFilter(id) ?? null; const ap = chromeApplied[id];
    return ap && JSON.stringify(ap.filter) === JSON.stringify(cur) ? ap.base : cur; };
  const chromeSet = (id: string, hidden: Set<string>) => {
    const base = chromeBaseOf(id); chromeHidden[id] = hidden;
    if (!hidden.size) { chromeApplied[id] = null; map.setFilter(id, base); return; }
    const ex = ['!', ['in', ['get', 'name'], ['literal', [...hidden]]]];
    const f = base ? ['all', base, ex] : ex; map.setFilter(id, f as any); chromeApplied[id] = { base, filter: map.getFilter(id) ?? f };
  };
  let chromePass = 0;
  // v10 proto: same check, but time-sliced (one panel rect per slice, ~6 ms budget, a frame apart) and abandoned the moment a
  // new gesture starts, so a finger that lands right after a settle never waits behind a batch of terrain-raycast queries.
  let chromeGen = 0;
  map.on('movestart', () => { chromeGen++; });
  const applyChrome = () => {
    if (map.isMoving()) return;
    const gen = ++chromeGen; chromeStats.runs++;
    const c0 = map.getContainer(); const rects = chromeRects();
    // v10: thin strips along the screen edges, so a point label (lodge, summit, lift name) that would be cut off by the edge is
    // hidden like one under a panel. Line labels repeat along their run, so hiding one by name would drop the visible copies too.
    const nPanel = rects.length;
    rects.push([0, 0, 1, c0.clientHeight], [c0.clientWidth - 1, 0, c0.clientWidth, c0.clientHeight], [0, 0, c0.clientWidth, 1], [0, c0.clientHeight - 1, c0.clientWidth, c0.clientHeight]);
    const live = CHROME_LAYERS.filter((id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    // v10: copy the current set (sharing it made every pass look unchanged, so labels under panels were never hidden after a move)
    const found: Record<string, Set<string>> = {}; for (const id of CHROME_LAYERS) found[id] = new Set(chromeHidden[id] ?? []);
    const c = map.getContainer(); const W = c.clientWidth, H = c.clientHeight;
    let i = 0;
    const finish = () => {
      let changed = false;
      for (const id of live) { const prev = chromeHidden[id] ?? new Set<string>(); if (found[id].size !== prev.size || [...found[id]].some((n) => !prev.has(n))) { chromeSet(id, found[id]); changed = true; } }
      if (changed && ++chromePass < 3) window.setTimeout(applyChrome, 150); else chromePass = 0;
    };
    const step = () => {
      if (gen !== chromeGen || map.isMoving()) return;
      const t0 = performance.now();
      while (live.length && i < rects.length && performance.now() - t0 < 6) {
        const edge = i >= nPanel; const [x0, y0, x1, y1] = rects[i++]; chromeStats.queries++;
        const layers = edge ? live.filter((id) => EDGE_LAYERS.includes(id)) : live; if (!layers.length) continue;
        for (const f of map.queryRenderedFeatures([[Math.max(0, x0), Math.max(0, y0)], [Math.min(W, x1), Math.min(H, y1)]], { layers })) {
          const n = f.properties?.name; const lid = (f as any).layer?.id; if (n != null && lid && found[lid]) found[lid].add(String(n));
        }
      }
      chromeStats.ms += performance.now() - t0;
      if (live.length && i < rects.length) window.setTimeout(step, 16); else finish();
    };
    step();
  };
  const resetChrome = () => { for (const id of CHROME_LAYERS) if (map.getLayer(id) && chromeHidden[id]?.size) chromeSet(id, new Set()); };
  let chromeSettle = 0;
  // v10: a pending reset survives a later no-reset request (an idle right after moveend must not cancel the reset)
  let chromeReset = false;
  const scheduleChrome = (reset: boolean) => { chromeReset = chromeReset || reset; window.clearTimeout(chromeSettle); chromeSettle = window.setTimeout(() => {
    if (map.isMoving()) return; chromePass = 0; if (chromeReset) { chromeReset = false; resetChrome(); } window.setTimeout(applyChrome, 80); }, 250); };
  // v10: labels placed after the settle check (tiles or marker images still arriving) are caught on the next few idles
  let chromeIdle = 4;
  map.on('idle', () => { if (chromeIdle > 0 && !map.isMoving()) { chromeIdle--; scheduleChrome(false); } });
  map.on('moveend', () => { chromeIdle = 4; scheduleChrome(true); });
  map.on('pitchend', () => scheduleChrome(true));
  let chromeMut = 0;
  new MutationObserver(() => { window.clearTimeout(chromeMut); chromeMut = window.setTimeout(() => scheduleChrome(true), 50); })
    .observe(document.body, { attributes: true, subtree: true, attributeFilter: ['class'] });
  window.addEventListener('resize', () => scheduleChrome(true));
 map.on('load', relines); map.on('style.load', relines);
  $('tCompass').onclick = () => map.easeTo({ bearing: 0, duration: 700 });
  $('tTable').innerHTML = I.cube;
  $('tTable').onclick = () => { stopFollow(); hideCard(); VIEWS[0].go(); };
  $('tPitch').onclick = () => map.easeTo({ pitch: map.getPitch() > 8 ? 0 : 62, duration: 800 });

  // ---------------------------------------------------------------- camera presets
  const poiLL = (name: string): [number, number] => pois.features.find((x: any) => x.properties.name === name).geometry.coordinates;
  const liftF = (prefix: string) => liftLines.find((l: any) => String(l.properties.name).startsWith(prefix));
  const liftView = (prefix: string, zoom = 14.9) => { const f = liftF(prefix); const c = f.geometry.coordinates; const a = c[0], z = c[c.length - 1];
    const [lo, hi] = (a[2] ?? 0) < (z[2] ?? 0) ? [a, z] : [z, a]; return { center: lineMid(c), zoom, bearing: brg(lo[1], lo[0], hi[1], hi[0]), pitch: 66 }; };
  const VIEWS: { name: string; icon: string; go: () => void }[] = [
    { name: 'Full Mountain', icon: I.mountain, go: () => map.flyTo({ center: mobile() ? [-116.0915, 43.7672] as [number, number] : frontC, offset: mobile() ? [0, 10] : [0, 20], zoom: mobile() ? 12.42 : 13.85, pitch: 63, bearing: VIEW_BEARING, duration: 2200 }) },
    { name: 'Deer Point', icon: I.peak, go: () => map.flyTo({ center: poiLL('Deer Point'), zoom: 15.4, pitch: 68, bearing: VIEW_BEARING, duration: 2400 }) },
    { name: 'Superior', icon: I.lift, go: () => map.flyTo({ ...liftView('Superior'), duration: 2400 }) },
    { name: 'Pine Creek', icon: I.lift, go: () => map.flyTo({ ...liftView('Pine Creek', 14.6), duration: 2400 }) },
    { name: 'Morning Star', icon: I.lift, go: () => map.flyTo({ ...liftView('Morning Star'), duration: 2400 }) },
    { name: 'Showcase', icon: I.lift, go: () => map.flyTo({ ...liftView('Showcase', 15.5), duration: 2400 }) },
    { name: 'Base Lodge', icon: I.lodge, go: () => map.flyTo({ center: poiLL('J. R. Simplot Lodge'), zoom: 16.2, pitch: 64, bearing: (VIEW_BEARING + 180) % 360, duration: 2400 }) },
  ];
  const views = $('views');
  for (const v of VIEWS) { const b = document.createElement('button'); b.className = 'vbtn'; b.innerHTML = v.icon + esc(v.name); b.onclick = () => { stopFollow(); v.go(); toggleViews(false); }; $('viewList').appendChild(b); }
  const toggleViews = (on?: boolean) => { const o = on ?? views.classList.contains('hidden'); views.classList.toggle('hidden', !o); $('brand').classList.toggle('on', o); if (o) closeSheets(); };
  $('brand').onclick = () => toggleViews();

  // ---------------------------------------------------------------- sheets
  const closeSheets = () => { document.querySelectorAll('.sheet').forEach((s) => s.classList.remove('open', 'peek')); document.querySelectorAll('[data-panel]').forEach((b) => b.classList.remove('on')); document.body.classList.remove('sheet-open'); (document.activeElement as HTMLElement | null)?.blur?.(); };
  const openSheet = (id: string) => {
    const s = $('panel-' + id); closeSheets(); toggleViews(false); hideCard();
    s.classList.add('open'); document.body.classList.add('sheet-open'); document.querySelectorAll('[data-panel="' + id + '"]').forEach((b) => b.classList.add('on'));
    if (id === 'history') renderHistory();
  };
  document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((b) => (b.onclick = () => {
    const open = !$('panel-' + b.dataset.panel).classList.contains('open'); if (open) openSheet(b.dataset.panel!); else closeSheets();
  }));
  document.querySelectorAll<HTMLElement>('.sheet').forEach((sh) => installSheetDrag(sh, closeSheets));
  document.querySelectorAll<HTMLButtonElement>('.sheet .x').forEach((b) => (b.onclick = closeSheets));

  // ---------------------------------------------------------------- layers
  const visible = new Set<Group>(GROUPS.map((g) => g.id));
  const TRAIL_LAYERS = ['trail-area', 'trail-area-edge', 'trail-casing', 'trail-line', 'trail-dash', 'trail-hit', 'trail-label', 'nordic-label', 'bc-casing', 'bc-line', 'bc-label'];
  const baseFilters: Record<string, any> = {};
  const applyGroups = () => {
    for (const id of TRAIL_LAYERS) { if (!(id in baseFilters)) baseFilters[id] = map.getFilter(id);
      map.setFilter(id, ['all', baseFilters[id] ?? true, ['in', ['get', 'group'], ['literal', [...visible]]]] as any); }
  };
  for (const g of GROUPS) {
    const c = document.createElement('button'); c.className = 'chip'; c.innerHTML = diffIcon(g.id === 'freeride' ? 'park' : g.id) + esc(g.label);
    c.onclick = () => { if (visible.has(g.id)) visible.delete(g.id); else visible.add(g.id); c.classList.toggle('off', !visible.has(g.id)); applyGroups(); };
    $('groupChips').appendChild(c);
  }
  const vis = (ids: string[], on: boolean) => ids.forEach((id) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
  $<HTMLInputElement>('lLifts').onchange = (e) => vis(['lift-casing', 'lift-line', 'lift-tower', 'lift-hit', 'lift-label'], (e.target as HTMLInputElement).checked);
  $<HTMLInputElement>('lLabels').onchange = (e) => vis(['trail-label', 'nordic-label', 'lift-label', 'lift-label-top', 'lift-terminal', 'poi-minor', 'poi-major', 'contour-label'], (e.target as HTMLInputElement).checked);
  const applySun = (t: number) => {
    const S = sunAt(t);
    map.setPaintProperty('hillshade', 'hillshade-illumination-direction', S.az);
    try { map.setPaintProperty('hillshade', 'hillshade-illumination-altitude', S.alt); } catch { /* older styles */ }
    map.setPaintProperty('hillshade', 'hillshade-highlight-color', S.highlight);
    map.setPaintProperty('hillshade', 'hillshade-shadow-color', S.shadow);
    map.setPaintProperty('hillshade', 'hillshade-accent-color', S.accent);
    map.setPaintProperty('hillshade', 'hillshade-exaggeration', 0.46 + 0.2 * S.warm);
    // the Blender sun bake is lit from 220 deg; fade it out as the live sun swings away, keep the sky/AO bake
    const d = Math.abs(((S.az - 220 + 540) % 360) - 180);
    map.setPaintProperty('relief-sun', 'raster-opacity', Math.max(0, 1 - d / 75) * 0.9);
    map.setPaintProperty('relief-ao', 'raster-opacity', 0.85 + 0.15 * Math.min(1, d / 75));
    map.setSky({ 'sky-color': S.sky, 'horizon-color': S.horizon, 'fog-color': S.fog, 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.8, 'fog-ground-blend': 0.32, 'atmosphere-blend': 0 } as any);
    $('lSunOut').textContent = fmtHour(t);
  };
  $<HTMLInputElement>('lSun').oninput = (e) => applySun(+(e.target as HTMLInputElement).value);
  $<HTMLInputElement>('lRelief').onchange = (e) => vis(['relief-ao', 'relief-sun'], (e.target as HTMLInputElement).checked);
  $<HTMLInputElement>('lContour').onchange = (e) => vis(['contour-minor', 'contour-index', 'contour-label'], (e.target as HTMLInputElement).checked);
  $<HTMLInputElement>('lTable').onchange = (e) => vis(['mask-fill', 'rim', 'rim-glow'], (e.target as HTMLInputElement).checked);
  $<HTMLInputElement>('lRibbon').onchange = (e) => vis(['run-snow', 'ribbon-sel'], (e.target as HTMLInputElement).checked);
  $<HTMLInputElement>('lHill').onchange = (e) => vis(['hillshade'], (e.target as HTMLInputElement).checked);
  $<HTMLInputElement>('lExag').oninput = (e) => { const v = +(e.target as HTMLInputElement).value; map.setTerrain({ source: 'dem', exaggeration: v }); $('lExagOut').textContent = v.toFixed(2) + '×'; };
  $<HTMLInputElement>('lSlopeOp').oninput = (e) => { const v = +(e.target as HTMLInputElement).value; map.setPaintProperty('slope', 'raster-opacity', v); $('lSlopeOpOut').textContent = Math.round(v * 100) + '%'; };
  let slopeOn = false;
  let slopeLoaded = false;
  const setSlope = (on: boolean) => { if (on && !slopeLoaded) { slopeLoaded = true; (map.getSource('slope') as any)?.updateImage({ url: SLOPE_URL }); } slopeOn = on; vis(['slope'], on); $('tSlope').classList.toggle('on', on); $<HTMLInputElement>('lSlope').checked = on; $('legend').classList.toggle('on', on); };
  $<HTMLInputElement>('lSlope').onchange = (e) => setSlope((e.target as HTMLInputElement).checked);
  $('tSlope').onclick = () => setSlope(!slopeOn);
  document.querySelectorAll<HTMLButtonElement>('#baseSeg button').forEach((b) => (b.onclick = () => {
    if (b.dataset.base === 'earth') { openEarth(); return; }
    document.querySelectorAll('#baseSeg button').forEach((x) => x.classList.toggle('on', x === b));
    vis(['sat'], b.dataset.base === 'sat'); vis(['topo'], b.dataset.base === 'topo');
  }));

  // ---------------------------------------------------------------- tap to inspect
  const probe = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'probe' }) });
  const hideCard = () => { $('card').classList.add('hidden'); map.setFilter('trail-sel-glow', ['==', ['get', 'name'], '__none__']); map.setFilter('ribbon-sel', ['==', ['get', 'name'], '__none__']); map.setFilter('lift-sel-glow', ['==', ['get', 'name'], '__none__']); probe.remove(); };
  const stat = (k: string, v: string, u = '') => '<div><span>' + k + '</span><b>' + v + (u ? '<small>' + u + '</small>' : '') + '</b></div>';
  let cardNote = '';
  const showCard = (badge: string, title: string, sub: string, stats: string, acts: CardAct[] = []) => {
    const c = $('card'); c.innerHTML = '<div class="card-h"><div class="dbadge">' + badge + '</div><div><h3>' + esc(title) + '</h3><p>' + esc(sub) + '</p></div><button class="x" aria-label="Close">' + I.close + '</button></div>' + (stats ? '<div class="cstats">' + stats + '</div>' : '') + (cardNote ? '<p class="cnote">' + cardNote + '</p>' : '') +
      (acts.length ? '<div class="cacts">' + acts.map((a, i) => '<button class="btn' + (a.primary ? ' primary' : '') + '" data-ai="' + i + '">' + a.icon + esc(a.label) + '</button>').join('') + '</div>' : '');
    cardNote = '';
    c.classList.remove('hidden', 'closing');
    const rct = c.getBoundingClientRect();
    c.style.setProperty('--ox', Math.max(0, Math.min(rct.width, lastTap.x - rct.left)) + 'px'); c.style.setProperty('--oy', Math.max(0, Math.min(rct.height, lastTap.y - rct.top)) + 'px');
    c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
    (c.querySelector('.x') as HTMLButtonElement).onclick = hideCard;
    c.querySelectorAll<HTMLButtonElement>('[data-ai]').forEach((b) => (b.onclick = () => acts[+b.dataset.ai!].fn()));
  };
  const aspectOfLines = (lines: number[][][]) => { let x = 0, y = 0; for (const l of lines) for (const c of l) { const a = dem.aspectAt(c[1], c[0]); if (a) { const m = Math.hypot(a.gx, a.gy) || 1; x += a.gx / m; y += a.gy / m; } }
    return x || y ? ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360 : NaN; };
  const inspectTrail = (f: any) => {
    const p = f.properties; const name = p.name;
    const segs = name ? trails.features.filter((t: any) => t.properties.name === name && t.properties.group === p.group) : [trails.features[f.id]];
    const lines = segs.map((s: any) => (s.geometry.type === 'Polygon' ? s.geometry.coordinates[0] : s.geometry.coordinates));
    const len = segs.reduce((a: number, s: any) => a + (s.properties.length_m || 0), 0);
    const top = Math.max(...segs.map((s: any) => s.properties.top_elev_ft || 0)), bot = Math.min(...segs.map((s: any) => s.properties.bottom_elev_ft || 99999));
    const avg = segs.reduce((a: number, s: any) => a + (s.properties.avg_slope_deg || 0) * (s.properties.length_m || 0), 0) / (len || 1);
    const mx = Math.max(...segs.map((s: any) => s.properties.max_slope_deg || 0));
    const asp = aspectOfLines(lines); const g = groupInfo(p.group);
    map.setFilter('trail-sel-glow', name ? ['==', ['get', 'name'], name] : ['==', ['id'], f.id]);
    map.setFilter('ribbon-sel', name ? ['==', ['get', 'name'], name] : ['==', ['get', 'tid'], p.id ?? '__none__']);
    map.setFilter('lift-sel-glow', ['==', ['get', 'name'], '__none__']); probe.remove();
    const type = p.type === 'downhill' ? (p.grooming ? 'Groomed' : 'Ungroomed') : p.type === 'nordic' ? 'Nordic ' + (p.grooming || '') : p.type;
    const au = typeof p.audit === 'string' ? JSON.parse(p.audit) : p.audit;
    const notes: string[] = [];
    if (p.official) notes.push('Official map: ' + p.official + (p.official_lifts ? ' · ' + p.official_lifts : ''));
    if (au && au.inside_after_pct != null) notes.push('Lidar check: ' + au.inside_after_pct + '% inside the cleared run corridor' + (p.width_m ? ' · ~' + p.width_m + ' m wide' : '') + (au.snapped ? ' · re-centered on the cut' : ''));
    if (p.group === 'backcountry') notes.push('<b class="warn">Out of bounds in places: not patrolled, avalanche terrain.</b> Bogus Basin currently prohibits uphill traffic of any kind. Check the daily report before you go.');
    const stt = name && p.type === 'downhill' ? v8?.statusFor('run', name) : null; if (stt?.note) notes.unshift(stt.note);
    cardNote = notes.join('<br>');
    const canRoute = !!name && p.type === 'downhill' && p.group !== 'backcountry' && !!v8?.router.targetsFor('run', name).length;
    showCard(diffIcon(p.group === 'freeride' ? 'park' : p.group), name || 'Unnamed run', (stt?.html ? '' : '') + g.label + ' · ' + g.long + ' · ' + type,
      stat('Length', (len / 1609.344).toFixed(2), 'mi') + stat('Vertical', n0(Math.max(0, top - bot)), 'ft') + stat('Aspect', isNaN(asp) ? '–' : compass8(asp) + ' ' + Math.round(asp) + '°') +
      stat('Avg slope', avg.toFixed(0) + '°') + stat('Max slope', mx.toFixed(0) + '°') + stat('Elevation', n0(top) + '–' + n0(bot), 'ft'),
      canRoute ? [{ label: 'Directions', icon: I.route, primary: true, fn: () => v8!.routeTo({ kind: 'run', name }) }] : []);
    if (stt?.html) $('card').querySelector('.card-h p')!.insertAdjacentHTML('afterbegin', stt.html + ' ');
  };
  const inspectLift = (f: any) => {
    const p = f.properties; const full = liftLines.find((l: any) => l.properties.name === p.name) ?? f; const q = full.properties;
    map.setFilter('lift-sel-glow', ['==', ['get', 'name'], p.name]); map.setFilter('trail-sel-glow', ['==', ['get', 'name'], '__none__']); probe.remove();
    const kind = q.type === 'magic_carpet' ? 'Surface lift' : (q.occupancy ? q.occupancy + '-seat chair' : 'Chairlift');
    const stl = v8?.statusFor('lift', q.name); cardNote = stl?.note || '';
    showCard(I.lift, q.name, kind + (q.duration_min ? ' · ' + q.duration_min + ' min ride' : ''),
      stat('Length', (+q.length_mi || q.length_m / 1609.344).toFixed(2), 'mi') + stat('Vertical', n0(q.vertical_ft || 0), 'ft') + stat('Avg grade', (q.avg_slope_deg ?? 0).toFixed(0) + '°') +
      stat('Top', n0(q.top_elev_ft || 0), 'ft') + stat('Base', n0(q.bottom_elev_ft || 0), 'ft') + stat('Seats', q.occupancy ? String(q.occupancy) : '–'),
      v8?.router.targetsFor('lift', q.name).length ? [{ label: 'Directions', icon: I.route, primary: true, fn: () => v8!.routeTo({ kind: 'lift', name: q.name }) }] : []);
    if (stl?.html) $('card').querySelector('.card-h p')!.insertAdjacentHTML('afterbegin', stl.html + ' ');
  };
  const inspectPlace = (f: any) => {
    const p = f.properties; const ll = (f.geometry as any).coordinates as [number, number];
    map.setFilter('trail-sel-glow', ['==', ['get', 'name'], '__none__']); map.setFilter('lift-sel-glow', ['==', ['get', 'name'], '__none__']);
    probe.setLngLat(ll).addTo(map);
    const e = dem.elevation(ll[1], ll[0]); const lodge = p.kind === 'lodge';
    const lodgeName = Object.keys(v8?.router.g.lodges ?? {}).find((n) => n === p.name);
    showCard(lodge ? I.lodge : I.peak, LODGE_LABEL[p.name] || p.name, lodge ? 'Lodge' : 'Summit',
      stat('Elevation', p.elev_ft ? n0(p.elev_ft) : e !== undefined ? n0(e * M2FT) : '–', 'ft') + stat('Latitude', ll[1].toFixed(4)) + stat('Longitude', ll[0].toFixed(4)),
      v8 ? [{ label: 'Directions', icon: I.route, primary: true, fn: () => v8!.routeTo(lodgeName ? { kind: 'lodge', name: lodgeName } : { kind: 'point', name: p.name, lat: ll[1], lon: ll[0] }) }] : []);
  };
  const inspectTerrain = (ll: maplibregl.LngLat) => {
    const e = dem.elevation(ll.lat, ll.lng), s = dem.slopeAt(ll.lat, ll.lng), a = dem.aspectAt(ll.lat, ll.lng);
    map.setFilter('trail-sel-glow', ['==', ['get', 'name'], '__none__']); map.setFilter('lift-sel-glow', ['==', ['get', 'name'], '__none__']);
    if (e === undefined) { hideCard(); return; }
    probe.setLngLat(ll).addTo(map);
    const cls = slopeMeta.classes.find((c: any) => (s ?? 0) >= c.min && (s ?? 0) < c.max);
    showCard('<span class="dif" style="display:block;width:16px;height:16px;border-radius:5px;background:rgb(' + (cls?.rgba.slice(0, 3).join(',') ?? '255,255,255') + ')"></span>', 'Terrain', (cls?.name ?? '') + ' · ' + ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5),
      stat('Elevation', n0(e * M2FT), 'ft') + stat('Slope', (s ?? 0).toFixed(0) + '°') + stat('Aspect', a ? compass8(a.aspect) + ' ' + Math.round(a.aspect) + '°' : '–'),
      v8 ? [{ label: 'Route here', icon: I.route, primary: true, fn: () => v8!.routeTo({ kind: 'point', name: 'Dropped pin', lat: ll.lat, lon: ll.lng }) }, { label: 'Meet here', icon: I.flag, fn: () => { v8!.setPin(ll.lat, ll.lng); hideCard(); } }] : []);
  };
  map.on('click', (e) => {
    lastTap = { x: e.point.x, y: e.point.y }; haptic(6);
    if (v8?.interceptClick(e.lngLat)) return;
    toggleViews(false); closeSheets();
    const bx: [maplibregl.PointLike, maplibregl.PointLike] = [[e.point.x - 12, e.point.y - 12], [e.point.x + 12, e.point.y + 12]];
    // v9: labels and their glyphs are tappable and open the same cards
    const lab = ['poi-major', 'poi-minor', 'lift-label', 'lift-label-top', 'lift-terminal'].filter((id) => map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    const lb = lab.length ? map.queryRenderedFeatures(bx, { layers: lab }) : [];
    if (lb.length) {
      const f = lb[0];
      if (f.layer.id.startsWith('lift')) { const full = liftLines.find((l: any) => l.properties.name === f.properties.name); if (full) return inspectLift(full); }
      return inspectPlace(f);
    }
    const lf = map.getLayer('lift-hit') && map.getLayoutProperty('lift-hit', 'visibility') !== 'none' ? map.queryRenderedFeatures(bx, { layers: ['lift-hit'] }) : [];
    if (lf.length) return inspectLift(lf[0]);
    const tf = map.queryRenderedFeatures(bx, { layers: ['trail-hit'] });
    if (tf.length) { const best = tf.find((f) => f.properties.name) ?? tf[0]; return inspectTrail({ ...best, id: best.id, properties: best.properties }); }
    inspectTerrain(e.lngLat);
  });
  map.on('mousemove', (e) => { const f = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ['trail-hit', 'lift-hit', 'poi-major', 'poi-minor', 'lift-label', 'lift-label-top', 'lift-terminal'].filter((id) => map.getLayer(id)) }); map.getCanvas().style.cursor = f.length ? 'pointer' : ''; });

  // ---------------------------------------------------------------- GPS / record / simulate
  const puckEl = document.createElement('div'); puckEl.className = 'puck'; puckEl.innerHTML = '<div class="cone"></div><div class="pulse"></div><div class="dot"></div>';
  const puck = new maplibregl.Marker({ element: puckEl, rotationAlignment: 'map', pitchAlignment: 'map' });
  let puckOn = false;
  const rec = new Recorder();
  let follow = false, sim: Simulator | null = null, lastFix: Fix | null = null, camBearing = map.getBearing(), lastMph = 0;
  const trackFeats: any[] = []; let trackDirty = false;
  const flushTrack = () => { if (!trackDirty) return; trackDirty = false; (map.getSource('track') as maplibregl.GeoJSONSource)?.setData({ type: 'FeatureCollection', features: trackFeats } as any); };
  const clearTrack = () => { trackFeats.length = 0; trackDirty = true; flushTrack(); };
  const pushSeg = (a: TrackPoint, b: TrackPoint) => { trackFeats.push({ type: 'Feature', properties: { mph: (a[4] + b[4]) / 2 }, geometry: { type: 'LineString', coordinates: [[a[2], a[1]], [b[2], b[1]]] } }); trackDirty = true; };
  setInterval(flushTrack, 250);

  const stopFollow = () => { follow = false; $('aFollow').classList.remove('on'); };
  map.on('dragstart', (e: any) => { if (e.originalEvent && follow) { stopFollow(); toast('Follow paused. Tap Follow to re-center.'); } });

  const sel = $<HTMLSelectElement>('simRoute');
  routes.forEach((r, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = r.label + ' · ' + n0(r.vertical_ft) + ' ft'; sel.appendChild(o); });
  sel.value = '1';

  const syncDock = () => {
    const gps = gpsCtl.active, simOn = !!sim?.running;
    $('dock').classList.toggle('active', gps || simOn || rec.state !== 'idle');
    $('aGps').classList.toggle('on', gps);
    $('aFollow').classList.toggle('hidden', !(gps || simOn)); $('aFollow').classList.toggle('on', follow);
    const r = $('aRecord'); r.classList.toggle('on', rec.state === 'recording');
    setAct('aRecord', rec.state === 'recording' ? I.pause : I.record, rec.state === 'recording' ? 'Pause' : rec.state === 'paused' ? 'Resume' : 'Record');
    $('aSave').classList.toggle('hidden', rec.state === 'idle' || rec.points.length < 2 || simOn);
    $('aSim').classList.toggle('hidden', !simOn); $('aSim').classList.toggle('on', simOn);
  };
  const hud = () => {
    const s = rec.stats();
    $('tSpeed').textContent = String(Math.round(lastMph)); $('tMax').textContent = String(Math.round(Math.max(s.maxMph, 0)));
    $('tVert').textContent = n0(s.verticalFt); $('tDist').textContent = s.distanceMi.toFixed(2); $('tTime').textContent = fmtTime(rec.elapsedS());
    if (lastFix) { const e = dem.elevation(lastFix.lat, lastFix.lon) ?? (lastFix.altM ?? NaN); $('tElev').textContent = isNaN(e) ? '–' : n0(e * M2FT); const sl = dem.slopeAt(lastFix.lat, lastFix.lon); $('tSlope').textContent = sl === undefined ? '–' : sl.toFixed(0) + '°'; }
  };
  setInterval(() => { if (rec.state === 'recording') hud(); }, 1000);

  const onFix = (f: Fix) => {
    lastFix = f;
    const eleM = dem.elevation(f.lat, f.lon) ?? f.altM ?? 0;
    lastMph = Math.max(0, (f.speedMps ?? 0) * MPS2MPH);
    puck.setLngLat([f.lon, f.lat]); if (!puckOn) { puck.addTo(map); puckOn = true; }
    if (f.heading != null && !isNaN(f.heading)) puck.setRotation(f.heading);
    const before = rec.points.length;
    if (rec.add(f, eleM * M2FT, lastMph) && before > 0) pushSeg(rec.points[before - 1], rec.points[before]);
    if (follow) {
      if (f.heading != null && !isNaN(f.heading) && lastMph > 2) camBearing += angDiff(camBearing, f.heading) * (f.sim ? 0.18 : 0.35);
      map.easeTo({ center: [f.lon, f.lat], bearing: camBearing, pitch: 64, zoom: 16.2, duration: f.sim ? 230 : 900, easing: (t) => t, padding: { top: innerHeight * 0.28, bottom: 0, left: 0, right: 0 } });
    }
    hud(); syncDock(); if (!f.sim) v8?.onFix();
  };
  const gpsCtl = new Gps((f) => { if (!sim?.running) onFix(f); }, (m) => { toast(m, 5000); gpsCtl.stop(); syncDock(); });
  const startFollow = () => { follow = true; camBearing = map.getBearing(); $('aFollow').classList.add('on'); if (lastFix) map.easeTo({ center: [lastFix.lon, lastFix.lat], zoom: 16.4, pitch: 70, duration: 900 }); };

  let wake: any = null;
  const keepAwake = async (on: boolean) => { try { if (on && $<HTMLInputElement>('sWake').checked && 'wakeLock' in navigator) wake = await (navigator as any).wakeLock.request('screen'); else if (!on && wake) { await wake.release(); wake = null; } } catch { /* ignore */ } };

  $('aGps').onclick = () => {
    if (gpsCtl.active) { gpsCtl.stop(); stopFollow(); if (rec.state === 'recording') rec.pause(); }
    else { if (sim?.running) stopSim(); gpsCtl.start(); toast('Finding your location…'); startFollow(); }
    syncDock();
  };
  $('aFollow').onclick = () => { if (follow) stopFollow(); else startFollow(); syncDock(); };
  $('aRecord').onclick = () => {
    if (rec.state === 'idle') { if (!gpsCtl.active && !sim?.running) { gpsCtl.start(); startFollow(); } rec.start(!!sim?.running); clearTrack(); keepAwake(true); toast('Recording. Your track is drawn as you ski.'); }
    else if (rec.state === 'recording') rec.pause(); else rec.resume();
    hud(); syncDock();
  };
  $('aSave').onclick = () => {
    if (rec.points.length < 2) return;
    const st = rec.stats(); const d = new Date(rec.startedAt);
    const name = (rec.simulated ? 'Simulated · ' : '') + d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    addSession({ id: String(rec.startedAt) + Math.random().toString(36).slice(2, 6), name, startedAt: rec.startedAt, endedAt: Date.now(), simulated: rec.simulated, stats: st, points: thin(rec.points) });
    rec.state = 'idle'; rec.points = []; keepAwake(false); toast('Run saved to history. ' + st.distanceMi.toFixed(2) + ' mi · ' + n0(st.verticalFt) + ' ft vert'); syncDock(); hud();
  };
  const stopSim = () => { sim?.stop(); sim = null; if (rec.state === 'recording') rec.pause(); syncDock(); };
  $('sSim').onclick = () => { closeSheets(); if (!sim?.running) $('aSim').click(); };
  $('aSim').onclick = () => {
    if (sim?.running) { stopSim(); return; }
    if (gpsCtl.active) gpsCtl.stop();
    hideCard(); closeSheets(); toggleViews(false);
    const r = routes[+sel.value] ?? routes[0];
    rec.start(true); clearTrack(); lastMph = 0;
    sim = new Simulator(r, dem, onFix, () => { if (rec.state === 'recording') rec.pause(); sim = null; syncDock(); hud(); toast('Run complete. Tap Save to keep it.', 5000); }, +$<HTMLSelectElement>('simSpeed').value);
    const c0 = r.coords[0], c1 = r.coords[Math.min(8, r.coords.length - 1)];
    camBearing = brg(c0[1], c0[0], c1[1], c1[0]); follow = true;
    map.flyTo({ center: [c0[0], c0[1]], zoom: 16.2, pitch: 64, bearing: camBearing, duration: 1800, padding: { top: innerHeight * 0.28, bottom: 0, left: 0, right: 0 } });
    window.setTimeout(() => { sim?.start(); syncDock(); }, 1900);
    toast(r.label);
    syncDock();
  };

  // ---------------------------------------------------------------- history
  let replayT = 0;
  const chart = (s: Session) => {
    const pts = s.points; if (pts.length < 2) return '';
    const Wd = 320, H = 110, t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1;
    const eMin = Math.min(...pts.map((p) => p[3])), eMax = Math.max(...pts.map((p) => p[3])) || eMin + 1, vMax = Math.max(10, ...pts.map((p) => p[4]));
    const X = (t: number) => ((t - t0) / (t1 - t0 || 1)) * Wd;
    const E = (e: number) => H - 8 - ((e - eMin) / (eMax - eMin || 1)) * (H - 26);
    const V = (v: number) => H - 4 - (v / vMax) * (H - 20);
    const step = Math.max(1, Math.floor(pts.length / 220)); const sp = pts.filter((_, i) => i % step === 0);
    const area = 'M0,' + H + ' ' + sp.map((p) => 'L' + X(p[0]).toFixed(1) + ',' + E(p[3]).toFixed(1)).join(' ') + ' L' + Wd + ',' + H + 'Z';
    const segs = sp.slice(1).map((p, i) => '<line x1="' + X(sp[i][0]).toFixed(1) + '" y1="' + V(sp[i][4]).toFixed(1) + '" x2="' + X(p[0]).toFixed(1) + '" y2="' + V(p[4]).toFixed(1) + '" stroke="' + speedHex(p[4]) + '"/>').join('');
    return '<svg class="chart" viewBox="0 0 ' + Wd + ' ' + H + '" preserveAspectRatio="none"><defs><linearGradient id="eg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(255,255,255,.22)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></linearGradient></defs>' +
      '<path d="' + area + '" fill="url(#eg)"/><g stroke-width="2" stroke-linecap="round" fill="none">' + segs + '</g>' +
      '<text x="4" y="12" fill="rgba(255,255,255,.55)" font-size="9" font-weight="600">' + n0(eMax) + ' ft · ' + Math.round(vMax) + ' mph</text></svg>';
  };
  const replay = (s: Session) => {
    clearInterval(replayT); closeSheets(); stopFollow();
    const pts = s.points; const b = new maplibregl.LngLatBounds(); pts.forEach((p) => b.extend([p[2], p[1]]));
    map.fitBounds(b, { pitch: 60, bearing: map.getBearing(), padding: mobile() ? { top: 100, bottom: 140, left: 30, right: 70 } : 140, duration: 1600 });
    const src = map.getSource('replay') as maplibregl.GeoJSONSource; const feats: any[] = []; let i = 1;
    const per = Math.max(1, Math.ceil(pts.length / 240));
    window.setTimeout(() => {
      replayT = window.setInterval(() => {
        for (let k = 0; k < per && i < pts.length; k++, i++) feats.push({ type: 'Feature', properties: { mph: (pts[i - 1][4] + pts[i][4]) / 2 }, geometry: { type: 'LineString', coordinates: [[pts[i - 1][2], pts[i - 1][1]], [pts[i][2], pts[i][1]]] } });
        src.setData({ type: 'FeatureCollection', features: feats } as any);
        const p = pts[Math.min(i, pts.length - 1)]; puck.setLngLat([p[2], p[1]]); if (!puckOn) { puck.addTo(map); puckOn = true; }
        if (i > 1) puck.setRotation(brg(pts[i - 2][1], pts[i - 2][2], p[1], p[2]));
        if (i >= pts.length) clearInterval(replayT);
      }, 40);
    }, 1700);
  };
  const renderHistory = () => {
    const list = loadSessions().slice().reverse(); const body = $('histBody');
    const day0 = new Date(); day0.setHours(0, 0, 0, 0);
    const today = list.filter((s) => !s.simulated && s.startedAt >= day0.getTime());
    const live = rec.state !== 'idle' && !rec.simulated ? rec.stats() : null;
    const tv = today.reduce((a, s) => a + s.stats.verticalFt, 0) + (live?.verticalFt ?? 0), td = today.reduce((a, s) => a + s.stats.distanceMi, 0) + (live?.distanceMi ?? 0);
    const tm = Math.max(0, ...today.map((s) => s.stats.maxMph), live?.maxMph ?? 0), tt = today.reduce((a, s) => a + s.stats.durationS, 0) + (live ? rec.elapsedS() : 0);
    const todayHtml = '<h3 style="margin-top:6px">Today</h3><div class="today"><div><span>Vertical</span><b>' + n0(tv) + '<small>ft</small></b></div><div><span>Distance</span><b>' + td.toFixed(1) + '<small>mi</small></b></div><div><span>Top speed</span><b>' + Math.round(tm) + '<small>mph</small></b></div>' +
      '<div><span>Sessions</span><b>' + (today.length + (live ? 1 : 0)) + '</b></div><div><span>Time</span><b>' + fmtTime(tt) + '</b></div><div><span>Season</span><b>' + n0(list.filter((s) => !s.simulated).reduce((a, s) => a + s.stats.verticalFt, 0)) + '<small>ft</small></b></div></div>' + (list.length ? '<h3>Saved runs</h3>' : '');
    if (!list.length) { body.innerHTML = todayHtml + '<div class="empty">No saved runs yet. Tap <b>Record</b> on the mountain, or try <b>Simulate a run</b> in Settings.</div>'; return; }
    body.innerHTML = todayHtml + list.map((s) => '<div class="run" data-id="' + esc(s.id) + '"><div class="run-h"><b>' + esc(s.name) + '</b><span>' + fmtTime(s.stats.durationS) + '</span></div>' +
      '<div class="run-s"><span>' + s.stats.maxMph.toFixed(0) + '<em>max mph</em></span><span>' + s.stats.avgMph.toFixed(0) + '<em>avg</em></span><span>' + s.stats.distanceMi.toFixed(2) + '<em>mi</em></span><span>' + n0(s.stats.verticalFt) + '<em>ft vert</em></span></div>' +
      chart(s) + '<div class="row-btns"><button class="btn" data-a="replay">' + I.replay + 'Replay</button><button class="btn" data-a="gpx">' + I.download + 'GPX</button><button class="btn danger" data-a="del">' + I.trash + '</button></div></div>').join('');
    body.querySelectorAll<HTMLButtonElement>('button[data-a]').forEach((b) => (b.onclick = () => {
      const id = (b.closest('.run') as HTMLElement).dataset.id!; const s = loadSessions().find((x) => x.id === id); if (!s) return;
      if (b.dataset.a === 'replay') replay(s);
      else if (b.dataset.a === 'gpx') download('bogus-basin-' + new Date(s.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.gpx', toGpx(s));
      else { deleteSession(id); renderHistory(); }
    }));
  };

  // ---------------------------------------------------------------- Google Earth 3D (optional, lazy)
  let gview: GoogleView | null = null;
  const keyIn = $<HTMLInputElement>('gKey'); keyIn.value = localStorage.getItem(GKEY) || '';
  const openEarth = async () => {
    const key = localStorage.getItem(GKEY);
    if (!key) { closeSheets(); $('panel-settings').classList.add('open'); keyIn.focus(); toast('Paste your Google Maps API key to open Google Earth 3D.'); return; }
    closeSheets(); $('gstage').classList.remove('hidden'); toast('Loading Google Photorealistic 3D…');
    try { const { createGoogleView } = await import('./google'); const c = map.getCenter(); gview = await createGoogleView($('gview'), key, trails, [c.lat, c.lng]); if (lastFix) gview.setSkier(lastFix.lat, lastFix.lon); }
    catch (e: any) { toast('Google 3D failed: ' + (e?.message || e), 6000); closeEarth(); }
  };
  const closeEarth = () => { gview?.destroy(); gview = null; $('gview').innerHTML = ''; $('gstage').classList.add('hidden'); };
  $('gClose').onclick = closeEarth;
  $('gSave').onclick = () => { const v = keyIn.value.trim(); if (!v) return toast('Enter a key first'); localStorage.setItem(GKEY, v); openEarth(); };
  $('gClear').onclick = () => { localStorage.removeItem(GKEY); keyIn.value = ''; toast('Key removed from this device'); };

  // ---------------------------------------------------------------- go
  map.once('load', () => {
    addMarkerImages(map); applyGroups(); applySun(+$<HTMLInputElement>('lSun').value); document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'); syncChrome(); syncDock();
    if (willIntro) {
      // begin once the loading screen has faded, so the whole move is visible
      const begin = () => { if (introStarted) return; introStarted = true; window.setTimeout(() => playIntro(map, homeView()), 500); };
      const lo = $('loading');
      if (lo.classList.contains('done')) begin();
      else { new MutationObserver((_, ob) => { if (lo.classList.contains('done')) { ob.disconnect(); begin(); } }).observe(lo, { attributes: true, attributeFilter: ['class'] }); window.setTimeout(begin, 11000); }
} else VIEWS[0].go();
    const si = $<HTMLInputElement>('sIntro'); si.checked = !introDisabled(); si.onchange = () => setIntroDisabled(!si.checked);
    installV8({ map, toast, getFix: () => lastFix && !lastFix.sim ? lastFix : null, startLocate: (f) => { if (!gpsCtl.active) { if (sim?.running) stopSim(); gpsCtl.start(); toast('Finding your location…'); } if (f) startFollow(); syncDock(); },
      openSheet, closeSheets, hideCard, mobile, showCard }).then((x) => { v8 = x; (window as any).bb3d.v8 = x; }).catch((e) => console.warn('v8 features failed', e));
    // v9 speed: fetch the 2.1 MB contour lines only once the first view is up, or sooner if the user zooms in
    let contoursAsked = false;
    const loadContours = () => { if (contoursAsked) return; contoursAsked = true; fetch('./data/bogus-contours.geojson').then((r) => r.json()).then((fc) => (map.getSource('contours') as any)?.setData(fc)).catch(() => { contoursAsked = false; }); };
    const contourCheck = () => { if (map.getZoom() >= 13.3) loadContours(); };
    map.on('zoomend', contourCheck);
    map.once('idle', () => window.setTimeout(loadContours, 1500)); window.setTimeout(loadContours, 12000);
    let done = false; const finish = () => { if (done) return; done = true; $('loading').classList.add('done'); document.body.classList.add('ready'); };
    map.once('idle', finish); window.setTimeout(finish, 9000);
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}

boot().catch((e) => { console.error(e); const l = $('loading'); l.querySelector('p')!.textContent = 'Failed to load: ' + (e?.message || e); });

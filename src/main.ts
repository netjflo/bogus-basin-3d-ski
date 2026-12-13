import './style.css';
import * as THREE from 'three';
import { Dem, M2FT, MPS2MPH } from './dem';
import { Engine, GROUP_STYLE, SPEED_COLORS, speedIdx, type Group, type Light, type TrailRec, type LiftRec } from './engine';
import { Gps, Recorder, Simulator, type Fix, type SimRoute } from './tracker';
import { addSession, deleteSession, loadSessions, thin, toGpx, download, type Session } from './storage';
import { I, diffIcon } from './icons';
import type { GoogleView } from './google';

const DATA = './data/';
const KEY = 'bb3d.googleKey';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (t: any) => String(t ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string));
const fmtTime = (s: number) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
let toastT = 0;
const toast = (m: string, ms = 2800) => { const t = $('toast'); t.textContent = m; t.classList.remove('hidden'); clearTimeout(toastT); toastT = window.setTimeout(() => t.classList.add('hidden'), ms); };

async function boot() {
  const [dem, trails, lifts, pois, sims] = await Promise.all([
    Dem.load(DATA + 'bogus-dem.json'),
    fetch(DATA + 'bogus-trails.geojson').then((r) => r.json()),
    fetch(DATA + 'bogus-lifts.geojson').then((r) => r.json()),
    fetch(DATA + 'bogus-pois.geojson').then((r) => r.json()),
    fetch(DATA + 'sim-routes.json').then((r) => r.json()),
  ]);
  const routes: SimRoute[] = sims.routes;
  const eng = new Engine($('stage'), dem);
  await eng.init({ trails, lifts });
  (window as any).bb3d = { eng };

  // ------------------------------------------------ icons
  $('brandMark').innerHTML = I.mountain;
  const toolIcons: Record<string, string> = { views: I.camera, layers: I.layers, history: I.history, settings: I.settings };
  document.querySelectorAll<HTMLButtonElement>('.tool').forEach((b) => (b.innerHTML = toolIcons[b.dataset.panel!]));
  document.querySelectorAll('.x').forEach((b) => (b.innerHTML = I.close));
  const setAct = (id: string, icon: string, label?: string) => { const b = $(id); b.querySelector('i')!.outerHTML = '<i>' + icon + '</i>'; if (label) b.querySelector('span')!.textContent = label; };
  setAct('aGps', I.gps); setAct('aFollow', I.follow); setAct('aRecord', I.record); setAct('aSave', I.save); setAct('aSim', I.play); setAct('aSlope', I.slope);

  // ------------------------------------------------ camera presets
  const poi = (name: string) => { const f = pois.features.find((x: any) => x.properties.name === name); return eng.local(f.geometry.coordinates[1], f.geometry.coordinates[0]); };
  const lift = (prefix: string) => eng.lifts.find((l) => String(l.props.name).startsWith(prefix))!;
  const center = eng.trails.filter((t) => t.group !== 'nordic').reduce((a, t) => a.add(t.mid), new THREE.Vector3()).divideScalar(Math.max(1, eng.trails.filter((t) => t.group !== 'nordic').length));
  const VIEWS = [
    { name: 'Full Mountain', icon: I.mountain, t: center, h: 352, p: -33, r: innerWidth < 600 ? 7600 : 5300 },
    { name: 'Deer Point', icon: I.peak, t: poi('Deer Point'), h: 20, p: -26, r: 1700 },
    { name: 'Superior', icon: I.lift, t: lift('Superior').mid, h: 70, p: -24, r: 1900 },
    { name: 'Pine Creek', icon: I.lift, t: lift('Pine Creek').mid, h: 200, p: -26, r: 2100 },
    { name: 'Morning Star', icon: I.lift, t: lift('Morning Star').mid, h: 330, p: -24, r: 1600 },
    { name: 'Showcase', icon: I.lift, t: lift('Showcase').mid, h: 10, p: -24, r: 1300 },
    { name: 'Base Lodge', icon: I.lodge, t: poi('J. R. Simplot Lodge'), h: 25, p: -22, r: 900 },
  ];
  const go = (v: (typeof VIEWS)[number], d = 1.8) => { eng.stopFollow(); $('aFollow').classList.remove('on'); eng.flyTo(v.t, v.h, v.p, v.r, d); };
  for (const v of VIEWS) { const b = document.createElement('button'); b.className = 'vbtn'; b.innerHTML = v.icon + v.name; b.onclick = () => { go(v); closeSheets(); }; $('viewList').appendChild(b); }
  go(VIEWS[0], 0);

  // ------------------------------------------------ sheets
  const closeSheets = () => { document.querySelectorAll('.sheet').forEach((s) => s.classList.remove('open')); document.querySelectorAll('.tool').forEach((t) => t.classList.remove('on')); };
  document.querySelectorAll<HTMLButtonElement>('.tool').forEach((b) => b.addEventListener('click', () => {
    const s = $('panel-' + b.dataset.panel); const open = s.classList.contains('open'); closeSheets();
    if (!open) { s.classList.add('open'); b.classList.add('on'); if (b.dataset.panel === 'history') renderHistory(); }
  }));
  document.querySelectorAll('.sheet .x').forEach((x) => x.addEventListener('click', closeSheets));

  // ------------------------------------------------ labels (collision-tested, minimal)
  const labelsEl = $('labels');
  interface Lbl { el: HTMLDivElement; pos: THREE.Vector3; w: number; h: number; prio: number; kind: 'landmark' | 'trail' | 'lift'; key: string }
  const mk = (html: string, pos: THREE.Vector3, prio: number, kind: Lbl['kind'], key: string): Lbl => {
    const el = document.createElement('div'); el.className = 'lbl' + (kind !== 'landmark' ? ' trail' : ''); el.innerHTML = html; labelsEl.appendChild(el);
    return { el, pos, w: 0, h: 0, prio, kind, key };
  };
  const pf = (n: string) => pois.features.find((x: any) => x.properties.name === n)?.properties;
  const landmarks: Lbl[] = [
    mk(I.peak + 'Deer Point <small>' + (pf('Deer Point')?.elev_ft ?? '').toLocaleString() + ' ft</small>', poi('Deer Point').add(new THREE.Vector3(0, 8, 0)), 10, 'landmark', 'dp'),
    mk(I.peak + 'Shafer Butte <small>' + (pf('Shafer Butte')?.elev_ft ?? '').toLocaleString() + ' ft</small>', poi('Shafer Butte').add(new THREE.Vector3(0, 8, 0)), 9, 'landmark', 'sb'),
    mk(I.lodge + 'Simplot Lodge', poi('J. R. Simplot Lodge').add(new THREE.Vector3(0, 6, 0)), 8, 'landmark', 'sl'),
    mk(I.lodge + 'Pioneer Lodge', poi('Pioneer Lodge').add(new THREE.Vector3(0, 6, 0)), 7, 'landmark', 'pl'),
    mk(I.lift + 'Superior', lift('Superior').top.clone().add(new THREE.Vector3(0, 10, 0)), 6, 'landmark', 'su'),
    mk(I.lift + 'Pine Creek', lift('Pine Creek').mid.clone().add(new THREE.Vector3(0, 10, 0)), 5, 'landmark', 'pc'),
  ];
  const dyn = new Map<string, Lbl>();
  const trailLbl = (tr: TrailRec) => { const k = 't:' + tr.props.name; let l = dyn.get(k); if (!l) { l = mk(diffIcon(tr.group) + esc(tr.props.name), tr.mid, 1, 'trail', k); dyn.set(k, l); } l.pos = tr.mid; return l; };
  const liftLbl = (lf: LiftRec) => { const k = 'l:' + lf.props.name; let l = dyn.get(k); if (!l) { l = mk(I.lift + esc(lf.props.name), lf.mid, 2, 'lift', k); dyn.set(k, l); } l.pos = lf.mid; return l; };
  let selected: { kind: 'trail' | 'lift'; rec: TrailRec | LiftRec } | null = null;
  let frameN = 0;
  eng.onFrame = () => {
    if (++frameN % 2) return;
    const cand: Lbl[] = [];
    if (selected) cand.push(selected.kind === 'trail' ? trailLbl(selected.rec as TrailRec) : liftLbl(selected.rec as LiftRec));
    const dist = eng.camDistance(eng.controls.target);
    cand.push(...landmarks);
    if (dist < 2200) {
      const vis = eng.groupVisibility;
      const near = eng.trails.filter((t) => t.props.name && vis[t.group] && (t.props.length_m ?? 0) > 150).map((t) => ({ t, d: eng.camDistance(t.mid) })).filter((x) => x.d < 2000).sort((a, b) => a.d - b.d);
      const seen = new Set<string>(); let n = 0;
      for (const x of near) { if (seen.has(x.t.props.name)) continue; seen.add(x.t.props.name); cand.push(trailLbl(x.t)); if (++n >= 7) break; }
      eng.lifts.filter((l) => l.cum.length && eng.camDistance(l.mid) < 1800).slice(0, 3).forEach((l) => cand.push(liftLbl(l)));
    }
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const shown = new Set<Lbl>();
    const W = innerWidth, H = innerHeight;
    for (const l of cand) {
      if (shown.has(l)) continue;
      const p = eng.project(l.pos); if (!p.visible) continue;
      if (!l.w) { l.w = l.el.offsetWidth || 100; l.h = l.el.offsetHeight || 24; }
      const r = { x: p.x - l.w / 2, y: p.y - l.h - 9, w: l.w, h: l.h };
      if (r.x < 6 || r.x + r.w > W - 6 || r.y < 70 || r.y + r.h > H - 90) continue;
      if (placed.some((q) => r.x < q.x + q.w + 6 && r.x + r.w + 6 > q.x && r.y < q.y + q.h + 4 && r.y + r.h + 4 > q.y)) continue;
      placed.push(r); shown.add(l);
      l.el.style.transform = 'translate(' + r.x.toFixed(1) + 'px,' + r.y.toFixed(1) + 'px)';
      l.el.classList.toggle('sel', !!selected && cand[0] === l);
    }
    for (const l of [...landmarks, ...dyn.values()]) l.el.classList.toggle('show', shown.has(l));
  };

  // ------------------------------------------------ style switcher
  let gview: GoogleView | null = null;
  const setSeg = (s: string) => document.querySelectorAll<HTMLButtonElement>('#styleSeg button').forEach((b) => b.classList.toggle('on', b.dataset.style === s));
  async function setStyle(s: string) {
    if (s === 'google') {
      const key = localStorage.getItem(KEY);
      if (!key) { closeSheets(); $('panel-settings').classList.add('open'); toast('Add a Google Maps API key to open Earth 3D'); return; }
      setSeg('google'); toast('Loading Google Earth 3D', 2000);
      try {
        const { createGoogleView } = await import('./google');
        $('gstage').classList.remove('hidden'); $('stage').classList.add('hidden'); labelsEl.classList.add('hidden'); eng.pauseRendering(true);
        gview = await createGoogleView($('gstage'), key, trails, [(dem.b.north + dem.b.south) / 2, (dem.b.east + dem.b.west) / 2]);
      } catch (e) { console.error(e); toast('Google 3D tiles failed. Check the key has Map Tiles API enabled.', 5000); setStyle('winter'); }
      return;
    }
    if (gview) { gview.destroy(); gview = null; }
    $('gstage').classList.add('hidden'); $('stage').classList.remove('hidden'); labelsEl.classList.remove('hidden'); eng.pauseRendering(false);
    setSeg(s);
    if (s === 'satellite') { toast('Draping satellite imagery', 1800); const t = await eng.loadSatellite(); eng.setStyle('satellite', t); }
    else eng.setStyle('winter');
  }
  document.querySelectorAll<HTMLButtonElement>('#styleSeg button').forEach((b) => (b.onclick = () => setStyle(b.dataset.style!)));

  // ------------------------------------------------ slope + layers
  const legend = $('legend');
  const bands = [['<15°', '#22c55e'], ['15–25°', '#3b82f6'], ['25–30°', '#facc15'], ['30–35°', '#f97316'], ['35–45°', '#ef4444'], ['>45°', '#c026d3']];
  let iso: number | null = null;
  bands.forEach(([t, c], i) => {
    const b = document.createElement('button'); b.className = 'lg'; b.innerHTML = '<i style="background:' + c + '"></i>' + t;
    b.onclick = () => { iso = iso === i ? null : i; eng.setIsolate(iso); legend.querySelectorAll('.lg').forEach((x, k) => x.classList.toggle('on', k === iso)); legend.classList.toggle('iso', iso !== null); };
    legend.appendChild(b);
  });
  let slopeOn = false;
  const setSlope = (on: boolean) => { slopeOn = on; eng.setSlope(on); legend.classList.toggle('hidden', !on); $('aSlope').classList.toggle('on', on); $<HTMLInputElement>('lSlope').checked = on; };
  $('aSlope').onclick = () => setSlope(!slopeOn);
  $<HTMLInputElement>('lSlope').onchange = (e) => setSlope((e.target as HTMLInputElement).checked);
  const op = $<HTMLInputElement>('lSlopeOp'); op.oninput = () => { eng.setSlopeOpacity(+op.value); $('lSlopeOpOut').textContent = Math.round(+op.value * 100) + '%'; };
  $<HTMLInputElement>('lContour').onchange = (e) => eng.setContours((e.target as HTMLInputElement).checked);
  $<HTMLInputElement>('lLifts').onchange = (e) => eng.setLiftsVisible((e.target as HTMLInputElement).checked);
  const ex = $<HTMLInputElement>('lExag'); let exT = 0;
  ex.oninput = () => { $('lExagOut').textContent = (+ex.value).toFixed(2) + '×'; clearTimeout(exT); exT = window.setTimeout(() => { eng.setExaggeration(+ex.value); landmarks.forEach((l) => (l.pos.y = eng.local(...eng.toLatLon(l.pos)).y + 8)); refreshTrack(); }, 200); };
  document.querySelectorAll<HTMLButtonElement>('#lightSeg button').forEach((b) => (b.onclick = () => {
    eng.setLight(b.dataset.light as Light); document.querySelectorAll('#lightSeg button').forEach((x) => x.classList.toggle('on', x === b));
  }));
  const counts = new Map<Group, number>(); eng.trails.forEach((t) => counts.set(t.group, (counts.get(t.group) || 0) + 1));
  for (const g of Object.keys(GROUP_STYLE) as Group[]) {
    if (!counts.get(g)) continue;
    const c = document.createElement('button'); c.className = 'chip' + (eng.groupVisibility[g] ? ' on' : ''); c.innerHTML = diffIcon(g) + GROUP_STYLE[g].label;
    c.onclick = () => { const on = !c.classList.contains('on'); c.classList.toggle('on', on); eng.setGroupVisible(g, on); };
    $('groupChips').appendChild(c);
  }

  // ------------------------------------------------ picking + card
  const card = $('card');
  const closeCard = () => { card.classList.add('hidden'); selected = null; eng.setHighlight(null); };
  const kv = (k: string, v: any, u = '') => (v === undefined || v === null || v === '' ? '' : '<div><span>' + k + '</span><b>' + v + '<small>' + u + '</small></b></div>');
  const showCard = (html: string) => { card.innerHTML = '<button class="x" aria-label="Close">' + I.close + '</button>' + html; card.classList.remove('hidden'); card.querySelector('.x')!.addEventListener('click', closeCard); };
  function pick(x: number, y: number) {
    let best: { d: number; kind: 'trail' | 'lift'; rec: any } | null = null;
    const vis = eng.groupVisibility;
    for (const t of eng.trails) { if (!vis[t.group]) continue; for (let i = 0; i < t.pts.length; i += 2) { const p = eng.project(t.pts[i]); if (!p.visible) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < 18 && (!best || d < best.d)) best = { d, kind: 'trail', rec: t }; } }
    for (const l of eng.lifts) for (let i = 0; i < l.path.length; i++) { const p = eng.project(l.path[i]); if (!p.visible) continue; const d = Math.hypot(p.x - x, p.y - y); if (d < 18 && (!best || d < best.d - 2)) best = { d, kind: 'lift', rec: l }; }
    if (best) {
      selected = { kind: best.kind, rec: best.rec }; const p = best.rec.props;
      if (best.kind === 'trail') {
        eng.setHighlight(best.rec.pts);
        showCard('<div class="card-h">' + diffIcon(best.rec.group) + '<div><h4>' + esc(p.name || 'Unnamed run') + '</h4><div class="sub">' + GROUP_STYLE[best.rec.group as Group].label + (p.grooming ? ' · ' + esc(p.grooming) : '') + '</div></div></div>' +
          '<div class="kv">' + kv('Length', p.length_mi, ' mi') + kv('Vertical', p.vertical_ft?.toLocaleString(), ' ft') + kv('Avg slope', p.avg_slope_deg, '°') + kv('Max slope', p.max_slope_deg, '°') + '</div>');
      } else {
        eng.setHighlight(best.rec.path);
        showCard('<div class="card-h">' + I.lift + '<div><h4>' + esc(p.name) + '</h4><div class="sub">' + esc(String(p.type).replace('_', ' ')) + (p.occupancy ? ' · ' + p.occupancy + ' seat' : '') + '</div></div></div>' +
          '<div class="kv">' + kv('Length', p.length_mi, ' mi') + kv('Rise', p.vertical_ft?.toLocaleString(), ' ft') + kv('Top', p.top_elev_ft?.toLocaleString(), ' ft') + kv('Pitch', p.avg_slope_deg, '°') + '</div>');
      }
      return;
    }
    const hit = eng.pickTerrain((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    if (!hit) return closeCard();
    const [lat, lon] = eng.toLatLon(hit); const e = dem.elevation(lat, lon), s = dem.slopeAt(lat, lon);
    if (e === undefined || s === undefined) return closeCard();
    selected = null; eng.setHighlight(null);
    const band = s < 15 ? 0 : s < 25 ? 1 : s < 30 ? 2 : s < 35 ? 3 : s < 45 ? 4 : 5;
    showCard('<div class="card-h">' + I.pin + '<div><h4>Terrain</h4><div class="sub"><span style="color:' + bands[band][1] + '">●</span> ' + bands[band][0] + ' slope band</div></div></div>' +
      '<div class="kv">' + kv('Elevation', Math.round(e * M2FT).toLocaleString(), ' ft') + kv('Slope', s.toFixed(1), '°') + kv('Lat', lat.toFixed(4)) + kv('Lon', lon.toFixed(4)) + '</div>');
  }
  const cv = eng.renderer.domElement; let down: { x: number; y: number; t: number } | null = null;
  cv.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; if (eng.follow) stopFollow(); });
  cv.addEventListener('pointerup', (e) => { if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 450) { closeSheets(); pick(e.clientX, e.clientY); } down = null; });

  // ------------------------------------------------ live: GPS / record / simulate
  const dock = $('dock');
  const rec = new Recorder();
  let live: { lat: number; lon: number; mph: number }[] = [];
  let sessionMax = 0, ema = 0;
  let sim: Simulator | null = null; let simLabel = '';
  const T = { speed: $('tSpeed'), max: $('tMax'), elev: $('tElev'), slope: $('tSlope'), vert: $('tVert'), dist: $('tDist'), time: $('tTime') };
  const refreshTrack = () => eng.setTrack(live);
  const isLive = () => gps.active || !!sim?.running || rec.state !== 'idle';
  function syncDock() {
    dock.classList.toggle('live', isLive());
    $('aFollow').classList.toggle('hidden', !eng.hasSkier); $('aFollow').classList.toggle('on', eng.follow);
    $('aSave').classList.toggle('hidden', rec.state === 'idle');
    $('aGps').classList.toggle('on', gps.active);
    const r = $('aRecord'); r.classList.toggle('on', rec.state === 'recording');
    setAct('aRecord', rec.state === 'recording' ? I.pause : I.record, rec.state === 'recording' ? 'Pause' : rec.state === 'paused' ? 'Resume' : 'Record');
    setAct('aSim', sim?.running ? I.stop : I.play, sim?.running ? 'Stop' : 'Simulate'); $('aSim').classList.toggle('on', !!sim?.running);
  }
  function stats() {
    const a = rec.state !== 'idle'; const s = rec.stats();
    T.max.textContent = (a ? s.maxMph : sessionMax).toFixed(0); T.vert.textContent = a ? s.verticalFt.toLocaleString() : '0';
    T.dist.textContent = a ? s.distanceMi.toFixed(2) : '0.00'; T.time.textContent = a ? fmtTime(s.durationS) : '0:00';
  }
  function onFix(f: Fix) {
    const raw = (f.speedMps ?? 0) * MPS2MPH; ema = f.sim ? raw : ema * 0.4 + raw * 0.6; const mph = ema < 0.8 ? 0 : ema;
    eng.setSkier(f.lat, f.lon, f.heading ?? 0, f.sim ? 200 : 900);
    gview?.setSkier(f.lat, f.lon);
    const eM = dem.elevation(f.lat, f.lon); const ft = eM !== undefined ? eM * M2FT : (f.altM ?? 0) * M2FT; const sl = dem.slopeAt(f.lat, f.lon);
    sessionMax = Math.max(sessionMax, mph);
    if (rec.add(f, ft, mph)) { live.push({ lat: f.lat, lon: f.lon, mph }); refreshTrack(); }
    T.speed.textContent = mph.toFixed(mph < 10 ? 1 : 0); T.speed.style.color = mph < 1 ? '#fff' : SPEED_COLORS[speedIdx(mph)].color;
    T.elev.textContent = ft ? Math.round(ft).toLocaleString() : '–'; T.slope.textContent = sl !== undefined ? sl.toFixed(0) + '°' : '–';
    stats(); syncDock();
  }
  setInterval(stats, 1000);
  let firstFix = true;
  const gps = new Gps((f) => { if (sim?.running) return; onFix(f); if (firstFix) { firstFix = false; if (dem.inside(f.lat, f.lon)) startFollow(); else toast('Outside Bogus Basin. Live slope works on the mountain.'); } }, (m) => { toast(m, 5000); syncDock(); });
  function startFollow() { if (!eng.hasSkier) return; eng.startFollow(); syncDock(); }
  function stopFollow() { eng.stopFollow(); syncDock(); }
  $('aFollow').onclick = () => (eng.follow ? stopFollow() : startFollow());
  $('aGps').onclick = () => { if (gps.active) { gps.stop(); if (!sim?.running) eng.hideSkier(); } else { gps.start(); firstFix = true; toast('Finding you'); } syncDock(); };
  let wake: any = null;
  const wakeOn = async () => { try { if ($<HTMLInputElement>('sWake').checked && 'wakeLock' in navigator) wake = await (navigator as any).wakeLock.request('screen'); } catch { /* not allowed */ } };
  const wakeOff = () => { try { wake?.release(); } catch { /* ignore */ } wake = null; };
  const startRec = (simulated: boolean) => { live = []; refreshTrack(); rec.start(simulated); wakeOn(); };
  $('aRecord').onclick = () => {
    if (rec.state === 'idle') { if (!gps.active && !sim?.running) { gps.start(); firstFix = true; } startRec(!!sim?.running); toast('Recording'); }
    else if (rec.state === 'recording') rec.pause(); else rec.resume();
    syncDock();
  };
  $('aSave').onclick = () => {
    rec.pause(); const s = rec.stats();
    if (rec.points.length < 2) { rec.state = 'idle'; wakeOff(); syncDock(); return toast('Nothing recorded yet'); }
    const d = new Date(rec.startedAt);
    addSession({ id: rec.startedAt + Math.random().toString(36).slice(2, 6), name: (rec.simulated ? 'Simulated · ' + simLabel : 'Bogus Basin') + ' · ' + d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
      startedAt: rec.startedAt, endedAt: Date.now(), simulated: rec.simulated, stats: s, points: thin(rec.points) });
    rec.state = 'idle'; wakeOff(); syncDock(); stats();
    toast('Saved · ' + s.distanceMi + ' mi · ' + s.verticalFt.toLocaleString() + ' ft · ' + s.maxMph + ' mph max', 4000);
  };
  const routeSel = $<HTMLSelectElement>('simRoute');
  routes.forEach((r, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = r.label; routeSel.appendChild(o); });
  $('aSim').onclick = () => {
    if (sim?.running) { sim.stop(); if (rec.state === 'recording') rec.pause(); syncDock(); return; }
    const r = routes[+routeSel.value || 0]; simLabel = r.label;
    if (gps.active) gps.stop();
    eng.hideSkier();
    sim = new Simulator(r, dem, onFix, () => { if (rec.state === 'recording') rec.pause(); syncDock(); toast('Run complete. Tap Save to keep it.', 5000); }, +$<HTMLSelectElement>('simSpeed').value);
    startRec(true); sim.start(); syncDock();
    setTimeout(startFollow, 250);
    toast(r.label, 3000);
  };

  // ------------------------------------------------ history
  const body = $('histBody');
  function renderHistory() {
    const ss = loadSessions().slice().reverse();
    if (!ss.length) { body.innerHTML = '<p class="muted">No runs yet. Record on the hill, or tap Simulate to try a descent from home.</p>'; return; }
    body.innerHTML = '';
    for (const s of ss) {
      const b = document.createElement('button'); b.className = 'sess';
      b.innerHTML = '<b>' + esc(s.name) + '</b><span>' + s.stats.distanceMi + ' mi · ' + s.stats.verticalFt.toLocaleString() + ' ft · ' + s.stats.maxMph + ' mph · ' + fmtTime(s.stats.durationS) + '</span>';
      b.onclick = () => showSession(s); body.appendChild(b);
    }
  }
  function chart(s: Session): string {
    const P = s.points; if (P.length < 2) return '';
    const W = 300, H = 120, t0 = P[0][0], t1 = P[P.length - 1][0] || t0 + 1;
    const e0 = Math.min(...P.map((p) => p[3])), e1 = Math.max(...P.map((p) => p[3])) || e0 + 1, vM = Math.max(20, ...P.map((p) => p[4]));
    const X = (t: number) => ((t - t0) / (t1 - t0 || 1)) * W, YE = (e: number) => H - 8 - ((e - e0) / (e1 - e0 || 1)) * (H - 28), YV = (v: number) => H - 8 - (v / vM) * (H - 28);
    const area = 'M0 ' + H + ' ' + P.map((p) => 'L' + X(p[0]).toFixed(1) + ' ' + YE(p[3]).toFixed(1)).join(' ') + ' L' + W + ' ' + H + 'Z';
    let segs = ''; for (let i = 1; i < P.length; i++) segs += '<line x1="' + X(P[i - 1][0]).toFixed(1) + '" y1="' + YV(P[i - 1][4]).toFixed(1) + '" x2="' + X(P[i][0]).toFixed(1) + '" y2="' + YV(P[i][4]).toFixed(1) + '" stroke="' + SPEED_COLORS[speedIdx(P[i][4])].color + '"/>';
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none"><defs><linearGradient id="eg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(255,255,255,.28)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></linearGradient></defs>' +
      '<path d="' + area + '" fill="url(#eg)"/><g stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke">' + segs + '</g>' +
      '<text x="4" y="12" fill="rgba(255,255,255,.6)" font-size="10">' + Math.round(vM) + ' mph</text><text x="' + (W - 4) + '" y="12" fill="rgba(255,255,255,.6)" font-size="10" text-anchor="end">' + e1.toLocaleString() + ' ft</text></svg>';
  }
  function showSession(s: Session) {
    const st = s.stats;
    body.innerHTML = '<button class="back" id="hBack">' + I.back + 'All runs</button><h4 style="margin:6px 0 0;font-size:16px">' + esc(s.name) + '</h4>' +
      '<div class="kv">' + kv('Max', st.maxMph, ' mph') + kv('Avg', st.avgMph, ' mph') + kv('Dist', st.distanceMi, ' mi') + kv('Vert', st.verticalFt.toLocaleString(), ' ft') + '</div>' + chart(s) +
      '<div class="row-btns"><button class="btn primary" id="hView">View</button><button class="btn" id="hGpx">' + I.download + 'GPX</button><button class="btn danger" id="hDel">' + I.trash + 'Delete</button></div>';
    const pts = s.points.map((p) => ({ lat: p[1], lon: p[2], mph: p[4] }));
    const view = () => {
      live = pts; refreshTrack(); stopFollow();
      const vs = pts.map((p) => eng.local(p.lat, p.lon)); const bb = new THREE.Box3().setFromPoints(vs); const c = bb.getCenter(new THREE.Vector3());
      eng.flyTo(c, 340, -38, Math.max(bb.getSize(new THREE.Vector3()).length() * 1.6, 700));
    };
    $('hBack').onclick = renderHistory;
    $('hView').onclick = () => { view(); closeSheets(); };
    $('hGpx').onclick = () => download(s.name.replace(/[^a-z0-9]+/gi, '_') + '.gpx', toGpx(s));
    $('hDel').onclick = () => { if (confirm('Delete this run?')) { deleteSession(s.id); renderHistory(); } };
    view();
  }

  // ------------------------------------------------ settings
  const gk = $<HTMLInputElement>('gKey'); gk.value = localStorage.getItem(KEY) || '';
  $('gSave').onclick = () => { const k = gk.value.trim(); if (!k) return toast('Paste a key first'); localStorage.setItem(KEY, k); closeSheets(); setStyle('google'); };
  $('gClear').onclick = () => { localStorage.removeItem(KEY); gk.value = ''; toast('Key removed from this device'); if (gview) setStyle('winter'); };

  syncDock();
  $('loading').classList.add('done');
  setTimeout(() => $('loading').remove(), 800);
}

boot().catch((e) => { console.error(e); const l = document.getElementById('loading'); if (l) l.innerHTML = '<p>Could not start the 3D map<br><small>' + String(e?.message || e) + '</small></p>'; });

if (import.meta.env.PROD && 'serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));

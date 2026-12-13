import 'cesium/Build/Cesium/Widgets/widgets.css';
import './style.css';
import * as Cesium from 'cesium';
import { Dem, M2FT, MPS2MPH } from './dem';
import { createBogusTerrain } from './terrain';
import { MapLayers, GROUPS, groupOf, type Group, type PickInfo } from './map';
import { Gps, Recorder, Simulator, TrackRenderer, SPEED_BUCKETS, bucketOf, type Fix, type SimRoute } from './tracker';
import { addSession, deleteSession, loadSessions, thin, toGpx, download, type Session } from './storage';

const DATA = './data/';
const KEY_STORE = 'bb3d.googleKey';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const rad = Cesium.Math.toRadians;
const fmtTime = (s: number) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const esc = (t: string) => String(t ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string));

let toastTimer = 0;
function toast(msg: string, ms = 3200) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => t.classList.add('hidden'), ms);
}

async function boot() {
  const dem = await Dem.load(DATA + 'bogus-dem.json');

  const imagery = new Cesium.UrlTemplateImageryProvider({
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    maximumLevel: 19,
    credit: new Cesium.Credit('Imagery © Esri, Maxar, Earthstar Geographics'),
  });
  const viewer = new Cesium.Viewer('cesium', {
    baseLayer: new Cesium.ImageryLayer(imagery),
    terrainProvider: createBogusTerrain(dem),
    animation: false, timeline: false, baseLayerPicker: false, geocoder: false, homeButton: false,
    sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
  });
  const scene = viewer.scene;
  scene.globe.depthTestAgainstTerrain = true;
  scene.globe.maximumScreenSpaceError = 1.6;
  scene.globe.tileCacheSize = 400;
  scene.fog.enabled = true;
  scene.highDynamicRange = false;
  if (scene.skyAtmosphere) scene.skyAtmosphere.show = true;
  scene.screenSpaceCameraController.minimumZoomDistance = 40;
  scene.screenSpaceCameraController.maximumZoomDistance = 60000;

  let follow = false; let camHdg = 0;
  let shownSession: Session | null = null;
  const layers = new MapLayers(viewer, dem);
  const { trails, lifts, pois } = await layers.load(DATA);
  const routes: SimRoute[] = (await fetch(DATA + 'sim-routes.json').then((r) => r.json())).routes;

  // ---------------------------------------------------------------- camera presets
  const liftMid = (prefix: string): [number, number] => {
    const f = lifts.features.find((x: any) => x.properties.type !== 'pylon' && String(x.properties.name).startsWith(prefix));
    const c = f.geometry.coordinates; const a = c[0], b = c[c.length - 1];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const poi = (name: string): [number, number] => {
    const f = pois.features.find((x: any) => x.properties.name === name);
    return f ? f.geometry.coordinates : [-116.1, 43.765];
  };
  const b = dem.b;
  const VIEWS: { name: string; icon: string; target: [number, number]; heading: number; pitch: number; range: number }[] = [
    { name: 'Full Mountain', icon: '🏔️', target: [(b.west + b.east) / 2, (b.south + b.north) / 2], heading: 345, pitch: -32, range: 5200 },
    { name: 'Deer Point', icon: '🦌', target: poi('Deer Point'), heading: 15, pitch: -24, range: 1900 },
    { name: 'Superior', icon: '⚡', target: liftMid('Superior'), heading: 60, pitch: -24, range: 2100 },
    { name: 'Pine Creek', icon: '🌲', target: liftMid('Pine Creek'), heading: 190, pitch: -24, range: 2300 },
    { name: 'Morning Star', icon: '⭐', target: liftMid('Morning Star'), heading: 330, pitch: -24, range: 1800 },
    { name: 'Showcase', icon: '🎿', target: liftMid('Showcase'), heading: 350, pitch: -24, range: 1400 },
    { name: 'Base Lodge', icon: '🏠', target: poi('J. R. Simplot Lodge'), heading: 25, pitch: -20, range: 950 },
  ];
  const flyView = (v: (typeof VIEWS)[number], duration = 2) => {
    stopFollow();
    const [lon, lat] = v.target;
    viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(Cesium.Cartesian3.fromDegrees(lon, lat, layers.groundM(lat, lon)), 1), {
      offset: new Cesium.HeadingPitchRange(rad(v.heading), rad(v.pitch), v.range), duration,
    });
  };
  const vb = $('viewButtons');
  for (const v of VIEWS) {
    const btn = document.createElement('button'); btn.className = 'big-btn'; btn.innerHTML = '<span>' + v.icon + '</span>' + v.name;
    btn.onclick = () => { flyView(v); closePanels(); }; vb.appendChild(btn);
  }
  flyView(VIEWS[0], 0);

  // ---------------------------------------------------------------- panels
  const panels = ['views', 'layers', 'history', 'settings'];
  function closePanels() { panels.forEach((p) => $('panel-' + p).classList.remove('open')); }
  document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((btn) => btn.addEventListener('click', () => {
    const el = $('panel-' + btn.dataset.panel); const open = el.classList.contains('open');
    closePanels(); if (!open) { el.classList.add('open'); if (btn.dataset.panel === 'history') renderHistory(); }
  }));
  document.querySelectorAll('.drawer .close').forEach((c) => c.addEventListener('click', closePanels));

  // ---------------------------------------------------------------- layer controls
  const counts = new Map<Group, number>();
  for (const f of trails.features) { const g = groupOf(f.properties); counts.set(g, (counts.get(g) || 0) + 1); }
  const chips = $('trailFilters');
  for (const g of Object.keys(GROUPS) as Group[]) {
    if (!counts.get(g)) continue;
    const st = GROUPS[g];
    const chip = document.createElement('button'); chip.className = 'chip on';
    chip.innerHTML = '<i style="background:' + st.color + ';border-color:' + (st.outline || st.color) + '">' + st.symbol + '</i>' + st.label + ' <small>' + counts.get(g) + '</small>';
    chip.onclick = () => { chip.classList.toggle('on'); layers.setGroup(g, chip.classList.contains('on')); };
    chips.appendChild(chip);
  }
  $<HTMLInputElement>('tglTrailLabels').onchange = (e) => { layers.trailLabels.show = (e.target as HTMLInputElement).checked; };
  $<HTMLInputElement>('tglLifts').onchange = (e) => { layers.lifts.show = (e.target as HTMLInputElement).checked; };
  $<HTMLInputElement>('tglPois').onchange = (e) => { layers.pois.show = (e.target as HTMLInputElement).checked; };

  const legend = $('legend'); const rows = $('legendRows');
  layers.slopeMeta.classes.forEach((c: any, i: number) => {
    const row = document.createElement('button'); row.className = 'legend-row';
    row.innerHTML = '<i style="background:rgba(' + c.rgba.slice(0, 3).join(',') + ',' + Math.max(c.rgba[3], 140) / 255 + ')"></i><b>' + c.label + '</b><span>' + c.name + '</span><small>' + (layers.slopeMeta.areaPercent[c.label] ?? '') + '%</small>';
    row.onclick = async () => {
      const next = layers.isolatedClass === i ? null : i;
      await layers.isolate(next);
      rows.querySelectorAll('.legend-row').forEach((r, k) => r.classList.toggle('active', next === k));
      rows.classList.toggle('isolating', next !== null);
    };
    rows.appendChild(row);
  });
  const tglSlope = $<HTMLInputElement>('tglSlope');
  const setSlope = (on: boolean) => {
    tglSlope.checked = on; layers.setSlope(on); legend.classList.toggle('hidden', !on);
    if (on && google3d) toast('Slope colors drape on Satellite 3D terrain — switch base to see them');
  };
  tglSlope.onchange = () => setSlope(tglSlope.checked);
  const op = $<HTMLInputElement>('slopeOpacity');
  op.oninput = () => { layers.setSlopeAlpha(+op.value); $('slopeOpacityOut').textContent = Math.round(+op.value * 100) + '%'; };
  const ex = $<HTMLInputElement>('exag'); let exTimer = 0;
  ex.oninput = () => {
    const v = +ex.value; scene.verticalExaggeration = v; layers.exaggeration = v; $('exagOut').textContent = v.toFixed(1) + '×';
    clearTimeout(exTimer); exTimer = window.setTimeout(() => { layers.buildLifts(); if (shownSession) histTrack.drawStatic(shownSession.points); if (rec.points.length) { liveTrack.drawStatic(rec.points); } }, 150);
  };

  // ---------------------------------------------------------------- Google Photorealistic 3D Tiles
  let gTiles: Cesium.Cesium3DTileset | null = null; let google3d = false;
  const modeLabel = $('modeLabel');
  const setSeg = (m: string) => document.querySelectorAll<HTMLButtonElement>('#baseSeg button').forEach((x) => x.classList.toggle('on', x.dataset.base === m));
  async function setBase(mode: 'satellite' | 'google') {
    if (mode === 'google') {
      const key = localStorage.getItem(KEY_STORE);
      if (!key) { closePanels(); $('panel-settings').classList.add('open'); $('googleKey').focus(); toast('Paste a Google Maps API key to enable Google Earth 3D'); setSeg('satellite'); return; }
      try {
        modeLabel.textContent = 'Google Earth 3D · loading…';
        if (!gTiles) { gTiles = await Cesium.createGooglePhotorealistic3DTileset({ key }, { maximumScreenSpaceError: 12 }); scene.primitives.add(gTiles); }
        gTiles.show = true; scene.globe.show = false; google3d = true; setSeg('google');
        modeLabel.textContent = 'Google Earth Photorealistic 3D';
        if (tglSlope.checked) toast('Slope colors drape on Satellite 3D terrain only');
      } catch (e: any) {
        console.error(e); toast('Google 3D Tiles failed — check the key has the Map Tiles API enabled', 5000);
        gTiles = null; return setBase('satellite');
      }
    } else {
      if (gTiles) gTiles.show = false;
      scene.globe.show = true; google3d = false; setSeg('satellite');
      modeLabel.textContent = 'Satellite 3D · real terrain';
    }
  }
  document.querySelectorAll<HTMLButtonElement>('#baseSeg button').forEach((x) => (x.onclick = () => setBase(x.dataset.base as any)));
  const keyInput = $<HTMLInputElement>('googleKey');
  keyInput.value = localStorage.getItem(KEY_STORE) || '';
  $('saveKey').onclick = async () => {
    const k = keyInput.value.trim(); if (!k) return toast('Paste your key first');
    localStorage.setItem(KEY_STORE, k);
    if (gTiles) { scene.primitives.remove(gTiles); gTiles = null; }
    closePanels(); await setBase('google');
  };
  $('clearKey').onclick = async () => {
    localStorage.removeItem(KEY_STORE); keyInput.value = '';
    if (gTiles) { scene.primitives.remove(gTiles); gTiles = null; }
    await setBase('satellite'); toast('Google key removed from this device');
  };
  await setBase(localStorage.getItem(KEY_STORE) ? 'google' : 'satellite');

  // ---------------------------------------------------------------- skier beacon
  let cur: { lat: number; lon: number; hdg: number; mph: number } | null = null;
  let from = { lat: 0, lon: 0 }, to = { lat: 0, lon: 0 }, tFrom = 0, tDur = 1;
  const interp = () => {
    const k = Math.min(1, (performance.now() - tFrom) / tDur);
    return { lat: from.lat + (to.lat - from.lat) * k, lon: from.lon + (to.lon - from.lon) * k };
  };
  const skierCart = () => { const p = interp(); return Cesium.Cartesian3.fromDegrees(p.lon, p.lat, layers.groundM(p.lat, p.lon) + 3 * layers.exaggeration); };
  const arrow = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!;
    x.translate(32, 32); x.fillStyle = '#ffffff'; x.strokeStyle = '#0ea5e9'; x.lineWidth = 4;
    x.beginPath(); x.moveTo(0, -28); x.lineTo(14, 8); x.lineTo(0, 0); x.lineTo(-14, 8); x.closePath(); x.fill(); x.stroke();
    return c.toDataURL();
  })();
  const beacon = new Cesium.CustomDataSource('skier'); viewer.dataSources.add(beacon);
  const posProp = new Cesium.CallbackPositionProperty(() => (cur ? skierCart() : undefined), false);
  beacon.entities.add({ position: posProp, point: {
    pixelSize: new Cesium.CallbackProperty(() => 18 + 30 * ((performance.now() / 1400) % 1), false) as any,
    color: new Cesium.CallbackProperty(() => Cesium.Color.fromCssColorString('#38bdf8').withAlpha(0.55 * (1 - ((performance.now() / 1400) % 1))), false) as any,
    disableDepthTestDistance: Number.POSITIVE_INFINITY } });
  beacon.entities.add({ position: posProp, point: { pixelSize: 15, color: Cesium.Color.fromCssColorString('#0ea5e9'), outlineColor: Cesium.Color.WHITE, outlineWidth: 3, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
  beacon.entities.add({ position: posProp, billboard: { image: arrow, width: 40, height: 40, pixelOffset: new Cesium.Cartesian2(0, -30),
    rotation: new Cesium.CallbackProperty(() => (cur ? -(rad(cur.hdg) - viewer.camera.heading) : 0), false) as any, disableDepthTestDistance: Number.POSITIVE_INFINITY } });

  // ---------------------------------------------------------------- follow-me chase cam
  const btnFollow = $('btnFollow');
  function stopFollow() { if (follow) { follow = false; btnFollow.classList.remove('active'); viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY); } }
  function startFollow() { if (!cur) return toast('Start GPS or Simulate first'); follow = true; camHdg = rad(cur.hdg); btnFollow.classList.add('active'); }
  btnFollow.onclick = () => (follow ? stopFollow() : startFollow());
  scene.preRender.addEventListener(() => {
    if (!follow || !cur) return;
    let d = rad(cur.hdg) - camHdg; d = Math.atan2(Math.sin(d), Math.cos(d)); camHdg += d * 0.05;
    viewer.camera.lookAt(skierCart(), new Cesium.HeadingPitchRange(camHdg, rad(-24), 230));
  });

  // ---------------------------------------------------------------- GPS + recording
  const rec = new Recorder();
  const liveTrack = new TrackRenderer(viewer, 'live-track', (la, lo) => layers.groundM(la, lo));
  const histTrack = new TrackRenderer(viewer, 'history-track', (la, lo) => layers.groundM(la, lo));
  let sessionMax = 0; let emaMph = 0;
  const hud = { speed: $('hSpeed'), max: $('hMax'), elev: $('hElev'), slope: $('hSlope'), vert: $('hVert'), dist: $('hDist'), time: $('hTime'), status: $('hStatus') };

  function onFix(f: Fix) {
    const mphRaw = (f.speedMps ?? 0) * MPS2MPH;
    emaMph = f.sim ? mphRaw : emaMph * 0.4 + mphRaw * 0.6;
    const mph = emaMph < 0.8 ? 0 : emaMph;
    const prevI = cur ? interp() : { lat: f.lat, lon: f.lon };
    from = prevI; to = { lat: f.lat, lon: f.lon }; tFrom = performance.now(); tDur = f.sim ? 200 : 900;
    cur = { lat: f.lat, lon: f.lon, hdg: f.heading ?? cur?.hdg ?? 0, mph };
    const eM = dem.elevation(f.lat, f.lon);
    const eleFt = eM !== undefined ? eM * M2FT : (f.altM ?? 0) * M2FT;
    const slope = dem.slopeAt(f.lat, f.lon);
    sessionMax = Math.max(sessionMax, mph);
    if (rec.add(f, eleFt, mph)) liveTrack.add(f.lat, f.lon, mph);
    hud.speed.textContent = mph.toFixed(mph < 10 ? 1 : 0);
    hud.speed.parentElement!.style.color = SPEED_BUCKETS[bucketOf(mph)].color;
    hud.elev.textContent = eleFt ? Math.round(eleFt).toLocaleString() : '–';
    hud.slope.textContent = slope !== undefined ? slope.toFixed(0) : '–';
    renderStats();
    hud.status.textContent = (f.sim ? '🎿 Simulating · ' + (sim?.label ?? '') : '📡 GPS ±' + Math.round(f.acc) + ' m') + (rec.state === 'recording' ? ' · ● REC' : rec.state === 'paused' ? ' · ❚❚ paused' : '');
    if (!f.sim && !dem.inside(f.lat, f.lon) && !warnedOutside) { warnedOutside = true; toast('You are outside Bogus Basin — slope readout works on the mountain'); }
  }
  let warnedOutside = false;
  function renderStats() {
    const active = rec.state !== 'idle'; const s = rec.stats();
    hud.max.textContent = (active ? s.maxMph : sessionMax).toFixed(0);
    hud.vert.textContent = active ? s.verticalFt.toLocaleString() : '0';
    hud.dist.textContent = active ? s.distanceMi.toFixed(2) : '0.00';
    hud.time.textContent = active ? fmtTime(s.durationS) : '0:00';
  }

  const gps = new Gps((f) => { if (!sim?.running) gpsFix(f); }, (m) => { toast(m, 5000); hud.status.textContent = m; setGpsBtn(); });
  const btnLocate = $('btnLocate');
  const setGpsBtn = () => btnLocate.classList.toggle('active', gps.active);
  let firstFix = true;
  btnLocate.onclick = () => {
    if (gps.active) { gps.stop(); setGpsBtn(); hud.status.textContent = 'GPS off'; return; }
    gps.start(); setGpsBtn(); hud.status.textContent = '📡 Finding you…'; firstFix = true;
  };
  const gpsFix = (f: Fix) => { onFix(f); if (firstFix && !f.sim) { firstFix = false; if (dem.inside(f.lat, f.lon)) startFollow(); } };

  // wake lock while recording
  let wake: any = null;
  const wakeOn = async () => { try { if ($<HTMLInputElement>('tglWake').checked && 'wakeLock' in navigator) wake = await (navigator as any).wakeLock.request('screen'); } catch { /* not allowed */ } };
  const wakeOff = () => { try { wake?.release(); } catch { /* ignore */ } wake = null; };

  const btnRecord = $('btnRecord'), btnFinish = $<HTMLButtonElement>('btnFinish');
  const setRecBtn = () => {
    const s = rec.state;
    btnRecord.innerHTML = s === 'recording' ? '<span>⏸</span><small>Pause</small>' : s === 'paused' ? '<span>⏺</span><small>Resume</small>' : '<span>⏺</span><small>Record</small>';
    btnRecord.classList.toggle('active', s === 'recording');
    btnFinish.disabled = s === 'idle';
  };
  function startRecording(simulated: boolean) { liveTrack.clear(); histTrack.clear(); rec.start(simulated); setRecBtn(); wakeOn(); }
  btnRecord.onclick = () => {
    if (rec.state === 'idle') { if (!gps.active && !sim?.running) { gps.start(); setGpsBtn(); } startRecording(!!sim?.running); toast('Recording — have a great run!'); }
    else if (rec.state === 'recording') { rec.pause(); toast('Paused'); }
    else { rec.resume(); toast('Recording resumed'); }
    setRecBtn();
  };
  btnFinish.onclick = () => {
    if (rec.state === 'idle') return;
    rec.pause(); const stats = rec.stats();
    if (rec.points.length < 2) { rec.state = 'idle'; setRecBtn(); wakeOff(); return toast('Nothing recorded yet'); }
    const d = new Date(rec.startedAt);
    const session: Session = {
      id: String(rec.startedAt) + Math.random().toString(36).slice(2, 6),
      name: (rec.simulated ? 'Sim · ' + (simLabel || 'Bogus run') : 'Bogus Basin') + ' · ' + d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }),
      startedAt: rec.startedAt, endedAt: Date.now(), simulated: rec.simulated, stats, points: thin(rec.points),
    };
    addSession(session); rec.state = 'idle'; setRecBtn(); wakeOff(); renderStats();
    toast('Saved: ' + stats.distanceMi + ' mi · ' + stats.verticalFt.toLocaleString() + ' ft vert · max ' + stats.maxMph + ' mph', 4500);
  };
  setInterval(renderStats, 1000);

  // ---------------------------------------------------------------- simulator
  let sim: (Simulator & { label?: string }) | null = null; let simLabel = '';
  const routeSel = $<HTMLSelectElement>('simRoute');
  routes.forEach((r, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = r.label + ' (' + (r.length_m / 1609.344).toFixed(1) + ' mi, ' + r.vertical_ft + ' ft)'; routeSel.appendChild(o); });
  const btnSim = $('btnSim');
  btnSim.onclick = () => {
    if (sim?.running) { sim.stop(); btnSim.classList.remove('active'); if (rec.state === 'recording') rec.pause(); setRecBtn(); toast('Simulation stopped'); return; }
    const route = routes[+routeSel.value || 0];
    if (gps.active) { gps.stop(); setGpsBtn(); }
    simLabel = route.label;
    sim = Object.assign(new Simulator(route, dem, onFix, () => {
      btnSim.classList.remove('active'); if (rec.state === 'recording') rec.pause(); setRecBtn();
      toast('Run complete! Tap 💾 Save to store it in history', 6000);
    }, +$<HTMLSelectElement>('simSpeed').value), { label: route.label });
    cur = null; startRecording(true);
    sim.start(); btnSim.classList.add('active');
    setTimeout(startFollow, 300);
    toast('Simulating ' + route.label + ' — trails: ' + route.trails.slice(0, 4).join(', '), 5000);
  };

  // ---------------------------------------------------------------- picking / info cards
  const card = $('infoCard');
  const badge = (p: any) => { const g = GROUPS[groupOf(p)]; return '<span class="badge" style="background:' + g.color + ';border-color:' + (g.outline || g.color) + '">' + g.symbol + ' ' + g.label + '</span>'; };
  const stat = (label: string, v: any, unit = '') => (v === undefined || v === null || v === '' ? '' : '<div><label>' + label + '</label><b>' + v + '</b><small>' + unit + '</small></div>');
  function showCard(html: string) { card.innerHTML = '<button class="close card-close">✕</button>' + html; card.classList.remove('hidden'); card.querySelector('.card-close')!.addEventListener('click', () => card.classList.add('hidden')); }
  function cardFor(info: PickInfo) {
    const p = info.props;
    if (info.kind === 'trail') {
      showCard('<h3>' + esc(p.name || 'Unnamed ' + p.type + ' run') + '</h3>' + badge(p) + ' <span class="muted">' + esc(p.type) + (p.grooming ? ' · ' + esc(p.grooming) : '') + (p.area ? ' · bowl/glade area' : '') + '</span>' +
        '<div class="stats">' + stat('Length', p.length_mi, 'mi') + stat('Vertical', p.vertical_ft?.toLocaleString(), 'ft') + stat('Avg slope', p.avg_slope_deg, '°') + stat('Max slope', p.max_slope_deg, '°') +
        stat('Top', p.top_elev_ft?.toLocaleString(), 'ft') + stat('Bottom', p.bottom_elev_ft?.toLocaleString(), 'ft') + '</div><p class="muted tiny">Slope angles computed from USGS 3DEP elevation along the run · OSM ' + esc(p.id) + '</p>');
    } else if (info.kind === 'lift') {
      showCard('<h3>🚡 ' + esc(p.name) + '</h3><span class="badge lift">' + esc(String(p.type).replace('_', ' ')) + (p.occupancy ? ' · ' + p.occupancy + '-seat' : '') + '</span>' +
        '<div class="stats">' + stat('Length', p.length_mi, 'mi') + stat('Vertical rise', p.vertical_ft?.toLocaleString(), 'ft') + stat('Avg pitch', p.avg_slope_deg, '°') +
        stat('Top', p.top_elev_ft?.toLocaleString(), 'ft') + stat('Bottom', p.bottom_elev_ft?.toLocaleString(), 'ft') + stat('Ride', p.duration_min, 'min') + '</div>');
    } else {
      showCard('<h3>' + (p.kind === 'peak' ? '▲ ' : '🏠 ') + esc(p.name) + '</h3><div class="stats">' + stat('Elevation', p.elev_ft?.toLocaleString(), 'ft') + '</div>');
    }
  }
  const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
  handler.setInputAction((ev: { position: Cesium.Cartesian2 }) => {
    const picked = scene.pick(ev.position);
    if (Cesium.defined(picked) && picked.id instanceof Cesium.Entity) {
      const info = layers.pick.get(picked.id.id); if (info) return cardFor(info);
    }
    const ray = viewer.camera.getPickRay(ev.position); if (!ray) return;
    const cart = google3d ? scene.pickPosition(ev.position) : scene.globe.pick(ray, scene);
    if (!cart) return;
    const c = Cesium.Cartographic.fromCartesian(cart); const lat = Cesium.Math.toDegrees(c.latitude), lon = Cesium.Math.toDegrees(c.longitude);
    const e = dem.elevation(lat, lon), s = dem.slopeAt(lat, lon);
    if (e === undefined || s === undefined) return card.classList.add('hidden');
    const cls = layers.slopeMeta.classes.find((k: any) => s >= k.min && s < k.max);
    showCard('<h3>📍 Terrain point</h3><span class="badge" style="background:rgb(' + cls.rgba.slice(0, 3).join(',') + ')">' + cls.label + ' · ' + cls.name + '</span>' +
      '<div class="stats">' + stat('Elevation', Math.round(e * M2FT).toLocaleString(), 'ft') + stat('Slope', s.toFixed(1), '°') + stat('Lat', lat.toFixed(5)) + stat('Lon', lon.toFixed(5)) + '</div>');
  }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  // ---------------------------------------------------------------- history
  const list = $('sessionList'), detail = $('sessionDetail');
  function renderHistory() {
    detail.classList.add('hidden'); list.classList.remove('hidden');
    const ss = loadSessions().slice().reverse();
    if (!ss.length) { list.innerHTML = '<p class="muted">No runs yet. Hit ⏺ Record on the hill — or 🎿 Simulate to try it from home.</p>'; return; }
    list.innerHTML = '';
    for (const s of ss) {
      const it = document.createElement('button'); it.className = 'session';
      it.innerHTML = '<b>' + esc(s.name) + '</b><span>' + s.stats.distanceMi + ' mi · ' + s.stats.verticalFt.toLocaleString() + ' ft vert · max ' + s.stats.maxMph + ' mph · ' + fmtTime(s.stats.durationS) + '</span>';
      it.onclick = () => showSession(s); list.appendChild(it);
    }
  }
  function showSession(s: Session) {
    shownSession = s;
    list.classList.add('hidden'); detail.classList.remove('hidden');
    histTrack.drawStatic(s.points);
    const st = s.stats;
    detail.innerHTML = '<button class="link" id="histBack">‹ All runs</button><h3>' + esc(s.name) + '</h3><div class="stats">' +
      stat('Max', st.maxMph, 'mph') + stat('Avg', st.avgMph, 'mph') + stat('Distance', st.distanceMi, 'mi') + stat('Vertical', st.verticalFt.toLocaleString(), 'ft') + stat('Time', fmtTime(st.durationS)) + stat('Top', Math.round(st.topFt).toLocaleString(), 'ft') +
      '</div><canvas id="chart" class="chart"></canvas><div class="chart-key"><span class="k-ele">▬ elevation</span>' + SPEED_BUCKETS.map((b) => '<span style="color:' + b.color + '">▬ ' + b.label + '</span>').join('') + ' mph</div>' +
      '<div class="btn-row"><button id="histFly" class="primary">View on map</button><button id="histGpx">Export .gpx</button><button id="histDel" class="danger">Delete</button></div>';
    drawChart($<HTMLCanvasElement>('chart'), s);
    $('histBack').onclick = () => { histTrack.clear(); shownSession = null; renderHistory(); };
    const fly = () => {
      const pts = s.points.map((p) => Cesium.Cartesian3.fromDegrees(p[2], p[1], layers.groundM(p[1], p[2])));
      const bs = Cesium.BoundingSphere.fromPoints(pts); stopFollow();
      viewer.camera.flyToBoundingSphere(bs, { offset: new Cesium.HeadingPitchRange(rad(330), rad(-35), Math.max(bs.radius * 3.2, 700)), duration: 1.6 });
    };
    $('histFly').onclick = () => { fly(); closePanels(); };
    $('histGpx').onclick = () => download(s.name.replace(/[^a-z0-9]+/gi, '_') + '.gpx', toGpx(s));
    $('histDel').onclick = () => { if (confirm('Delete this run?')) { deleteSession(s.id); histTrack.clear(); renderHistory(); } };
    fly();
  }
  function drawChart(c: HTMLCanvasElement, s: Session) {
    const dpr = window.devicePixelRatio || 1; const W = c.clientWidth || 320, H = 130;
    c.width = W * dpr; c.height = H * dpr; c.style.height = H + 'px'; const x = c.getContext('2d')!; x.scale(dpr, dpr);
    const P = s.points; if (P.length < 2) return;
    const t0 = P[0][0], t1 = P[P.length - 1][0] || t0 + 1;
    const eMin = Math.min(...P.map((p) => p[3])), eMax = Math.max(...P.map((p) => p[3])) || eMin + 1;
    const vMax = Math.max(20, ...P.map((p) => p[4]));
    const X = (t: number) => 6 + ((t - t0) / (t1 - t0 || 1)) * (W - 12);
    const YE = (e: number) => H - 14 - ((e - eMin) / (eMax - eMin || 1)) * (H - 34);
    const YV = (v: number) => H - 14 - (v / vMax) * (H - 34);
    x.fillStyle = 'rgba(148,163,184,0.25)'; x.beginPath(); x.moveTo(X(P[0][0]), H - 14);
    P.forEach((p) => x.lineTo(X(p[0]), YE(p[3]))); x.lineTo(X(P[P.length - 1][0]), H - 14); x.closePath(); x.fill();
    x.lineWidth = 2.2;
    for (let i = 1; i < P.length; i++) { x.strokeStyle = SPEED_BUCKETS[bucketOf(P[i][4])].color; x.beginPath(); x.moveTo(X(P[i - 1][0]), YV(P[i - 1][4])); x.lineTo(X(P[i][0]), YV(P[i][4])); x.stroke(); }
    x.fillStyle = '#cbd5e1'; x.font = '11px system-ui'; x.fillText(Math.round(vMax) + ' mph', 6, 12); x.fillText(eMax.toLocaleString() + ' ft', W - 70, 12);
  }

  // ---------------------------------------------------------------- done
  setRecBtn();
  $('loading').classList.add('hidden');
  (window as any).bb3d = { viewer, layers, dem };
}

boot().catch((e) => {
  console.error(e);
  const l = document.getElementById('loading');
  if (l) l.innerHTML = '<p>⚠️ Could not start the 3D map.<br><small>' + String(e?.message || e) + '</small></p>';
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}

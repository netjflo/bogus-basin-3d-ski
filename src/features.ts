// v8 features: directions, friend groups, conditions + live lift status.
import * as maplibregl from 'maplibre-gl';
import { I, diffIcon } from './icons';
import { haversine } from './dem';
import { Router, StatusIndex, fmtDur, type Graph, type Prefs, type Route, type StatusFile } from './router';
import { firebaseBackend, mockBackend, newCode, cleanCode, fmtCode, qrSvg, COLORS, ago, endOfDay, inArea, type Backend, type GroupState, type Member } from './groups';
import { loadConditions, WMO, windWord, type Conditions } from './conditions';
import type { Fix } from './tracker';

export type Target = { kind: 'run' | 'lift' | 'lodge' | 'point' | 'friend' | 'pin'; name: string; lat?: number; lon?: number; uid?: string };
export type Ctx = {
  map: maplibregl.Map; toast: (m: string, ms?: number) => void; getFix: () => Fix | null; startLocate: (follow: boolean) => void;
  openSheet: (id: string) => void; closeSheets: () => void; hideCard: () => void; mobile: () => boolean;
  showCard: (badge: string, title: string, sub: string, stats: string, acts?: CardAct[]) => void;
};
export type CardAct = { label: string; icon: string; fn: () => void; primary?: boolean };
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (t: any) => String(t ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string));
const fmtClock = (t: number) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Denver' });
const LODGE_LABEL: Record<string, string> = { 'J. R. Simplot Lodge': 'Simplot Lodge', 'Frontier Point Nordic Lodge': 'Frontier Point' };
const LV: Record<string, number> = { green: 0, blue: 1, park: 1, black: 2, double: 3 };
const LVN: Record<string, string> = { green: 'green', blue: 'blue', park: 'terrain park', black: 'black', double: 'double black' };
const shortLift = (n: string) => n.replace(/\s*Chair\s*/i, ' ').replace(/\s+#\d+$/, '').replace(/\s+/g, ' ').trim();

export async function installV8(ctx: Ctx) {
  const { map, toast } = ctx;
  const graph: Graph = await fetch('./data/bogus-graph.json').then((r) => r.json());
  const router = new Router(graph);
  let status: StatusIndex | null = null; let statusFile: StatusFile | null = null;
  try { const r = await fetch('./data/status.json?ts=' + Math.floor(Date.now() / 60000), { cache: 'no-cache' }); if (r.ok) { statusFile = await r.json(); if (statusFile?.ok) status = new StatusIndex(statusFile); } } catch { /* offline */ }

  const runNames = [...new Set(graph.edges.filter((e) => e.k === 'run' && e.n).map((e) => e.n))].sort();
  const liftNames = [...new Set(graph.edges.filter((e) => e.k === 'lift').map((e) => e.n))];
  const runGroup = new Map<string, string>(); graph.edges.forEach((e) => { if (e.k === 'run' && e.n && !runGroup.has(e.n)) runGroup.set(e.n, e.g || 'blue'); });
  const nodeLL = (i: number) => graph.nodes[i];
  const nearestRunName = (lat: number, lon: number) => { const n = router.nearAny(lat, lon, 120, 1)[0]; if (!n) return ''; const e = graph.edges.find((x) => (x.a === n.i || x.b === n.i) && x.k === 'run' && x.n); return e?.n || ''; };

  // ======================================================================== status helpers
  const pill = (st?: string) => !st ? '' : st === 'OPEN' ? '<span class="stpill open">Open</span>' : st === 'CLOSED' ? '<span class="stpill closed">Closed</span>' : '';
  const statusFor = (kind: 'lift' | 'run', name: string) => {
    if (!status) return { html: '', note: '' };
    if (kind === 'lift') { const r = status.liftRec(name); return r ? { html: pill(r.status), note: 'Lift status: ' + r.status.toLowerCase() + (r.wait ? ' · wait ' + r.wait : '') + ' per the Bogus Basin report (checked ' + fmtClock(Date.parse(statusFile!.fetchedAt)) + ' MT).' } : { html: '', note: '' }; }
    const r = status.trailRec(name);
    return r ? { html: pill(r.status), note: 'Today: ' + r.status.toLowerCase() + (r.grooming && r.grooming !== 'NOT_GROOMED' ? ' · ' + r.grooming.toLowerCase().replace(/_/g, ' ') : ' · not groomed') + (r.updated ? ' · updated ' + esc(r.updated) : '') + ' (Bogus Basin report).' } : { html: '', note: '' };
  };

  // ======================================================================== directions
  const prefs: Prefs = JSON.parse(localStorage.getItem('bb3d.prefs') || 'null') || { maxLevel: 'black', openOnly: true, avoidPark: true };
  let fromMode: 'gps' | 'lodge' | 'pick' = 'gps'; let fromPt: [number, number] | null = null; let dest: Target | null = null; let picking: null | 'from' | 'to' = null;
  let current: Route | null = null;
  const startMk = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'rstart mk-img' }), opacityWhenCovered: '0' } as any);
  const endMk = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'rend mk-img' }), opacityWhenCovered: '0' } as any);
  const lvButtons = document.querySelectorAll<HTMLButtonElement>('#goLevel button');
  const syncPrefsUI = () => { lvButtons.forEach((b) => b.classList.toggle('on', b.dataset.lv === prefs.maxLevel)); $<HTMLInputElement>('goOpen').checked = prefs.openOnly && !!status; $<HTMLInputElement>('goPark').checked = prefs.avoidPark;
    $('goOpenNote').textContent = status ? '' : '(status unavailable)'; $<HTMLInputElement>('goOpen').disabled = !status; };
  syncPrefsUI();
  lvButtons.forEach((b) => (b.onclick = () => { prefs.maxLevel = b.dataset.lv as any; savePrefs(); }));
  $<HTMLInputElement>('goOpen').onchange = (e) => { prefs.openOnly = (e.target as HTMLInputElement).checked; savePrefs(); };
  $<HTMLInputElement>('goPark').onchange = (e) => { prefs.avoidPark = (e.target as HTMLInputElement).checked; savePrefs(); };
  const savePrefs = () => { localStorage.setItem('bb3d.prefs', JSON.stringify(prefs)); syncPrefsUI(); if (dest) compute(); };
  document.querySelectorAll<HTMLButtonElement>('#goFrom button').forEach((b) => (b.onclick = () => {
    fromMode = b.dataset.from as any; document.querySelectorAll('#goFrom button').forEach((x) => x.classList.toggle('on', x === b));
    if (fromMode === 'pick') startPick('from'); else if (dest) compute();
    if (fromMode === 'gps' && !ctx.getFix()) ctx.startLocate(false);
  }));
  $('goPin').innerHTML = I.pin; $('goPin').onclick = () => startPick('to');
  const input = $<HTMLInputElement>('goTo'); const sug = $('goSug');
  const options = (): (Target & { sub: string; icon: string })[] => {
    const o: (Target & { sub: string; icon: string })[] = [];
    if (group.state?.pin) o.push({ kind: 'pin', name: group.state.pin.label || 'Meet-up', lat: group.state.pin.lat, lon: group.state.pin.lon, sub: 'Meet-up pin', icon: I.flag });
    for (const [uid, m] of Object.entries(group.state?.members || {})) if (uid !== group.uid && m.lat != null) o.push({ kind: 'friend', name: m.name, uid, lat: m.lat, lon: m.lon, sub: 'Friend · ' + ago(m.t), icon: I.users });
    for (const n of Object.keys(graph.lodges)) o.push({ kind: 'lodge', name: n, sub: 'Lodge', icon: I.lodge });
    for (const n of liftNames) o.push({ kind: 'lift', name: n, sub: 'Lift' + (status?.lift(n) ? ' · ' + status.lift(n)!.toLowerCase() : ''), icon: I.lift });
    for (const n of runNames) o.push({ kind: 'run', name: n, sub: '', icon: diffIcon(runGroup.get(n) || 'blue') });
    return o;
  };
  let hl = 0, shown: ReturnType<typeof options> = [];
  const renderSug = () => {
    const q = input.value.trim().toLowerCase(); const all = options();
    shown = (q ? all.filter((o) => (LODGE_LABEL[o.name] || o.name).toLowerCase().includes(q) || o.name.toLowerCase().includes(q)) : all.filter((o) => o.kind !== 'run')).slice(0, 8);
    hl = 0; sug.classList.toggle('hidden', !shown.length || document.activeElement !== input);
    sug.innerHTML = shown.map((o, i) => '<button data-i="' + i + '"' + (i === 0 ? ' class="hl"' : '') + '>' + o.icon + esc(o.kind === 'lift' ? shortLift(o.name) : LODGE_LABEL[o.name] || o.name) + '<small>' + esc(o.sub) + '</small></button>').join('');
    sug.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.onpointerdown = (e) => { e.preventDefault(); choose(shown[+b.dataset.i!]); });
  };
  input.oninput = renderSug; input.onfocus = () => { $('panel-go').classList.remove('peek'); renderSug(); }; input.onblur = () => setTimeout(() => sug.classList.add('hidden'), 120);
  input.onkeydown = (e) => { if (e.key === 'Enter' && shown[hl]) { choose(shown[hl]); input.blur(); } };
  const choose = (t: Target) => { dest = t; input.value = t.kind === 'lift' ? shortLift(t.name) : LODGE_LABEL[t.name] || t.name; sug.classList.add('hidden'); compute(); };

  const startPick = (which: 'from' | 'to') => {
    picking = which; const h = $('pickHint'); h.innerHTML = I.pin + (which === 'to' ? 'Tap the map to drop your destination' : 'Tap the map where you are starting') + '<button class="btn sm" id="pickCancel">Cancel</button>';
    h.classList.remove('hidden'); ctx.closeSheets(); ctx.hideCard();
    $('pickCancel').onclick = () => { picking = null; h.classList.add('hidden'); ctx.openSheet('go'); };
  };
  const interceptClick = (ll: maplibregl.LngLat): boolean => {
    if (!picking) return false;
    $('pickHint').classList.add('hidden');
    if (picking === 'to') { dest = { kind: 'point', name: 'Dropped pin', lat: ll.lat, lon: ll.lng }; input.value = nearestRunName(ll.lat, ll.lng) ? 'Pin near ' + nearestRunName(ll.lat, ll.lng) : 'Dropped pin'; }
    else fromPt = [ll.lng, ll.lat];
    picking = null; ctx.openSheet('go'); compute(); return true;
  };

  const fromNodes = (): { nodes: number[]; label: string; pt?: [number, number] } | string => {
    if (fromMode === 'lodge') { const i = graph.lodges['J. R. Simplot Lodge']; return { nodes: [i], label: 'Simplot Lodge', pt: [nodeLL(i)[0], nodeLL(i)[1]] }; }
    let pt: [number, number] | null = null;
    if (fromMode === 'pick') pt = fromPt; else { const f = ctx.getFix(); if (f) pt = [f.lon, f.lat]; }
    if (!pt) return fromMode === 'pick' ? 'Tap Pick on map to choose a start.' : 'Waiting for your location. Turn on Locate, or start from the base lodge.';
    const near = router.near(pt[1], pt[0], 400, 6);
    if (!near.length) return 'You are more than 400 m from any mapped run or lift, so there is no route from here. Start from the base lodge instead.';
    return { nodes: near.filter((n) => n.d <= near[0].d + 40).map((n) => n.i), label: fromMode === 'gps' ? 'your location' : 'the start pin', pt };
  };
  const toNodes = (t: Target): number[] => {
    if (t.kind === 'run' || t.kind === 'lift' || t.kind === 'lodge') return router.targetsFor(t.kind, t.name);
    const near = router.nearAny(t.lat!, t.lon!, 300, 6); return near.filter((n) => n.d <= near[0]?.d + 40).map((n) => n.i);
  };
  let drawRAF = 0;
  const hav = (a: number[], b: number[]) => { const R = 6371000, r = Math.PI / 180; const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const drawRoute = (r: Route | null, start?: [number, number]) => {
    const src = map.getSource('route') as maplibregl.GeoJSONSource;
    cancelAnimationFrame(drawRAF);
    if (!r) { src?.setData({ type: 'FeatureCollection', features: [] } as any); startMk.remove(); endMk.remove(); return; }
    const feats = r.edges.map((e) => ({ type: 'Feature', properties: { k: e.k }, geometry: { type: 'LineString', coordinates: e.c } }));
    const a0 = r.coords[0], z = r.coords[r.coords.length - 1];
    startMk.setLngLat((start ?? a0) as [number, number]).addTo(map);
    endMk.remove();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { src?.setData({ type: 'FeatureCollection', features: feats } as any); endMk.setLngLat(z as [number, number]).addTo(map); return; }
    // draw-on: reveal the route from start to finish over ~1.1 s, eased
    const cum: number[] = []; let total = 0;
    feats.forEach((f) => { let L = 0; const c = f.geometry.coordinates; for (let i = 1; i < c.length; i++) L += hav(c[i - 1], c[i]); cum.push(L); total += L; });
    const t0 = performance.now(), dur = 1100;
    const partial = (dist: number) => {
      const out: any[] = []; let left = dist;
      for (let i = 0; i < feats.length && left > 0; i++) {
        const f = feats[i];
        if (left >= cum[i]) { out.push(f); left -= cum[i]; continue; }
        const c = f.geometry.coordinates; const seg: number[][] = [c[0]];
        for (let j = 1; j < c.length; j++) { const d = hav(c[j - 1], c[j]); if (left >= d) { seg.push(c[j]); left -= d; } else { const t = d ? left / d : 0; seg.push([c[j - 1][0] + (c[j][0] - c[j - 1][0]) * t, c[j - 1][1] + (c[j][1] - c[j - 1][1]) * t]); break; } }
        if (seg.length > 1) out.push({ ...f, geometry: { type: 'LineString', coordinates: seg } });
        left = 0;
      }
      return out;
    };
    const tick = () => {
      const t = Math.min(1, (performance.now() - t0) / dur); const e = 1 - Math.pow(1 - t, 3); const dist = total * e;
      src?.setData({ type: 'FeatureCollection', features: partial(dist) } as any);
      if (t < 1) drawRAF = requestAnimationFrame(tick); else { src?.setData({ type: 'FeatureCollection', features: feats } as any); endMk.setLngLat(z as [number, number]).addTo(map); }
    };
    drawRAF = requestAnimationFrame(tick);
  };
  const fit = (r: Route) => {
    const b = new maplibregl.LngLatBounds(); r.coords.forEach((c) => b.extend(c as [number, number]));
    const m = ctx.mobile();
    map.fitBounds(b, { padding: m ? { top: 110, bottom: 270, left: 40, right: 70 } : { top: 90, bottom: 120, left: 80, right: 460 }, pitch: 58, bearing: map.getBearing(), duration: 1600, maxZoom: 16.2 });
  };
  const compute = () => {
    const out = $('goResult');
    if (!dest) { out.innerHTML = ''; return; }
    const f = fromNodes(); if (typeof f === 'string') { out.innerHTML = '<div class="note info">' + esc(f) + '</div>'; drawRoute(null); return; }
    const to = toNodes(dest);
    if (!to.length) { out.innerHTML = '<div class="note">That spot is not within 300 m of the mapped run network, so there is no route to it.</div>'; drawRoute(null); return; }
    let r = router.route(f.nodes, to, prefs, status); let relaxed = '';
    if (!r) {
      const tries: [string, Prefs][] = [];
      if (prefs.openOnly && status) tries.push(['including runs or lifts the report lists as closed', { ...prefs, openOnly: false }]);
      if (prefs.maxLevel !== 'double') tries.push(['that needs harder terrain than your comfort setting', { ...prefs, maxLevel: 'double', openOnly: false }]);
      tries.push(['through the terrain park', { ...prefs, maxLevel: 'double', openOnly: false, avoidPark: false }]);
      for (const [why, p] of tries) { r = router.route(f.nodes, to, p, status); if (r) { relaxed = why; break; } }
    }
    current = r; drawRoute(r, f.pt);
    if (!r) { out.innerHTML = '<div class="note">No connected route exists in the trail data from ' + esc(f.label) + ' to there. The map never invents connections, so this may be a gap in the data.</div>'; return; }
    const sh = $('panel-go'); sh.dataset.peekable = '1'; if (ctx.mobile() && sh.classList.contains('open')) sh.classList.add('peek');
    fit(r);
    const steps = r.steps.map((s) => {
      const icon = s.kind === 'lift' ? I.lift : s.kind === 'walk' ? I.walk : s.turn === 'left' ? I.turnL : s.turn === 'right' ? I.turnR : diffIcon(s.group === 'park' ? 'park' : s.group || 'blue');
      const st = s.kind === 'lift' ? status?.liftRec(s.name)?.status : status?.trailRec(s.name)?.status;
      const sub = (s.kind === 'lift' ? fmtDur(s.t) + ' ride incl. line' : s.len >= 30 ? (s.len >= 1609 ? (s.len / 1609.344).toFixed(1) + ' mi' : Math.round(s.len * 3.281 / 10) * 10 + ' ft') : '') + (st === 'CLOSED' ? ' · listed closed' : '');
      return '<li><div class="si ' + s.kind + '">' + icon + '</div><div class="st"><b>' + esc(s.kind === 'lift' ? 'Ride ' + shortLift(s.name) : s.text) + '</b><span>' + esc(sub) + '</span></div></li>';
    }).join('');
    out.innerHTML = '<div class="rsum"><b>' + fmtDur(r.t) + '</b><span>' + (r.len / 1609.344).toFixed(1) + ' mi · ' + Math.round(r.vert * 3.281).toLocaleString('en-US') + ' ft down · ' + r.steps.filter((s) => s.kind === 'lift').length + ' lift' + (r.steps.filter((s) => s.kind === 'lift').length === 1 ? '' : 's') + '</span></div>' +
      '<div class="row-btns" style="margin-top:6px"><button class="btn primary" id="goStart">' + I.follow + 'Start</button><button class="btn" id="goClear">' + I.close + 'Clear</button></div>' +
      (relaxed ? '<div class="note">Only route found is ' + esc(relaxed) + '.</div>' : '') +
      (dest.kind === 'run' && LV[runGroup.get(dest.name) || 'blue'] > LV[prefs.maxLevel] ? '<div class="note">Heads up: ' + esc(dest.name) + ' itself is rated ' + esc(LVN[runGroup.get(dest.name) || 'blue']) + ', above your comfort setting.</div>' : '') +
      '<ol class="steps">' + steps + '<li><div class="si">' + I.flag + '</div><div class="st"><b>Arrive at ' + esc(LODGE_LABEL[dest.name] || (dest.kind === 'lift' ? shortLift(dest.name) + ' loading' : dest.name)) + '</b><span>Estimate assumes a steady cruise and a short lift line</span></div></li></ol>';
    $('goStart').onclick = () => { ctx.closeSheets(); ctx.startLocate(true); };
    $('goClear').onclick = clearRoute;
  };
  const clearRoute = () => { $('panel-go').classList.remove('peek'); dest = null; current = null; input.value = ''; drawRoute(null); $('goResult').innerHTML = ''; };
  const routeTo = (t: Target) => { ctx.hideCard(); ctx.openSheet('go'); choose(t); if (fromMode === 'gps' && !ctx.getFix()) ctx.startLocate(false); };

  // ======================================================================== groups
  const params = new URLSearchParams(location.search);
  const group: { be: Backend | null; uid: string; code: string; state: GroupState | null; unwatch: (() => void) | null; name: string; color: string; sharing: boolean; until: number; lastPub: number; lastPubLL: [number, number] | null } = {
    be: null, uid: '', code: '', state: null, unwatch: null, name: localStorage.getItem('bb3d.myName') || '', color: localStorage.getItem('bb3d.myColor') || COLORS[3], sharing: false, until: 0, lastPub: 0, lastPubLL: null };
  const beP = (params.get('groups') === 'mock' ? Promise.resolve(mockBackend()) : firebaseBackend()).then((b) => { group.be = b; return b; }).catch(() => null);
  const saved = JSON.parse(localStorage.getItem('bb3d.group') || 'null');
  const persist = () => localStorage.setItem('bb3d.group', JSON.stringify(group.code ? { code: group.code, sharing: group.sharing, until: group.until, kind: group.be?.kind } : null));
  const markers = new Map<string, { mk: maplibregl.Marker; el: HTMLElement; cur: [number, number]; from: [number, number]; to: [number, number]; t0: number; acc: number }>();
  let pinMk: maplibregl.Marker | null = null;
  const mpp = (lat: number) => 40075016.686 * Math.cos(lat * Math.PI / 180) / (512 * Math.pow(2, map.getZoom()));
  const sizeHalo = (m: { el: HTMLElement; cur: [number, number]; acc: number }) => { const px = Math.max(26, Math.min(240, (2 * (m.acc || 15)) / mpp(m.cur[1]))); const h = m.el.querySelector('.halo') as HTMLElement; h.style.width = h.style.height = px + 'px'; };
  map.on('zoom', () => markers.forEach(sizeHalo));
  let animRunning = false;
  const animate = () => {
    let moving = false; const now = performance.now();
    markers.forEach((m) => { const k = Math.min(1, (now - m.t0) / 1100); const e = 1 - Math.pow(1 - k, 3); m.cur = [m.from[0] + (m.to[0] - m.from[0]) * e, m.from[1] + (m.to[1] - m.from[1]) * e]; m.mk.setLngLat(m.cur); if (k < 1) moving = true; });
    if (moving) requestAnimationFrame(animate); else animRunning = false;
  };
  const showFriend = (uid: string) => {
    const m = group.state?.members[uid]; if (!m || m.lat == null) return;
    map.flyTo({ center: [m.lon!, m.lat], zoom: Math.max(map.getZoom(), 15.6), pitch: 62, duration: 1600 });
    const near = nearestRunName(m.lat, m.lon!);
    ctx.showCard('<span class="mav" style="width:30px;height:30px;font-size:13px;background:' + m.color + '">' + esc(m.name[0]?.toUpperCase()) + '</span>', m.name, (near ? 'Near ' + near + ' · ' : '') + 'seen ' + ago(m.t), '',
      [{ label: 'Route to ' + m.name.split(' ')[0], icon: I.route, primary: true, fn: () => routeTo({ kind: 'friend', name: m.name, uid, lat: m.lat, lon: m.lon }) }]);
  };
  const syncMarkers = () => {
    const mem = group.state?.members || {}; const seen = new Set<string>();
    for (const [uid, m] of Object.entries(mem)) {
      if (uid === group.uid || m.lat == null || m.lon == null || m.exp < Date.now()) continue; seen.add(uid);
      let r = markers.get(uid); const ll: [number, number] = [m.lon, m.lat];
      if (!r) {
        const el = document.createElement('div'); el.className = 'fm'; el.innerHTML = '<div class="halo"></div><div class="fd"></div><div class="fl"></div>';
        el.onclick = (e) => { e.stopPropagation(); showFriend(uid); };
        const mk = new maplibregl.Marker({ element: el, anchor: 'center', opacityWhenCovered: '0' } as any).setLngLat(ll).addTo(map);
        r = { mk, el, cur: ll, from: ll, to: ll, t0: 0, acc: m.acc || 20 }; markers.set(uid, r);
      } else if (r.to[0] !== ll[0] || r.to[1] !== ll[1]) { r.from = r.cur; r.to = ll; r.t0 = performance.now(); if (!animRunning) { animRunning = true; requestAnimationFrame(animate); } }
      r.acc = m.acc || 20; r.el.style.setProperty('--c', m.color);
      const stale = Date.now() - m.t > 5 * 60e3; r.el.classList.toggle('stale', stale);
      (r.el.querySelector('.fd') as HTMLElement).textContent = (m.name[0] || '?').toUpperCase();
      (r.el.querySelector('.fl') as HTMLElement).innerHTML = esc(m.name.split(' ')[0]) + '<small>' + esc(ago(m.t)) + '</small>';
      sizeHalo(r);
    }
    for (const [uid, r] of markers) if (!seen.has(uid)) { r.mk.remove(); markers.delete(uid); }
    const p = group.state?.pin;
    if (p && p.exp > Date.now()) {
      if (!pinMk) { const el = document.createElement('div'); el.className = 'mpin mk-img';
        el.onclick = (e) => { e.stopPropagation(); const q = group.state?.pin; if (q) ctx.showCard(I.flag, q.label || 'Meet-up', 'Set by ' + (group.state?.members[q.by]?.name || 'a friend') + ' · ' + ago(q.t), '', [{ label: 'Route here', icon: I.route, primary: true, fn: () => routeTo({ kind: 'pin', name: q.label || 'Meet-up', lat: q.lat, lon: q.lon }) }, { label: 'Clear', icon: I.close, fn: () => { group.be?.setPin(group.code, null); ctx.hideCard(); } }]); };
        pinMk = new maplibregl.Marker({ element: el, anchor: 'bottom', opacityWhenCovered: '0' } as any).setLngLat([p.lon, p.lat]).addTo(map); }
      else pinMk.setLngLat([p.lon, p.lat]);
    } else if (pinMk) { pinMk.remove(); pinMk = null; }
    const others = Object.entries(mem).filter(([u, m]) => u !== group.uid && m.exp > Date.now()).length;
    $('grpCount').textContent = String(others); $('grpCount').classList.toggle('hidden', !group.code || !others);
    $('aGroup').classList.toggle('on', !!group.code && group.sharing);
  };
  const publish = async (force = false) => {
    if (!group.be || !group.code) return;
    if (group.sharing && group.until && Date.now() > group.until) { group.sharing = false; persist(); toast('Location sharing ended as scheduled.'); renderGroup(); }
    const f = ctx.getFix(); const now = Date.now();
    const base: Member = { name: group.name || 'Skier', color: group.color, t: now, exp: Math.min(group.state?.meta?.exp ?? now + 12 * 3600e3, group.sharing ? group.until : now + 3600e3) };
    if (group.sharing && f && inArea(f.lat, f.lon)) {
      const moved = group.lastPubLL ? haversine(f.lat, f.lon, group.lastPubLL[1], group.lastPubLL[0]) : 1e9;
      // battery: at most every 8 s while moving, every 45 s when still; nothing while backgrounded
      if (!force && (document.hidden || (now - group.lastPub < 8000) || (moved < 8 && now - group.lastPub < 45000))) return;
      group.lastPub = now; group.lastPubLL = [f.lon, f.lat];
      await group.be.publish(group.code, { ...base, lat: +f.lat.toFixed(6), lon: +f.lon.toFixed(6), acc: Math.round(f.acc ?? 15), spd: f.speedMps != null ? +f.speedMps.toFixed(1) : undefined }).catch(() => {});
    } else if (force) { group.lastPub = now; await group.be.publish(group.code, base).catch(() => {}); }
  };
  const enter = async (code: string, isNew: boolean) => {
    const be = group.be!; group.uid = await be.uid();
    if (isNew) await be.create(code, Math.min(endOfDay() + 6 * 3600e3, Date.now() + 23 * 3600e3));
    else if (!(await be.exists(code))) { toast('No active group with code ' + fmtCode(code) + '. Codes expire after the ski day.'); return false; }
    group.code = code; group.unwatch?.(); group.unwatch = be.watch(code, (s) => { group.state = s; if (s.meta && s.meta.exp < Date.now()) { leave(); toast('That group has expired.'); return; } syncMarkers(); renderGroupList(); });
    persist(); await publish(true); renderGroup(); return true;
  };
  const leave = async () => {
    try { await group.be?.publish(group.code, null); } catch { /* */ }
    group.unwatch?.(); group.unwatch = null; group.code = ''; group.state = null; group.sharing = false; persist(); syncMarkers(); renderGroup();
  };
  const setSharing = (on: boolean, hours?: number) => {
    group.sharing = on; group.until = on ? (hours ? Math.min(Date.now() + hours * 3600e3, endOfDay()) : endOfDay()) : 0;
    if (on) { const f = ctx.getFix(); if (!f) ctx.startLocate(false); else if (!inArea(f.lat, f.lon)) toast('Sharing starts once you are at Bogus Basin.', 4000); }
    persist(); publish(true); renderGroup(); syncMarkers();
  };
  const renderGroupList = () => {
    const box = document.getElementById('mlist'); if (!box || !group.state) return;
    const mem = Object.entries(group.state.members).filter(([, m]) => m.exp > Date.now()).sort((a, b) => (a[0] === group.uid ? -1 : b[0] === group.uid ? 1 : a[1].name.localeCompare(b[1].name)));
    const me = ctx.getFix();
    box.innerHTML = mem.map(([uid, m]) => {
      const isMe = uid === group.uid; const has = m.lat != null;
      const d = has && me && !isMe ? haversine(me.lat, me.lon, m.lat!, m.lon!) : NaN;
      const near = has ? nearestRunName(m.lat!, m.lon!) : '';
      const line = isMe ? (group.sharing ? 'You · sharing until ' + fmtClock(group.until) : 'You · not sharing') : has ? [near && 'Near ' + near, !isNaN(d) && (d > 1609 ? (d / 1609.344).toFixed(1) + ' mi' : Math.round(d * 3.281 / 10) * 10 + ' ft'), ago(m.t)].filter(Boolean).join(' · ') : 'Not sharing location';
      return '<button class="mem' + (has && Date.now() - m.t > 5 * 60e3 ? ' stale' : '') + '" data-uid="' + esc(uid) + '"><span class="mav" style="background:' + esc(m.color) + '">' + esc((m.name[0] || '?').toUpperCase()) + '</span><span class="mtx"><b>' + esc(m.name) + (isMe ? '' : '') + '</b><span>' + esc(line) + '</span></span>' + (!isMe && has ? '<span class="btn sm" data-route="' + esc(uid) + '">' + I.route + '</span>' : '') + '</button>';
    }).join('') || '<div class="empty">Waiting for friends to join.</div>';
    box.querySelectorAll<HTMLElement>('[data-route]').forEach((b) => b.onclick = (e) => { e.stopPropagation(); const m = group.state!.members[b.dataset.route!]; routeTo({ kind: 'friend', name: m.name, uid: b.dataset.route, lat: m.lat, lon: m.lon }); });
    box.querySelectorAll<HTMLElement>('.mem').forEach((b) => b.onclick = () => { const u = b.dataset.uid!; if (u !== group.uid) { ctx.closeSheets(); showFriend(u); } });
    const p = group.state.pin; const pb = document.getElementById('pinBox');
    if (pb) pb.innerHTML = p && p.exp > Date.now() ? '<div class="mem"><span class="mav" style="background:#5ac8fa">' + I.flag + '</span><span class="mtx"><b>' + esc(p.label || 'Meet-up') + '</b><span>Set by ' + esc(group.state.members[p.by]?.name || 'a friend') + ' · ' + ago(p.t) + '</span></span><span class="btn sm" id="pinRoute">' + I.route + '</span><span class="btn sm" id="pinClear">' + I.close + '</span></div>'
      : '<button class="btn wide" id="pinHere">' + I.flag + 'Set meet-up at my location</button><p class="muted small" style="margin-top:4px">Or tap any spot on the map and choose Meet here.</p>';
    const pr = document.getElementById('pinRoute'); if (pr && p) pr.onclick = () => routeTo({ kind: 'pin', name: p.label || 'Meet-up', lat: p.lat, lon: p.lon });
    const pc = document.getElementById('pinClear'); if (pc) pc.onclick = () => group.be?.setPin(group.code, null);
    const ph = document.getElementById('pinHere'); if (ph) ph.onclick = () => { const f = ctx.getFix(); if (!f) { ctx.startLocate(false); toast('Finding your location first…'); return; } setPin(f.lat, f.lon); };
  };
  const setPin = async (lat: number, lon: number, label?: string) => {
    if (!group.code || !group.be) { toast('Start or join a group to share a meet-up spot.'); ctx.openSheet('group'); return; }
    if (!inArea(lat, lon)) { toast('Meet-up spots must be at Bogus Basin.'); return; }
    if (!group.state?.members[group.uid]) await publish(true);
    const near = nearestRunName(lat, lon);
    await group.be.setPin(group.code, { lat, lon, label: label || (near ? 'Meet at ' + near : 'Meet here'), by: group.uid, t: Date.now(), exp: group.state?.meta?.exp ?? Date.now() + 6 * 3600e3 }).catch(() => toast('Could not save the meet-up spot.'));
    toast('Meet-up shared with your group.');
  };
  const inviteUrl = (code: string) => location.origin + location.pathname + (group.be?.kind === 'mock' ? '?groups=mock' : '') + '#join=' + code;
  const renderGroup = async () => {
    const body = $('grpBody'); const be = group.be;
    if (!be) {
      body.innerHTML = '<div class="hero"><h4>Ski together.</h4><p>See your crew live on the mountain, share a meet-up spot, and get directions to each other.</p></div>' +
        '<div class="note info">Live groups need a one-time free Firebase setup by the site owner. Until then this panel is a preview.</div>';
      return;
    }
    if (!group.code) {
      body.innerHTML = '<div class="hero"><h4>Ski together.</h4><p>Start a group and have friends scan your code. Locations are shared only while you choose to, only inside the resort, and disappear after the ski day.</p></div>' +
        '<h3>You</h3><input type="text" id="gName" maxlength="24" placeholder="Your name" value="' + esc(group.name) + '" />' +
        '<div class="swatches">' + COLORS.map((c) => '<button class="sw' + (c === group.color ? ' on' : '') + '" data-c="' + c + '" style="background:' + c + '" aria-label="Colour"></button>').join('') + '</div>' +
        '<button class="btn primary wide" id="gCreate" style="margin-top:16px">' + I.users + 'Start a group</button>' +
        '<div class="or">or join</div><div class="joinrow"><input type="text" id="gCode" maxlength="7" placeholder="ABC 123" autocomplete="off" spellcheck="false" /><button class="btn" id="gJoin">Join</button></div>' +
        (be.kind === 'mock' ? '<p class="muted small">Test mode: groups sync between tabs on this device only.</p>' : '');
      const nm = $<HTMLInputElement>('gName'); nm.oninput = () => { group.name = nm.value.trim(); localStorage.setItem('bb3d.myName', group.name); };
      body.querySelectorAll<HTMLButtonElement>('.sw').forEach((b) => b.onclick = () => { group.color = b.dataset.c!; localStorage.setItem('bb3d.myColor', group.color); body.querySelectorAll('.sw').forEach((x) => x.classList.toggle('on', x === b)); });
      const need = () => { if (!group.name) { toast('Add your name first.'); nm.focus(); return false; } return true; };
      $('gCreate').onclick = async () => { if (!need()) return; try { await enter(newCode(), true); } catch (e: any) { toast('Could not start a group: ' + (e?.message || e), 5000); } };
      const cd = $<HTMLInputElement>('gCode'); if (pendingJoin) cd.value = fmtCode(pendingJoin);
      cd.oninput = () => { const c = cleanCode(cd.value); cd.value = c.length > 3 ? fmtCode(c) : c; };
      $('gJoin').onclick = async () => { if (!need()) return; const c = cleanCode(cd.value); if (c.length !== 6) { toast('Codes are 6 characters.'); return; } try { if (await enter(c, false)) { pendingJoin = ''; history.replaceState(null, '', location.pathname + location.search); } } catch (e: any) { toast('Could not join: ' + (e?.message || e), 5000); } };
      return;
    }
    const url = inviteUrl(group.code);
    body.innerHTML = '<div class="invite"><div class="qr" id="gQr"></div><div><span class="muted" style="font-size:11px;letter-spacing:.1em;text-transform:uppercase;font-weight:650">Group code</span><div class="code">' + fmtCode(group.code) + '</div><p>Friends scan this or type the code in Friends.</p><button class="btn sm" id="gShare">' + I.share + 'Invite</button></div></div>' +
      '<div class="share-card"><label class="tgl"><span>Share my location</span><input type="checkbox" id="gSharing"' + (group.sharing ? ' checked' : '') + ' /><i></i></label>' +
      '<div class="seg wide" id="gUntil"><button data-h="1">1 hour</button><button data-h="3">3 hours</button><button data-h="0">Rest of day</button></div>' +
      '<p style="margin-top:10px">' + (group.sharing ? 'Sharing until ' + fmtClock(group.until) + '. Updates every few seconds while you move, pauses when the app is in the background, and only works inside the resort.' : 'Off. Friends see your name but not where you are.') + '</p></div>' +
      '<h3>Meet-up</h3><div id="pinBox"></div><h3>Group</h3><div class="mlist" id="mlist"></div>' +
      '<div class="row-btns"><button class="btn danger" id="gLeave">' + I.leave + 'Leave group</button></div>' +
      (be.kind === 'mock' ? '<p class="muted small">Test mode: groups sync between tabs on this device only.</p>' : '');
    qrSvg(url).then((s) => { const q = document.getElementById('gQr'); if (q) q.innerHTML = s; });
    $('gShare').onclick = async () => { try { if (navigator.share) await navigator.share({ title: 'Ski with me at Bogus Basin', text: 'Join my group: ' + fmtCode(group.code), url }); else { await navigator.clipboard.writeText(url); toast('Invite link copied.'); } } catch { /* cancelled */ } };
    $<HTMLInputElement>('gSharing').onchange = (e) => setSharing((e.target as HTMLInputElement).checked, 0);
    const hrs = group.sharing ? Math.round((group.until - Date.now()) / 3600e3) : -1;
    document.querySelectorAll<HTMLButtonElement>('#gUntil button').forEach((b) => { b.classList.toggle('on', group.sharing && (b.dataset.h === '0' ? group.until >= endOfDay() - 60e3 : Math.abs(+b.dataset.h! - hrs) < 0.6 && group.until < endOfDay() - 60e3)); b.onclick = () => setSharing(true, +b.dataset.h!); });
    $('gLeave').onclick = leave;
    renderGroupList();
  };
  let pendingJoin = (location.hash.match(/join=([A-Z0-9]{6})/i)?.[1] || '').toUpperCase();
  beP.then(async (be) => {
    if (be && saved?.code && saved.kind === be.kind) { group.sharing = !!saved.sharing && saved.until > Date.now(); group.until = saved.until; await enter(saved.code, false).catch(() => {}); }
    renderGroup();
    if (pendingJoin) { ctx.openSheet('group'); if (group.code === pendingJoin) pendingJoin = ''; }
  });
  setInterval(() => { publish(); if (group.code) { syncMarkers(); if ($('panel-group').classList.contains('open')) renderGroupList(); } }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) publish(true); });

  // ======================================================================== conditions
  let wx: Conditions | null = null;
  const renderWx = () => {
    const body = $('wxBody'); const p = $('wxPill');
    if (wx) { p.innerHTML = I.cloud + '<b>' + Math.round(wx.summit.temp) + '°</b>' + '<i></i>' + I.wind + Math.round(wx.summit.gust) + ' mph'; p.classList.remove('hidden'); }
    const now = Date.now();
    const lifts = statusFile?.ok ? '<div class="lifts">' + statusFile.lifts.filter((l) => l.status === 'OPEN' || l.status === 'CLOSED').map((l) => '<div><span>' + esc(l.name) + '</span>' + pill(l.status) + '</div>').join('') + '</div><p class="src">From the <a href="' + esc(statusFile.source) + '" target="_blank" rel="noopener">Bogus Basin lift and trail report</a>, checked ' + fmtClock(Date.parse(statusFile.fetchedAt)) + ' MT. The site refreshes this about every 20 minutes during operating hours.</p>'
      : '<div class="empty">Lift status is unavailable right now' + (statusFile?.error ? '' : '') + '. Check <a href="https://bogusbasin.org/your-mountain/trails-grooming/" target="_blank" rel="noopener" style="color:inherit">bogusbasin.org</a>.</div>';
    if (!wx) { body.innerHTML = '<div class="empty">Weather unavailable offline.</div><h3>Lifts today</h3>' + lifts; return; }
    const card = (lbl: string, w: Conditions['summit']) => '<div class="wxc"><span>' + lbl + '</span><b>' + Math.round(w.temp) + '°</b><p>' + esc(WMO[w.code] || '') + '<br>Feels ' + Math.round(w.feels) + '° · wind ' + Math.round(w.wind) + ', gusts ' + Math.round(w.gust) + ' mph</p></div>';
    const left = wx.sunset - now;
    body.innerHTML = '<div class="wxgrid">' + card('Summit 7,500 ft', wx.summit) + card('Base 6,150 ft', wx.base) + '</div>' +
      '<div class="note info" style="margin-top:10px">' + esc(windWord(wx.summit.gust)) + (wx.summit.snow24 >= 0.1 ? ' · ' + wx.summit.snow24.toFixed(1) + ' in of new snow in 24 h' : '') + '</div>' +
      '<div class="hours">' + wx.hourly.slice(0, 10).map((h, i) => '<div><span>' + (i === 0 ? 'Now' : new Date(h.t).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: 'America/Denver' }).replace(' ', '').toLowerCase()) + '</span><b>' + Math.round(h.temp) + '°</b><span>' + Math.round(h.gust) + '</span></div>').join('') + '</div>' +
      '<div class="sunrow"><div>' + I.sunrise + '<span><b>' + fmtClock(wx.sunrise) + '</b>Sunrise</span></div><div>' + I.sunset + '<span><b>' + fmtClock(wx.sunset) + '</b>' + (left > 0 && now > wx.sunrise ? Math.floor(left / 3600e3) + ' h ' + Math.round((left % 3600e3) / 60e3) + ' min of light' : 'Sunset') + '</span></div></div>' +
      '<h3>Lifts today</h3>' + lifts +
      '<p class="src">Weather: <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a> model nowcast for the summit and base, updated ' + fmtClock(wx.fetched) + ' MT. Gusts row in mph.</p>';
  };
  const refreshWx = async (force = false) => { try { wx = await loadConditions(force); } catch { /* offline */ } renderWx(); };
  refreshWx(); setInterval(() => { if (!document.hidden) refreshWx(); }, 10 * 60e3);
  $('wxPill').onclick = () => ctx.openSheet('wx');

  return {
    interceptClick, routeTo, statusFor, setPin, inGroup: () => !!group.code, clearRoute,
    onFix: () => { publish(); if (current && fromMode === 'gps') { /* keep route; user can recompute */ } },
    graphStats: () => ({ nodes: graph.nodes.length, edges: graph.edges.length }), router,
  };
}

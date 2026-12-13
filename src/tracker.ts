import * as Cesium from 'cesium';
import { Dem, haversine, bearing, M2FT, MPS2MPH } from './dem';
import type { TrackPoint, SessionStats } from './storage';

export interface Fix { t: number; lat: number; lon: number; acc: number; speedMps: number | null; heading: number | null; altM: number | null; sim: boolean }

export const SPEED_BUCKETS = [
  { max: 15, color: '#3b82f6', label: '< 15' },
  { max: 25, color: '#22d3ee', label: '15–25' },
  { max: 35, color: '#facc15', label: '25–35' },
  { max: 45, color: '#fb923c', label: '35–45' },
  { max: Infinity, color: '#ef4444', label: '45+' },
];
export const bucketOf = (mph: number) => SPEED_BUCKETS.findIndex((b) => mph < b.max);

/** Draws a speed-coloured track draped on the terrain. */
export class TrackRenderer {
  readonly ds: Cesium.CustomDataSource;
  private live: Cesium.Cartesian3[] = [];
  private liveBucket = -1;
  private liveEntity?: Cesium.Entity;
  /** heightFn returns the (exaggerated) ground height in metres; the track floats just above it so it is always visible. */
  constructor(viewer: Cesium.Viewer, name: string, private heightFn: (lat: number, lon: number) => number) {
    this.ds = new Cesium.CustomDataSource(name);
    viewer.dataSources.add(this.ds);
  }
  clear() { this.ds.entities.removeAll(); this.live = []; this.liveBucket = -1; this.liveEntity = undefined; }
  private seg(positions: Cesium.Cartesian3[] | Cesium.CallbackProperty, bucket: number) {
    const c = Cesium.Color.fromCssColorString(SPEED_BUCKETS[bucket].color);
    return this.ds.entities.add({ polyline: { positions: positions as any, width: 6, arcType: Cesium.ArcType.NONE,
      material: new Cesium.PolylineOutlineMaterialProperty({ color: c, outlineColor: Cesium.Color.BLACK.withAlpha(0.6), outlineWidth: 1.5 }),
      depthFailMaterial: new Cesium.ColorMaterialProperty(c.withAlpha(0.55)) } });
  }
  private cart(lat: number, lon: number) { return Cesium.Cartesian3.fromDegrees(lon, lat, this.heightFn(lat, lon) + 2.5); }
  add(lat: number, lon: number, mph: number) {
    const p = this.cart(lat, lon);
    const b = bucketOf(mph);
    if (b !== this.liveBucket || this.live.length > 40) {
      if (this.liveEntity && this.live.length >= 2) {
        const frozen = this.live.slice();
        this.ds.entities.remove(this.liveEntity);
        this.seg(frozen, this.liveBucket);
      } else if (this.liveEntity) this.ds.entities.remove(this.liveEntity);
      const last = this.live[this.live.length - 1];
      this.live = last ? [last] : [];
      this.liveBucket = b;
      const ref = this.live;
      this.liveEntity = this.seg(new Cesium.CallbackProperty(() => (ref.length >= 2 ? ref : undefined), false), b);
    }
    this.live.push(p);
  }
  drawStatic(points: TrackPoint[]) {
    this.clear();
    let cur: Cesium.Cartesian3[] = []; let b = -1;
    for (const pt of points) {
      const nb = bucketOf(pt[4]); const c = this.cart(pt[1], pt[2]);
      if (nb !== b && cur.length) { cur.push(c); if (cur.length >= 2) this.seg(cur, b); cur = []; }
      b = nb; cur.push(c);
    }
    if (cur.length >= 2) this.seg(cur, b);
  }
}

/** Live session stats + point recording. */
export class Recorder {
  state: 'idle' | 'recording' | 'paused' = 'idle';
  points: TrackPoint[] = [];
  simulated = false;
  startedAt = 0;
  private activeMs = 0;
  private lastT = 0;
  maxMph = 0; distM = 0; vertFt = 0; topFt = -Infinity; bottomFt = Infinity;
  private last?: { lat: number; lon: number; eleFt: number };
  private refEle = NaN; // hysteresis reference for vertical drop

  start(sim: boolean) {
    this.points = []; this.simulated = sim; this.startedAt = Date.now(); this.activeMs = 0; this.lastT = 0;
    this.maxMph = 0; this.distM = 0; this.vertFt = 0; this.topFt = -Infinity; this.bottomFt = Infinity; this.last = undefined; this.refEle = NaN;
    this.state = 'recording';
  }
  pause() { if (this.state === 'recording') { this.state = 'paused'; this.last = undefined; this.lastT = 0; } }
  resume() { if (this.state === 'paused') { this.state = 'recording'; } }
  /** Active (un-paused) time, measured from fix timestamps so simulated playback speed is respected. */
  elapsedS() { return this.activeMs / 1000; }

  add(f: Fix, eleFt: number, mph: number): boolean {
    if (this.state !== 'recording') return false;
    if (this.lastT) this.activeMs += Math.min(Math.max(f.t - this.lastT, 0), 10000);
    this.lastT = f.t;
    if (!f.sim && f.acc > 40) return false; // drop poor fixes
    if (this.last) {
      const d = haversine(this.last.lat, this.last.lon, f.lat, f.lon);
      if (d < (f.sim ? 0.5 : 2)) return false;
      this.distM += d;
    }
    if (isNaN(this.refEle)) this.refEle = eleFt;
    if (eleFt < this.refEle - 6) { this.vertFt += this.refEle - eleFt; this.refEle = eleFt; }
    else if (eleFt > this.refEle) this.refEle = eleFt;
    this.maxMph = Math.max(this.maxMph, mph);
    this.topFt = Math.max(this.topFt, eleFt); this.bottomFt = Math.min(this.bottomFt, eleFt);
    this.points.push([f.t, +f.lat.toFixed(7), +f.lon.toFixed(7), Math.round(eleFt), +mph.toFixed(1)]);
    this.last = { lat: f.lat, lon: f.lon, eleFt };
    return true;
  }
  stats(): SessionStats {
    const dur = this.elapsedS();
    return { maxMph: +this.maxMph.toFixed(1), avgMph: dur > 0 ? +((this.distM / dur) * MPS2MPH).toFixed(1) : 0, distanceMi: +(this.distM / 1609.344).toFixed(2),
      verticalFt: Math.round(this.vertFt), durationS: Math.round(dur), topFt: isFinite(this.topFt) ? Math.round(this.topFt) : 0, bottomFt: isFinite(this.bottomFt) ? Math.round(this.bottomFt) : 0 };
  }
}

/** HTML5 geolocation with speed fallback + smoothing. */
export class Gps {
  private watchId: number | null = null;
  private prev?: Fix;
  constructor(private onFix: (f: Fix) => void, private onError: (msg: string) => void) {}
  get active() { return this.watchId !== null; }
  start() {
    if (!('geolocation' in navigator)) { this.onError('Geolocation not supported on this device'); return; }
    this.watchId = navigator.geolocation.watchPosition((p) => {
      const c = p.coords;
      const f: Fix = { t: p.timestamp || Date.now(), lat: c.latitude, lon: c.longitude, acc: c.accuracy, speedMps: c.speed, heading: c.heading, altM: c.altitude, sim: false };
      if (this.prev) {
        const dt = (f.t - this.prev.t) / 1000; const d = haversine(this.prev.lat, this.prev.lon, f.lat, f.lon);
        if (f.speedMps == null || isNaN(f.speedMps)) f.speedMps = dt > 0 ? d / dt : 0;
        if ((f.heading == null || isNaN(f.heading)) && d > 2) f.heading = bearing(this.prev.lat, this.prev.lon, f.lat, f.lon);
      }
      this.prev = f; this.onFix(f);
    }, (e) => this.onError(e.code === 1 ? 'Location permission denied — enable it in browser settings' : 'GPS: ' + e.message),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  }
  stop() { if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId); this.watchId = null; this.prev = undefined; }
}

export interface SimRoute { id: string; label: string; trails: string[]; length_m: number; vertical_ft: number; coords: [number, number, number][] }

/** Physics-based simulated descent along a real Bogus Basin trail. */
export class Simulator {
  private timer: number | null = null;
  private s = 0; private v = 2; private t0 = 0; private simT = 0;
  private cum: number[] = [];
  constructor(private route: SimRoute, private dem: Dem, private onFix: (f: Fix) => void, private onDone: () => void, public speedup = 2) {
    this.cum = [0];
    for (let i = 1; i < route.coords.length; i++) { const a = route.coords[i - 1], b = route.coords[i]; this.cum.push(this.cum[i - 1] + haversine(a[1], a[0], b[1], b[0])); }
  }
  get running() { return this.timer !== null; }
  private at(s: number) {
    const c = this.route.coords; const L = this.cum[this.cum.length - 1];
    s = Math.min(Math.max(s, 0), L);
    let i = 1; while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const seg = this.cum[i] - this.cum[i - 1] || 1; const t = (s - this.cum[i - 1]) / seg;
    const a = c[i - 1], b = c[i];
    return { lon: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t, hdg: bearing(a[1], a[0], b[1], b[0]) };
  }
  private elev(s: number) { const p = this.at(s); return this.dem.elevation(p.lat, p.lon) ?? 0; }
  start() {
    this.s = 0; this.v = 2; this.t0 = Date.now(); this.simT = 0;
    const tickMs = 200;
    this.timer = window.setInterval(() => {
      const dt = (tickMs / 1000) * this.speedup;
      const sub = Math.ceil(dt / 0.1);
      for (let k = 0; k < sub; k++) {
        const h = dt / sub; this.simT += h;
        const run = 15; const drop = this.elev(this.s) - this.elev(this.s + run);
        const theta = Math.atan2(drop, run);
        const g = 9.81, mu = 0.07, kd = 0.0032;
        let a = g * (Math.sin(theta) - mu * Math.cos(theta)) - kd * this.v * this.v;
        // skier speed control: carve harder above a comfort speed that ebbs and flows like real turns
        const comfort = 12.5 + 5.5 * Math.sin(this.simT / 9) + 3 * Math.sin(this.simT / 2.3);
        if (this.v > comfort) a -= 1.8 * (this.v - comfort) / 2 + 0.6;
        if (this.v < 2.5 && a < 0.3) a = 0.6; // skate through flats
        this.v = Math.min(Math.max(this.v + a * h, 1.2), 26);
        this.s += this.v * h;
      }
      const L = this.cum[this.cum.length - 1];
      const p = this.at(this.s);
      const n = () => (Math.random() - 0.5) * 0.000012;
      this.onFix({ t: this.t0 + this.simT * 1000, lat: p.lat + n(), lon: p.lon + n(), acc: 4, speedMps: this.v, heading: p.hdg, altM: null, sim: true });
      if (this.s >= L) { this.stop(); this.onDone(); }
    }, tickMs);
  }
  stop() { if (this.timer !== null) clearInterval(this.timer); this.timer = null; }
}

export { M2FT, MPS2MPH };

import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Dem } from './dem';
import { TERRAIN_VERT, TERRAIN_FRAG, SKY_VERT, SKY_FRAG } from './shaders';

export type Style = 'winter' | 'satellite';
export type Light = 'day' | 'golden' | 'night';
export type Group = 'green' | 'blue' | 'black' | 'double' | 'park' | 'nordic';

export const GROUP_STYLE: Record<Group, { label: string; core: string; casing: string; width: number }> = {
  green: { label: 'Easier', core: '#22c55e', casing: '#022c16', width: 3.0 },
  blue: { label: 'More difficult', core: '#38bdf8', casing: '#0c2a4a', width: 3.0 },
  black: { label: 'Most difficult', core: '#111827', casing: '#f8fafc', width: 3.4 },
  double: { label: 'Experts only', core: '#111827', casing: '#ef4444', width: 3.6 },
  park: { label: 'Terrain park', core: '#f59e0b', casing: '#451a03', width: 3.0 },
  nordic: { label: 'Nordic', core: '#c084fc', casing: '#2e1065', width: 2.0 },
};

export function groupOf(p: any): Group | null {
  if (p.type === 'nordic') return 'nordic';
  if (p.type !== 'downhill') return null;
  switch (p.difficulty) {
    case 'novice': case 'easy': return 'green';
    case 'intermediate': return 'blue';
    case 'advanced': return 'black';
    case 'expert': return 'double';
    case 'freeride': return 'park';
    default: return 'blue';
  }
}

export const SPEED_COLORS = [
  { max: 15, color: '#67e8f9', label: '<15' },
  { max: 25, color: '#3b82f6', label: '15–25' },
  { max: 35, color: '#f59e0b', label: '25–35' },
  { max: 45, color: '#f97316', label: '35–45' },
  { max: Infinity, color: '#ff2d75', label: '45+' },
];
export const speedIdx = (mph: number) => SPEED_COLORS.findIndex((b) => mph < b.max);

const LIGHTS: Record<Light, any> = {
  day: { az: 200, el: 36, sun: [1.0, 0.97, 0.92], sunI: 1.55, sky: [0.28, 0.37, 0.52], ground: [0.14, 0.15, 0.19], fog: [0.62, 0.72, 0.86], zenith: [0.1, 0.27, 0.62], horizon: [0.66, 0.77, 0.9], night: 0, alpen: 0, bloom: [0.12, 0.3, 1.6], exposure: 1.0, glow: [0, 0, 0] },
  golden: { az: 250, el: 8, sun: [1.0, 0.6, 0.34], sunI: 2.1, sky: [0.26, 0.25, 0.4], ground: [0.14, 0.11, 0.15], fog: [0.72, 0.52, 0.5], zenith: [0.12, 0.15, 0.36], horizon: [0.95, 0.6, 0.42], night: 0, alpen: 1, bloom: [0.22, 0.4, 1.4], exposure: 1.0, glow: [0, 0, 0] },
  night: { az: 140, el: 30, sun: [0.55, 0.65, 0.95], sunI: 0.28, sky: [0.05, 0.08, 0.15], ground: [0.02, 0.03, 0.05], fog: [0.03, 0.05, 0.1], zenith: [0.005, 0.012, 0.035], horizon: [0.04, 0.07, 0.14], night: 1, alpen: 0, bloom: [0.5, 0.35, 0.75], exposure: 1.05, glow: [0.5, 0.38, 0.24] },
};

export interface TrailRec { props: any; group: Group; pts: THREE.Vector3[]; latlon: [number, number][]; mid: THREE.Vector3 }
export interface LiftRec { props: any; path: THREE.Vector3[]; cum: number[]; down: THREE.Vector3[]; mid: THREE.Vector3; top: THREE.Vector3 }

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: MapControls;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private terrain!: THREE.Mesh;
  private tmat!: THREE.ShaderMaterial;
  private sky!: THREE.Mesh;
  private stars!: THREE.Points;
  private sunLight = new THREE.DirectionalLight(0xffffff, 2);
  private hemi = new THREE.HemisphereLight(0xbfd9ff, 0x334455, 0.9);
  private lat0: number; private lon0: number; private mx: number; private mz: number; private e0: number;
  exag = 1.35;
  light: Light = 'day';
  style: Style = 'winter';
  trails: TrailRec[] = [];
  lifts: LiftRec[] = [];
  private trailGroup = new THREE.Group();
  private liftGroup = new THREE.Group();
  private lineMats: LineMaterial[] = [];
  private groupObjs = new Map<Group, THREE.Object3D[]>();
  private groupVisible: Record<Group, boolean> = { green: true, blue: true, black: true, double: true, park: true, nordic: false };
  private chairs?: THREE.InstancedMesh; private chairGlow?: THREE.Points;
  private highlight?: Line2; private highlightMat?: LineMaterial;
  private skier = new THREE.Group(); private ring!: THREE.Mesh;
  private track?: Line2; private trackCasing?: Line2; private trackMats: LineMaterial[] = [];
  private anim?: { from: THREE.Vector3; to: THREE.Vector3; tf: THREE.Vector3; tt: THREE.Vector3; t0: number; dur: number };
  follow = false;
  private followHdg = 0;
  private skierState: { lat: number; lon: number; hdg: number; t0: number; from: THREE.Vector3; to: THREE.Vector3; dur: number } | null = null;
  private clock = new THREE.Clock();
  private runsTex!: THREE.CanvasTexture;
  private satTex?: THREE.Texture;
  private trailData: any; private liftData: any;
  onFrame?: () => void;

  constructor(private host: HTMLElement, readonly dem: Dem) {
    const b = dem.b;
    this.lat0 = (b.north + b.south) / 2; this.lon0 = (b.east + b.west) / 2;
    this.mz = 110574; this.mx = 111320 * Math.cos((this.lat0 * Math.PI) / 180);
    this.e0 = dem.minM;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(42, 1, 3, 250000);
    this.controls = new MapControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, screenSpacePanning: false, maxPolarAngle: Math.PI * 0.47, minDistance: 60, maxDistance: 22000, zoomSpeed: 1.1 });
    const rt = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.4, 0.9);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.scene.add(this.sunLight, this.hemi, this.trailGroup, this.liftGroup, this.skier);
    window.addEventListener('resize', () => this.resize());
  }

  // ------------------------------------------------------------ coordinates
  local(lat: number, lon: number, clearanceM = 0): THREE.Vector3 {
    const h = this.dem.elevation(lat, lon) ?? this.dem.elevationClamped(lat, lon);
    return new THREE.Vector3((lon - this.lon0) * this.mx, (h - this.e0) * this.exag + clearanceM, -(lat - this.lat0) * this.mz);
  }
  toLatLon(v: THREE.Vector3): [number, number] { return [this.lat0 - v.z / this.mz, this.lon0 + v.x / this.mx]; }
  groundAt(x: number, z: number): number { const [lat, lon] = this.toLatLon(new THREE.Vector3(x, 0, z)); return ((this.dem.elevation(lat, lon) ?? this.dem.elevationClamped(lat, lon)) - this.e0) * this.exag; }

  // ------------------------------------------------------------ build
  async init(data: { trails: any; lifts: any }) {
    this.trailData = data.trails; this.liftData = data.lifts;
    this.buildSky();
    this.runsTex = this.buildRunMask();
    this.buildTerrain();
    this.buildTrails();
    this.buildLifts();
    this.buildSkier();
    this.setLight('day');
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private buildSky() {
    const mat = new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false,
      uniforms: { uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uSunColor: { value: new THREE.Color() }, uNight: { value: 0 } } });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(120000, 48, 24), mat);
    this.sky.renderOrder = -1000; this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    const n = 1400, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const u = Math.random(), v = Math.random() * 0.9 + 0.08; const th = u * Math.PI * 2, ph = Math.acos(1 - v); pos.set([Math.sin(ph) * Math.cos(th) * 100000, Math.cos(ph) * 100000, Math.sin(ph) * Math.sin(th) * 100000], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdbeafe, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false }));
    this.stars.renderOrder = -999; this.stars.frustumCulled = false; this.scene.add(this.stars);
  }

  /** Canvas mask of cleared ski runs (R) used to keep runs white through the forest and to light them at night. */
  private buildRunMask(): THREE.CanvasTexture {
    const b = this.dem.b; const W = 2048; const wm = (b.east - b.west) * this.mx, hm = (b.north - b.south) * this.mz;
    const H = Math.round((W * hm) / wm); const ppm = W / wm;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d')!;
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    const P = (lon: number, lat: number): [number, number] => [((lon - b.west) / (b.east - b.west)) * W, ((b.north - lat) / (b.north - b.south)) * H];
    x.lineCap = 'round'; x.lineJoin = 'round';
    for (const [wM, a] of [[46, 0.25], [34, 0.5], [24, 1]] as const) {
      x.strokeStyle = 'rgba(255,0,0,' + a + ')'; x.lineWidth = wM * ppm;
      for (const f of this.trailData.features) {
        const p = f.properties; if (p.type !== 'downhill') continue;
        const cs = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates;
        x.beginPath(); cs.forEach((c2: number[], i: number) => { const [px, py] = P(c2[0], c2[1]); i ? x.lineTo(px, py) : x.moveTo(px, py); });
        if (f.geometry.type === 'Polygon') { x.fillStyle = 'rgba(255,0,0,' + a * 0.6 + ')'; x.fill(); } else x.stroke();
      }
    }
    const t = new THREE.CanvasTexture(c); t.anisotropy = 4; t.colorSpace = THREE.NoColorSpace;
    return t;
  }

  private buildTerrain() {
    const d = this.dem, w = d.w, h = d.h, b = d.b;
    const n = w * h; const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), elev = new Float32Array(n), slope = new Float32Array(n), ao = new Float32Array(n);
    // AO from local cavity (elevation vs. neighbourhood mean)
    const blur = (src: Float32Array, r: number) => {
      const tmp = new Float32Array(n), out = new Float32Array(n);
      for (let j = 0; j < h; j++) { let s = 0; for (let i = -r; i <= r; i++) s += src[j * w + Math.min(Math.max(i, 0), w - 1)]; for (let i = 0; i < w; i++) { tmp[j * w + i] = s / (2 * r + 1); s += src[j * w + Math.min(i + r + 1, w - 1)] - src[j * w + Math.max(i - r, 0)]; } }
      for (let i = 0; i < w; i++) { let s = 0; for (let j = -r; j <= r; j++) s += tmp[Math.min(Math.max(j, 0), h - 1) * w + i]; for (let j = 0; j < h; j++) { out[j * w + i] = s / (2 * r + 1); s += tmp[Math.min(j + r + 1, h - 1) * w + i] - tmp[Math.max(j - r, 0) * w + i]; } }
      return out;
    };
    const m1 = blur(d.elev, 4), m2 = blur(d.elev, 16);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const lon = b.west + ((i + 0.5) / w) * (b.east - b.west), lat = b.north - ((j + 0.5) / h) * (b.north - b.south);
      pos[k * 3] = (lon - this.lon0) * this.mx; pos[k * 3 + 1] = (d.elev[k] - this.e0) * this.exag; pos[k * 3 + 2] = -(lat - this.lat0) * this.mz;
      uv[k * 2] = (i + 0.5) / w; uv[k * 2 + 1] = 1 - (j + 0.5) / h;
      elev[k] = d.elev[k]; slope[k] = d.slope[k];
      const cav = (m1[k] - d.elev[k]) * 0.6 + (m2[k] - d.elev[k]) * 0.4;
      ao[k] = Math.min(Math.max(1 - cav / 45, 0.45), 1.15);
    }
    const idx = new Uint32Array((w - 1) * (h - 1) * 6); let q = 0;
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i, b2 = a + 1, c = a + w, e = c + 1; idx.set([a, c, b2, b2, c, e], q); q += 6; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aElev', new THREE.BufferAttribute(elev, 1)); g.setAttribute('aSlope', new THREE.BufferAttribute(slope, 1));
    g.setAttribute('aAO', new THREE.BufferAttribute(ao, 1)); g.setAttribute('aShadow', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeVertexNormals();
    this.tmat = new THREE.ShaderMaterial({
      vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG, extensions: { derivatives: true } as any,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uSunI: { value: 2 },
        uSkyAmb: { value: new THREE.Color() }, uGroundAmb: { value: new THREE.Color() }, uFogColor: { value: new THREE.Color() }, uFogDensity: { value: 1 / 26000 },
        uRuns: { value: this.runsTex }, uSat: { value: null }, uSatOn: { value: 0 },
        uSlopeOn: { value: 0 }, uSlopeOpacity: { value: 0.75 }, uIsolate: { value: -1 }, uContour: { value: 1 },
        uNight: { value: 0 }, uRunGlow: { value: new THREE.Color() }, uAlpenglow: { value: 0 }, uTime: { value: 0 }, uHighlight: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
    });
    this.terrain = new THREE.Mesh(g, this.tmat); this.terrain.frustumCulled = false;
    this.scene.add(this.terrain);
    // sculpted diorama base: skirt walls + soft ground
    const skirt = this.buildSkirt(); this.scene.add(skirt);
  }

  private skirtMesh?: THREE.Mesh;
  private buildSkirt(): THREE.Mesh {
    const d = this.dem, w = d.w, h = d.h; const pos: number[] = []; const P = this.terrain.geometry.getAttribute('position') as THREE.BufferAttribute;
    const base = -260;
    const edge: number[] = [];
    for (let i = 0; i < w; i++) edge.push(i);
    for (let j = 1; j < h; j++) edge.push(j * w + w - 1);
    for (let i = w - 2; i >= 0; i--) edge.push((h - 1) * w + i);
    for (let j = h - 2; j >= 0; j--) edge.push(j * w);
    for (let k = 0; k < edge.length; k++) {
      const a = edge[k], b = edge[(k + 1) % edge.length];
      const ax = P.getX(a), ay = P.getY(a), az = P.getZ(a), bx = P.getX(b), by = P.getY(b), bz = P.getZ(b);
      pos.push(ax, ay, az, ax, base, az, bx, by, bz, bx, by, bz, ax, base, az, bx, base, bz);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x1b2433, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide }));
    if (this.skirtMesh) { this.scene.remove(this.skirtMesh); this.skirtMesh.geometry.dispose(); }
    this.skirtMesh = m; return m;
  }

  /** Soft cast shadows: march toward the sun across the height grid (per vertex). */
  private computeShadows(az: number, el: number) {
    const d = this.dem, w = d.w, h = d.h; const sh = (this.terrain.geometry.getAttribute('aShadow') as THREE.BufferAttribute);
    const arr = sh.array as Float32Array;
    const cx = d.cellM[0], cy = d.cellM[1];
    const sx = Math.sin((az * Math.PI) / 180), sy = -Math.cos((az * Math.PI) / 180); // grid: +i east, +j south; toward sun
    const tanE = Math.tan((el * Math.PI) / 180) / this.exag;
    const stepM = Math.min(cx, cy) * 1.5; const di = (sx * stepM) / cx, dj = (sy * stepM) / cy;
    const maxSteps = el < 10 ? 260 : 120;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const h0 = d.elev[j * w + i] + 1.5; let fi = i, fj = j, lit = 1;
      for (let s = 1; s <= maxSteps; s++) {
        fi += di; fj += dj; const ii = fi | 0, jj = fj | 0;
        if (ii < 0 || jj < 0 || ii >= w || jj >= h) break;
        const ex = d.elev[jj * w + ii] - (h0 + tanE * s * stepM * this.exag / this.exag);
        if (ex > 0) { lit = Math.min(lit, Math.max(0, 1 - ex / 12)); if (lit <= 0) break; }
      }
      arr[j * w + i] = lit;
    }
    sh.needsUpdate = true;
  }

  private mat(color: string, width: number, opts: Partial<{ opacity: number; dashed: boolean; vertexColors: boolean }> = {}): LineMaterial {
    const m = new LineMaterial({ color: new THREE.Color(color).getHex(), linewidth: width, worldUnits: false, transparent: true, opacity: opts.opacity ?? 1, vertexColors: !!opts.vertexColors, dashed: !!opts.dashed, dashSize: 14, gapSize: 10 });
    m.resolution.set(this.host.clientWidth, this.host.clientHeight); m.toneMapped = false;
    this.lineMats.push(m); return m;
  }

  /** Smoothly resample a lat/lon polyline every ~stepM metres onto the DEM with clearance. */
  private drape(coords: number[][], stepM: number, clearance: number): { pts: THREE.Vector3[]; ll: [number, number][] } {
    const ll: [number, number][] = [];
    for (let k = 0; k < coords.length - 1; k++) {
      const [lo1, la1] = coords[k], [lo2, la2] = coords[k + 1];
      const dist = Math.hypot((lo2 - lo1) * this.mx, (la2 - la1) * this.mz); const nn = Math.max(1, Math.ceil(dist / stepM));
      for (let s = 0; s < nn; s++) ll.push([la1 + ((la2 - la1) * s) / nn, lo1 + ((lo2 - lo1) * s) / nn]);
    }
    const last = coords[coords.length - 1]; ll.push([last[1], last[0]]);
    return { pts: ll.map(([la, lo]) => this.local(la, lo, clearance * this.exag)), ll };
  }

  private buildTrails() {
    this.trailGroup.clear(); this.groupObjs.clear(); this.trails = [];
    const segs = new Map<Group, number[]>();
    for (const f of this.trailData.features) {
      const p = f.properties; const g = groupOf(p); if (!g) continue;
      const cs = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates;
      const { pts, ll } = this.drape(cs, 10, 4);
      const arr = segs.get(g) || []; for (let i = 0; i < pts.length - 1; i++) arr.push(pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z); segs.set(g, arr);
      this.trails.push({ props: p, group: g, pts, latlon: ll, mid: pts[Math.floor(pts.length / 2)] });
    }
    for (const [g, arr] of segs) {
      const st = GROUP_STYLE[g]; const objs: THREE.Object3D[] = [];
      const geo = new LineSegmentsGeometry().setPositions(arr);
      const casing = new LineSegments2(geo, this.mat(st.casing, st.width + (g === 'double' ? 1.8 : g === 'black' ? 2.2 : 2.0), { opacity: g === 'black' || g === 'double' ? 0.95 : 0.7 }));
      const core = new LineSegments2(geo, this.mat(st.core, st.width, { dashed: g === 'nordic' }));
      if (g === 'nordic') core.computeLineDistances();
      (casing.material as LineMaterial).depthWrite = false; casing.renderOrder = 2; core.renderOrder = 3;
      objs.push(casing, core); this.trailGroup.add(casing, core);
      objs.forEach((o) => (o.visible = this.groupVisible[g]));
      this.groupObjs.set(g, objs);
    }
  }

  setGroupVisible(g: Group, v: boolean) { this.groupVisible[g] = v; (this.groupObjs.get(g) || []).forEach((o) => (o.visible = v)); }
  get groupVisibility() { return { ...this.groupVisible }; }

  private buildLifts() {
    this.liftGroup.clear(); this.lifts = [];
    const pylons = this.liftData.features.filter((f: any) => f.properties.type === 'pylon').map((f: any) => f.geometry.coordinates as number[]);
    const lines = this.liftData.features.filter((f: any) => f.properties.type !== 'pylon');
    const towerGeo = new THREE.CylinderGeometry(0.45, 0.7, 1, 8); towerGeo.translate(0, 0.5, 0);
    const towerMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.32 });
    const armGeo = new THREE.BoxGeometry(7, 0.5, 0.5);
    const towers: THREE.Matrix4[] = []; const arms: THREE.Matrix4[] = [];
    const cableSegs: number[] = [];
    const stationGeo = new THREE.BoxGeometry(14, 7, 10); const stationMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.4, roughness: 0.6 });
    for (const f of lines) {
      const p = f.properties; const cs: number[][] = f.geometry.coordinates;
      const a = cs[0], b = cs[cs.length - 1];
      const chair = p.type === 'chair_lift';
      const ax = (a[0] - this.lon0) * this.mx, az = -(a[1] - this.lat0) * this.mz, bx = (b[0] - this.lon0) * this.mx, bz = -(b[1] - this.lat0) * this.mz;
      const L = Math.hypot(bx - ax, bz - az); const ux = (bx - ax) / L, uz = (bz - az) / L;
      const hdg = Math.atan2(ux, -uz);
      if (!chair) {
        const { pts } = this.drape(cs.map((c) => [c[0], c[1]]), 8, 1.2);
        const arr: number[] = []; for (let i = 0; i < pts.length - 1; i++) arr.push(pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z);
        this.liftGroup.add(new LineSegments2(new LineSegmentsGeometry().setPositions(arr), this.mat('#fbbf24', 2.2)));
        const mid = pts[Math.floor(pts.length / 2)];
        this.lifts.push({ props: p, path: pts, cum: [], down: [], mid, top: pts[pts.length - 1] });
        continue;
      }
      // supports: stations + pylons near this line, ordered along it
      const sup: { t: number; x: number; z: number; hgt: number }[] = [{ t: 0, x: ax, z: az, hgt: 9 }, { t: L, x: bx, z: bz, hgt: 9 }];
      for (const c of pylons) {
        const px = (c[0] - this.lon0) * this.mx, pz = -(c[1] - this.lat0) * this.mz; const t = (px - ax) * ux + (pz - az) * uz;
        const off = Math.abs((px - ax) * uz - (pz - az) * ux);
        if (t > 15 && t < L - 15 && off < 12) sup.push({ t, x: ax + ux * t, z: az + uz * t, hgt: 13 });
      }
      sup.sort((s1, s2) => s1.t - s2.t);
      // add virtual towers if spans are long
      for (let k = 0; k < sup.length - 1; k++) if (sup[k + 1].t - sup[k].t > 160) { const t = (sup[k].t + sup[k + 1].t) / 2; sup.splice(k + 1, 0, { t, x: ax + ux * t, z: az + uz * t, hgt: 13 }); k--; }
      const topY = (s: { x: number; z: number; hgt: number }) => this.groundAt(s.x, s.z) + s.hgt * this.exag;
      const up: THREE.Vector3[] = [], dn: THREE.Vector3[] = [];
      const px = -uz * 2.6, pz = ux * 2.6; // cable offset
      for (let k = 0; k < sup.length; k++) {
        const s = sup[k]; const g = this.groundAt(s.x, s.z); const ty = topY(s);
        if (k > 0 && k < sup.length - 1) {
          const m = new THREE.Matrix4().compose(new THREE.Vector3(s.x, g - 1, s.z), new THREE.Quaternion(), new THREE.Vector3(1, ty - g + 1, 1)); towers.push(m);
          arms.push(new THREE.Matrix4().compose(new THREE.Vector3(s.x, ty, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -hdg + Math.PI / 2 + Math.PI / 2), new THREE.Vector3(1, 1, 1)));
        } else {
          const st = new THREE.Mesh(stationGeo, stationMat); st.position.set(s.x, g + 3.5 * this.exag, s.z); st.rotation.y = -hdg; st.scale.y = this.exag; this.liftGroup.add(st);
        }
        if (k < sup.length - 1) {
          const s2 = sup[k + 1]; const ty2 = topY(s2); const span = s2.t - s.t; const sag = 0.025 * span;
          const nseg = Math.max(4, Math.ceil(span / 12));
          for (let q = 0; q < nseg; q++) {
            const t = q / nseg; const y = ty + (ty2 - ty) * t - sag * 4 * t * (1 - t) * this.exag;
            const x = s.x + (s2.x - s.x) * t, z = s.z + (s2.z - s.z) * t;
            up.push(new THREE.Vector3(x + px, y, z + pz)); dn.push(new THREE.Vector3(x - px, y, z - pz));
          }
        } else { up.push(new THREE.Vector3(s.x + px, ty, s.z + pz)); dn.push(new THREE.Vector3(s.x - px, ty, s.z - pz)); }
      }
      for (const line of [up, dn]) for (let i = 0; i < line.length - 1; i++) cableSegs.push(line[i].x, line[i].y, line[i].z, line[i + 1].x, line[i + 1].y, line[i + 1].z);
      const cum = [0]; for (let i = 1; i < up.length; i++) cum.push(cum[i - 1] + up[i].distanceTo(up[i - 1]));
      this.lifts.push({ props: p, path: up, cum, down: dn.slice().reverse(), mid: up[Math.floor(up.length / 2)], top: up[up.length - 1] });
    }
    const tm = new THREE.InstancedMesh(towerGeo, towerMat, towers.length); towers.forEach((m, i) => tm.setMatrixAt(i, m)); this.liftGroup.add(tm);
    const am = new THREE.InstancedMesh(armGeo, towerMat, arms.length); arms.forEach((m, i) => am.setMatrixAt(i, m)); this.liftGroup.add(am);
    this.cableMat = this.mat('#1f2937', 1.6);
    const cables = new LineSegments2(new LineSegmentsGeometry().setPositions(cableSegs), this.cableMat); this.liftGroup.add(cables);
    // chairs
    let count = 0; for (const l of this.lifts) if (l.cum.length) count += Math.floor(l.cum[l.cum.length - 1] / 45) * 2;
    const chairGeo = new THREE.BoxGeometry(2.6, 1.6, 1.4); chairGeo.translate(0, -2.4, 0);
    this.chairs = new THREE.InstancedMesh(chairGeo, new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.6, metalness: 0.5, roughness: 0.4 }), count);
    this.liftGroup.add(this.chairs);
    const gp = new Float32Array(count * 3); const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gp, 3));
    this.chairGlow = new THREE.Points(gg, new THREE.PointsMaterial({ color: 0xe0f2fe, size: 3.2, sizeAttenuation: false, transparent: true, opacity: 0.9, depthWrite: false }));
    this.chairGlow.frustumCulled = false; this.chairs.frustumCulled = false; this.liftGroup.add(this.chairGlow);
  }
  private cableMat?: LineMaterial;

  private moveChairs(t: number) {
    if (!this.chairs || !this.chairGlow) return;
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const one = new THREE.Vector3(1, this.exag > 1.5 ? 1.2 : 1, 1); const v = new THREE.Vector3();
    const gp = this.chairGlow.geometry.getAttribute('position') as THREE.BufferAttribute; let k = 0;
    const at = (path: THREE.Vector3[], cum: number[], s: number, out: THREE.Vector3) => {
      let i = 1; while (i < cum.length - 1 && cum[i] < s) i++; const f = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
      return out.lerpVectors(path[i - 1], path[i], Math.min(Math.max(f, 0), 1));
    };
    for (const l of this.lifts) {
      if (!l.cum.length) continue; const L = l.cum[l.cum.length - 1]; const n = Math.floor(L / 45);
      const dcum = [0]; for (let i = 1; i < l.down.length; i++) dcum.push(dcum[i - 1] + l.down[i].distanceTo(l.down[i - 1]));
      for (let c = 0; c < n; c++) {
        const s = (t * 5 + c * 45) % L;
        at(l.path, l.cum, s, v); m.compose(v, q, one); this.chairs.setMatrixAt(k, m); gp.setXYZ(k, v.x, v.y - 2.4, v.z); k++;
        at(l.down, dcum, Math.min(s, dcum[dcum.length - 1]), v); m.compose(v, q, one); this.chairs.setMatrixAt(k, m); gp.setXYZ(k, v.x, v.y - 2.4, v.z); k++;
      }
    }
    this.chairs.instanceMatrix.needsUpdate = true; gp.needsUpdate = true;
  }

  private buildSkier() {
    const shape = new THREE.Shape(); shape.moveTo(0, 7); shape.lineTo(4.6, -4.5); shape.lineTo(0, -2); shape.lineTo(-4.6, -4.5); shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: true, bevelSize: 0.4, bevelThickness: 0.4, bevelSegments: 2 }); g.rotateX(-Math.PI / 2);
    const chev = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x7dd3fc })); chev.position.y = 3; chev.renderOrder = 10;
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(5, 6.2, 64).rotateX(-Math.PI / 2), ringMat); this.ring.renderOrder = 9;
    const halo = new THREE.Mesh(new THREE.CircleGeometry(4.2, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.35, depthTest: false, depthWrite: false })); halo.renderOrder = 8;
    this.skier.add(chev, this.ring, halo); this.skier.visible = false;
  }

  // ------------------------------------------------------------ public controls
  setStyle(s: Style, satTex?: THREE.Texture) {
    this.style = s;
    if (satTex) this.satTex = satTex;
    this.tmat.uniforms.uSat.value = this.satTex ?? null; this.tmat.uniforms.uSatOn.value = s === 'satellite' && this.satTex ? 1 : 0;
  }
  setSlope(on: boolean) { this.tmat.uniforms.uSlopeOn.value = on ? 1 : 0; }
  setSlopeOpacity(a: number) { this.tmat.uniforms.uSlopeOpacity.value = a; }
  setIsolate(i: number | null) { this.tmat.uniforms.uIsolate.value = i ?? -1; }
  setContours(on: boolean) { this.tmat.uniforms.uContour.value = on ? 1 : 0; }
  setLiftsVisible(v: boolean) { this.liftGroup.visible = v; }

  setLight(l: Light) {
    this.light = l; const L = LIGHTS[l]; const u = this.tmat.uniforms;
    const az = (L.az * Math.PI) / 180, el = (L.el * Math.PI) / 180;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    u.uSunDir.value.copy(dir); u.uSunColor.value.setRGB(L.sun[0], L.sun[1], L.sun[2]); u.uSunI.value = L.sunI;
    u.uSkyAmb.value.setRGB(L.sky[0], L.sky[1], L.sky[2]); u.uGroundAmb.value.setRGB(L.ground[0], L.ground[1], L.ground[2]);
    u.uFogColor.value.setRGB(L.fog[0], L.fog[1], L.fog[2]); u.uNight.value = L.night; u.uAlpenglow.value = L.alpen;
    u.uRunGlow.value.setRGB(L.glow[0], L.glow[1], L.glow[2]);
    const su = (this.sky.material as THREE.ShaderMaterial).uniforms;
    su.uZenith.value.setRGB(L.zenith[0], L.zenith[1], L.zenith[2]); su.uHorizon.value.setRGB(L.horizon[0], L.horizon[1], L.horizon[2]);
    su.uSunDir.value.copy(dir); su.uSunColor.value.setRGB(L.sun[0], L.sun[1], L.sun[2]); su.uNight.value = L.night;
    this.stars.visible = l === 'night';
    this.sunLight.position.copy(dir.clone().multiplyScalar(10000)); this.sunLight.color.setRGB(L.sun[0], L.sun[1], L.sun[2]); this.sunLight.intensity = L.sunI * 0.9;
    this.hemi.color.setRGB(L.sky[0] * 1.6, L.sky[1] * 1.6, L.sky[2] * 1.6); this.hemi.groundColor.setRGB(L.ground[0], L.ground[1], L.ground[2]);
    this.bloom.strength = L.bloom[0]; this.bloom.radius = L.bloom[1]; this.bloom.threshold = L.bloom[2];
    this.renderer.toneMappingExposure = L.exposure;
    if (this.cableMat) this.cableMat.color.set(l === 'night' ? '#94a3b8' : '#1f2937');
    for (const [g, objs] of this.groupObjs) { const core = objs[1] as LineSegments2; const m = core.material as LineMaterial; const base = new THREE.Color(GROUP_STYLE[g].core); if (l === 'night' && (g === 'green' || g === 'blue' || g === 'park')) base.multiplyScalar(1.0).lerp(new THREE.Color('#ffffff'), 0.25); m.color.copy(base); }
    this.computeShadows(L.az, L.el);
  }

  setExaggeration(e: number) {
    const ratio = e / this.exag; this.exag = e;
    const P = this.terrain.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < P.count; i++) P.setY(i, P.getY(i) * ratio);
    P.needsUpdate = true; this.terrain.geometry.computeVertexNormals();
    this.scene.add(this.buildSkirt());
    this.lineMats = this.lineMats.filter((m) => this.trackMats.includes(m) || m === this.highlightMat);
    this.buildTrails(); this.buildLifts(); this.computeShadows(LIGHTS[this.light].az, LIGHTS[this.light].el);
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    this.renderer.setSize(w, h); this.composer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.bloom.resolution.set(w / 2, h / 2);
    for (const m of this.lineMats) m.resolution.set(w, h);
  }

  /** Fly the camera to look at target from heading/pitch/range (deg, deg, m). */
  flyTo(target: THREE.Vector3, headingDeg: number, pitchDeg: number, range: number, dur = 1.8) {
    const hd = (headingDeg * Math.PI) / 180, pt = (-pitchDeg * Math.PI) / 180;
    const pos = new THREE.Vector3(target.x - Math.sin(hd) * Math.cos(pt) * range, target.y + Math.sin(pt) * range, target.z + Math.cos(hd) * Math.cos(pt) * range);
    if (dur <= 0) { this.camera.position.copy(pos); this.controls.target.copy(target); this.controls.update(); return; }
    this.anim = { from: this.camera.position.clone(), to: pos, tf: this.controls.target.clone(), tt: target.clone(), t0: performance.now(), dur: dur * 1000 };
  }

  // ------------------------------------------------------------ skier + tracks
  setSkier(lat: number, lon: number, hdg: number, durMs: number) {
    const to = this.local(lat, lon, 0.5);
    const from = this.skierState ? this.skierPos() : to.clone();
    this.skierState = { lat, lon, hdg, t0: performance.now(), from, to, dur: durMs };
    this.skier.visible = true;
  }
  hideSkier() { this.skierState = null; this.skier.visible = false; }
  skierPos(): THREE.Vector3 {
    const s = this.skierState!; const k = Math.min(1, (performance.now() - s.t0) / s.dur);
    const v = new THREE.Vector3().lerpVectors(s.from, s.to, k); v.y = this.groundAt(v.x, v.z) + 0.5; return v;
  }
  get hasSkier() { return !!this.skierState; }

  setTrack(points: { lat: number; lon: number; mph: number }[]) {
    if (this.track) { this.scene.remove(this.track, this.trackCasing!); this.track.geometry.dispose(); }
    if (points.length < 2) { this.track = undefined; return; }
    const pos: number[] = [], col: number[] = []; const c = new THREE.Color();
    for (const p of points) { const v = this.local(p.lat, p.lon, 2.2 * this.exag); pos.push(v.x, v.y, v.z); c.set(SPEED_COLORS[speedIdx(p.mph)].color); col.push(c.r * 1.6, c.g * 1.6, c.b * 1.6); }
    const g = new LineGeometry(); g.setPositions(pos); g.setColors(col);
    if (!this.trackMats.length) { this.trackMats = [this.mat('#020617', 9, { opacity: 0.55 }), this.mat('#ffffff', 5, { vertexColors: true })]; }
    this.trackCasing = new Line2(g, this.trackMats[0]); this.track = new Line2(g, this.trackMats[1]);
    this.trackMats[0].depthWrite = false; this.trackCasing.renderOrder = 6; this.track.renderOrder = 7;
    this.scene.add(this.trackCasing, this.track);
  }

  setHighlight(pts: THREE.Vector3[] | null) {
    if (this.highlight) { this.scene.remove(this.highlight); this.highlight.geometry.dispose(); this.highlight = undefined; }
    if (!pts || pts.length < 2) return;
    if (!this.highlightMat) this.highlightMat = this.mat('#ffffff', 9, { opacity: 0.8 });
    const g = new LineGeometry(); g.setPositions(pts.flatMap((p) => [p.x, p.y + 0.5, p.z]));
    this.highlight = new Line2(g, this.highlightMat); this.highlight.renderOrder = 5; this.scene.add(this.highlight);
  }

  /** Ray-march the DEM under a screen point. */
  pickTerrain(ndcX: number, ndcY: number): THREE.Vector3 | null {
    const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const o = rc.ray.origin.clone(), d = rc.ray.direction; const b = this.dem.b;
    const maxX = ((b.east - b.west) * this.mx) / 2 + 50, maxZ = ((b.north - b.south) * this.mz) / 2 + 50;
    let step = 12; let prev = o.clone();
    for (let t = 0; t < 40000; t += step) {
      const p = o.clone().addScaledVector(d, t);
      if (Math.abs(p.x) < maxX && Math.abs(p.z) < maxZ && p.y < this.groundAt(p.x, p.z)) {
        for (let k = 0; k < 8; k++) { const m = prev.clone().lerp(p, 0.5); if (m.y < this.groundAt(m.x, m.z)) p.copy(m); else prev.copy(m); }
        return p;
      }
      prev = p; step = Math.max(6, t * 0.004);
    }
    return null;
  }

  project(v: THREE.Vector3): { x: number; y: number; z: number; visible: boolean } {
    const p = v.clone().project(this.camera); const w = this.host.clientWidth, h = this.host.clientHeight;
    return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, z: p.z, visible: p.z < 1 && p.z > -1 && Math.abs(p.x) < 1.15 && Math.abs(p.y) < 1.15 };
  }
  camDistance(v: THREE.Vector3) { return this.camera.position.distanceTo(v); }

  // ------------------------------------------------------------ frame
  private frame() {
    const t = this.clock.getElapsedTime();
    this.tmat.uniforms.uTime.value = t;
    if (this.anim) {
      const k = Math.min(1, (performance.now() - this.anim.t0) / this.anim.dur); const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(this.anim.from, this.anim.to, e); this.controls.target.lerpVectors(this.anim.tf, this.anim.tt, e);
      if (k >= 1) this.anim = undefined;
    }
    if (this.skierState) {
      const p = this.skierPos(); this.skier.position.copy(p); this.skier.rotation.y = -(this.skierState.hdg * Math.PI) / 180;
      const ph = (t * 0.9) % 1; this.ring.scale.setScalar(1 + ph * 3.2); (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - ph);
      const sc = Math.max(1, this.camera.position.distanceTo(p) / 260); this.skier.scale.setScalar(sc);
      if (this.follow) {
        let dh = (this.skierState.hdg * Math.PI) / 180 - this.followHdg; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); this.followHdg += dh * 0.04;
        const back = 210, up = 95;
        const desired = new THREE.Vector3(p.x - Math.sin(this.followHdg) * back, p.y + up, p.z + Math.cos(this.followHdg) * back);
        desired.y = Math.max(desired.y, this.groundAt(desired.x, desired.z) + 40);
        this.camera.position.lerp(desired, 0.06); this.controls.target.lerp(p, 0.15);
      }
    }
    if (this.highlightMat) this.highlightMat.opacity = 0.45 + 0.35 * Math.sin(t * 4);
    this.moveChairs(t);
    this.sky.position.copy(this.camera.position); this.stars.position.copy(this.camera.position);
    this.controls.update();
    this.composer.render();
    this.onFrame?.();
  }
  startFollow() { if (this.skierState) { this.follow = true; this.followHdg = (this.skierState.hdg * Math.PI) / 180; this.anim = undefined; } }
  stopFollow() { this.follow = false; }

  async loadSatellite(): Promise<THREE.Texture> {
    if (this.satTex) return this.satTex;
    const b = this.dem.b; const Z = 15; const n = 2 ** Z;
    const lx = (lon: number) => ((lon + 180) / 360) * n; const ly = (lat: number) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n; };
    const tlat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
    const W = 4096; const H = Math.round((W * (b.north - b.south) * this.mz) / ((b.east - b.west) * this.mx));
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d')!;
    const jobs: Promise<void>[] = [];
    for (let ty = Math.floor(ly(b.north)); ty <= Math.floor(ly(b.south)); ty++) for (let tx = Math.floor(lx(b.west)); tx <= Math.floor(lx(b.east)); tx++) {
      jobs.push(new Promise<void>((res) => {
        const img = new Image(); img.crossOrigin = 'anonymous';
        img.onload = () => {
          const lon1 = (tx / n) * 360 - 180, lon2 = ((tx + 1) / n) * 360 - 180, lat1 = tlat(ty), lat2 = tlat(ty + 1);
          const X1 = ((lon1 - b.west) / (b.east - b.west)) * W, X2 = ((lon2 - b.west) / (b.east - b.west)) * W;
          const Y1 = ((b.north - lat1) / (b.north - b.south)) * H, Y2 = ((b.north - lat2) / (b.north - b.south)) * H;
          x.drawImage(img, X1, Y1, X2 - X1 + 0.6, Y2 - Y1 + 0.6); res();
        };
        img.onerror = () => res();
        img.src = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/' + Z + '/' + ty + '/' + tx;
      }));
    }
    await Promise.all(jobs);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = this.renderer.capabilities.getMaxAnisotropy(); t.generateMipmaps = true;
    this.satTex = t; return t;
  }

  pauseRendering(p: boolean) { this.renderer.setAnimationLoop(p ? null : () => this.frame()); }
}

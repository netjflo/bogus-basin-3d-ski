// Bundled Bogus Basin DEM: real-time elevation + slope lookup anywhere on the mountain.
export interface DemBounds { west: number; south: number; east: number; north: number }

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class Dem {
  readonly w: number;
  readonly h: number;
  readonly b: DemBounds;
  readonly elev: Float32Array; // metres, row 0 = north
  readonly slope: Float32Array; // degrees
  readonly cellM: [number, number];
  readonly minM: number;
  readonly maxM: number;

  private constructor(j: any) {
    this.w = j.width; this.h = j.height; this.b = j.bounds; this.cellM = j.cellSizeM;
    this.minM = j.minElevM; this.maxM = j.maxElevM;
    const eb = b64ToBytes(j.elevation.data);
    const dv = new DataView(eb.buffer);
    const n = this.w * this.h;
    this.elev = new Float32Array(n);
    for (let i = 0; i < n; i++) this.elev[i] = j.elevation.offsetM + dv.getUint16(i * 2, true) * j.elevation.scale;
    const sb = b64ToBytes(j.slope.data);
    this.slope = new Float32Array(n);
    for (let i = 0; i < n; i++) this.slope[i] = sb[i] * j.slope.scale;
  }

  static async load(url: string): Promise<Dem> {
    const r = await fetch(url);
    if (!r.ok) throw new Error('DEM load failed: ' + r.status);
    return new Dem(await r.json());
  }

  inside(lat: number, lon: number): boolean {
    return lat >= this.b.south && lat <= this.b.north && lon >= this.b.west && lon <= this.b.east;
  }

  private bil(a: Float32Array, lat: number, lon: number): number {
    const fx = ((lon - this.b.west) / (this.b.east - this.b.west)) * this.w - 0.5;
    const fy = ((this.b.north - lat) / (this.b.north - this.b.south)) * this.h - 0.5;
    const ix = Math.min(Math.max(Math.floor(fx), 0), this.w - 2);
    const iy = Math.min(Math.max(Math.floor(fy), 0), this.h - 2);
    const tx = Math.min(Math.max(fx - ix, 0), 1);
    const ty = Math.min(Math.max(fy - iy, 0), 1);
    const i = iy * this.w + ix;
    return a[i] * (1 - tx) * (1 - ty) + a[i + 1] * tx * (1 - ty) + a[i + this.w] * (1 - tx) * ty + a[i + this.w + 1] * tx * ty;
  }

  /** Elevation in metres (undefined outside the bundled grid). */
  elevation(lat: number, lon: number): number | undefined {
    return this.inside(lat, lon) ? this.bil(this.elev, lat, lon) : undefined;
  }
  /** Elevation clamped to the grid edge (offline fallback). */
  elevationClamped(lat: number, lon: number): number {
    return this.bil(this.elev, lat, lon);
  }
  /** Terrain slope angle in degrees (undefined outside grid). */
  slopeAt(lat: number, lon: number): number | undefined {
    return this.inside(lat, lon) ? this.bil(this.slope, lat, lon) : undefined;
  }
  /** Downhill gradient direction: aspect in degrees (0 = north-facing) + downhill unit-ish vector (east, north). */
  aspectAt(lat: number, lon: number): { aspect: number; gx: number; gy: number } | undefined {
    if (!this.inside(lat, lon)) return undefined;
    const d = 15, dLat = d / 111320, dLon = d / (111320 * Math.cos((lat * Math.PI) / 180));
    const e = (a: number, b: number) => this.bil(this.elev, a, b);
    const dzdx = (e(lat, lon + dLon) - e(lat, lon - dLon)) / (2 * d);
    const dzdy = (e(lat + dLat, lon) - e(lat - dLat, lon)) / (2 * d);
    return { aspect: ((Math.atan2(-dzdx, -dzdy) * 180) / Math.PI + 360) % 360, gx: -dzdx, gy: -dzdy };
  }
}

export const compass8 = (deg: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((((deg % 360) + 360) % 360) / 45) % 8];

export const M2FT = 3.28084;
export const MPS2MPH = 2.236936;

export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371008.8, r = Math.PI / 180;
  const dp = (lat2 - lat1) * r, dl = (lon2 - lon1) * r;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

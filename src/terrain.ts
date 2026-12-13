import * as Cesium from 'cesium';
import type { Dem } from './dem';

/**
 * Zero-API-key 3D terrain.
 *  - Inside the resort: heights come from the bundled Bogus Basin DEM (works offline on the mountain).
 *  - Everywhere else: live AWS Terrarium tiles (public, CORS-enabled, no key) decoded in the browser.
 */
const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const N = 65; // heightmap samples per tile edge

export function createBogusTerrain(dem: Dem): Cesium.CustomHeightmapTerrainProvider {
  const tilingScheme = new Cesium.WebMercatorTilingScheme();
  const cache = new Map<string, Promise<Float32Array | null>>();

  const decode = async (blob: Blob): Promise<Float32Array> => {
    const bmp = await createImageBitmap(blob);
    const canvas: OffscreenCanvas | HTMLCanvasElement = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(256, 256) : Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
    const ctx = canvas.getContext('2d', { willReadFrequently: true } as any) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    ctx.drawImage(bmp, 0, 0);
    const px = ctx.getImageData(0, 0, 256, 256).data;
    const out = new Float32Array(256 * 256);
    for (let i = 0; i < out.length; i++) out[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    return out;
  };

  const terrarium = (z: number, x: number, y: number) => {
    const key = z + '/' + x + '/' + y;
    let p = cache.get(key);
    if (!p) {
      p = fetch(`${TERRARIUM}/${key}.png`).then((r) => (r.ok ? r.blob() : Promise.reject(r.status))).then(decode).catch(() => null);
      cache.set(key, p);
      if (cache.size > 400) cache.delete(cache.keys().next().value as string);
    }
    return p;
  };

  return new Cesium.CustomHeightmapTerrainProvider({
    width: N,
    height: N,
    tilingScheme,
    callback: (x: number, y: number, level: number) => {
      const n = 2 ** level;
      const lons = new Float64Array(N), lats = new Float64Array(N);
      for (let i = 0; i < N; i++) lons[i] = ((x + i / (N - 1)) / n) * 360 - 180;
      for (let j = 0; j < N; j++) lats[j] = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + j / (N - 1))) / n))) * 180) / Math.PI;
      const b = dem.b;
      const allInside = lats[0] <= b.north && lats[N - 1] >= b.south && lons[0] >= b.west && lons[N - 1] <= b.east;
      const out = new Float32Array(N * N);
      if (allInside) {
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) out[j * N + i] = dem.elevationClamped(lats[j], lons[i]);
        return out;
      }
      const z = Math.min(level, 14);
      const s = 2 ** (level - z);
      const ax = Math.floor(x / s), ay = Math.floor(y / s);
      return terrarium(z, ax, ay).then((px) => {
        for (let j = 0; j < N; j++) {
          const pyf = ((y + j / (N - 1)) / s - ay) * 256 - 0.5;
          const iy = Math.min(Math.max(Math.floor(pyf), 0), 254);
          const ty = Math.min(Math.max(pyf - iy, 0), 1);
          for (let i = 0; i < N; i++) {
            const lat = lats[j], lon = lons[i];
            let h: number;
            if (dem.inside(lat, lon)) h = dem.elevationClamped(lat, lon);
            else if (px) {
              const pxf = ((x + i / (N - 1)) / s - ax) * 256 - 0.5;
              const ix = Math.min(Math.max(Math.floor(pxf), 0), 254);
              const tx = Math.min(Math.max(pxf - ix, 0), 1);
              const k = iy * 256 + ix;
              h = px[k] * (1 - tx) * (1 - ty) + px[k + 1] * tx * (1 - ty) + px[k + 256] * (1 - tx) * ty + px[k + 257] * tx * ty;
            } else h = level >= 9 ? dem.elevationClamped(lat, lon) : 0;
            out[j * N + i] = Math.max(h, -100);
          }
        }
        return out;
      });
    },
  });
}

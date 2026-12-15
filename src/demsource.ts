// Hybrid DEM protocol: USGS 3DEP 1 m lidar Terrarium tiles bundled for the resort (z13–16),
// AWS Terrarium everywhere else, with smooth bilinear upsampling for z16 tiles outside lidar coverage.
import * as maplibregl from 'maplibre-gl';

const AWS = (z: number, x: number, y: number) => 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + z + '/' + x + '/' + y + '.png';
const LOCAL = (z: number, x: number, y: number) => './dem/' + z + '/' + x + '/' + y + '.png';

export async function installDemProtocol(): Promise<{ maxzoom: number; source: string }> {
  let cov: Record<string, Set<string>> = {};
  let source = 'AWS Terrain Tiles';
  try {
    const j = await (await fetch('./dem/coverage.json')).json();
    for (const z of Object.keys(j.tiles)) cov[z] = new Set(j.tiles[z].map((t: number[]) => t[0] + '/' + t[1]));
    source = j.source;
  } catch { cov = {}; }
  const has = (z: number, x: number, y: number) => !!cov[z]?.has(x + '/' + y);
  const decode = async (buf: ArrayBuffer) => {
    const bmp = await createImageBitmap(new Blob([buf]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as any);
    const cv = new OffscreenCanvas(256, 256); const c = cv.getContext('2d', { willReadFrequently: true })!;
    c.drawImage(bmp, 0, 0, 256, 256); const d = c.getImageData(0, 0, 256, 256).data;
    const h = new Float32Array(256 * 256);
    for (let i = 0; i < h.length; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    return h;
  };
  const parentCache = new Map<string, Promise<Float32Array>>(); const upCache = new Map<string, Promise<ImageData>>();
  const trim = (m: Map<string, unknown>, max: number) => { while (m.size > max) m.delete(m.keys().next().value as string); };
  maplibregl.addProtocol('bbdem', async (params, abort) => {
    const m = /bbdem:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url)!;
    const z = +m[1], x = +m[2], y = +m[3];
    const get = async (u: string) => { const r = await fetch(u, { signal: abort.signal }); if (!r.ok) throw new Error('DEM ' + r.status + ' ' + u); return r.arrayBuffer(); };
    if (has(z, x, y)) return { data: await get(LOCAL(z, x, y)) };
    if (z <= 15) return { data: await get(AWS(z, x, y)) };
    // v10 proto: upsample from the z15 parent. The result is shared by the 'dem' and 'hs' sources (one job per tile), the decoded
    // z15 parent is shared by its 4 children, and the tile is handed to MapLibre as an ImageBitmap, so there is no PNG
    // encode + decode on the main thread (it was ~40% of main-thread time during gestures). Same pixels as before.
    const key = z + '/' + x + '/' + y;
    let job = upCache.get(key);
    if (!job) {
      job = (async () => {
        const k = z - 15, px = x >> k, py = y >> k, n = 1 << k;
        const pk = px + '/' + py;
        let pj = parentCache.get(pk);
        if (!pj) { pj = (async () => decode(await get(has(15, px, py) ? LOCAL(15, px, py) : AWS(15, px, py))))(); parentCache.set(pk, pj); pj.catch(() => parentCache.delete(pk)); trim(parentCache, 48); }
        const src = await pj;
        const ox = (x - px * n) * (256 / n), oy = (y - py * n) * (256 / n);
        const o = new Uint8ClampedArray(256 * 256 * 4);
        for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
          const fx = Math.min(254.999, Math.max(0, ox + (i + 0.5) / n - 0.5)), fy = Math.min(254.999, Math.max(0, oy + (j + 0.5) / n - 0.5));
          const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, q = iy * 256 + ix;
          const v = src[q] * (1 - tx) * (1 - ty) + src[q + 1] * tx * (1 - ty) + src[q + 256] * (1 - tx) * ty + src[q + 257] * tx * ty + 32768;
          const p = (j * 256 + i) * 4; const r = Math.floor(v / 256), g = Math.floor(v) - r * 256;
          o[p] = r; o[p + 1] = g; o[p + 2] = Math.floor((v - Math.floor(v)) * 256); o[p + 3] = 255;
        }
        return new ImageData(o, 256, 256);
      })();
      upCache.set(key, job); job.catch(() => upCache.delete(key)); trim(upCache, 96);
    }
    const img = await job;
    return { data: await createImageBitmap(img, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as any) as any };
  });
  return { maxzoom: 16, source };
}

/** Winter sun over Bogus Basin for a decimal hour (7.5–17): azimuth/altitude + light & sky palette. */
export function sunAt(t: number) {
  const f = Math.min(1, Math.max(0, (t - 7.5) / 9.5));
  const az = 95 + f * 170, alt = 6 + 26 * Math.sin(Math.PI * f);
  const warm = Math.min(1, Math.abs(t - 12.25) / 4.75) ** 1.4;
  const mix = (a: number[], b: number[]) => { const c = a.map((v, i) => v + (b[i] - v) * warm); return 'rgba(' + c.slice(0, 3).map(Math.round).join(',') + ',' + c[3].toFixed(2) + ')'; };
  return {
    az, alt, warm,
    highlight: mix([255, 250, 238, 0.5], [255, 190, 120, 0.62]),
    shadow: mix([8, 22, 52, 0.86], [26, 14, 58, 0.9]),
    accent: mix([16, 28, 46, 0.6], [40, 20, 50, 0.6]),
    sky: mix([61, 127, 214, 1], [70, 102, 170, 1]),
    horizon: mix([216, 230, 244, 1], [248, 196, 150, 1]),
    fog: mix([201, 216, 232, 1], [236, 196, 166, 1]),
  };
}
export const fmtHour = (t: number) => { const h = Math.floor(t), m = Math.round((t - h) * 60) % 60; return ((h + 11) % 12 + 1) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };

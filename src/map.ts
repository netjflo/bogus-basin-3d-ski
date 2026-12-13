import * as Cesium from 'cesium';
import type { Dem } from './dem';

export type Group = 'green' | 'blue' | 'black' | 'double' | 'park' | 'nordic' | 'snowshoe' | 'uphill' | 'sled';
export const GROUPS: Record<Group, { label: string; symbol: string; color: string; outline?: string }> = {
  green: { label: 'Green', symbol: '●', color: '#22c55e' },
  blue: { label: 'Blue', symbol: '■', color: '#2f80ff' },
  black: { label: 'Black', symbol: '◆', color: '#0b0b0b', outline: '#ffffff' },
  double: { label: 'Double black', symbol: '◆◆', color: '#0b0b0b', outline: '#facc15' },
  park: { label: 'Terrain park', symbol: '▲', color: '#ff8a00' },
  nordic: { label: 'Nordic', symbol: '⟿', color: '#a855f7' },
  snowshoe: { label: 'Snowshoe', symbol: '✳', color: '#c08457' },
  uphill: { label: 'Uphill / skin', symbol: '↑', color: '#ec4899' },
  sled: { label: 'Sled / tube', symbol: '◒', color: '#14b8a6' },
};

export function groupOf(p: any): Group {
  if (p.type === 'nordic') return 'nordic';
  if (p.type === 'snowshoe') return 'snowshoe';
  if (p.type === 'skitour') return 'uphill';
  if (p.type === 'sled') return 'sled';
  switch (p.difficulty) {
    case 'novice': case 'easy': return 'green';
    case 'intermediate': return 'blue';
    case 'advanced': return 'black';
    case 'expert': return 'double';
    case 'freeride': return 'park';
    default: return 'blue';
  }
}

export interface PickInfo { kind: 'trail' | 'lift' | 'poi'; props: any }

export class MapLayers {
  readonly trailSources = new Map<Group, Cesium.CustomDataSource>();
  readonly trailLabels = new Cesium.CustomDataSource('trail-labels');
  readonly lifts = new Cesium.CustomDataSource('lifts');
  readonly pois = new Cesium.CustomDataSource('pois');
  readonly pick = new Map<string, PickInfo>();
  slopeLayer?: Cesium.ImageryLayer;
  slopeMeta: any;
  private slopeImg?: HTMLImageElement;
  private liftData: any;
  private slopeAlpha = 0.6;
  private slopeShown = false;
  private isolated: number | null = null;
  exaggeration = 1;

  constructor(private viewer: Cesium.Viewer, private dem: Dem) {}

  async load(base: string) {
    const [trails, lifts, pois, meta] = await Promise.all([
      fetch(base + 'bogus-trails.geojson').then((r) => r.json()),
      fetch(base + 'bogus-lifts.geojson').then((r) => r.json()),
      fetch(base + 'bogus-pois.geojson').then((r) => r.json()),
      fetch(base + 'bogus-slope-overlay.json').then((r) => r.json()),
    ]);
    this.slopeMeta = meta;
    this.liftData = lifts;
    this.buildTrails(trails);
    this.buildLifts();
    this.buildPois(pois);
    for (const ds of [...this.trailSources.values(), this.trailLabels, this.lifts, this.pois]) await this.viewer.dataSources.add(ds);
    await this.loadSlope(base);
    return { trails, lifts, pois };
  }

  private buildTrails(fc: any) {
    for (const g of Object.keys(GROUPS) as Group[]) this.trailSources.set(g, new Cesium.CustomDataSource('trails-' + g));
    const labeled = new Set<string>();
    for (const f of fc.features) {
      const p = f.properties; const g = groupOf(p); const st = GROUPS[g];
      const ds = this.trailSources.get(g)!;
      const color = Cesium.Color.fromCssColorString(st.color);
      if (f.geometry.type === 'Polygon') {
        const e = ds.entities.add({
          polygon: {
            hierarchy: Cesium.Cartesian3.fromDegreesArray(f.geometry.coordinates[0].flat()),
            material: color.withAlpha(0.22), classificationType: Cesium.ClassificationType.BOTH,
          },
        });
        this.pick.set(e.id, { kind: 'trail', props: p });
        continue;
      }
      const isMain = p.type === 'downhill';
      const width = isMain ? (st.outline ? 5 : 4) : 3;
      const material = st.outline
        ? new Cesium.PolylineOutlineMaterialProperty({ color, outlineColor: Cesium.Color.fromCssColorString(st.outline).withAlpha(0.9), outlineWidth: 1.5 })
        : p.type === 'nordic' || p.type === 'snowshoe' || p.type === 'skitour'
          ? new Cesium.PolylineDashMaterialProperty({ color, dashLength: 14 })
          : new Cesium.ColorMaterialProperty(color.withAlpha(0.95));
      const e = ds.entities.add({
        polyline: { positions: Cesium.Cartesian3.fromDegreesArray(f.geometry.coordinates.flat()), clampToGround: true, width, material, classificationType: Cesium.ClassificationType.BOTH },
      });
      this.pick.set(e.id, { kind: 'trail', props: p });
      if (p.name && isMain && !labeled.has(p.name) && (p.length_m ?? 0) > 120) {
        labeled.add(p.name);
        const c = f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)];
        const le = this.trailLabels.entities.add({
          position: Cesium.Cartesian3.fromDegrees(c[0], c[1]),
          label: {
            text: `${st.symbol} ${p.name}`, font: '600 13px system-ui, sans-serif', fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK, outlineWidth: 3, style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, pixelOffset: new Cesium.Cartesian2(0, -8),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2600), disableDepthTestDistance: Number.POSITIVE_INFINITY,
            scaleByDistance: new Cesium.NearFarScalar(300, 1.1, 2600, 0.7),
          },
        });
        this.pick.set(le.id, { kind: 'trail', props: p });
      }
    }
  }

  /** Ground height (m) scaled by current exaggeration. */
  groundM(lat: number, lon: number): number {
    const h = this.dem.elevation(lat, lon) ?? this.dem.elevationClamped(lat, lon);
    return h * this.exaggeration;
  }

  buildLifts() {
    this.lifts.entities.removeAll();
    const ex = this.exaggeration;
    for (const f of this.liftData.features) {
      const p = f.properties;
      if (p.type === 'pylon') {
        const [lon, lat] = f.geometry.coordinates; const g = this.groundM(lat, lon);
        this.lifts.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArrayHeights([lon, lat, g - 2, lon, lat, g + 11 * ex]), width: 3, material: Cesium.Color.fromCssColorString('#cbd5e1'), arcType: Cesium.ArcType.NONE } });
        continue;
      }
      const cs: number[][] = f.geometry.coordinates;
      const chair = p.type === 'chair_lift';
      const off = (chair ? 12 : 1.5) * ex;
      const a = cs[0], b = cs[cs.length - 1];
      const ha = this.groundM(a[1], a[0]) + off, hb = this.groundM(b[1], b[0]) + off;
      const pos: number[] = [];
      const S = 60;
      for (let i = 0; i <= S; i++) {
        const t = i / S; const lon = a[0] + (b[0] - a[0]) * t, lat = a[1] + (b[1] - a[1]) * t;
        const h = Math.max(ha + (hb - ha) * t, this.groundM(lat, lon) + (chair ? 6 : 1) * ex);
        pos.push(lon, lat, h);
      }
      const e = this.lifts.entities.add({
        polyline: { positions: Cesium.Cartesian3.fromDegreesArrayHeights(pos), width: chair ? 4 : 5, arcType: Cesium.ArcType.NONE,
          material: new Cesium.PolylineOutlineMaterialProperty({ color: Cesium.Color.fromCssColorString(chair ? '#f43f5e' : '#fbbf24'), outlineColor: Cesium.Color.BLACK, outlineWidth: 1 }) },
      });
      this.pick.set(e.id, { kind: 'lift', props: p });
      if (chair) {
        for (const [c, h] of [[a, ha], [b, hb]] as [number[], number][]) {
          this.lifts.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArrayHeights([c[0], c[1], h - off - 2, c[0], c[1], h]), width: 6, material: Cesium.Color.fromCssColorString('#94a3b8'), arcType: Cesium.ArcType.NONE } });
        }
      }
      const m = Math.floor(pos.length / 6) * 3;
      const le = this.lifts.entities.add({
        position: Cesium.Cartesian3.fromDegrees(pos[m], pos[m + 1], pos[m + 2] + 6 * ex),
        label: { text: '🚡 ' + p.name, font: '700 14px system-ui, sans-serif', fillColor: Cesium.Color.fromCssColorString('#fecdd3'), outlineColor: Cesium.Color.BLACK, outlineWidth: 4,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE, disableDepthTestDistance: Number.POSITIVE_INFINITY, distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 7000), scaleByDistance: new Cesium.NearFarScalar(500, 1.1, 7000, 0.6) },
      });
      this.pick.set(le.id, { kind: 'lift', props: p });
    }
  }

  private buildPois(fc: any) {
    for (const f of fc.features) {
      const p = f.properties; const [lon, lat] = f.geometry.coordinates;
      const icon = p.kind === 'peak' ? '▲' : p.kind === 'lodge' ? '🏠' : '📍';
      const e = this.pois.entities.add({
        position: Cesium.Cartesian3.fromDegrees(lon, lat),
        point: { pixelSize: 7, color: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 2, heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY },
        label: { text: `${icon} ${p.name}${p.elev_ft ? '  ' + p.elev_ft.toLocaleString() + ' ft' : ''}`, font: '600 13px system-ui, sans-serif', fillColor: Cesium.Color.fromCssColorString(p.kind === 'peak' ? '#e0f2fe' : '#fef3c7'),
          outlineColor: Cesium.Color.BLACK, outlineWidth: 4, style: Cesium.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new Cesium.Cartesian2(0, -16),
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY, distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 9000), scaleByDistance: new Cesium.NearFarScalar(500, 1.0, 9000, 0.65) },
      });
      this.pick.set(e.id, { kind: 'poi', props: p });
    }
  }

  private async loadSlope(base: string) {
    const img = new Image(); img.src = base + 'bogus-slope-overlay.png';
    await img.decode(); this.slopeImg = img;
    await this.setSlopeImage(img.src);
  }

  private async setSlopeImage(url: string) {
    const b = this.slopeMeta.bounds;
    const provider = await Cesium.SingleTileImageryProvider.fromUrl(url, { rectangle: Cesium.Rectangle.fromDegrees(b.west, b.south, b.east, b.north) });
    const layers = this.viewer.imageryLayers;
    if (this.slopeLayer) layers.remove(this.slopeLayer, true);
    this.slopeLayer = layers.addImageryProvider(provider);
    this.slopeLayer.alpha = this.slopeAlpha;
    this.slopeLayer.show = this.slopeShown;
  }

  setSlope(show: boolean) { this.slopeShown = show; if (this.slopeLayer) this.slopeLayer.show = show; }
  setSlopeAlpha(a: number) { this.slopeAlpha = a; if (this.slopeLayer) this.slopeLayer.alpha = a; }

  /** Isolate one slope class (index) or null for all. */
  async isolate(idx: number | null) {
    this.isolated = idx;
    if (!this.slopeImg) return;
    if (idx === null) return this.setSlopeImage(this.slopeImg.src);
    const c = document.createElement('canvas'); c.width = this.slopeImg.naturalWidth; c.height = this.slopeImg.naturalHeight;
    const ctx = c.getContext('2d')!; ctx.drawImage(this.slopeImg, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height); const px = d.data;
    const [r, g, bl] = this.slopeMeta.classes[idx].rgba;
    for (let i = 0; i < px.length; i += 4) {
      if (Math.abs(px[i] - r) > 2 || Math.abs(px[i + 1] - g) > 2 || Math.abs(px[i + 2] - bl) > 2) px[i + 3] = 0; else px[i + 3] = 235;
    }
    ctx.putImageData(d, 0, 0);
    await this.setSlopeImage(c.toDataURL('image/png'));
  }
  get isolatedClass() { return this.isolated; }

  setGroup(g: Group, show: boolean) { const ds = this.trailSources.get(g); if (ds) ds.show = show; }
}

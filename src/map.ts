// MapLibre style for Bogus Basin: Esri satellite draped on Terrarium 3D DEM + hillshade + sky, native vector trails/lifts/labels.
import type { StyleSpecification, ExpressionSpecification, Map as MLMap } from 'maplibre-gl';

export const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const USGS_TOPO = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}';
export const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

export type Group = 'green' | 'blue' | 'black' | 'double' | 'freeride' | 'nordic' | 'backcountry';
export const GROUPS: { id: Group; label: string; long: string; color: string; casing: string }[] = [
  { id: 'green', label: 'Green', long: 'Beginner', color: '#17d17f', casing: 'rgba(2,28,16,0.9)' },
  { id: 'blue', label: 'Blue', long: 'Intermediate', color: '#2f8dff', casing: 'rgba(2,16,40,0.9)' },
  { id: 'black', label: 'Black', long: 'Advanced', color: '#0c0e13', casing: '#f4f6fa' },
  { id: 'double', label: 'Double Black', long: 'Expert', color: '#0c0e13', casing: '#ff2d55' },
  { id: 'freeride', label: 'Park / Off-piste', long: 'Terrain park / freeride', color: '#ffb22e', casing: 'rgba(40,22,0,0.85)' },
  { id: 'nordic', label: 'Nordic', long: 'Nordic / snowshoe', color: '#cdbbff', casing: 'rgba(16,8,40,0.75)' },
  { id: 'backcountry', label: 'Backcountry', long: 'Uphill / ski-touring route', color: '#ff8a1f', casing: 'rgba(40,14,0,0.9)' },
];
export const groupInfo = (g: string) => GROUPS.find((x) => x.id === g) ?? GROUPS[1];

export function groupOf(p: any): Group {
  if (p.type === 'skitour' || p.oob) return 'backcountry';
  if (p.type !== 'downhill') return 'nordic';
  switch (p.difficulty) {
    case 'novice': case 'easy': return 'green';
    case 'advanced': return 'black';
    case 'expert': return 'double';
    case 'freeride': return 'freeride';
    default: return 'blue';
  }
}

const match = (key: 'color' | 'casing'): ExpressionSpecification =>
  ['match', ['get', 'group'], ...GROUPS.flatMap((g) => [g.id, g[key]]), '#2f8dff'] as unknown as ExpressionSpecification;

export const SPEED_STOPS: [number, string][] = [[0, '#22e6ff'], [10, '#2f7bff'], [22, '#ffb020'], [34, '#ff3b30']];
export const speedColor: ExpressionSpecification = ['interpolate', ['linear'], ['get', 'mph'], ...SPEED_STOPS.flat()] as unknown as ExpressionSpecification;
export function speedHex(mph: number): string {
  const s = SPEED_STOPS; if (mph <= s[0][0]) return s[0][1];
  for (let i = 1; i < s.length; i++) if (mph <= s[i][0]) {
    const t = (mph - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
    const a = parseInt(s[i - 1][1].slice(1), 16), b = parseInt(s[i][1].slice(1), 16);
    const c = [16, 8, 0].map((sh) => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  }
  return s[s.length - 1][1];
}

const W = (a: number, b: number, c: number, d: number): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 12, a, 14, b, 16, c, 18.5, d];
export const MAJOR_POIS = ['Shafer Butte', 'Deer Point', 'Pioneer Lodge', 'J. R. Simplot Lodge', 'Frontier Point Nordic Lodge'];
const EMPTY: any = { type: 'FeatureCollection', features: [] };
const LINE: ExpressionSpecification = ['==', ['geometry-type'], 'LineString'];
const FONT_B = ['Noto Sans Bold'];
const FONT_R = ['Noto Sans Regular'];

export interface StyleData { ribbons: any; trails: any; lifts: any; liftLabels: any; pois: any; slopeBounds: { west: number; south: number; east: number; north: number } }

export function buildStyle(d: StyleData): StyleSpecification {
  const b = d.slopeBounds;
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: {
      sat: { type: 'raster', tiles: [ESRI], tileSize: 256, maxzoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' },
      topo: { type: 'raster', tiles: [USGS_TOPO], tileSize: 256, maxzoom: 16, attribution: 'USGS The National Map' },
      dem: { type: 'raster-dem', tiles: ['bbdem://{z}/{x}/{y}'], tileSize: 256, maxzoom: 16, encoding: 'terrarium', attribution: 'Elevation USGS 3DEP 1 m lidar + AWS Terrain Tiles' },
      hs: { type: 'raster-dem', tiles: ['bbdem://{z}/{x}/{y}'], tileSize: 256, maxzoom: 16, encoding: 'terrarium' },
      'relief-ao': { type: 'image', url: './data/relief-ao.webp', coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] },
      'relief-sun': { type: 'image', url: './data/relief-sun.webp', coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] },
      contours: { type: 'geojson', data: './data/bogus-contours.geojson' },
      slope: { type: 'image', url: './data/bogus-slope-overlay.png', coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] },
      trails: { type: 'geojson', data: d.trails, attribution: 'Trails & lifts © OpenStreetMap contributors' },
      ribbons: { type: 'geojson', data: d.ribbons },
      mask: { type: 'geojson', data: './data/bogus-mask.geojson' },
      boundary: { type: 'geojson', data: './data/bogus-boundary.geojson' },
      lifts: { type: 'geojson', data: d.lifts },
      liftlabels: { type: 'geojson', data: d.liftLabels },
      pois: { type: 'geojson', data: d.pois },
      track: { type: 'geojson', data: EMPTY },
      replay: { type: 'geojson', data: EMPTY },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#18202b' } },
      { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-saturation': 0.12, 'raster-contrast': 0.18, 'raster-brightness-min': 0.02, 'raster-fade-duration': 250 } },
      { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 250 } },
      { id: 'relief-ao', type: 'raster', source: 'relief-ao', paint: { 'raster-opacity': 0.8, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
      { id: 'relief-sun', type: 'raster', source: 'relief-sun', paint: { 'raster-opacity': 0.75, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
      { id: 'hillshade', type: 'hillshade', source: 'hs', paint: {
        'hillshade-exaggeration': 0.4, 'hillshade-illumination-direction': 220, 'hillshade-illumination-anchor': 'map',
        'hillshade-shadow-color': 'rgba(10, 24, 52, 0.85)', 'hillshade-highlight-color': 'rgba(255, 238, 205, 0.55)', 'hillshade-accent-color': 'rgba(18, 30, 48, 0.6)' } },
      { id: 'slope', type: 'raster', source: 'slope', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.58, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } },
      { id: 'contour-minor', type: 'line', source: 'contours', minzoom: 14.4, filter: ['==', ['get', 'i'], 0], layout: { 'line-join': 'round' },
        paint: { 'line-color': 'rgba(255, 248, 235, 0.9)', 'line-width': ['interpolate', ['linear'], ['zoom'], 14.4, 0.35, 17, 0.8], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 14.4, 0, 15.2, 0.2, 17, 0.28] } },
      { id: 'contour-index', type: 'line', source: 'contours', minzoom: 13.6, filter: ['==', ['get', 'i'], 1], layout: { 'line-join': 'round' },
        paint: { 'line-color': 'rgba(255, 240, 215, 1)', 'line-width': ['interpolate', ['linear'], ['zoom'], 13.6, 0.5, 15, 0.9, 17, 1.5], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.6, 0, 14.2, 0.32, 16, 0.45] } },

      // tabletop focus: subdued, cooler surroundings with a feathered edge and a soft rim
      { id: 'mask-fill', type: 'fill', source: 'mask', paint: { 'fill-color': '#0e1826', 'fill-opacity': ['min', 0.66, ['*', ['get', 'o'], 1.65]], 'fill-antialias': false } },
      { id: 'rim-glow', type: 'line', source: 'boundary', layout: { 'line-join': 'round' }, paint: { 'line-color': '#cfe6ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 6, 16, 18], 'line-blur': ['interpolate', ['linear'], ['zoom'], 12, 5, 16, 14], 'line-opacity': 0.3 } },
      { id: 'rim', type: 'line', source: 'boundary', layout: { 'line-join': 'round' }, paint: { 'line-color': 'rgba(235, 245, 255, 0.8)', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.2, 16, 2.2] } },
      // ski runs: true-width ribbons from the cleared-corridor audit
      { id: 'ribbon-fill', type: 'fill', source: 'ribbons', minzoom: 13.2, paint: { 'fill-color': match('color'), 'fill-antialias': true,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13.2, 0, 14, ['match', ['get', 'group'], 'black', 0.2, 'double', 0.2, 0.13], 16.5, ['match', ['get', 'group'], 'black', 0.26, 'double', 0.26, 0.18]] } },
      { id: 'ribbon-sel', type: 'fill', source: 'ribbons', filter: ['==', ['get', 'name'], '__none__'], paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.22 } },
      // ski runs
      { id: 'trail-area', type: 'fill', source: 'trails', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': match('color'), 'fill-opacity': 0.16 } },
      { id: 'trail-area-edge', type: 'line', source: 'trails', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': match('color'), 'line-width': 1.2, 'line-opacity': 0.7, 'line-dasharray': [2, 2] } },
      { id: 'trail-sel-glow', type: 'line', source: 'trails', filter: ['==', ['get', 'name'], '__none__'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': W(8, 12, 18, 30), 'line-blur': 6, 'line-opacity': 0.55 } },
      { id: 'trail-casing', type: 'line', source: 'trails', filter: ['all', LINE, ['!', ['in', ['get', 'group'], ['literal', ['nordic', 'backcountry']]]]], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': match('casing'), 'line-width': W(2.2, 3.6, 6.6, 13), 'line-opacity': 0.92 } },
      { id: 'trail-line', type: 'line', source: 'trails', filter: ['all', LINE, ['!', ['in', ['get', 'group'], ['literal', ['nordic', 'freeride', 'backcountry']]]]], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': match('color'), 'line-width': W(1, 1.9, 3.2, 6) } },
      { id: 'trail-dash', type: 'line', source: 'trails', filter: ['all', LINE, ['in', ['get', 'group'], ['literal', ['nordic', 'freeride']]]], layout: { 'line-join': 'round' },
        paint: { 'line-color': match('color'), 'line-width': W(0.8, 1.4, 2.6, 5), 'line-dasharray': [2, 1.6], 'line-opacity': 0.9 } },
      { id: 'bc-casing', type: 'line', source: 'trails', filter: ['all', LINE, ['==', ['get', 'group'], 'backcountry']], layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': 'rgba(30, 10, 0, 0.75)', 'line-width': W(2.6, 3.6, 6, 10) } },
      { id: 'bc-line', type: 'line', source: 'trails', filter: ['all', LINE, ['==', ['get', 'group'], 'backcountry']], layout: { 'line-join': 'round' },
        paint: { 'line-color': '#ff8a1f', 'line-width': W(1.4, 2, 3.4, 6), 'line-dasharray': [2.2, 1.4] } },
      { id: 'trail-hit', type: 'line', source: 'trails', filter: LINE, paint: { 'line-color': '#000', 'line-width': 22, 'line-opacity': 0 } },

      // lifts: transit-style crimson/white
      { id: 'lift-sel-glow', type: 'line', source: 'lifts', filter: ['==', ['get', 'name'], '__none__'], paint: { 'line-color': '#ffffff', 'line-width': W(8, 12, 18, 28), 'line-blur': 6, 'line-opacity': 0.55 } },
      { id: 'lift-casing', type: 'line', source: 'lifts', filter: LINE, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': W(2.4, 3.6, 6, 10), 'line-opacity': 0.95 } },
      { id: 'lift-line', type: 'line', source: 'lifts', filter: LINE, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#ff2d55', 'line-width': W(1.1, 1.8, 3.2, 5.5) } },
      { id: 'lift-tower', type: 'circle', source: 'lifts', minzoom: 14.6, filter: ['==', ['get', 'type'], 'pylon'],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14.6, 1.6, 18, 4], 'circle-color': '#ffffff', 'circle-stroke-color': '#ff2d55', 'circle-stroke-width': 1.2, 'circle-pitch-alignment': 'map' } },
      { id: 'lift-hit', type: 'line', source: 'lifts', filter: LINE, paint: { 'line-color': '#000', 'line-width': 22, 'line-opacity': 0 } },

      // recorded / replayed tracks
      { id: 'track-glow', type: 'line', source: 'track', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': speedColor, 'line-width': W(8, 10, 16, 26), 'line-blur': 7, 'line-opacity': 0.55 } },
      { id: 'track-core', type: 'line', source: 'track', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': speedColor, 'line-width': W(2.4, 3.4, 5.5, 9) } },
      { id: 'replay-glow', type: 'line', source: 'replay', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': speedColor, 'line-width': W(8, 10, 16, 26), 'line-blur': 7, 'line-opacity': 0.5 } },
      { id: 'replay-core', type: 'line', source: 'replay', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': speedColor, 'line-width': W(2.4, 3.4, 5.5, 9) } },

      // labels: native collision-free symbols, occluded by terrain
      { id: 'contour-label', type: 'symbol', source: 'contours', minzoom: 15.2, filter: ['==', ['get', 'i'], 1],
        layout: { 'symbol-placement': 'line', 'text-field': ['concat', ['to-string', ['get', 'e']], ' ft'], 'text-font': FONT_R, 'text-size': 9.5, 'symbol-spacing': 420, 'text-max-angle': 25, 'text-padding': 12, 'text-pitch-alignment': 'viewport', 'symbol-sort-key': 100 },
        paint: { 'text-color': 'rgba(255, 244, 225, 0.85)', 'text-halo-color': 'rgba(20, 16, 10, 0.75)', 'text-halo-width': 1.1 } },
      { id: 'trail-label', type: 'symbol', source: 'trails', minzoom: 14.5, filter: ['all', LINE, ['!=', ['get', 'name'], ''], ['!=', ['get', 'group'], 'nordic']],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT_B, 'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 10.5, 17, 13.5],
          'text-letter-spacing': 0.03, 'symbol-spacing': 320, 'text-max-angle': 26, 'text-padding': 6, 'text-allow-overlap': false, 'text-keep-upright': true,
          'symbol-sort-key': ['-', 0, ['get', 'length_m']], 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(6, 10, 18, 0.92)', 'text-halo-width': 1.5, 'text-halo-blur': 0.4,
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 14.9, 1] } },
      { id: 'bc-label', type: 'symbol', source: 'trails', minzoom: 14.2, filter: ['all', LINE, ['!=', ['get', 'name'], ''], ['==', ['get', 'group'], 'backcountry']],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT_B, 'text-size': 11, 'symbol-spacing': 360, 'text-max-angle': 26, 'text-padding': 6, 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#ffc58a', 'text-halo-color': 'rgba(30, 10, 0, 0.9)', 'text-halo-width': 1.4 } },
      { id: 'nordic-label', type: 'symbol', source: 'trails', minzoom: 15.5, filter: ['all', LINE, ['!=', ['get', 'name'], ''], ['==', ['get', 'group'], 'nordic']],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT_R, 'text-size': 11, 'symbol-spacing': 360, 'text-max-angle': 26, 'text-padding': 6, 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#ece6ff', 'text-halo-color': 'rgba(10, 6, 24, 0.9)', 'text-halo-width': 1.3 } },
      { id: 'lift-label', type: 'symbol', source: 'liftlabels', minzoom: 12.4, filter: ['any', ['==', ['get', 'type'], 'chair_lift'], ['>=', ['zoom'], 15.8]],
        layout: { 'text-field': ['get', 'short'], 'text-font': FONT_B, 'text-size': 11.5, 'text-max-width': 30, 'icon-image': 'pill-lift', 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 4, 2, 4],
          'text-allow-overlap': false, 'icon-allow-overlap': false, 'text-padding': 8, 'symbol-sort-key': 10, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#ffffff', 'text-opacity': ['interpolate', ['linear'], ['zoom'], 12.4, 0, 12.7, 1], 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 12.4, 0, 12.7, 1] } },
      { id: 'poi-minor', type: 'symbol', source: 'pois', minzoom: 14.8, filter: ['all', ['!', ['in', ['get', 'name'], ['literal', MAJOR_POIS]]], ['!=', ['get', 'name'], 'Lodge Cat Track'], ['!=', ['get', 'kind'], 'landmark']],
        layout: { 'text-field': ['get', 'label'], 'text-font': FONT_B, 'text-size': 11, 'text-max-width': 30, 'icon-image': ['match', ['get', 'kind'], 'lodge', 'pill-lodge', 'pill-peak'], 'icon-text-fit': 'both',
          'icon-text-fit-padding': [2, 4, 2, 4], 'text-padding': 8, 'symbol-sort-key': 5, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#ffffff' } },
      { id: 'poi-major', type: 'symbol', source: 'pois', minzoom: 11, filter: ['in', ['get', 'name'], ['literal', MAJOR_POIS]],
        layout: { 'text-field': ['format', ['get', 'label'], {}, ['get', 'elevTxt'], { 'font-scale': 0.86, 'text-color': 'rgba(255,255,255,0.68)' }], 'text-font': FONT_B, 'text-size': 12.5, 'text-max-width': 30,
          'icon-image': ['match', ['get', 'kind'], 'lodge', 'pill-lodge', 'pill-peak'], 'icon-text-fit': 'both', 'icon-text-fit-padding': [3, 5, 3, 5],
          'text-padding': 10, 'symbol-sort-key': 0, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#ffffff' } },
    ],
    terrain: { source: 'dem', exaggeration: 1.3 },
    sky: {
      'sky-color': '#3d7fd6', 'horizon-color': '#d8e6f4', 'fog-color': '#c9d8e8',
      'sky-horizon-blend': 0.55, 'horizon-fog-blend': 0.65, 'fog-ground-blend': 0.18,
      'atmosphere-blend': 0,
    },
  } as StyleSpecification;
}

/** Stretchable frosted pill images with a leading glyph (lift dot / peak triangle / lodge roof). */
export function addPillImages(map: MLMap, only?: string) {
  const make = (id: string, draw: (c: CanvasRenderingContext2D) => void) => {
    if (only && only !== id) return;
    if (map.hasImage(id)) return;
    const Wd = 88, H = 48, r = 24;
    const cv = document.createElement('canvas'); cv.width = Wd; cv.height = H;
    const c = cv.getContext('2d')!;
    c.beginPath(); c.roundRect(1.5, 1.5, Wd - 3, H - 3, r - 1.5);
    c.fillStyle = 'rgba(13, 17, 25, 0.84)'; c.fill();
    c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,0.22)'; c.stroke();
    draw(c);
    map.addImage(id, c.getImageData(0, 0, Wd, H), { pixelRatio: 2, content: [40, 10, 74, 38], stretchX: [[46, 66]], stretchY: [[22, 26]] });
  };
  make('pill-lift', (c) => { c.beginPath(); c.arc(23, 24, 7.5, 0, Math.PI * 2); c.fillStyle = '#ff2d55'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = '#fff'; c.stroke(); });
  make('pill-peak', (c) => { c.beginPath(); c.moveTo(14, 31); c.lineTo(23, 15); c.lineTo(32, 31); c.closePath(); c.fillStyle = '#ffffff'; c.fill(); });
  make('pill-lodge', (c) => { c.beginPath(); c.moveTo(13, 24); c.lineTo(23, 15); c.lineTo(33, 24); c.lineTo(30, 24); c.lineTo(30, 33); c.lineTo(16, 33); c.lineTo(16, 24); c.closePath(); c.fillStyle = '#ffc24a'; c.fill(); });
}

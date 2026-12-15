// MapLibre style for Bogus Basin: Esri satellite draped on Terrarium 3D DEM + hillshade + sky, native vector trails/lifts/labels.
import type { StyleSpecification, ExpressionSpecification, Map as MLMap } from 'maplibre-gl';

export const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const USGS_TOPO = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}';
export const TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

export type Group = 'green' | 'blue' | 'black' | 'double' | 'freeride' | 'nordic' | 'backcountry';
export const GROUPS: { id: Group; label: string; long: string; color: string; casing: string }[] = [
  { id: 'green', label: 'Green', long: 'Beginner', color: '#3bb273', casing: 'rgba(6,18,12,0.5)' },
  { id: 'blue', label: 'Blue', long: 'Intermediate', color: '#3f84e6', casing: 'rgba(4,12,28,0.5)' },
  { id: 'black', label: 'Black', long: 'Advanced', color: '#121418', casing: 'rgba(240,243,248,0.6)' },
  { id: 'double', label: 'Double Black', long: 'Expert', color: '#121418', casing: 'rgba(214,92,112,0.6)' },
  { id: 'freeride', label: 'Park / Off-piste', long: 'Terrain park / freeride', color: '#e9a83c', casing: 'rgba(36,20,0,0.7)' },
  { id: 'nordic', label: 'Nordic', long: 'Nordic / snowshoe', color: '#c6b8f2', casing: 'rgba(16,8,40,0.55)' },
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

// Line widths in screen px at zoom 12/14/16/18, linear between stops. MapLibre draws a line at its full px width when the
// camera looks straight down, but foreshortens it on a tilted view, so the same numbers look fat top-down. applyLineScale()
// multiplies these by a pitch factor (MapLibre has no ['pitch'] expression), keeping lines slender at every angle.
export const LINE_WIDTHS: Record<string, [number, number, number, number]> = {
  'trail-casing': [2.3, 3.0, 4.0, 5.4], 'trail-line': [1.2, 1.8, 2.6, 3.6], 'trail-dash': [0.8, 1.2, 1.8, 2.6],
  'trail-sel-glow': [5, 7, 11, 16], 'trail-area-edge': [0.6, 0.8, 1.1, 1.5],
  'bc-casing': [2.4, 3.1, 4.0, 5.2], 'bc-line': [1.2, 1.7, 2.4, 3.2],
  'lift-sel-glow': [5, 7, 11, 16], 'lift-casing': [2.0, 2.6, 3.4, 4.6], 'lift-line': [0.9, 1.2, 1.7, 2.3],
};
// black / double-black runs get a slightly wider light hairline casing so a dark core stays legible on dark forest
const BLACK_EXTRA: Record<string, number> = { 'trail-casing': 0.8 };
export const Wk = (w: [number, number, number, number], k = 1, id = ''): ExpressionSpecification => {
  const x = BLACK_EXTRA[id];
  const v = (n: number) => (x ? ['+', n * k, ['match', ['get', 'group'], ['black', 'double'], x * k, 0]] : n * k);
  return ['interpolate', ['linear'], ['zoom'], 12, v(w[0]), 14, v(w[1]), 16, v(w[2]), 18, v(w[3])] as unknown as ExpressionSpecification;
};
const LW = (id: string) => Wk(LINE_WIDTHS[id], 1, id);
/** pitch 0 -> 0.9, pitch >= 60 -> 1 (smoothstep) */
export const pitchK = (pitch: number) => { const t = Math.min(1, Math.max(0, pitch / 60)); return 0.9 + 0.1 * t * t * (3 - 2 * t); };
export const SNOW_DIM = 1; // v9.2: restore the v7 painted-corridor strength (v8's 0.6 dimming read as missing paint)
export function applyLineScale(map: MLMap, pitch: number) {
  const k = pitchK(pitch);
  for (const id of Object.keys(LINE_WIDTHS)) if (map.getLayer(id)) map.setPaintProperty(id, 'line-width', Wk(LINE_WIDTHS[id], k, id));
  // Blender-painted run corridors: a touch quieter straight down, where they cover the most screen
  const t = Math.min(1, pitch / 50);
  // v9.2: v7 opacity restored
  const S = SNOW_DIM;
  if (map.getLayer('run-snow')) map.setPaintProperty('run-snow', 'raster-opacity', ['interpolate', ['linear'], ['zoom'], 12, (0.32 + 0.08 * t) * S, 14, (0.52 + 0.1 * t) * S, 16.5, (0.68 + 0.1 * t) * S]);
}
const W = (a: number, b: number, c: number, d: number): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 12, a, 14, b, 16, c, 18.5, d];
export const MAJOR_POIS = ['Shafer Butte', 'Deer Point', 'Pioneer Lodge', 'J. R. Simplot Lodge', 'Frontier Point Nordic Lodge'];
const EMPTY: any = { type: 'FeatureCollection', features: [] };
const LINE: ExpressionSpecification = ['==', ['geometry-type'], 'LineString'];
const FONT_B = ['Noto Sans Bold'];
const FONT_R = ['Noto Sans Regular'];
// short lift name from the raw lift properties (the lift line source has no precomputed 'short')
const LIFT_SHORT: ExpressionSpecification = ['let', 'n', ['coalesce', ['get', 'name'], ''], ['let', 'k', ['index-of', ' #', ['var', 'n']], ['let', 'b', ['case', ['>=', ['var', 'k'], 0], ['slice', ['var', 'n'], 0, ['var', 'k']], ['var', 'n']], ['let', 'c', ['index-of', ' Chair', ['var', 'b']], ['case', ['>=', ['var', 'c'], 0], ['slice', ['var', 'b'], 0, ['var', 'c']], ['var', 'b']]]]]];

// georeferenced bounds of the Blender snow-corridor bake (scripts/terrain, snow_grid.json); mercator-linear like all image sources
export const SNOW_BOUNDS = { west: -116.118, east: -116.05399683, north: 43.788, south: 43.75000148 };
export interface StyleData { ribbons: any; trails: any; lifts: any; liftLabels: any; liftLines: any; pois: any; slopeBounds: { west: number; south: number; east: number; north: number } }

export const SLOPE_URL = './data/bogus-slope-overlay.png';
const SLOPE_PLACEHOLDER = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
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
      contours: { type: 'geojson', maxzoom: 14, data: { type: 'FeatureCollection', features: [] } }, // v9: loaded lazily (2.1 MB; invisible below z 13.6)
      slope: { type: 'image', url: SLOPE_PLACEHOLDER, /* v10: real image loaded on first toggle */ coordinates: [[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]] },
      trails: { type: 'geojson', maxzoom: 18, data: d.trails, attribution: 'Trails & lifts © OpenStreetMap contributors' },
      ribbons: { type: 'geojson', maxzoom: 18, data: d.ribbons },
      'run-snow': { type: 'image', url: './data/run-snow.webp', coordinates: [[SNOW_BOUNDS.west, SNOW_BOUNDS.north], [SNOW_BOUNDS.east, SNOW_BOUNDS.north], [SNOW_BOUNDS.east, SNOW_BOUNDS.south], [SNOW_BOUNDS.west, SNOW_BOUNDS.south]] },
      mask: { type: 'geojson', maxzoom: 14, data: './data/bogus-mask.geojson' },
      boundary: { type: 'geojson', maxzoom: 14, data: './data/bogus-boundary.geojson' },
      lifts: { type: 'geojson', maxzoom: 18, data: d.lifts },
      liftlabels: { type: 'geojson', maxzoom: 14, data: d.liftLabels },
      liftlines: { type: 'geojson', maxzoom: 14, data: d.liftLines },
      pois: { type: 'geojson', maxzoom: 14, data: d.pois },
      track: { type: 'geojson', maxzoom: 14, data: EMPTY },
      replay: { type: 'geojson', maxzoom: 14, data: EMPTY },
      route: { type: 'geojson', maxzoom: 14, data: EMPTY },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#18202b' } },
      { id: 'sat', type: 'raster', source: 'sat', paint: { 'raster-saturation': 0.06, 'raster-contrast': 0.06, 'raster-brightness-min': 0.02, 'raster-fade-duration': 250 } },
      { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 250 } },
      { id: 'relief-ao', type: 'raster', source: 'relief-ao', paint: { 'raster-opacity': 0.8, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
      { id: 'relief-sun', type: 'raster', source: 'relief-sun', paint: { 'raster-opacity': 0.55, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
      { id: 'hillshade', type: 'hillshade', source: 'hs', paint: {
        'hillshade-exaggeration': 0.4, 'hillshade-illumination-direction': 220, 'hillshade-illumination-anchor': 'map',
        'hillshade-shadow-color': 'rgba(10, 24, 52, 0.85)', 'hillshade-highlight-color': 'rgba(255, 238, 205, 0.55)', 'hillshade-accent-color': 'rgba(18, 30, 48, 0.6)' } },
      { id: 'slope', type: 'raster', source: 'slope', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.58, 'raster-resampling': 'linear', 'raster-fade-duration': 0 } },
      { id: 'contour-minor', type: 'line', source: 'contours', minzoom: 14.4, filter: ['==', ['get', 'i'], 0], layout: { 'line-join': 'round' },
        paint: { 'line-color': 'rgba(255, 248, 235, 0.9)', 'line-width': ['interpolate', ['linear'], ['zoom'], 14.4, 0.35, 17, 0.8], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 14.4, 0, 15.2, 0.1, 17, 0.16] } },
      { id: 'contour-index', type: 'line', source: 'contours', minzoom: 13.6, filter: ['==', ['get', 'i'], 1], layout: { 'line-join': 'round' },
        paint: { 'line-color': 'rgba(255, 240, 215, 1)', 'line-width': ['interpolate', ['linear'], ['zoom'], 13.6, 0.5, 15, 0.9, 17, 1.5], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.6, 0, 14.2, 0.18, 16, 0.28] } },

      // tabletop focus: subdued, cooler surroundings with a feathered edge and a soft rim
      // painted run corridors, rendered in Blender over the lidar mesh from the smoothed centrelines + width model
      { id: 'run-snow', type: 'raster', source: 'run-snow', paint: { 'raster-opacity': 0.76, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } },
      { id: 'mask-fill', type: 'fill', source: 'mask', paint: { 'fill-color': '#0e1826', 'fill-opacity': ['min', 0.66, ['*', ['get', 'o'], 1.65]], 'fill-antialias': false } },
      { id: 'rim-glow', type: 'line', source: 'boundary', layout: { 'line-join': 'round' }, paint: { 'line-color': '#cfe6ff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 6, 16, 18], 'line-blur': ['interpolate', ['linear'], ['zoom'], 12, 5, 16, 14], 'line-opacity': 0.1 } },
      { id: 'rim', type: 'line', source: 'boundary', layout: { 'line-join': 'round' }, paint: { 'line-color': 'rgba(225, 238, 255, 0.5)', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1, 16, 1.6] } },
      // ski runs: true-width ribbons from the cleared-corridor audit
      { id: 'ribbon-sel', type: 'fill', source: 'ribbons', filter: ['==', ['get', 'name'], '__none__'], paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.16 } },
      // ski runs
      { id: 'trail-area', type: 'fill', source: 'trails', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': match('color'), 'fill-opacity': 0.16 } },
      { id: 'trail-area-edge', type: 'line', source: 'trails', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': match('color'), 'line-width': LW('trail-area-edge'), 'line-opacity': 0.6, 'line-dasharray': [2, 2] } },
      { id: 'trail-sel-glow', type: 'line', source: 'trails', filter: ['==', ['get', 'name'], '__none__'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': LW('trail-sel-glow'), 'line-blur': 5, 'line-opacity': 0.5 } },
      { id: 'trail-casing', type: 'line', source: 'trails', filter: ['all', LINE, ['!', ['in', ['get', 'group'], ['literal', ['nordic', 'backcountry']]]]], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': match('casing'), 'line-width': LW('trail-casing'), 'line-blur': 0.6,
        // the light hairline on black runs is quieter when zoomed out, so whole-mountain views don't read as white wires
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 13, ['match', ['get', 'group'], ['black', 'double'], 0.5, 1], 15.5, ['match', ['get', 'group'], ['black', 'double'], 0.85, 1]] } },
      { id: 'trail-line', type: 'line', source: 'trails', filter: ['all', LINE, ['!', ['in', ['get', 'group'], ['literal', ['nordic', 'freeride', 'backcountry']]]]], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': match('color'), 'line-width': LW('trail-line'), 'line-blur': 0.3, 'line-opacity': 0.96 } },
      { id: 'trail-dash', type: 'line', source: 'trails', filter: ['all', LINE, ['in', ['get', 'group'], ['literal', ['nordic', 'freeride']]]], layout: { 'line-join': 'round' },
        paint: { 'line-color': match('color'), 'line-width': LW('trail-dash'), 'line-dasharray': [2.4, 1.8], 'line-opacity': 0.85 } },
      { id: 'bc-casing', type: 'line', source: 'trails', filter: ['all', LINE, ['==', ['get', 'group'], 'backcountry']], layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': 'rgba(30, 10, 0, 0.6)', 'line-width': LW('bc-casing'), 'line-blur': 0.6 } },
      { id: 'bc-line', type: 'line', source: 'trails', filter: ['all', LINE, ['==', ['get', 'group'], 'backcountry']], layout: { 'line-join': 'round' },
        paint: { 'line-color': '#ff8a1f', 'line-width': LW('bc-line'), 'line-dasharray': [2.6, 1.6] } },
      { id: 'trail-hit', type: 'line', source: 'trails', filter: LINE, paint: { 'line-color': '#000', 'line-width': 22, 'line-opacity': 0 } },

      // lifts: transit-style crimson/white
      { id: 'lift-sel-glow', type: 'line', source: 'lifts', filter: ['==', ['get', 'name'], '__none__'], paint: { 'line-color': '#ffffff', 'line-width': LW('lift-sel-glow'), 'line-blur': 5, 'line-opacity': 0.5 } },
      { id: 'lift-casing', type: 'line', source: 'lifts', filter: LINE, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': LW('lift-casing'), 'line-opacity': 0.6, 'line-blur': 0.4 } },
      { id: 'lift-line', type: 'line', source: 'lifts', filter: LINE, layout: { 'line-cap': 'round' }, paint: { 'line-color': '#c4485a', 'line-width': LW('lift-line') } },
      { id: 'lift-tower', type: 'circle', source: 'lifts', minzoom: 14.6, filter: ['==', ['get', 'type'], 'pylon'],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 14.6, 1.1, 18, 2.6], 'circle-color': '#ffffff', 'circle-stroke-color': '#c4485a', 'circle-stroke-width': 0.9, 'circle-pitch-alignment': 'map' } },
      { id: 'lift-hit', type: 'line', source: 'lifts', filter: LINE, paint: { 'line-color': '#000', 'line-width': 22, 'line-opacity': 0 } },

      // v8 directions: soft white halo, luminous core, lifts dashed
      { id: 'route-halo', type: 'line', source: 'route', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': W(9, 12, 18, 30), 'line-blur': 6, 'line-opacity': 0.38 } },
      { id: 'route-casing', type: 'line', source: 'route', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0b1324', 'line-width': W(4.6, 6.2, 9, 15), 'line-opacity': 0.75 } },
      { id: 'route-line', type: 'line', source: 'route', filter: ['!=', ['get', 'k'], 'lift'], layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#7fe3ff', 'line-width': W(2.6, 3.8, 6, 10) } },
      { id: 'route-lift', type: 'line', source: 'route', filter: ['==', ['get', 'k'], 'lift'], layout: { visibility: 'none', 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#ffd479', 'line-width': W(2.6, 3.8, 6, 10), 'line-dasharray': [1.2, 1.1] } },
      // recorded / replayed tracks
      { id: 'track-glow', type: 'line', source: 'track', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': speedColor, 'line-width': W(8, 10, 16, 26), 'line-blur': 7, 'line-opacity': 0.55 } },
      { id: 'track-core', type: 'line', source: 'track', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': speedColor, 'line-width': W(2.4, 3.4, 5.5, 9) } },
      { id: 'replay-glow', type: 'line', source: 'replay', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': speedColor, 'line-width': W(8, 10, 16, 26), 'line-blur': 7, 'line-opacity': 0.5 } },
      { id: 'replay-core', type: 'line', source: 'replay', layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': speedColor, 'line-width': W(2.4, 3.4, 5.5, 9) } },

      // labels: native collision-free symbols, occluded by terrain
      { id: 'contour-label', type: 'symbol', source: 'contours', minzoom: 15.2, filter: ['==', ['get', 'i'], 1],
        layout: { 'symbol-placement': 'line', 'text-field': ['concat', ['to-string', ['get', 'e']], ' ft'], 'text-font': FONT_R, 'text-size': 9.5, 'symbol-spacing': 420, 'text-max-angle': 25, 'text-padding': 12, 'text-pitch-alignment': 'viewport', 'symbol-sort-key': 100 },
        paint: { 'text-color': 'rgba(255, 244, 225, 0.85)', 'text-halo-color': 'rgba(20, 16, 10, 0.75)', 'text-halo-width': 1.1 } },
      { id: 'trail-label', type: 'symbol', source: 'trails', minzoom: 14.5, filter: ['all', LINE, ['!=', ['get', 'name'], ''], ['!=', ['get', 'group'], 'nordic']],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT_B, 'text-size': ['interpolate', ['linear'], ['zoom'], 14.5, 10.5, 17, 13.5],
          'text-letter-spacing': 0.03, 'symbol-spacing': 320, 'text-max-angle': 26, 'text-padding': 6, 'text-allow-overlap': false, 'text-keep-upright': true,
          'symbol-sort-key': ['-', 0, ['get', 'length_m']], 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': 'rgba(255, 255, 255, 0.94)', 'text-halo-color': 'rgba(8, 11, 17, 0.82)', 'text-halo-width': 1.4, 'text-halo-blur': 0.6,
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 14.9, 1] } },
      { id: 'bc-label', type: 'symbol', source: 'trails', minzoom: 14.2, filter: ['all', LINE, ['!=', ['get', 'name'], ''], ['==', ['get', 'group'], 'backcountry']],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT_B, 'text-size': 11, 'symbol-spacing': 360, 'text-max-angle': 26, 'text-padding': 6, 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#ffc58a', 'text-halo-color': 'rgba(30, 10, 0, 0.9)', 'text-halo-width': 1.4 } },
      { id: 'nordic-label', type: 'symbol', source: 'trails', minzoom: 15.5, filter: ['all', LINE, ['!=', ['get', 'name'], ''], ['==', ['get', 'group'], 'nordic']],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': FONT_R, 'text-size': 11, 'symbol-spacing': 360, 'text-max-angle': 26, 'text-padding': 6, 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#ece6ff', 'text-halo-color': 'rgba(10, 6, 24, 0.9)', 'text-halo-width': 1.3 } },
      // v9 labels: quiet hierarchy. Tier 1 lodges + summits (glyph + haloed text), tier 2 lifts (tracked caps),
      // tier 3 runs (along the line). No pills. Collision on, terrain-occluded, faded in by zoom.
      { id: 'lift-terminal', type: 'symbol', source: 'liftlabels', minzoom: 13.4, filter: ['all', ['==', ['geometry-type'], 'Point'], ['any', ['==', ['get', 'type'], 'chair_lift'], ['>=', ['zoom'], 15.6]]],
        layout: { 'icon-image': ['match', ['get', 'kind'], 'top', 'mk-lift-top', 'mk-lift-base'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 13.4, 0.8, 16.5, 1],
          'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-pitch-alignment': 'viewport', 'symbol-sort-key': 20 },
        paint: { 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 13.4, 0, 13.9, 1] } },
      { id: 'lift-label', type: 'symbol', source: 'liftlines', minzoom: 12.8, filter: ['any', ['==', ['get', 'type'], 'chair_lift'], ['>=', ['zoom'], 15.8]],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 360, 'text-field': LIFT_SHORT, 'text-font': FONT_R, 'text-transform': 'uppercase', 'text-letter-spacing': 0.16,
          'text-size': ['interpolate', ['linear'], ['zoom'], 12.8, 10.5, 16.5, 11.5], 'text-max-angle': 75, 'text-padding': 10, 'text-keep-upright': true, 'text-max-width': 40,
          'text-allow-overlap': false, 'symbol-sort-key': -100000, 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#f6f7f9', 'text-halo-color': 'rgba(6, 9, 14, 0.95)', 'text-halo-width': 2, 'text-halo-blur': 0.4,
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 12.8, 0, 13.2, 1] } },
      { id: 'lift-label-top', type: 'symbol', source: 'liftlabels', minzoom: 12.8, filter: ['all', ['==', ['get', 'kind'], 'top'], ['any', ['==', ['get', 'type'], 'chair_lift'], ['>=', ['zoom'], 15.8]]],
        layout: { 'visibility': 'none', 'text-field': ['get', 'short'], 'text-font': FONT_R, 'text-transform': 'uppercase', 'text-letter-spacing': 0.16,
          'text-size': ['interpolate', ['linear'], ['zoom'], 12.8, 10.5, 16.5, 11.5], 'text-max-width': 40,
          'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.9, 'text-justify': 'auto',
          'text-padding': 6, 'text-allow-overlap': false, 'symbol-sort-key': -100000, 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#f6f7f9', 'text-halo-color': 'rgba(6, 9, 14, 0.95)', 'text-halo-width': 2, 'text-halo-blur': 0.4,
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 12.8, 0, 13.2, 1] } },
      { id: 'poi-minor', type: 'symbol', source: 'pois', minzoom: 14.2, filter: ['all', ['!', ['in', ['get', 'name'], ['literal', MAJOR_POIS]]], ['!=', ['get', 'name'], 'Lodge Cat Track'], ['!=', ['get', 'kind'], 'landmark']],
        layout: { 'icon-image': ['match', ['get', 'kind'], 'lodge', 'mk-lodge', 'mk-summit'], 'icon-size': 0.85, 'icon-allow-overlap': false,
          'text-field': ['get', 'label'], 'text-font': FONT_R, 'text-size': 11.5, 'text-letter-spacing': 0.02, 'text-max-width': 9,
          'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.85, 'text-justify': 'auto', 'text-padding': 4,
          'symbol-sort-key': -200000, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' },
        paint: { 'text-color': 'rgba(247, 244, 236, 0.92)', 'text-halo-color': 'rgba(8, 11, 17, 0.78)', 'text-halo-width': 1.4, 'text-halo-blur': 0.6,
          'text-opacity': ['interpolate', ['linear'], ['zoom'], 14.2, 0, 14.6, 1], 'icon-opacity': ['interpolate', ['linear'], ['zoom'], 14.2, 0, 14.6, 1] } },
      { id: 'poi-major', type: 'symbol', source: 'pois', minzoom: 11, filter: ['in', ['get', 'name'], ['literal', MAJOR_POIS]],
        layout: { 'icon-image': ['match', ['get', 'kind'], 'lodge', 'mk-lodge', 'mk-summit'], 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.85, 16, 1.05],
          'text-field': ['format', ['get', 'label'], {}, '\n', {}, ['get', 'elevTxt'], { 'font-scale': 0.8, 'text-color': 'rgba(247, 244, 236, 0.7)' }],
          'text-font': FONT_R, 'text-size': ['interpolate', ['linear'], ['zoom'], 12, 12, 16, 13.5], 'text-letter-spacing': 0.02, 'text-line-height': 1.15, 'text-max-width': 9,
          'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 0.95, 'text-justify': 'auto', 'text-padding': 4,
          'symbol-sort-key': -300000, 'text-pitch-alignment': 'viewport', 'icon-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#f7f4ec', 'text-halo-color': 'rgba(8, 11, 17, 0.78)', 'text-halo-width': 1.5, 'text-halo-blur': 0.6 } },
    ],
    terrain: { source: 'dem', exaggeration: 1.3 },
    sky: {
      'sky-color': '#3d7fd6', 'horizon-color': '#d8e6f4', 'fog-color': '#c9d8e8',
      'sky-horizon-blend': 0.55, 'horizon-fog-blend': 0.65, 'fog-ground-blend': 0.18,
      'atmosphere-blend': 0,
    },
  } as StyleSpecification;
}

/** v9 marker family (scripts/design/markers.py): loaded at the device pixel ratio, 1x/2x/3x. */
export const MARKERS = ['mk-lodge', 'mk-summit', 'mk-lift-top', 'mk-lift-base', 'mk-route-start', 'mk-route-end'];
export function addMarkerImages(map: MLMap, only?: string) {
  const pr = Math.min(3, Math.max(1, Math.round(window.devicePixelRatio || 1)));
  const pending: Promise<unknown>[] = [];
  for (const id of MARKERS) {
    if ((only && only !== id) || map.hasImage(id)) continue;
    pending.push(map.loadImage('./markers/' + id + (pr > 1 ? '@' + pr + 'x' : '') + '.png').then((img) => { if (!map.hasImage(id)) map.addImage(id, img.data, { pixelRatio: pr }); }).catch(() => {}));
  }
  return Promise.all(pending);
}

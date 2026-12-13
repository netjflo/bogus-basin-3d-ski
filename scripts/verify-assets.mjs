#!/usr/bin/env node
// Validates the bundled Bogus Basin data assets (GeoJSON, DEM grid, slope overlay PNG).
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
let fail = 0;
const ok = (c, msg) => { console.log((c ? '✔' : '✘') + ' ' + msg); if (!c) fail++; };
const j = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));

const trails = j('bogus-trails.geojson');
const down = trails.features.filter((f) => f.properties.type === 'downhill');
const named = new Set(down.map((f) => f.properties.name).filter(Boolean));
ok(trails.type === 'FeatureCollection' && trails.features.length > 100, 'trails: ' + trails.features.length + ' features');
ok(down.length > 80 && named.size > 50, 'downhill runs: ' + down.length + ' segments, ' + named.size + ' unique names');
for (const n of ['Paradise', 'Superior', 'Night Hawk', 'Morning Star', 'Showcase']) ok(named.has(n), 'has run "' + n + '"');
ok(down.every((f) => (f.geometry.type === 'Polygon' ? f.geometry.coordinates[0].length >= 4 : f.geometry.coordinates.length >= 2)), 'all trail geometries non-empty');
ok(down.filter((f) => f.properties.max_slope_deg > 0).length > 0.9 * down.length, 'trail DEM stats present');
const diffs = {}; down.forEach((f) => (diffs[f.properties.difficulty] = (diffs[f.properties.difficulty] || 0) + 1));
console.log('  difficulty mix:', JSON.stringify(diffs));

const lifts = j('bogus-lifts.geojson');
const L = lifts.features.filter((f) => f.properties.type !== 'pylon');
ok(L.length >= 8, 'lifts: ' + L.length + ' (' + L.map((f) => f.properties.name).join(', ') + ')');
ok(lifts.features.filter((f) => f.properties.type === 'pylon').length > 20, 'lift towers present');

const pois = j('bogus-pois.geojson');
const pn = pois.features.map((f) => f.properties.name);
for (const n of ['Deer Point', 'Shafer Butte', 'Pioneer Lodge', 'J. R. Simplot Lodge']) ok(pn.includes(n), 'POI "' + n + '"');

const dem = j('bogus-dem.json');
const eb = Buffer.from(dem.elevation.data, 'base64'), sb = Buffer.from(dem.slope.data, 'base64');
ok(eb.length === dem.width * dem.height * 2 && sb.length === dem.width * dem.height, 'DEM grid ' + dem.width + 'x' + dem.height + ' (~' + dem.cellSizeM.join('x') + ' m cells)');
let mn = Infinity, mx = -Infinity;
for (let i = 0; i < eb.length; i += 2) { const v = dem.elevation.offsetM + eb.readUInt16LE(i) * dem.elevation.scale; mn = Math.min(mn, v); mx = Math.max(mx, v); }
ok(mn > 1000 && mx < 2400 && mx - mn > 500, 'DEM elevation range ' + Math.round(mn * 3.28084) + '–' + Math.round(mx * 3.28084) + ' ft');

const png = readFileSync(join(dir, 'bogus-slope-overlay.png'));
const meta = j('bogus-slope-overlay.json');
ok(png.slice(1, 4).toString() === 'PNG', 'overlay is PNG (' + Math.round(png.length / 1024) + ' KB)');
ok(png.readUInt32BE(16) === meta.width && png.readUInt32BE(20) === meta.height, 'overlay ' + meta.width + 'x' + meta.height + ' matches metadata');
ok(meta.classes.length === 6, 'overlay has 6 slope classes');

const sims = j('sim-routes.json').routes;
ok(sims.length >= 2 && sims.every((r) => r.coords.length > 50 && r.vertical_ft > 300), 'sim routes: ' + sims.map((r) => r.label).join(' | '));
for (const f of ['bogus-trails.geojson', 'bogus-lifts.geojson', 'bogus-dem.json', 'bogus-slope-overlay.png']) ok(statSync(join(dir, f)).size > 1000, f + ' non-empty');
console.log(fail ? '\n' + fail + ' check(s) FAILED' : '\nAll asset checks passed');
process.exit(fail ? 1 : 0);

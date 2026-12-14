// Fetches Bogus Basin's published lift + trail report and writes public/data/status.json.
// Runs in the Pages workflow (on push and on a schedule during operating hours). Never invents data:
// if the page can't be read or parsed, status.json records the failure and the app shows "unavailable".
import { writeFileSync, mkdirSync } from 'node:fs';
const SRC = 'https://bogusbasin.org/your-mountain/trails-grooming/';
const out = process.argv[2] || 'public/data/status.json';
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#8217;/g, '\u2019');
let res = { ok: false, source: SRC, fetchedAt: new Date().toISOString(), lifts: [], trails: [] };
try {
  const r = await fetch(SRC, { headers: { 'user-agent': 'bogus-basin-3d-ski status (github.com/netjflo/bogus-basin-3d-ski)' } });
  const html = await r.text();
  const m = html.match(/x-filterable-lift-trail-status[^>]*?data-data='([^']*)'/) || html.match(/data-data='([^']*)'[^>]*x-filterable-lift-trail-status/);
  if (!r.ok || !m) throw new Error('status block not found (HTTP ' + r.status + ')');
  const j = JSON.parse(unesc(m[1]));
  const trails = new Map();
  for (const l of j.lifts || []) {
    res.lifts.push({ name: l.title, status: l.openingStatus, type: l.liftType, hours: l.hours || '', wait: l.waitTime?.value ? l.waitTime.value + ' ' + (l.waitTime.unit || '') : '' });
    for (const t of l.trails || []) if (!trails.has(t.title)) trails.set(t.title, { name: t.title, status: t.openingStatus, level: t.trailLevel, grooming: t.groomingStatus, updated: t.lastModified || '', lift: l.title });
  }
  res.trails = [...trails.values()];
  res.ok = res.lifts.length > 0;
} catch (e) { res.error = String(e?.message || e); }
mkdirSync(out.replace(/\/[^/]+$/, ''), { recursive: true });
writeFileSync(out, JSON.stringify(res));
console.log('status:', res.ok ? res.lifts.length + ' lifts, ' + res.trails.length + ' trails' : 'unavailable: ' + res.error);

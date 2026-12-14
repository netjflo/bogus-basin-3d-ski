// In-browser ski routing over the precomputed graph (public/data/bogus-graph.json, built by
// scripts/terrain/v8/graph.py). Runs only go downhill, lifts only go up, flat traverses both ways.
// No connection exists here that isn't in the trail data; gaps are reported, never bridged.
import { haversine, bearing } from './dem';

export type Edge = { a: number; b: number; k: 'run' | 'lift' | 'walk'; n: string; g?: string; cat?: boolean; flat?: 1; len: number; t: number; c: number[][] };
export type Graph = { nodes: [number, number, number | null][]; edges: Edge[]; lodges: Record<string, number> };
export type Prefs = { maxLevel: 'green' | 'blue' | 'black' | 'double'; openOnly: boolean; avoidPark: boolean };
export type Step = { kind: 'lift' | 'run' | 'walk'; name: string; text: string; t: number; len: number; group?: string; turn?: string; fromLodge?: string; toLodge?: string };
export type Route = { edges: Edge[]; steps: Step[]; t: number; len: number; vert: number; coords: number[][] };

const LEVEL: Record<string, number> = { green: 0, blue: 1, black: 2, double: 3, park: 1 };
const norm = (s: string) => s.toLowerCase().replace(/chair(lift)?|express|carpet|#\d+|lift/g, '').replace(/bitteroot/, 'bitterroot').replace(/[^a-z]/g, '');

export class Router {
  out: Edge[][];
  constructor(public g: Graph) {
    this.out = g.nodes.map(() => []);
    for (const e of g.edges) this.out[e.a].push(e);
  }
  /** nearest graph nodes to a point (metres), best first */
  near(lat: number, lon: number, maxM = 350, k = 6): { i: number; d: number }[] {
    const r: { i: number; d: number }[] = [];
    this.g.nodes.forEach((n, i) => { if (this.out[i].length) { const d = haversine(lat, lon, n[1], n[0]); if (d <= maxM) r.push({ i, d }); } });
    return r.sort((a, b) => a.d - b.d).slice(0, k);
  }
  nearAny(lat: number, lon: number, maxM = 350, k = 6) {
    const r: { i: number; d: number }[] = [];
    this.g.nodes.forEach((n, i) => { const d = haversine(lat, lon, n[1], n[0]); if (d <= maxM) r.push({ i, d }); });
    return r.sort((a, b) => a.d - b.d).slice(0, k);
  }
  /** nodes a named run starts at / a lift loads at */
  targetsFor(kind: 'run' | 'lift' | 'lodge', name: string): number[] {
    if (kind === 'lodge') { const i = this.g.lodges[name]; return i === undefined ? [] : [i]; }
    const es = this.g.edges.filter((e) => e.k === kind && e.n === name);
    if (kind === 'lift') return [...new Set(es.filter((e) => !this.g.edges.some((x) => x.k === 'lift' && x.n === name && x.b === e.a)).map((e) => e.a))];
    // a run's entry points: piece starts not fed by another piece of the same run
    const ins = new Set(es.map((e) => e.b));
    const starts = es.filter((e) => !ins.has(e.a)).map((e) => e.a);
    return [...new Set(starts.length ? starts : es.map((e) => e.a))];
  }
  allowed(e: Edge, p: Prefs, status: StatusIndex | null): boolean {
    if (e.k === 'run') {
      const lv = LEVEL[e.g ?? 'blue'] ?? 1;
      if (lv > LEVEL[p.maxLevel]) return false;
      if (p.avoidPark && e.g === 'park') return false;
      if (p.openOnly && status && e.n && status.trail(e.n) === 'CLOSED') return false;
    }
    if (e.k === 'lift' && p.openOnly && status && status.lift(e.n) === 'CLOSED') return false;
    return true;
  }
  route(from: number[], to: number[], p: Prefs, status: StatusIndex | null): Route | null {
    const N = this.g.nodes.length, dist = new Float64Array(N).fill(Infinity), prev: (Edge | null)[] = new Array(N).fill(null);
    const goal = new Set(to); const heap: [number, number][] = [];
    const push = (d: number, i: number) => { heap.push([d, i]); let c = heap.length - 1; while (c > 0) { const pa = (c - 1) >> 1; if (heap[pa][0] <= heap[c][0]) break; [heap[pa], heap[c]] = [heap[c], heap[pa]]; c = pa; } };
    const pop = () => { const top = heap[0]; const last = heap.pop()!; if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    for (const s of from) { dist[s] = 0; push(0, s); }
    let end = -1;
    while (heap.length) {
      const [d, u] = pop(); if (d > dist[u]) continue;
      if (goal.has(u)) { end = u; break; }
      for (const e of this.out[u]) {
        if (!this.allowed(e, p, status)) continue;
        // tiny penalty per lift ride so equal-time options prefer fewer chairs
        const w = e.t + (e.k === 'lift' ? 30 : 0);
        if (d + w < dist[e.b]) { dist[e.b] = d + w; prev[e.b] = e; push(d + w, e.b); }
      }
    }
    if (end < 0) return null;
    const edges: Edge[] = []; for (let v = end; prev[v]; v = prev[v]!.a) { edges.push(prev[v]!); if (from.includes(prev[v]!.a)) break; }
    edges.reverse();
    return this.describe(edges);
  }
  describe(edges: Edge[]): Route {
    const steps: Step[] = []; const coords: number[][] = [];
    let t = 0, len = 0, vert = 0;
    for (const e of edges) {
      t += e.t; len += e.len;
      const za = this.g.nodes[e.a][2], zb = this.g.nodes[e.b][2]; if (e.k !== 'lift' && za != null && zb != null && za > zb) vert += za - zb;
      for (const c of e.c) { const l = coords[coords.length - 1]; if (!l || l[0] !== c[0] || l[1] !== c[1]) coords.push(c); }
      const last = steps[steps.length - 1];
      const nm = e.n || (e.k === 'run' ? (e.cat ? 'the cat track' : 'the connector') : '');
      if (last && last.kind === e.k && last.name === nm) { last.t += e.t; last.len += e.len; continue; }
      const lodgeOf = (i: number) => Object.entries(this.g.lodges).find(([, v]) => v === i)?.[0];
      if (e.k === 'walk' && !lodgeOf(e.a) && !lodgeOf(e.b) && e.len < 60) { if (last) { last.t += e.t; } continue; }   // short slide to/from a terminal
      let turn = '';
      if (last && last.kind === 'run' && e.k === 'run') {
        const prevE = edges[edges.indexOf(e) - 1]; const p1 = prevE.c[Math.max(0, prevE.c.length - 3)], p2 = prevE.c[prevE.c.length - 1], q = e.c[Math.min(2, e.c.length - 1)];
        const d = ((bearing(p2[1], p2[0], q[1], q[0]) - bearing(p1[1], p1[0], p2[1], p2[0]) + 540) % 360) - 180;
        turn = Math.abs(d) < 25 ? 'continue' : d < 0 ? 'left' : 'right';
      }
      steps.push({ kind: e.k, name: nm, text: '', t: e.t, len: e.len, group: e.g, turn, fromLodge: e.k === 'walk' ? lodgeOf(e.a) : undefined, toLodge: e.k === 'walk' ? lodgeOf(e.b) : undefined });
    }
    // fold A-B-A where B is a short hop (e.g. Smuggler -> Smuggler Cut-Off -> Smuggler)
    for (let i = 1; i < steps.length - 1; i++) {
      const a = steps[i - 1], b = steps[i], c = steps[i + 1];
      if (a.kind === 'run' && b.kind === 'run' && c.kind === 'run' && a.name === c.name && b.len < 160) { a.t += b.t + c.t; a.len += b.len + c.len; steps.splice(i, 2); i--; }
    }
        const short = (n: string) => n.replace(/\s*Chair\s*/i, ' ').replace(/\s+#\d+$/, '').replace(/\s+/g, ' ').trim();
    const LBL: Record<string, string> = { 'J. R. Simplot Lodge': 'Simplot Lodge', 'Frontier Point Nordic Lodge': 'Frontier Point' };
    steps.forEach((s, i) => {
      const nx = steps[i + 1];
      s.text = s.kind === 'lift' ? 'Ride ' + short(s.name)
        : s.kind === 'walk' ? (s.toLodge ? 'Walk to ' + (LBL[s.toLodge] || s.toLodge) : s.fromLodge ? 'Walk out from ' + (LBL[s.fromLodge] || s.fromLodge) : nx?.kind === 'lift' ? 'Skate over to the ' + short(nx.name) + ' line' : 'Skate across to ' + (nx?.name || 'the run'))
        : i === 0 || (i === 1 && steps[0].kind === 'walk') ? 'Start down ' + s.name
        : steps[i - 1].kind === 'lift' || steps[i - 1].kind === 'walk' ? 'Take ' + s.name
        : s.turn === 'continue' ? 'Continue onto ' + s.name : 'Turn ' + s.turn + ' onto ' + s.name;
    });
    return { edges, steps, t, len, vert, coords };
  }
}

export type StatusFile = { ok: boolean; source: string; fetchedAt: string; error?: string; lifts: { name: string; status: string; wait?: string }[]; trails: { name: string; status: string; grooming: string; level: string; updated: string; lift: string }[] };
export class StatusIndex {
  L = new Map<string, StatusFile['lifts'][0]>(); T = new Map<string, StatusFile['trails'][0]>();
  constructor(public s: StatusFile) { for (const l of s.lifts) this.L.set(norm(l.name), l); for (const t of s.trails) this.T.set(norm(t.name), t); }
  liftRec(name: string) { return this.L.get(norm(name)); }
  trailRec(name: string) { return this.T.get(norm(name)); }
  lift(name: string) { return this.liftRec(name)?.status; }
  trail(name: string) { return this.trailRec(name)?.status; }
}
export const fmtDur = (s: number) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };

import { M2FT } from './dem';

export type TrackPoint = [t: number, lat: number, lon: number, eleFt: number, mph: number];
export interface SessionStats { maxMph: number; avgMph: number; distanceMi: number; verticalFt: number; durationS: number; topFt: number; bottomFt: number }
export interface Session { id: string; name: string; startedAt: number; endedAt: number; simulated: boolean; stats: SessionStats; points: TrackPoint[] }

const KEY = 'bb3d.sessions.v1';

export function loadSessions(): Session[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; }
}
export function saveSessions(list: Session[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); }
  catch {
    // storage full: drop oldest sessions until it fits
    while (list.length > 1) { list.shift(); try { localStorage.setItem(KEY, JSON.stringify(list)); return; } catch { /* keep trimming */ } }
  }
}
export function addSession(s: Session): void { const l = loadSessions(); l.push(s); saveSessions(l); }
export function deleteSession(id: string): void { saveSessions(loadSessions().filter((s) => s.id !== id)); }

export function thin(points: TrackPoint[], max = 4000): TrackPoint[] {
  if (points.length <= max) return points;
  const step = points.length / max, out: TrackPoint[] = [];
  for (let i = 0; i < max; i++) out.push(points[Math.floor(i * step)]);
  out.push(points[points.length - 1]);
  return out;
}

export function toGpx(s: Session): string {
  const esc = (t: string) => t.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string));
  const pts = s.points.map((p) => `      <trkpt lat="${p[1].toFixed(7)}" lon="${p[2].toFixed(7)}"><ele>${(p[3] / M2FT).toFixed(1)}</ele><time>${new Date(p[0]).toISOString()}</time><extensions><speed>${(p[4] / 2.236936).toFixed(2)}</speed></extensions></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Bogus Basin 3D" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(s.name)}</name><time>${new Date(s.startedAt).toISOString()}</time></metadata>
  <trk>
    <name>${esc(s.name)}</name>
    <type>alpine_skiing</type>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}

export function download(name: string, text: string, mime = 'application/gpx+xml'): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

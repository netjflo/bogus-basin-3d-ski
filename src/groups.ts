// Friend groups: a tiny backend adapter so the UI doesn't care where locations live.
//  - FirebaseBackend: Firebase Realtime Database + anonymous auth (free Spark plan). Enabled when
//    public/firebase-config.json exists. Rules in database.rules.json keep everything group-scoped,
//    expiring, and impossible to list.
//  - MockBackend: BroadcastChannel + localStorage. Used for local testing (?groups=mock), lets two
//    tabs on one device see each other. Never used on the live site unless asked for in the URL.
export type Member = { name: string; color: string; lat?: number; lon?: number; acc?: number; spd?: number; t: number; exp: number };
export type Pin = { lat: number; lon: number; label: string; by: string; t: number; exp: number };
export type GroupState = { members: Record<string, Member>; pin: Pin | null; meta: { createdAt: number; exp: number } | null };
export interface Backend {
  readonly kind: 'firebase' | 'mock';
  uid(): Promise<string>;
  create(code: string, exp: number): Promise<void>;
  exists(code: string): Promise<boolean>;
  publish(code: string, m: Member | null): Promise<void>;
  setPin(code: string, p: Pin | null): Promise<void>;
  watch(code: string, cb: (s: GroupState) => void): () => void;
}
export const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => { const b = crypto.getRandomValues(new Uint8Array(6)); return [...b].map((x) => CODE_ALPHA[x % 32]).join(''); };
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ23456789]/g, '').slice(0, 6);
export const fmtCode = (c: string) => c.slice(0, 3) + ' ' + c.slice(3);
/** sharing is only accepted inside the resort area (rules enforce this too) */
export const AREA = { w: -116.24, e: -115.94, s: 43.69, n: 43.85 };
export const inArea = (lat: number, lon: number) => lat > AREA.s && lat < AREA.n && lon > AREA.w && lon < AREA.e;

// ------------------------------------------------------------------ Firebase
export async function firebaseBackend(): Promise<Backend | null> {
  let cfg: any;
  try { const r = await fetch('./firebase-config.json', { cache: 'no-cache' }); if (!r.ok) return null; cfg = await r.json(); if (!cfg?.apiKey || !cfg?.databaseURL) return null; } catch { return null; }
  const [{ initializeApp }, A, D] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/database')]);
  const app = initializeApp(cfg); const auth = A.getAuth(app); const db = D.getDatabase(app);
  let uidP: Promise<string> | null = null;
  const uid = () => (uidP ??= A.signInAnonymously(auth).then((c) => c.user.uid));
  return {
    kind: 'firebase', uid,
    async create(code, exp) { const u = await uid(); await D.set(D.ref(db, 'groups/' + code + '/meta'), { createdAt: Date.now(), exp, by: u }); },
    async exists(code) { await uid(); try { const s = await D.get(D.ref(db, 'groups/' + code + '/meta')); return s.exists() && s.val().exp > Date.now(); } catch { return false; } },
    async publish(code, m) { const u = await uid(); const r = D.ref(db, 'groups/' + code + '/members/' + u); if (!m) { await D.remove(r); return; } await D.set(r, strip(m)); },
    async setPin(code, p) { await uid(); const r = D.ref(db, 'groups/' + code + '/pin'); if (!p) await D.remove(r); else await D.set(r, p); },
    watch(code, cb) {
      const st: GroupState = { members: {}, pin: null, meta: null }; const emit = () => cb({ ...st });
      const offs: (() => void)[] = [];
      uid().then(() => {
        offs.push(D.onValue(D.ref(db, 'groups/' + code + '/meta'), (s) => { st.meta = s.val(); emit(); }, () => {}));
        offs.push(D.onValue(D.ref(db, 'groups/' + code + '/members'), (s) => { st.members = s.val() || {}; emit(); }, () => {}));
        offs.push(D.onValue(D.ref(db, 'groups/' + code + '/pin'), (s) => { st.pin = s.val(); emit(); }, () => {}));
      });
      return () => offs.forEach((o) => o());
    },
  };
}
const strip = (m: Member) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined && !(typeof v === 'number' && isNaN(v))));

// ------------------------------------------------------------------ Mock (same device, multiple tabs)
export function mockBackend(): Backend {
  const KEY = 'bb3d.mockGroups'; const bc = 'BroadcastChannel' in window ? new BroadcastChannel('bb3d-groups') : null;
  const load = (): Record<string, any> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const save = (d: any) => { localStorage.setItem(KEY, JSON.stringify(d)); bc?.postMessage('x'); fire(); };
  let me = sessionStorage.getItem('bb3d.mockUid'); if (!me) { me = 'm' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('bb3d.mockUid', me); }
  const subs = new Set<() => void>(); const fire = () => subs.forEach((f) => f());
  bc?.addEventListener('message', fire); addEventListener('storage', (e) => { if (e.key === KEY) fire(); });
  return {
    kind: 'mock', uid: async () => me!,
    async create(code, exp) { const d = load(); d[code] = { meta: { createdAt: Date.now(), exp }, members: {}, pin: null }; save(d); },
    async exists(code) { const g = load()[code]; return !!g && g.meta.exp > Date.now(); },
    async publish(code, m) { const d = load(); if (!d[code]) return; if (m) d[code].members[me!] = strip(m); else delete d[code].members[me!]; save(d); },
    async setPin(code, p) { const d = load(); if (!d[code]) return; d[code].pin = p; save(d); },
    watch(code, cb) { const f = () => { const g = load()[code]; cb(g ? { members: g.members || {}, pin: g.pin || null, meta: g.meta } : { members: {}, pin: null, meta: null }); }; subs.add(f); f(); return () => subs.delete(f); },
  };
}

// ------------------------------------------------------------------ QR (qrcode-generator, MIT) drawn as soft rounded modules
export async function qrSvg(text: string, fg = '#0b0f16'): Promise<string> {
  const { default: qrcode } = await import('qrcode-generator');
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), pad = 2, S = n + pad * 2; let d = '';
  const finder = (r: number, c: number) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c) && !finder(r, c)) d += 'M' + (c + pad + 0.5) + ' ' + (r + pad + 0.1) + 'a.4 .4 0 0 1 0 .8a.4 .4 0 0 1 0-.8z';
  const eye = (x: number, y: number) => '<rect x="' + (x + 0.5) + '" y="' + (y + 0.5) + '" width="6" height="6" rx="1.8" fill="none" stroke="' + fg + '" stroke-width="1"/><rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="3" height="3" rx="0.9" fill="' + fg + '"/>';
  return '<svg viewBox="0 0 ' + S + ' ' + S + '" xmlns="http://www.w3.org/2000/svg" shape-rendering="geometricPrecision"><rect width="' + S + '" height="' + S + '" rx="3" fill="#fff"/><path d="' + d + '" fill="' + fg + '"/>' + eye(pad, pad) + eye(pad + n - 7, pad) + eye(pad, pad + n - 7) + '</svg>';
}

export const COLORS = ['#ff6b5e', '#ffb340', '#3ad29f', '#4fb3ff', '#a78bfa', '#ff7ac6', '#f5f5f7', '#c6f432'];
export const ago = (t: number) => { const s = Math.max(0, (Date.now() - t) / 1000); return s < 45 ? 'now' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; };
export const endOfDay = () => { const d = new Date(); d.setHours(23, 59, 0, 0); return d.getTime(); };

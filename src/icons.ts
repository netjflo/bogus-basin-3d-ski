// Lucide-style thin-stroke inline SVG icons (ISC-licensed shapes, redrawn).
const svg = (body: string, cls = '') => '<svg class="ic ' + cls + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
export const I = {
  mountain: svg('<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>'),
  slope: svg('<path d="M3 20h18"/><path d="M3 20 19 6v14"/><path d="M8 20a5 5 0 0 0-1.4-3.5"/>'),
  camera: svg('<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2z"/>'),
  layers: svg('<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>'),
  history: svg('<path d="M3 12a9 9 0 1 0 9-9 9.7 9.7 0 0 0-6.7 2.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3.5 2"/>'),
  settings: svg('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'),
  gps: svg('<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  follow: svg('<path d="M3 11 21 3l-8 18-2-8-8-2z"/>'),
  record: svg('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.6" fill="currentColor" stroke="none"/>'),
  pause: svg('<path d="M9 5v14M15 5v14"/>'),
  stop: svg('<rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/>'),
  save: svg('<path d="M20 6 9 17l-5-5"/>'),
  play: svg('<path d="M7 4.5v15l12-7.5-12-7.5z"/>'),
  close: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  back: svg('<path d="m15 18-6-6 6-6"/>'),
  download: svg('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>'),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  sunset: svg('<path d="M12 9V3M8 6l4-4 4 4M3 17h2M19 17h2M5.6 11.6l1.4 1.4M17 13l1.4-1.4M2 21h20M16 17a4 4 0 0 0-8 0"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>'),
  lift: svg('<path d="m3 6 18-3"/><path d="M12 4.5V10"/><rect x="6" y="10" width="12" height="9" rx="3"/><path d="M6 15h12"/>'),
  peak: svg('<path d="m3 20 6-11 4 6 3-4 5 9H3z"/>'),
  lodge: svg('<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>'),
  compass: svg('<circle cx="12" cy="12" r="9.2" stroke-opacity=".35"/><path d="M12 4.2 14.6 12h-5.2L12 4.2z" fill="#ff453a" stroke="#ff453a"/><path d="M12 19.8 9.4 12h5.2L12 19.8z" fill="currentColor" stroke="none" fill-opacity=".85"/>'),
  cube: svg('<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>'),
  chev: svg('<path d="m6 9 6 6 6-6"/>'),
  globe: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  replay: svg('<path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.6"/><path d="M4 4v4.6h4.6"/><path d="m10.5 9 4.5 3-4.5 3V9z" fill="currentColor"/>'),
  pin: svg('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
};
export function diffIcon(group: string): string {
  const s = 'class="dif" viewBox="0 0 24 24"';
  switch (group) {
    case 'green': return '<svg ' + s + '><circle cx="12" cy="12" r="7" fill="#22c55e"/></svg>';
    case 'blue': return '<svg ' + s + '><rect x="5" y="5" width="14" height="14" rx="1.5" fill="#38bdf8"/></svg>';
    case 'black': return '<svg ' + s + '><path d="M12 3 21 12 12 21 3 12z" fill="#0b0f19" stroke="#f8fafc" stroke-width="1.4"/></svg>';
    case 'double': return '<svg class="dif wide" viewBox="0 0 40 24"><path d="M11 3 19 12 11 21 3 12z" fill="#0b0f19" stroke="#ef4444" stroke-width="1.4"/><path d="M29 3 37 12 29 21 21 12z" fill="#0b0f19" stroke="#ef4444" stroke-width="1.4"/></svg>';
    case 'park': return '<svg ' + s + '><rect x="4" y="7" width="16" height="10" rx="5" fill="#f59e0b"/></svg>';
    case 'backcountry': return '<svg ' + s + '><path d="M3 12h18" stroke="#ff8a1f" stroke-width="3.2" stroke-dasharray="4 2.5"/></svg>';
    default: return '<svg ' + s + '><path d="M4 12h16" stroke="#c084fc" stroke-width="3" stroke-dasharray="3 2"/></svg>';
  }
}

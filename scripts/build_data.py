#!/usr/bin/env python3
"""Build all bundled Bogus Basin data assets.

Fetches real OpenStreetMap ski data (Overpass) and AWS Terrarium DEM tiles,
then writes into public/data/:
  bogus-trails.geojson   ski runs (downhill / nordic / sled / snowshoe) with DEM stats
  bogus-lifts.geojson    lifts (+ pylons) with DEM stats
  bogus-pois.geojson     peaks, lodges and base areas
  bogus-dem.json         compact elevation + slope grid (base64 typed arrays)
  bogus-slope-overlay.png + bogus-slope-overlay.json  slope-angle color overlay
  sim-routes.json        realistic simulated descents along real trails

Usage:  python3 scripts/build_data.py [--refresh]
Requires: python3, numpy, Pillow.  Raw downloads are cached in scripts/raw/.
"""
import base64, heapq, io, json, math, os, sys, time, urllib.parse, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'scripts', 'raw')
OUT = os.path.join(ROOT, 'public', 'data')
os.makedirs(RAW, exist_ok=True); os.makedirs(OUT, exist_ok=True)
REFRESH = '--refresh' in sys.argv
UA = {'User-Agent': 'bogus-basin-3d-ski/1.0 (data build script)'}

# Query box (generous) and the DEM / overlay box
QS, QW, QN, QE = 43.735, -116.145, 43.795, -116.060
DEM_S, DEM_W, DEM_N, DEM_E = 43.738, -116.140, 43.792, -116.064
Z = 14

MIRRORS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://lz4.overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]

def overpass():
    path = os.path.join(RAW, 'osm.json')
    if os.path.exists(path) and not REFRESH:
        return json.load(open(path))
    B = f'{QS},{QW},{QN},{QE}'
    q = ('[out:json][timeout:120];('
         f'way["piste:type"]({B});relation["piste:type"]({B});'
         f'way["aerialway"]({B});node["aerialway"="pylon"]({B});'
         f'node["natural"="peak"]({B});nwr["building"]["name"]({B});'
         f'nwr["amenity"]["name"]({B});nwr["tourism"]["name"]({B});'
         ');out body;>;out skel qt;')
    last = None
    for u in MIRRORS:
        try:
            req = urllib.request.Request(u, data=urllib.parse.urlencode({'data': q}).encode(), headers=UA)
            b = urllib.request.urlopen(req, timeout=150).read()
            d = json.loads(b)
            if len(d.get('elements', [])) < 100:
                raise RuntimeError('too few elements')
            open(path, 'wb').write(b)
            print('overpass ok:', u, len(d['elements']))
            return d
        except Exception as e:  # try next mirror
            last = e
            print('overpass mirror failed:', u, repr(e)[:120])
    raise SystemExit(f'All Overpass mirrors failed: {last}')

# ---------------------------------------------------------------- DEM
def lon2x(lon, z): return (lon + 180) / 360 * 2 ** z
def lat2y(lat, z):
    r = math.radians(lat)
    return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** z

def tile(z, x, y):
    p = os.path.join(RAW, f'terrarium_{z}_{x}_{y}.png')
    if not os.path.exists(p) or REFRESH:
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
        for i in range(4):
            try:
                b = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()
                open(p, 'wb').write(b); break
            except Exception as e:
                print('retry', url, e); time.sleep(2)
    a = np.asarray(Image.open(p).convert('RGB')).astype(np.float64)
    return a[:, :, 0] * 256 + a[:, :, 1] + a[:, :, 2] / 256 - 32768

def mosaic():
    x0, x1 = int(lon2x(DEM_W, Z)) - 1, int(lon2x(DEM_E, Z)) + 1
    y0, y1 = int(lat2y(DEM_N, Z)) - 1, int(lat2y(DEM_S, Z)) + 1
    rows = []
    for ty in range(y0, y1 + 1):
        rows.append(np.hstack([tile(Z, tx, ty) for tx in range(x0, x1 + 1)]))
    m = np.vstack(rows)
    print(f'terrarium z{Z}: {(x1-x0+1)*(y1-y0+1)} tiles, mosaic {m.shape}')
    return m, x0, y0

def sample_merc(m, x0, y0, lat, lon):
    """Bilinear sample of the mercator mosaic at arrays lat/lon (pixel-center aware)."""
    px = (lon2x_v(lon) - x0) * 256 - 0.5
    py = (lat2y_v(lat) - y0) * 256 - 0.5
    ix = np.clip(np.floor(px).astype(int), 0, m.shape[1] - 2)
    iy = np.clip(np.floor(py).astype(int), 0, m.shape[0] - 2)
    fx = np.clip(px - ix, 0, 1); fy = np.clip(py - iy, 0, 1)
    return (m[iy, ix] * (1 - fx) * (1 - fy) + m[iy, ix + 1] * fx * (1 - fy)
            + m[iy + 1, ix] * (1 - fx) * fy + m[iy + 1, ix + 1] * fx * fy)

def lon2x_v(lon): return (lon + 180) / 360 * 2 ** Z
def lat2y_v(lat):
    r = np.radians(lat)
    return (1 - np.log(np.tan(r) + 1 / np.cos(r)) / np.pi) / 2 * 2 ** Z

def geo_grid(m, x0, y0, w, h):
    lats = DEM_N - (np.arange(h) + 0.5) / h * (DEM_N - DEM_S)
    lons = DEM_W + (np.arange(w) + 0.5) / w * (DEM_E - DEM_W)
    LON, LAT = np.meshgrid(lons, lats)
    return sample_merc(m, x0, y0, LAT, LON)

def smooth(a, n=1):
    for _ in range(n):
        p = np.pad(a, 1, mode='edge')
        a = (p[:-2, :-2] + 2 * p[:-2, 1:-1] + p[:-2, 2:] + 2 * p[1:-1, :-2] + 4 * p[1:-1, 1:-1]
             + 2 * p[1:-1, 2:] + p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:]) / 16
    return a

def slope_deg(h, w_cells, h_cells):
    lat_c = (DEM_N + DEM_S) / 2
    dx = (DEM_E - DEM_W) / w_cells * 111320 * math.cos(math.radians(lat_c))
    dy = (DEM_N - DEM_S) / h_cells * 110574
    gy, gx = np.gradient(h, dy, dx)
    return np.degrees(np.arctan(np.hypot(gx, gy))), dx, dy

# slope colour classes (deg_min, deg_max, RGBA)
SLOPE_CLASSES = [
    (0, 15, (46, 204, 113, 40), '< 15°', 'Gentle'),
    (15, 25, (52, 152, 219, 170), '15–25°', 'Cruiser'),
    (25, 30, (241, 196, 15, 190), '25–30°', 'Moderate steep'),
    (30, 35, (243, 130, 25, 205), '30–35°', 'Steep'),
    (35, 45, (231, 40, 40, 215), '35–45°', 'Very steep / avalanche terrain'),
    (45, 91, (200, 40, 220, 225), '> 45°', 'Extreme'),
]

# ---------------------------------------------------------------- geometry helpers
def hav(lat1, lon1, lat2, lon2):
    R = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))

class Field:
    def __init__(self, elev, slope):
        self.e, self.s = elev, slope
        self.h, self.w = elev.shape
    def _idx(self, lat, lon):
        fx = (lon - DEM_W) / (DEM_E - DEM_W) * self.w - 0.5
        fy = (DEM_N - lat) / (DEM_N - DEM_S) * self.h - 0.5
        return fx, fy
    def inside(self, lat, lon):
        return DEM_S <= lat <= DEM_N and DEM_W <= lon <= DEM_E
    def bil(self, arr, lat, lon):
        fx, fy = self._idx(lat, lon)
        ix = min(max(int(math.floor(fx)), 0), self.w - 2); iy = min(max(int(math.floor(fy)), 0), self.h - 2)
        tx = min(max(fx - ix, 0), 1); ty = min(max(fy - iy, 0), 1)
        return float(arr[iy, ix] * (1 - tx) * (1 - ty) + arr[iy, ix + 1] * tx * (1 - ty)
                     + arr[iy + 1, ix] * (1 - tx) * ty + arr[iy + 1, ix + 1] * tx * ty)
    def elev(self, lat, lon): return self.bil(self.e, lat, lon)
    def slope(self, lat, lon): return self.bil(self.s, lat, lon)

def densify(coords, step=10.0):
    out = [coords[0]]
    for (lo1, la1), (lo2, la2) in zip(coords, coords[1:]):
        d = hav(la1, lo1, la2, lo2)
        n = max(1, int(d // step))
        for i in range(1, n + 1):
            t = i / n
            out.append((lo1 + (lo2 - lo1) * t, la1 + (la2 - la1) * t))
    return out

def line_stats(coords, F):
    pts = [p for p in densify(coords) if F.inside(p[1], p[0])]
    if len(pts) < 2:
        return {}
    L = sum(hav(a[1], a[0], b[1], b[0]) for a, b in zip(pts, pts[1:]))
    el = [F.elev(p[1], p[0]) for p in pts]
    sl = [F.slope(p[1], p[0]) for p in pts]
    # path (along-line) gradient, smoothed over ~40 m
    k = 4
    pg = []
    for i in range(len(pts) - k):
        d = sum(hav(pts[j][1], pts[j][0], pts[j + 1][1], pts[j + 1][0]) for j in range(i, i + k))
        if d > 5: pg.append(math.degrees(math.atan(abs(el[i + k] - el[i]) / d)))
    sl_sorted = sorted(sl)
    return {
        'length_m': round(L, 1), 'length_mi': round(L / 1609.344, 2),
        'top_elev_ft': round(max(el) * 3.28084), 'bottom_elev_ft': round(min(el) * 3.28084),
        'vertical_ft': round((max(el) - min(el)) * 3.28084),
        'avg_slope_deg': round(sum(sl) / len(sl), 1),
        'max_slope_deg': round(sl_sorted[int(0.98 * (len(sl_sorted) - 1))], 1),
        'avg_path_grade_deg': round(sum(pg) / len(pg), 1) if pg else None,
        'start_elev_m': round(el[0], 1), 'end_elev_m': round(el[-1], 1),
    }

DIFF_RANK = {'novice': 0, 'easy': 1, 'intermediate': 2, 'advanced': 3, 'expert': 4, 'freeride': 5}

def main():
    osm = overpass()
    nodes = {e['id']: (e['lon'], e['lat']) for e in osm['elements'] if e['type'] == 'node' and 'lon' in e}
    ways = [e for e in osm['elements'] if e['type'] == 'way' and e.get('tags')]

    # ---- DEM
    m, x0, y0 = mosaic()
    OW = 1400
    OH = int(round(OW * (DEM_N - DEM_S) * 110574 / ((DEM_E - DEM_W) * 111320 * math.cos(math.radians(43.765)))))
    hi = geo_grid(m, x0, y0, OW, OH)
    hi_s = smooth(hi, 2)
    slope_hi, dxm, dym = slope_deg(hi_s, OW, OH)
    F = Field(hi, slope_hi)
    print(f'hi-res grid {OW}x{OH} cell {dxm:.1f}x{dym:.1f} m; elev {hi.min():.0f}-{hi.max():.0f} m')

    # slope overlay png
    rgba = np.zeros((OH, OW, 4), np.uint8)
    for lo, hi_d, col, *_ in SLOPE_CLASSES:
        mask = (slope_hi >= lo) & (slope_hi < hi_d)
        rgba[mask] = col
    Image.fromarray(rgba, 'RGBA').save(os.path.join(OUT, 'bogus-slope-overlay.png'), optimize=True)
    hist = {c[3]: round(float(((slope_hi >= c[0]) & (slope_hi < c[1])).mean() * 100), 1) for c in SLOPE_CLASSES}
    json.dump({'bounds': {'west': DEM_W, 'south': DEM_S, 'east': DEM_E, 'north': DEM_N},
               'width': OW, 'height': OH, 'cellSizeM': [round(dxm, 2), round(dym, 2)],
               'classes': [{'min': c[0], 'max': c[1], 'rgba': c[2], 'label': c[3], 'name': c[4]} for c in SLOPE_CLASSES],
               'areaPercent': hist,
               'source': 'AWS Terrain Tiles (Mapzen Terrarium, USGS 3DEP) z14'},
              open(os.path.join(OUT, 'bogus-slope-overlay.json'), 'w'), indent=1)

    # compact DEM json (runtime lookup + bundled terrain mesh)
    DW = 480
    DH = int(round(DW * OH / OW))
    lo_e = geo_grid(m, x0, y0, DW, DH)
    lo_s, ldx, ldy = slope_deg(smooth(lo_e, 1), DW, DH)
    off = math.floor(lo_e.min()) - 5
    e16 = np.clip(np.round((lo_e - off) * 10), 0, 65535).astype('<u2')
    s8 = np.clip(np.round(lo_s * 2), 0, 255).astype(np.uint8)
    dem = {
        'bounds': {'west': DEM_W, 'south': DEM_S, 'east': DEM_E, 'north': DEM_N},
        'width': DW, 'height': DH, 'rowOrder': 'north-to-south', 'cellSizeM': [round(ldx, 2), round(ldy, 2)],
        'elevation': {'encoding': 'uint16le-base64', 'offsetM': off, 'scale': 0.1, 'data': base64.b64encode(e16.tobytes()).decode()},
        'slope': {'encoding': 'uint8-base64', 'scale': 0.5, 'data': base64.b64encode(s8.tobytes()).decode()},
        'minElevM': round(float(lo_e.min()), 1), 'maxElevM': round(float(lo_e.max()), 1),
        'source': 'AWS Terrain Tiles (Mapzen Terrarium, USGS 3DEP) z14, resampled',
    }
    json.dump(dem, open(os.path.join(OUT, 'bogus-dem.json'), 'w'), separators=(',', ':'))
    print(f'DEM json {DW}x{DH} cell {ldx:.1f}x{ldy:.1f} m')

    # ---- trails
    trails = []
    for w in ways:
        t = w['tags']
        pt = t.get('piste:type')
        if not pt: continue
        coords = [nodes[n] for n in w['nodes'] if n in nodes]
        if len(coords) < 2: continue
        closed = w['nodes'][0] == w['nodes'][-1]
        is_area = closed and (t.get('area') == 'yes' or t.get('landuse') or pt == 'downhill' and t.get('area') != 'no' and len(coords) > 4 and 'Bowl' in (t.get('name') or ''))
        kind = 'snowshoe' if pt.startswith('hike') else pt
        props = {
            'id': f"way/{w['id']}", 'name': t.get('name') or t.get('piste:name') or '',
            'type': kind, 'difficulty': t.get('piste:difficulty', 'unknown'),
            'grooming': t.get('piste:grooming'), 'ref': t.get('piste:ref') or t.get('ref'),
            'area': bool(is_area), 'osm_nodes': None,
        }
        props.update(line_stats(coords, F))
        props.pop('osm_nodes')
        geom = {'type': 'Polygon', 'coordinates': [[list(map(lambda v: round(v, 6), c)) for c in coords]]} if is_area else \
               {'type': 'LineString', 'coordinates': [[round(c[0], 6), round(c[1], 6)] for c in coords]}
        trails.append({'type': 'Feature', 'properties': props, 'geometry': geom})
    trails.sort(key=lambda f: (f['properties']['type'], DIFF_RANK.get(f['properties']['difficulty'], 9), f['properties']['name']))
    json.dump({'type': 'FeatureCollection', 'name': 'Bogus Basin ski runs',
               'attribution': '© OpenStreetMap contributors (ODbL)', 'features': trails},
              open(os.path.join(OUT, 'bogus-trails.geojson'), 'w'), separators=(',', ':'))

    # ---- lifts
    lifts = []
    lift_ways = []
    for w in ways:
        t = w['tags']; a = t.get('aerialway')
        if not a or a in ('station', 'pylon'): continue
        coords = [nodes[n] for n in w['nodes'] if n in nodes]
        if len(coords) < 2: continue
        e0, e1 = F.elev(coords[0][1], coords[0][0]), F.elev(coords[-1][1], coords[-1][0])
        if e0 > e1: coords = coords[::-1]; e0, e1 = e1, e0
        L = sum(hav(p[1], p[0], q[1], q[0]) for p, q in zip(coords, coords[1:]))
        props = {'id': f"way/{w['id']}", 'name': t.get('name') or a.replace('_', ' ').title(), 'type': a,
                 'occupancy': t.get('aerialway:occupancy'), 'capacity': t.get('aerialway:capacity'),
                 'duration_min': t.get('aerialway:duration'), 'detachable': t.get('aerialway:detachable'),
                 'length_m': round(L, 1), 'length_mi': round(L / 1609.344, 2),
                 'bottom_elev_ft': round(e0 * 3.28084), 'top_elev_ft': round(e1 * 3.28084),
                 'vertical_ft': round((e1 - e0) * 3.28084),
                 'avg_slope_deg': round(math.degrees(math.atan((e1 - e0) / L)), 1) if L else 0}
        lifts.append({'type': 'Feature', 'properties': props,
                      'geometry': {'type': 'LineString', 'coordinates': [[round(c[0], 6), round(c[1], 6), round(F.elev(c[1], c[0]), 1)] for c in coords]}})
        lift_ways.append((props, coords, e0, e1))
    for e in osm['elements']:
        if e['type'] == 'node' and e.get('tags', {}).get('aerialway') == 'pylon':
            lifts.append({'type': 'Feature', 'properties': {'id': f"node/{e['id']}", 'type': 'pylon', 'name': '',
                                                            'ground_elev_m': round(F.elev(e['lat'], e['lon']), 1)},
                          'geometry': {'type': 'Point', 'coordinates': [round(e['lon'], 6), round(e['lat'], 6)]}})
    json.dump({'type': 'FeatureCollection', 'name': 'Bogus Basin lifts',
               'attribution': '© OpenStreetMap contributors (ODbL)', 'features': lifts},
              open(os.path.join(OUT, 'bogus-lifts.geojson'), 'w'), separators=(',', ':'))

    # ---- POIs
    pois = []
    def add_poi(name, kind, lon, lat, extra=None):
        p = {'name': name, 'kind': kind, 'elev_ft': round(F.elev(lat, lon) * 3.28084) if F.inside(lat, lon) else None}
        if extra: p.update(extra)
        pois.append({'type': 'Feature', 'properties': p, 'geometry': {'type': 'Point', 'coordinates': [round(lon, 6), round(lat, 6)]}})
    for e in osm['elements']:
        t = e.get('tags') or {}
        if e['type'] == 'node' and t.get('natural') == 'peak':
            add_poi(t.get('name', 'Peak'), 'peak', e['lon'], e['lat'], {'osm_ele_m': t.get('ele')})
        elif t.get('name') and (t.get('amenity') == 'restaurant' or t.get('tourism') in ('alpine_hut',) or 'Lodge' in t.get('name', '') or t.get('man_made') == 'tower' or 'Lookout' in t.get('name', '') or 'Base' in t.get('name', '')):
            if e['type'] == 'node':
                lon, lat = e['lon'], e['lat']
            else:
                cs = [nodes[n] for n in e.get('nodes', []) if n in nodes]
                if not cs: continue
                lon, lat = sum(c[0] for c in cs) / len(cs), sum(c[1] for c in cs) / len(cs)
            kind = 'lodge' if ('Lodge' in t['name'] or t.get('amenity') == 'restaurant') else 'landmark'
            add_poi(t['name'], kind, lon, lat)
    json.dump({'type': 'FeatureCollection', 'name': 'Bogus Basin points of interest',
               'attribution': '© OpenStreetMap contributors (ODbL)', 'features': pois},
              open(os.path.join(OUT, 'bogus-pois.geojson'), 'w'), indent=1)

    # ---- simulated routes via downhill-biased Dijkstra on the real trail graph
    adj = {}
    wayname = {}
    for w in ways:
        t = w['tags']
        if t.get('piste:type') != 'downhill': continue
        ids = [n for n in w['nodes'] if n in nodes]
        nm = t.get('name') or ''
        for a, b in zip(ids, ids[1:]):
            (lo1, la1), (lo2, la2) = nodes[a], nodes[b]
            d = hav(la1, lo1, la2, lo2)
            if d <= 0: continue
            ea, eb = F.elev(la1, lo1), F.elev(la2, lo2)
            for u, v, climb in ((a, b, eb - ea), (b, a, ea - eb)):
                adj.setdefault(u, []).append((v, d, climb, nm))
    def nearest(lon, lat):
        return min(adj, key=lambda n: hav(lat, lon, nodes[n][1], nodes[n][0]))
    def route(start, end, prefer):
        s, g = nearest(*start), nearest(*end)
        dist = {s: 0}; prev = {}; pq = [(0, s)]
        while pq:
            c, u = heapq.heappop(pq)
            if u == g: break
            if c > dist.get(u, 1e18): continue
            for v, d, climb, nm in adj.get(u, []):
                wgt = d * (1 + 25 * max(0, climb) / d)
                if any(p.lower() in nm.lower() for p in prefer): wgt *= 0.25
                elif not nm: wgt *= 1.4
                nc = c + wgt
                if nc < dist.get(v, 1e18):
                    dist[v] = nc; prev[v] = (u, nm); heapq.heappush(pq, (nc, v))
        if g not in prev and g != s: return None
        path, names, u = [g], [], g
        while u != s:
            u, nm = prev[u]
            path.append(u)
            if nm and (not names or names[-1] != nm): names.append(nm)
        path.reverse(); names.reverse()
        coords = densify([nodes[n] for n in path], 5)
        return coords, names
    lift_by = {p['name']: (c, e0, e1) for p, c, e0, e1 in lift_ways}
    def top(n): return lift_by[n][0][-1]
    def bot(n): return lift_by[n][0][0]
    specs = [
        ('deer-point-paradise', 'Deer Point → Paradise → Base', top('Deer Point Express #1'), bot('Deer Point Express #1'), ['Paradise']),
        ('deer-point-nighthawk', 'Deer Point → Night Hawk → Bitterroot', top('Deer Point Express #1'), bot('Bitteroot #5'), ['Night Hawk', 'Bitterroot']),
        ('superior-face', 'Superior → Superior run → Superior base', top('Superior Express #3'), bot('Superior Express #3'), ['Superior']),
        ('morning-star-cruise', 'Morning Star → Morning Star run', top('Morning Star Express Chair #2'), bot('Morning Star Express Chair #2'), ['Morning Star']),
    ]
    sims = []
    for sid, label, st, en, pref in specs:
        r = route(st, en, pref)
        if not r: print('no route', sid); continue
        coords, names = r
        el = [F.elev(c[1], c[0]) for c in coords]
        L = sum(hav(a[1], a[0], b[1], b[0]) for a, b in zip(coords, coords[1:]))
        main_runs = [n for n in names if 'Cat Track' not in n and 'Connector' not in n and 'Traverse' not in n][:3]
        label = label.split(' → ')[0] + ' → ' + ' → '.join(main_runs)
        sims.append({'id': sid, 'label': label, 'trails': names, 'length_m': round(L), 'vertical_ft': round((el[0] - el[-1]) * 3.28084),
                     'coords': [[round(c[0], 6), round(c[1], 6), round(e, 1)] for c, e in zip(coords, el)]})
        print(f'sim {sid}: {L/1609.344:.2f} mi, drop {(el[0]-el[-1])*3.28084:.0f} ft via {names}')
    json.dump({'routes': sims}, open(os.path.join(OUT, 'sim-routes.json'), 'w'), separators=(',', ':'))

    named = {f['properties']['name'] for f in trails if f['properties']['type'] == 'downhill' and f['properties']['name']}
    print(f"trails: {len(trails)} features ({sum(1 for f in trails if f['properties']['type']=='downhill')} downhill, {len(named)} unique named downhill runs)")
    print(f"lifts: {len(lift_ways)} lifts, {sum(1 for f in lifts if f['properties']['type']=='pylon')} towers; pois: {len(pois)}")
    print('slope area %:', hist)

if __name__ == '__main__':
    main()

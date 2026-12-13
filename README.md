# ⛷ Bogus Basin 3D — Ski Map & GPS Run Tracker

A mobile-first 3D ski map and run tracker for **Bogus Basin Mountain Recreation Area** (Boise, Idaho).

- **Real 3D mountain out of the box (no API key needed)**: real terrain from USGS 3DEP elevation (bundled for the resort, plus live AWS Terrain Tiles for the surroundings) with Esri World Imagery satellite draped on top.
- **Google Earth Photorealistic 3D Tiles**: optional. Paste your own Google Maps API key in Settings.
- **Real Bogus Basin data from OpenStreetMap**: 163 downhill run segments (107 named runs), plus nordic, snowshoe and uphill routes; 11 lifts (7 chairs + 4 carpets) with 84 towers; peaks and lodges.
- **Slope-angle overlay** computed from the real DEM: < 15° green, 15–25° blue, 25–30° yellow, 30–35° orange, 35–45° red, > 45° purple. Has an opacity slider, and you can tap a legend row to show only that slope band.
- **Live GPS**: a pulsing skier beacon with a heading arrow and a Follow-Me 3D chase cam. The HUD shows speed, max speed, elevation, local slope angle, vertical, distance and time.
- **Run recorder**: Record, Pause and Save. Your track is drawn on the mountain and colored by speed (blue < 15, cyan 15–25, yellow 25–35, orange 35–45, red 45+ mph).
- **Run history** is stored on your phone. Tap a run to see its track in 3D, its stats and a speed/elevation chart. You can export a **.gpx** or delete the run.
- **Simulate Ski Run** sends a physics-based skier down a real Bogus Basin trail, so you can test the tracking, colored track, slope readout and saving from your couch.
- **Tap any run or lift** to see its difficulty, length, vertical, and average and max slope angle (from the DEM). Tap bare terrain to see the elevation and slope angle at that spot.
- **Camera presets**: Full Mountain, Deer Point, Superior, Pine Creek, Morning Star, Showcase, Base Lodge.
- **Layer panel**: switch between Google 3D and Satellite 3D, toggle the slope overlay, filter trails by difficulty, show lifts and places, and set vertical exaggeration from 1× to 3×.
- **Installable PWA**: add it to your home screen. It caches the app, the resort data and recently viewed tiles.

## Open the live app

After the repo is pushed and GitHub Pages is enabled, the app lives at:

```
https://<your-github-username>.github.io/<repo-name>/
```

One-time setup in GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**. After that, every push to `main` builds and deploys automatically (`.github/workflows/deploy.yml`).

## Optional: Google Earth Photorealistic 3D Tiles

1. Go to the [Google Cloud console](https://console.cloud.google.com/) and create (or pick) a project. Enable billing; the free monthly usage covers personal use.
2. Enable the **Map Tiles API** under *APIs & Services → Library*.
3. Under *APIs & Services → Credentials*, create an **API key**. We recommend restricting it to the Map Tiles API and to your Pages URL (HTTP referrer `https://<user>.github.io/*`).
4. In the app, tap ⚙️ **Settings**, paste the key and tap **Save & use Google 3D**.

The key stays only in your browser's `localStorage` on that device. It is never committed to the repo or sent anywhere except Google. Switch back to **Satellite 3D** any time in 🗺️ Layers. The slope-angle overlay drapes on Satellite 3D terrain.

## Add to your phone's home screen

- **iPhone (Safari)**: open the URL, tap **Share** and then **Add to Home Screen**.
- **Android (Chrome)**: open the URL, tap **⋮** and then **Install app** (or **Add to Home screen**).

Launch it from the icon to get full-screen mode. Allow **Location** ("While Using the App") for GPS. For recording, keep the app open; the "Keep screen awake" setting is on by default.

## Using it on the mountain

- 📍 **GPS** starts live positioning. When you're on the mountain, Follow-Me turns on automatically.
- ⏺ **Record** starts a session (it also starts GPS if needed). Tap again to pause or resume.
- 💾 **Save** finishes the session and stores it in 📈 History.
- 🎿 **Simulate** runs a test descent. Pick the route and playback speed (1–8×) in Settings.

Phone browsers can pause GPS when the screen locks or the app is in the background, so keep the app in the foreground while you record.

## Develop

```bash
npm install
npm run dev          # local dev server
npm run build        # type-check + production build to dist/
npm run verify       # validate bundled GeoJSON / DEM / overlay assets
npm run build:data   # re-fetch OSM + DEM and rebuild public/data (python3 + numpy + Pillow)
```

Stack: Vite + TypeScript + CesiumJS (static assets copied by `vite-plugin-static-copy`, `base: './'`).

### Data files (`public/data`)

| File | What |
| --- | --- |
| `bogus-trails.geojson` | OSM runs with `difficulty`, `length_mi`, `vertical_ft`, `avg_slope_deg`, `max_slope_deg` |
| `bogus-lifts.geojson` | OSM lifts (bottom→top, with rise/length) and towers |
| `bogus-pois.geojson` | Peaks, lodges, landmarks |
| `bogus-dem.json` | 480×469 elevation + slope grid (~12.7 m cells, base64 uint16/uint8) |
| `bogus-slope-overlay.png/.json` | 1400×1368 slope-angle overlay (~4.4 m cells) with bounds and class legend |
| `sim-routes.json` | Simulated descents routed along the real trail network |

## Credits & disclaimer

Trails, lifts and places © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). Elevation: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (USGS 3DEP). Imagery © Esri, Maxar, Earthstar Geographics. Google Photorealistic 3D Tiles © Google.

This is not an official Bogus Basin product. The slope colors come from terrain data and are not an avalanche forecast. Always obey resort signage, closures and ski patrol.

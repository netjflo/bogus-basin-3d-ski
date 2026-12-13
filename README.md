# ⛷ Bogus Basin 3D — Ski Map & GPS Run Tracker

A mobile-first, Apple-Maps-style 3D ski map and GPS run tracker for **Bogus Basin Mountain Recreation Area** (Boise, Idaho).

- **Custom Three.js alpine terrain engine:** a 450k-triangle mesh built from the bundled USGS 3DEP elevation grid with 1.35× relief. The custom GLSL shader adds sunlit snow, glacial-blue ambient light, soft cast shadows and cavity AO, pine-forest tint (with ski runs kept clear), rock on cliffs, snow sparkle, and contour lines every 100 ft and 500 ft.
- **Map styles:** Winter 3D (default) and Satellite 3D (Esri imagery draped on the mesh). Earth 3D uses Google Photorealistic 3D Tiles; it only appears after you paste your own key, and the Cesium code it needs only loads when you pick Earth.
- **Lighting:** Daylight, Alpenglow and Night ski (the runs glow at night).
- **Slope-angle overlay, off by default:** computed per pixel on the GPU in 6 bands (<15°, 15–25°, 25–30°, 30–35°, 35–45°, >45°), with an opacity control and tap-to-isolate legend.
- **Raised run lines:** difficulty-colored lines that float just above the snow, outlined so they stand out (green, blue, black with a white outline, double black with a red outline).
- **3D chairlifts:** metal towers, sagging cables and moving chairs.
- **Labels:** only six collision-tested landmark labels show at overview zoom. Run and lift names appear when you zoom in. Tap a run, lift or terrain spot for a highlight and an info card.
- **Live GPS:** a glowing skier chevron with a pulse ring, a follow camera, and a live track colored by speed.
- **Recording and history:** Record, Pause and Save. Saved runs keep a speed/elevation chart, GPX export and delete.
- **Simulator:** 4 physics-based descents along real trails.
- **Clean glass UI:** thin-line SVG icons, a compact action bar, and live readouts that only appear while GPS, recording or a simulation is running. Installs as a home-screen web app.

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

Stack: Vite + TypeScript + Three.js (custom GLSL terrain, fat lines, bloom). CesiumJS is lazy-loaded only for Google Earth 3D mode (`vite-plugin-static-copy`, `base: './'`).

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

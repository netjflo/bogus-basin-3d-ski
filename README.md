# Bogus Basin 3D: Ski Map & GPS Run Tracker

A mobile-first 3D satellite ski map and GPS run tracker for **Bogus Basin** (Boise, Idaho), inspired by FATMAP / Strava 3D, onX Backcountry and Slopes.

Live: https://netjflo.github.io/bogus-basin-3d-ski/

- **MapLibre GL JS v5 3D terrain:** Esri World Imagery satellite draped over AWS Terrarium (USGS 3DEP) elevation at 1.35x relief, a GPU hillshade on top, sky and horizon fog, and terrain that runs all the way to the horizon. USGS Topo is available as a second basemap.
- **Native controls:** one finger pans, two fingers pinch, rotate and tilt. On desktop, right-drag or Ctrl-drag rotates and pitches. A compass resets north, and a 2D/3D button changes the tilt.
- **Trails and lifts drawn as vector layers:** the OpenStreetMap runs sit exactly on the imagery's ski cuts, in difficulty colors (green, blue, black with a white edge, double black with a crimson edge, dashed off-piste and Nordic). Lifts are crimson-and-white lines with tower dots.
- **Labels that never overlap:** collision-free symbol labels that the terrain hides when they fall behind it. Peaks, lodges and chair names show at overview zoom. Trail names appear along the lines from z14.5.
- **Slope-angle shading:** off by default. One tap on Slope turns it on with a 6-band legend.
- **Tap to inspect:** tap a run, lift or bare terrain to see its length, vertical drop, average and maximum slope, elevation and aspect.
- **Live GPS:** a pulsing puck with a heading cone and a Follow chase camera. Record, Pause and Save draw a glowing track colored by speed. A live HUD shows only while tracking.
- **Run history:** saved runs get a speed and elevation chart, a replay on the map, GPX export and delete.
- **Simulate:** physics-based descents along real trails, for testing from the couch.
- **Camera presets:** Full Mountain, Deer Point, Superior, Pine Creek, Morning Star, Showcase and Base Lodge.
- **Layers drawer:** turn each difficulty, lifts, labels, hillshade and slope opacity on or off, and adjust the 3D exaggeration.
- **Optional Google Earth Photorealistic 3D Tiles:** paste your own key in Settings. It is stored only on the device, and Cesium is lazy-loaded.
- **PWA:** add it to your home screen. Recently viewed tiles are cached.

## v4 terrain detail
- **USGS 3DEP 1 m lidar** (project NV_USFSR4_D23) resampled to Terrarium tiles bundled in `public/dem/`: z13–15 for the wider area, plus z16 (about 1.7 m per pixel) for the resort core. A small `bbdem://` protocol serves those tiles and falls back to AWS Terrarium everywhere else, with bilinear upsampling. Hillshade and 3D terrain both use it.
- **Blender 4.5 (Cycles) baked relief:** the lidar is built as a 6.6M-vertex mesh and rendered top-down in an orthographic Web Mercator view. There are two bakes: a low warm sun with cast shadows, and a sky-only ambient occlusion pass. Both are turned into multiply-style shadow/highlight overlays (`public/data/relief-*.webp`).
- **Sun slider (time of day):** moves the live hillshade direction and altitude, warms the light and sky, and crossfades the Blender sun bake.
- **Lidar contours:** 20 ft lines, with 100 ft index lines labeled in ft (`public/data/bogus-contours.geojson`). They fade in from about z14.
- Scripts to rebuild these are in `scripts/terrain/`: `dem.py`, `bake.py` (`blender -b -P`), `overlay.py` and `contours.py`.

Data: trails and lifts © OpenStreetMap contributors (ODbL). Elevation from USGS 3DEP via AWS Terrain Tiles. Imagery © Esri, Maxar, Earthstar Geographics. This is not an official Bogus Basin product.

`npm ci && npm run dev` · `npm run build` · pushing to `main` deploys to GitHub Pages.

## v5: tabletop focus, true-width runs, backcountry, accuracy audit
- **Tabletop focus.** The ski area boundary (runs and lifts buffered 70 m) gets a soft rim, and the land outside fades into a cool, darker haze. There is a reset button (cube icon), and the camera is bounded and has a zoom floor. You can turn the effect off under Layers > Tabletop focus.
- **True-width run ribbons.** Each run is drawn at its measured cut width with a crisp centreline. Toggle under Layers.
- **Trail lines checked against the cleared tree corridors** (canopy height model) and re-centred where they drifted. Report: docs-trail-audit-v5.md.
- **Names and difficulties cross-checked** against the official Bogus Basin trail list.
- **Backcountry / uphill routes** come from OpenStreetMap piste:type=skitour and are drawn as dashed orange lines with an out-of-bounds warning. Bogus Basin currently prohibits uphill traffic.
- The v4 state is kept on branch \`v4-backup\` and tag \`v4\`.

## v6: trail line cartography
- Line widths are set in screen pixels per zoom (12/14/16/18), interpolated linearly, and scaled by the camera tilt. MapLibre has no ['pitch'] expression, so applyLineScale() updates them in JS: top-down views use 90% of the width, and 60 degrees or more of tilt uses 100%. Lines no longer swell when you look straight down or zoom in close.
- The difficulty colours are slightly desaturated, and their casings are thin and semi-transparent, so the lines sit into the satellite imagery. Black and double-black runs get a light hairline that is quieter when zoomed out.
- The run-width ribbons are now a faint neutral snow tint that only appears from zoom 14 up, and fades further when looking straight down. They no longer cast a coloured halo.
- Lifts are a thinner crimson line with a soft white casing and smaller towers. The tabletop rim is quieter. The glow appears only on the selected run.
- v5 is kept on branch v5-backup and tag v5.

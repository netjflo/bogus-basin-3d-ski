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

Data: trails and lifts © OpenStreetMap contributors (ODbL). Elevation from USGS 3DEP via AWS Terrain Tiles. Imagery © Esri, Maxar, Earthstar Geographics. This is not an official Bogus Basin product.

`npm ci && npm run dev` · `npm run build` · pushing to `main` deploys to GitHub Pages.

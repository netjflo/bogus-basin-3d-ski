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

## v7: smooth run corridors and clean junctions
- **Smooth width model** (scripts/terrain/v7/widths.py). Each run gets one robust width: the median of its measured tree-cut widths. That width is clamped by class: cat tracks 6 to 9 m, groomed runs 14 to 30 m, bowls 20 to 40 m, parks 16 to 32 m. Along the run, the width may vary by only plus or minus 20%, is heavily smoothed (about 50 m), and can change by at most 1 m per 10 m of length. Free ends taper softly over 30 m. Where a wider run joins a narrower one, it eases down to the narrower width so no round cap pokes out.
- **Topology clean-up** (scripts/terrain/v7/topo.py). Duplicate and overlapping segments are removed, overshoots past junctions are trimmed, and tiny spurs are dropped. Endpoints within 10 to 12 m are snapped to a shared node or onto the host run. Same-name pieces are merged into continuous runs. Lines are smoothed (Gaussian about 24 m, then Chaikin) with their ends pinned. Each T-junction gets a Bezier fillet so runs merge tangentially.
- **Painted snow corridors.** Blender 4.5 renders a groomed-snow material over the 2 m lidar mesh, top-down and orthographic, with sun and sky light (snow_bake.py). snow_comp.py combines that render with a feathered alpha mask built from the same smoothed centrelines and width model, so the vector lines sit centred on the corridors. The output is data/run-snow.webp: 4453 x 3661 px at 1.6 m mercator (about 1.15 m ground) per pixel, about 320 KB. It replaces the vector ribbon fill and has a Layers toggle, "Painted run corridors".
- v6 is kept on branch v6-backup and tag v6.

## v9.3: speed pass (MapLibre 6.22) and cheap label hiding under panels
- **MapLibre GL JS 5.24.1 -> 6.22.0.** v6 replaces terrain picking's GPU readback with a CPU raycast, which removes the main-thread stalls on 3D terrain. Imports are namespace imports, the intro uses getCameraTargetElevation, marker images load through setMissingStyleImageResolver, and the Vite build copies maplibre-gl-worker.mjs and maplibre-gl-shared.mjs into assets/.
- **pixelRatio capped at 2** on very high-density screens.
- **GeoJSON sources maxzoom 14** (overzoomed above that).
- **Labels under UI panels hidden again, cheaply.** No idle trigger, never while moving, 250 ms settle, one queryRenderedFeatures per panel covering all label layers, at most 3 passes per settle. About 5 lookups per pan (10 on the first settle), none while moving; v9.1 did 120-210 per gesture.
- **run-snow.webp capped at 4096 px wide** (4453x3661 -> 4096x3367) so older Android GPUs under MAX_TEXTURE_SIZE 4096 can load it. Same corner coordinates, so georeferencing is unchanged.
- Not applied (need approval): antialias off, pixelRatio below 2, further image downscaling, hillshade removal, fadeDuration 0, blur cuts.

## v9.2: lag fix, snow paint restored, #91 Deer Point realigned
- **Lag.** Removed the v9.1 UI-chrome label hiding. After every settle it ran queryRenderedFeatures over each chrome rectangle on 7 label layers and rewrote their filters; with terrain on, those queries read back the terrain coordinate buffer from the GPU (readPixels), and one CPU profile of a pan on a 4x-throttled mobile viewport showed about 13.9k samples there versus about 80 in v8. Labels can now sit under panels again, as in v8. Also removed the v9 frost-grain overlay (a mix-blend-mode layer on every glass panel).
- **Snow paint.** Restored the v7 corridor strength (SNOW_DIM 1, no brightness cap). v8's 40% dimming plus the 0.84 brightness cap made the painted corridors read as grey and, on narrow runs, as missing.
- **#91 Deer Point.** Moved onto the graded road cut visible in the lidar hillshade and satellite imagery. It passes through 43.75906, -116.09094 (within 0.2 m). It still starts at its junction with #144 Cabin Traverse and now ends where the cut meets Nugget Cat Track, instead of at Alpine. The snow mask, ribbon and routing graph were rebuilt for the new line.

## v9: quieter labels, custom markers, opening flyover

- Lodge and lift labels redesigned: the dark pill tags are gone. Lodges and summits use small warm-white glyphs with haloed Regular type; lift names are set in small tracked capitals along the lift line in flat views and at the top terminal when tilted. Labels fade in by zoom, keep collision and terrain occlusion, and stay tappable (lodges and summits open a place card with Directions).
- Custom marker set in public/markers/ (1x, 2x, 3x): lodge, summit, lift top and base terminals, route start and end, you-are-here, and a Blender-rendered meet-up pin. Sources and scripts are in scripts/design/.
- Opening flyover: one gentle camera move of about 5 seconds into the Full Mountain view, once per day. A small "Don't show again" checkbox and Skip sit above the dock while it plays; any tap, drag or scroll on the map ends it. Checking the box turns it off for good, and Settings > Opening flyover turns it back on. Skipped for reduced-motion users.
- Motion: route draw-on animation, cards scale in from the tap point, light haptics on touch devices.
- Speed: contour lines (2.1 MB) load after the first view is up; critical data files are preloaded.

## v8: friends, directions, live conditions, new UI
- **Quieter snow paint.** The Blender run corridors are about 40% less opaque than v7 and capped at 84% brightness, so they read as groomed snow inside the satellite imagery instead of white stripes. Black runs keep their white hairline casing and stay legible. This is a paint change only (`SNOW_DIM` and `raster-brightness-max` in src/map.ts); the bake itself is unchanged.
- **Directions** (src/router.ts, data/bogus-graph.json built by scripts/terrain/v8/graph.py). The v7 trail topology becomes a routable graph: run pieces point downhill (direction from the 2 m lidar DEM; near-flat traverses within 3 m of elevation change work both ways), lifts point uphill, lift terminals link to runs within 60 m, lodges link to runs within 160 m. 292 nodes and 578 edges. Nordic, snowshoe, skin-track and backcountry lines are never routed, and no link is added that is not in the data. Pick a run, lift, lodge, friend, meet-up pin or a dropped pin. Start from GPS, the base lodge, or a point on the map. Comfort settings (greens only, up to blue, up to black, expert), open terrain only (from the live report), avoid parks. You get a highlighted path plus step-by-step text ("Ride Deer Point Express, take Upper Ridge, turn right onto ...") and a time estimate. When the only route breaks a preference, the app says so instead of hiding it.
- **Friend groups** (src/groups.ts, src/features.ts, database.rules.json). Start a group to get a 6-character code and a QR code; friends scan it or type the code. Each person picks a name and colour. Live dots move smoothly and have an accuracy halo, a "last seen" time and a stale state. Tap a friend to fly to them and get a route. Groups can share one meet-up pin. Location sharing is opt-in: on/off, for 1 hour, 3 hours or the rest of the day, and it stops automatically. To save battery, updates are sent at most every 8 s while moving and every 45 s while still, and pause while the app is in the background. Sharing only works inside the resort area (enforced in the database rules as well). Backend: Firebase Realtime Database with anonymous sign-in (free plan) behind a small adapter. The rules scope everything to a group, expire groups within 24 h, validate every field, and make it impossible to list groups. `?groups=mock` runs the same UI on a local BroadcastChannel backend for testing.
- **Live mountain conditions** (src/conditions.ts). Open-Meteo model nowcast for the summit and base: temperature, feels-like, wind and gusts, 24 h snowfall, a 10-hour strip, sunrise and sunset with daylight left, and a gust warning. Shown as a pill under the header and in the Conditions sheet.
- **Lift and run status** (scripts/fetch-status.mjs). The Pages workflow reads Bogus Basin's published lift and trail report during each build, and re-runs about every 20 minutes from 7 AM to 10 PM MST. Lift and run cards show Open or Closed (and grooming), and routing can stay on open terrain. The source and check time are always shown. If the report cannot be read, the app says "unavailable" and never guesses.
- **Day stats.** The Runs sheet opens with today's vertical, distance, top speed, sessions, time and season vertical, counted from your real recordings only (simulations are excluded).
- **UI.** Frosted panels with spring motion, draggable native-style bottom sheets on phones (drag down to dismiss; directions settle into a peek view so the route stays visible), a new dock (Locate, Record, Directions, Friends), slope shading moved to the right rail (still off by default), Simulate moved to Settings, and a unified thin-stroke icon set.

### Friend groups setup (one time, free)
1. Go to https://console.firebase.google.com, create a project (Analytics not needed), and add a **Web app**. Copy its config.
2. **Build > Authentication > Get started > Sign-in method > Anonymous > Enable.**
3. **Build > Realtime Database > Create database** (United States, start in *locked mode*). Open the **Rules** tab, paste the contents of `database.rules.json`, and click Publish.
4. Paste the web config values (apiKey, authDomain, databaseURL, projectId, appId) into `public/firebase-config.json` and push. Until then the Friends panel shows a preview notice and nothing is sent anywhere.


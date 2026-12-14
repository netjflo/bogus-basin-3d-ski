# Bogus Basin v5 trail accuracy audit

Generated 2026-12-13 (America/Denver). Per-segment data: `v5-trail-audit.csv`. Visual check: `v5-trail-snap-before-after.png`.

## Method
1. **Canopy source.** I couldn't download the USGS 3DEP lidar point cloud (LPC) for this tile: the rockyweb downloads failed, the prd-tnm S3 copies returned 404, and the EPT bucket has no Bogus coverage. Instead I used **Meta/WRI High Resolution Canopy Height** (about 1.2 m, made from imagery and trained on lidar), tile 021233030. **This is not a lidar first-return surface.** It is the best openly available stand-in. The bare-earth terrain is still the USGS 3DEP 1 m lidar DEM.
2. **Corridor detection.** I median-filtered the canopy grid (5 px) and counted anything under 3 m tall as open. Every 5 m along each downhill run, I scanned ±50 m perpendicular to the line to find the tree edges on each side. Offset is the distance from the line to the centre of the cut; width is the distance between the two edges.
3. **Snapping.** I snapped a run only if it was not a catwalk or traverse, at least 35% of its samples found a corridor, and its mean offset was over 3 m. Offsets were smoothed over 7 samples and tapered to 0 within 30 m of each end, so junctions don't move, and capped at ±25 m. A result was rejected if it scored worse than the original. All runs were then densified at 4 m with a centripetal Catmull-Rom spline, which passes through the original vertices.
4. **Backup.** The original OSM lines are at `public/data/bogus-trails.osm-original.geojson` in the repo and at `/workspace/bogus-v4-work/trails_before_v5.geojson`.

## Results (156 downhill segments; 126 had a measurable corridor)
| Metric | Before | After |
|---|---|---|
| Mean offset from corridor centre | 7.5 m | 6.5 m |
| Segments with mean offset > 5 m | 109 | 86 |
| Segments with mean offset > 10 m | 16 | 16 |
| % of run length inside a cleared corridor (length-weighted) | 92.8% | 93.8% |
| Segments with < 80% inside | 17 | 12 |

38 segments were snapped: #142 Sunshine; (unnamed); ACL Ridge; Bear Paw; Corn Patch; Easy Way Down; Eureka; Good Enough; Liberty; Lightning; Lower Nugget; Lower Paradise; Lucky Friday; Mary's Ridge; Morning Star; Mother Lode; Nitro; Second Chance; Shindig; Sleepy Hollow; Smuggler; Snoozer; Strawberry Fields; Upper Nugget; Wake Up Jim; Waterfall; Widowmaker; Wildcat.

The CSV uses the OSM names from before the official renames, so for example "Mother Lode" in the CSV is "Motherlode" in the app.

**What this means.** The OSM lines almost always sit inside the cut but run a few metres off-centre. The worst cases are Stump Bowl (about 16.5 m off-centre but 100% inside, because it is a wide bowl) and Waterfall (43% inside before snapping; it runs through gladed or patchy trees). Wake Up Jim and Waterfall sit in patchy, gladed canopy, so their snapped curves follow tree gaps and should be checked by eye on the mountain.

## Official trail-map cross-check (bogusbasin.org trail status data, 99 trails)
- **Renamed to match the official list:** Buttercup → Buttercup Trail, Explorer Park → Explorer Terrain Park, Ida Bell → Ida Belle, Lu Lu → Lulu, Mother Lode → Motherlode, Nugget Bowls / Emory's Bowls → Nugget Bowls, Up Hill Skin Track → Uphill Skin Track.
- **Difficulty changed to match the official rating:** B-3 intermediate → advanced; Lightning expert → advanced.
- **On the official list but missing or not separate in OSM (not added because I couldn't place them with confidence):** Upper Superior, Upper Triumph and Lower Triumph (OSM has one "Triumph"), Sunshine Cat Track (probably OSM "#142 Sunshine"), Backside Uphill Access, Shaker Ridge Upper/Middle/Lower Terrain Parks, Playground Terrain Park, Lower Shaker Terrain Park.
- **In OSM but not on the official list:** #142 Sunshine, #144 Cabin Traverse, #91 Deer Point, ACL Ridge, B-4, Lower Wildcat Cutoff, Main Park, Mike's Mambo, Parking Access, Strawberry Fields, The Face, The Triangle, To Superior, Triumph, Troll Haven, Waterfall, Wildcat Cat Track.
- The official map was used only as a reference. Its image is not shown in the app.

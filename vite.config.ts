import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';

const cesiumBuild = 'node_modules/cesium/Build/Cesium';

// base './' so the build works from any GitHub Pages sub-path (https://<user>.github.io/<repo>/)
export default defineConfig({
  base: './',
  plugins: [
    viteStaticCopy({
      targets: [
        // MapLibre GL v6 loads its worker as a real URL (assets/maplibre-gl-worker.mjs imports ./maplibre-gl-shared.mjs)
        { src: 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', dest: 'assets', rename: { stripBase: true } },
        { src: 'node_modules/maplibre-gl/dist/maplibre-gl-shared.mjs', dest: 'assets', rename: { stripBase: true } },
        { src: `${cesiumBuild}/Workers`, dest: 'cesium', rename: { stripBase: 4 } },
        { src: `${cesiumBuild}/ThirdParty`, dest: 'cesium', rename: { stripBase: 4 } },
        { src: `${cesiumBuild}/Assets`, dest: 'cesium', rename: { stripBase: 4 } },
        { src: `${cesiumBuild}/Widgets`, dest: 'cesium', rename: { stripBase: 4 } },
      ],
    }),
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 6000 },
});

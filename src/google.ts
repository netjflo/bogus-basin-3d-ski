// Google Earth Photorealistic 3D Tiles mode. Lazy-loaded: Cesium is only downloaded when this mode is chosen.
import 'cesium/Build/Cesium/Widgets/widgets.css';
import * as Cesium from 'cesium';

const COLORS: Record<string, string> = { novice: '#22c55e', easy: '#22c55e', intermediate: '#38bdf8', advanced: '#111827', expert: '#ef4444', freeride: '#f59e0b' };

export interface GoogleView { setSkier(lat: number, lon: number): void; destroy(): void }

export async function createGoogleView(container: HTMLElement, key: string, trails: any, center: [number, number]): Promise<GoogleView> {
  const viewer = new Cesium.Viewer(container, {
    baseLayer: false, animation: false, timeline: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
    navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
  });
  viewer.scene.globe.show = false;
  if (viewer.scene.skyAtmosphere) viewer.scene.skyAtmosphere.show = true;
  const tiles = await Cesium.createGooglePhotorealistic3DTileset({ key }, { maximumScreenSpaceError: 10 });
  viewer.scene.primitives.add(tiles);
  for (const f of trails.features) {
    const p = f.properties; if (p.type !== 'downhill' || f.geometry.type !== 'LineString') continue;
    const c = Cesium.Color.fromCssColorString(COLORS[p.difficulty] || '#38bdf8');
    viewer.entities.add({ polyline: { positions: Cesium.Cartesian3.fromDegreesArray(f.geometry.coordinates.flat()), clampToGround: true, width: 4,
      material: new Cesium.PolylineOutlineMaterialProperty({ color: c, outlineColor: p.difficulty === 'advanced' || p.difficulty === 'expert' ? Cesium.Color.WHITE : Cesium.Color.BLACK.withAlpha(0.6), outlineWidth: 1.5 }) } });
  }
  const skier = viewer.entities.add({ position: Cesium.Cartesian3.fromDegrees(center[1], center[0]), show: false,
    point: { pixelSize: 16, color: Cesium.Color.fromCssColorString('#38bdf8'), outlineColor: Cesium.Color.WHITE, outlineWidth: 3, heightReference: Cesium.HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
  viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(Cesium.Cartesian3.fromDegrees(center[1], center[0], 1950), 1), { offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(345), Cesium.Math.toRadians(-28), 6000), duration: 0 });
  return {
    setSkier(lat, lon) { skier.show = true; skier.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(lon, lat)); },
    destroy() { viewer.destroy(); },
  };
}

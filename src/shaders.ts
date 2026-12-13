export const TERRAIN_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aElev;
attribute float aSlope;
attribute float aAO;
attribute float aShadow;
varying vec3 vWorld;
varying vec3 vN;
varying float vElev;
varying float vSlope;
varying float vAO;
varying float vShadow;
varying vec2 vUv;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vElev = aElev; vSlope = aSlope; vAO = aAO; vShadow = aShadow; vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}
`;

export const TERRAIN_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunI;
uniform vec3 uSkyAmb; uniform vec3 uGroundAmb; uniform vec3 uFogColor; uniform float uFogDensity;
uniform sampler2D uRuns; uniform sampler2D uSat; uniform float uSatOn;
uniform float uSlopeOn; uniform float uSlopeOpacity; uniform float uIsolate; uniform float uContour;
uniform float uNight; uniform vec3 uRunGlow; uniform float uAlpenglow; uniform float uTime;
varying vec3 vWorld; varying vec3 vN; varying float vElev; varying float vSlope; varying float vAO; varying float vShadow; varying vec2 vUv;

float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }

vec3 bandColor(float b) {
  if (b < 0.5) return vec3(0.13, 0.75, 0.42);
  if (b < 1.5) return vec3(0.12, 0.48, 1.0);
  if (b < 2.5) return vec3(1.0, 0.86, 0.1);
  if (b < 3.5) return vec3(1.0, 0.5, 0.06);
  if (b < 4.5) return vec3(0.95, 0.1, 0.12);
  return vec3(0.78, 0.15, 0.95);
}
float bandOf(float s) { return s < 15.0 ? 0.0 : s < 25.0 ? 1.0 : s < 30.0 ? 2.0 : s < 35.0 ? 3.0 : s < 45.0 ? 4.0 : 5.0; }

void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  vec2 xz = vWorld.xz;
  float n1 = fbm(xz * 0.011);
  float n2 = fbm(xz * 0.09);
  float run = texture2D(uRuns, vUv).r;
  float slope = vSlope;

  // micro-relief: perturb normal with snow wind-ripples so slopes read as real snow, not plastic
  vec2 e = vec2(1.5, 0.0);
  float hx = fbm((xz + e.xy) * 0.07) - fbm((xz - e.xy) * 0.07);
  float hz = fbm((xz + e.yx) * 0.07) - fbm((xz - e.yx) * 0.07);
  N = normalize(N + vec3(-hx, 0.0, -hz) * 0.35);

  // forest: denser lower + on north aspects, broken by noise, cleared on ski runs, absent on cliffs
  float northness = clamp(-N.z * 1.4 + 0.25, 0.0, 1.0);
  float forest = smoothstep(2240.0, 1780.0, vElev) * (0.5 + 0.5 * northness);
  forest *= smoothstep(0.38, 0.62, n1 + 0.22 * northness);
  forest *= 1.0 - smoothstep(0.12, 0.55, run);
  forest *= 1.0 - smoothstep(33.0, 42.0, slope);
  float crowns = smoothstep(0.35, 0.8, vnoise(xz * 0.22)) * 0.75 + 0.25 * vnoise(xz * 0.6);

  vec3 snow = vec3(0.90, 0.935, 0.975) * (0.965 + 0.05 * n2);
  vec3 canopy = mix(vec3(0.025, 0.06, 0.045), vec3(0.34, 0.4, 0.4), 0.32 * (1.0 - crowns));
  vec3 rock = mix(vec3(0.16, 0.17, 0.2), vec3(0.32, 0.33, 0.36), n2);
  float rockAmt = smoothstep(37.0, 47.0, slope + (n1 - 0.5) * 8.0);

  vec3 albedo = mix(snow, canopy, forest * 0.93);
  albedo = mix(albedo, rock, rockAmt * 0.9);
  albedo = mix(albedo, vec3(0.97, 0.985, 1.0), run * 0.5 * (1.0 - rockAmt));
  float sat = 0.0;
  if (uSatOn > 0.5) { albedo = texture2D(uSat, vUv).rgb * 1.15; sat = 1.0; }

  // lighting: sun + glacial-blue hemisphere ambient, AO, soft cast shadows
  float ndl = max(dot(N, uSunDir), 0.0);
  float sh = mix(0.0, 1.0, vShadow);
  vec3 hemi = mix(uGroundAmb, uSkyAmb, N.y * 0.5 + 0.5);
  vec3 col = albedo * (uSunColor * uSunI * ndl * sh + hemi * vAO * 1.05);

  // snow sparkle + soft specular sheen
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 H = normalize(uSunDir + V);
  float nh = max(dot(N, H), 0.0);
  float snowy = (1.0 - forest) * (1.0 - rockAmt) * (1.0 - sat);
  col += uSunColor * uSunI * snowy * sh * (pow(nh, 48.0) * 0.12);
  float glint = step(0.992, h21(floor(xz * 1.7) + floor(uTime * 0.0))) * pow(nh, 6.0);
  col += uSunColor * glint * snowy * sh * 1.4 * clamp(1.0 - length(cameraPosition - vWorld) / 2500.0, 0.0, 1.0);

  // night skiing: lit runs glow warm
  col += uRunGlow * run * uNight * (0.55 + 0.25 * n2) * (1.0 - rockAmt);
  col += uRunGlow * smoothstep(0.6, 1.0, run) * uNight * 0.25;

  // alpenglow on high sunlit faces
  col += uAlpenglow * vec3(1.0, 0.32, 0.42) * ndl * sh * smoothstep(1850.0, 2300.0, vElev) * 0.35 * snowy;

  // GPU slope-angle overlay (true DEM slope, smooth per-pixel)
  if (uSlopeOn > 0.5) {
    float b = bandOf(slope);
    float show = (uIsolate < -0.5 || abs(b - uIsolate) < 0.5) ? 1.0 : 0.0;
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 tint = bandColor(b) * (0.25 + 1.05 * clamp(lum * 1.3, 0.0, 1.2)) + bandColor(b) * 0.06;
    float a = uSlopeOpacity * show * (b < 0.5 ? 0.45 : 1.0);
    // crisp band borders
    float edges = 0.0;
    float w = fwidth(slope);
    for (int i = 0; i < 5; i++) { float th = i == 0 ? 15.0 : i == 1 ? 25.0 : i == 2 ? 30.0 : i == 3 ? 35.0 : 45.0; edges = max(edges, 1.0 - smoothstep(0.0, w * 1.2, abs(slope - th))); }
    col = mix(col, tint, a);
    col = mix(col, col * 0.55, edges * a * 0.5);
  }

  // GPU contour lines, anti-aliased with fwidth
  if (uContour > 0.0) {
    float ft = vElev * 3.28084;
    float f1 = ft / 100.0; float w1 = fwidth(f1);
    float l1 = 1.0 - smoothstep(0.0, w1 * 1.1, abs(fract(f1 + 0.5) - 0.5));
    float f5 = ft / 500.0; float w5 = fwidth(f5);
    float l5 = 1.0 - smoothstep(0.0, w5 * 1.5, abs(fract(f5 + 0.5) - 0.5));
    float fade1 = clamp(1.0 - w1 * 5.0, 0.0, 1.0);
    float fade5 = clamp(1.0 - w5 * 5.0, 0.0, 1.0);
    vec3 ice = mix(vec3(0.20, 0.42, 0.62), vec3(0.45, 0.7, 1.0), uNight);
    col = mix(col, ice * (0.6 + 0.6 * uSunI / 3.0), l1 * 0.22 * fade1 * uContour * (1.0 - forest * 0.5));
    col = mix(col, ice * (0.5 + 0.5 * uSunI / 3.0), l5 * 0.45 * fade5 * uContour);
  }

  // aerial perspective / alpine mist
  float d = length(cameraPosition - vWorld);
  float fog = 1.0 - exp(-pow(d * uFogDensity, 1.5));
  float mist = smoothstep(500.0, -150.0, vWorld.y) * 0.18 * (1.0 - uNight);
  col = mix(col, uFogColor, clamp(fog + mist, 0.0, 0.92));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vDir = normalize(wp.xyz - cameraPosition); gl_Position = projectionMatrix * viewMatrix * wp; gl_Position.z = gl_Position.w * 0.99999; }
`;

export const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uNight;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float t = clamp(d.y, -0.2, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(max(t, 0.0), 0.45));
  col = mix(col, uHorizon * 0.85, smoothstep(0.0, -0.2, t));
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sd, 900.0) * 6.0 * (1.0 - uNight * 0.6) + pow(sd, 12.0) * 0.25 * (1.0 - uNight * 0.8));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

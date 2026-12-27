/** One planet: land in tiles that sharpen as you come near, sea, ice, clouds and air. */
import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, CircleGeometry, Color, CustomBlending, DoubleSide, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  Points, Scene, ShaderMaterial, Sphere, SphereGeometry, Vector3, type IUniform,
} from "three";
import type { Appearance } from "./appearance.ts";
import { length, scale, unit, type Vec } from "./coordinates.ts";
import type { Quality } from "./quality.ts";
import { AIR, CLOUDS, LAND, NOISE, VEIL } from "./shaders.ts";
import { beyondHorizon, childrenOf, landHeight, needsSplit, OCTAVES, seaLevel, tileKey, tilePoint, tileSize, type Tile } from "./terrain.ts";

const GRID = 32;
/** Seconds in which a new tile grows from its parent's shape into its own. */
const GROWTH = 0.6;
/** Seconds an unused tile is kept. */
const KEEP = 8;

const SURFACE_VERTEX = /* glsl */ `
attribute vec3 morph;
attribute vec2 sink;
uniform vec3 uCentre, uNear;
uniform float uGrown, uUnder;
varying vec3 vLocal, vNear;
void main() {
  vec3 p = position + morph * (1.0 - uGrown);
  // Seen from under the surface, the sea floor takes the place of the sea.
  p -= normalize(uCentre + p) * (sink.x + sink.y * (1.0 - uGrown)) * uUnder;
  vLocal = uCentre + p;
  vNear = uNear + p * 1000.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const WAVES = /* glsl */ `
/** Waves of 15 m down to half a metre. Whole numbers of them fit into 1024 m, so tiles join. */
vec3 waves(vec3 metres, vec3 up, float pixel) {
  vec3 chop = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float f = float(i), many = floor(70.0 * pow(1.95, f)), a = f * 2.4 + 0.5;
    vec3 k = floor(many * vec3(cos(a), sin(a * 1.7), sin(a))) * 0.00613592;
    chop += clamp(1.4 - pixel * length(k), 0.0, 1.0) * 0.05 * normalize(k) * cos(dot(metres, k) + 3.0 * f + uTime * sqrt(9.8 * length(k)));
  }
  return chop - up * dot(chop, up);
}`;

const SURFACE_FRAGMENT = /* glsl */ `
precision highp int;
${NOISE}${LAND}${AIR}${CLOUDS}${VEIL}
uniform vec3 uEye, uEyeNear, uTemperature, uLife, uLifeColour, uLowland, uHighland;
uniform vec3 uShallow, uAbyss, uSeaGlow, uMurk, uIce, uFog, uUp;
uniform vec3 uAura;
uniform float uGlitter, uFreezing, uUnder, uDeep, uLamp;
uniform float uSea, uWater, uRelief, uCratered, uBoiling, uLava, uGravity, uGlow;
uniform int uOctaves;
varying vec3 vLocal, vNear;
${WAVES}
float zone(vec3 z, float lat) { return mix(mix(z.x, z.y, smoothstep(0.12, 0.62, lat)), z.z, smoothstep(0.58, 0.95, lat)); }
void main() {
  vec3 up = normalize(vLocal), ray = (vNear - uEyeNear) / 1000.0; // In metres: km from the centre are too coarse close by.
  float far = length(ray); ray /= far;
  float pixel = sqrt(length(dFdx(vNear)) * length(dFdy(vNear)) + 1e-9) / (1000.0 * uRadius);
  vec4 l = land(up, uSeed, uCratered, pixel, uOctaves);
  float above = (l.x - max(uSea, -0.55)) * uRelief;
  bool under = uUnder > 0.5, basin = l.x < uSea && !under;
  float blotch = fbm(up * 5.0, uSeed + 300u, 4), fine = fbm(up * 60.0, uSeed + 310u, 3) * clamp(2.0 - 300.0 * pixel, 0.0, 1.0);
  // Stones and stains, only where a pixel is small enough to show them.
  float grit = 0.0, gf = 900.0;
  for (int i = 0; i < 5; i++) {
    float w = clamp(2.0 - 3.0 * gf * pixel, 0.0, 1.0);
    if (w <= 0.0) break;
    grit += w * noise3(up * gf, uSeed + 312u + uint(i)) * 0.4; gf *= 3.3;
  }
  float lat = abs(up.y) + 0.20 * blotch + 0.05 * fine;
  float t = zone(uTemperature, lat) - 6.5 * uGravity * clamp(above, 0.0, 12.0) + 9.0 * blotch;

  // Slopes are drawn steeper than they are from afar, where true relief would be invisible.
  vec3 slope = l.yzw - up * dot(l.yzw, up);
  float bump = uRelief / uRadius * mix(1.3, 7.0, smoothstep(0.02, 1.2, far / uRadius));
  vec3 n = normalize(up - slope * bump);
  float steep = 1.0 - clamp(dot(n, up), 0.0, 1.0);

  float high = smoothstep(-0.2, 0.7, above / uRelief + 0.25 * blotch);
  vec3 ground = mix(uLowland, uHighland, high) * (1.0 + 0.45 * blotch + 0.35 * fine + 0.55 * grit);
  ground = mix(ground, ground * vec3(0.62, 0.58, 0.56), smoothstep(0.05, 0.35, steep));
  float gloss = 0.0;
  vec3 molten = vec3(0.0);

  float living = zone(uLife, lat) * smoothstep(-6.0, 6.0, t) * (1.0 - smoothstep(0.5, 3.5, above + 2.0 * blotch)) * (1.0 - smoothstep(0.03, 0.2, steep));
  ground = mix(ground, uLifeColour * (1.0 + 0.6 * fine), clamp(living * (0.75 + 0.9 * blotch), 0.0, 0.9));

  if (under && l.x < uSea) ground = mix(ground, (uLowland * 0.8 + 0.12) * (1.0 + 0.3 * grit + 0.2 * fine), 0.65 * (1.0 - smoothstep(0.03, 0.25, steep)));
  float cold = smoothstep(1.0, -9.0, t);
  vec3 white = vec3(0.80, 0.86, 0.92);
  if (basin) {
    float depth = (uSea - l.x) * uRelief;
    if (t > uBoiling) ground = mix(uHighland, vec3(0.74, 0.70, 0.62), 0.6) * (1.0 + 0.3 * fine);
    else {
      vec3 sea = mix(uShallow, uAbyss, 1.0 - exp(-depth * 1.6));
      // Frozen sea: plates of ice, blue where they crack.
      float c1 = abs(noise3(up * 16.0 + 0.6 * blotch, uSeed + 320u)), c2 = abs(noise3(up * 47.0, uSeed + 321u));
      float crack = 1.0 - smoothstep(0.0, 0.05, c1) * smoothstep(0.0, 0.035 + 20.0 * pixel, c2 + 4.0 * pixel);
      vec3 ice = mix(uIce * (0.86 + 0.25 * blotch), uIce * vec3(0.2, 0.4, 0.5), 0.5 * crack);
      float frozen = smoothstep(0.25, 0.6, smoothstep(uFreezing + 3.0, uFreezing - 7.0, t) + 0.25 * fine);
      float hot = smoothstep(0.05, 0.3, uSeaGlow.r);
      molten = uSeaGlow * (1.0 - frozen);
      if (hot > 0.0) {
        // Molten rock: a dark skin in drifting plates, torn open in glowing lines.
        vec3 m = vNear + 6.0 * noised(vNear * 0.05, 909u).yzw;
        float cracks = 1.0 - smoothstep(0.0, 0.13, abs(noise3(m * 0.06 + uTime * 0.01, 905u)));
        cracks = max(cracks, 0.75 * (1.0 - smoothstep(0.0, 0.10, abs(noise3(m * 0.21 - uTime * 0.02, 906u)))));
        float near = clamp(1.6 - far * 0.8, 0.0, 1.0), heat = mix(0.3, 0.05 + cracks * cracks, near);
        molten *= mix(1.0, heat * 1.7, hot);
        sea *= mix(1.0, 0.45 + 0.4 * noise3(m * 0.8, 910u), hot * near);
      }
      ground = mix(sea, ice, frozen);
      gloss = (1.0 - frozen) * (1.0 - 0.9 * hot);
      float ripple = clamp(1.0 - pixel * uRadius * 2.0, 0.0, 1.0);
      vec3 w = noised(up * uRadius * 1.3 + uTime * 0.08, uSeed + 330u).yzw + 0.6 * noised(up * uRadius * 4.1 - uTime * 0.13, uSeed + 331u).yzw;
      vec3 chop = waves(vNear, up, pixel * uRadius * 1000.0) * (1.0 - 0.8 * smoothstep(0.05, 0.3, uSeaGlow.r));
      n = normalize(mix(up + 0.012 * ripple * w + chop, normalize(up - slope * bump * 0.12), frozen));
    }
  } else {
    // Little water means frost in patches instead of an ice cap.
    float frost = cold * smoothstep(0.62 - uWater * 1.1, 0.75 - uWater * 0.5, 0.5 + 0.8 * blotch + 0.5 * fine + 0.25 * cold - 0.8 * steep);
    ground = mix(ground, white * (0.95 + 0.2 * fine), clamp(frost, 0.0, 1.0));
  }

  // Underfoot: soil, gravel and pebbles, in metres. Counted from the tile, because km from the planet's
  // centre are too coarse for them.
  float close = (1.0 - smoothstep(0.1, 0.5, far)) * (1.0 - gloss);
  if (close > 0.0) {
    float w2 = 1.0 - smoothstep(0.03, 0.14, far), w3 = 1.0 - smoothstep(0.008, 0.04, far);
    vec4 g1 = noised(vNear * 0.55, 901u), g2 = noised(vNear * 2.7, 902u) * w2, g3 = noised(vNear * 13.0, 903u) * w3;
    vec4 stone = noised(vNear * 1.9, 904u) * w2;
    float pebble = smoothstep(0.42, 0.56, stone.x);
    ground *= 1.0 + close * (0.16 * g1.x + 0.20 * g2.x + 0.26 * g3.x);
    ground = mix(ground, mix(ground, vec3(dot(ground, vec3(0.33))), 0.5) * 1.35, pebble * close);
    vec3 tilt = 0.22 * g1.yzw + 0.16 * g2.yzw + 0.13 * g3.yzw + 0.55 * pebble * stone.yzw;
    n = normalize(n - close * 0.8 * (tilt - up * dot(tilt, up)));
  }

  float shadow = 1.0;
  float rise = dot(up, uSun);
  if (uCover > 0.01 && rise > -0.05)
    shadow = 1.0 - 0.72 * cloud(normalize(up + uSun * (uCloudHeight / uRadius) / max(0.12, rise)), max(3, uCloudOctaves - 2));
  vec3 sun = sunlightAt(vLocal) * uSunlight * shadow;
  float air = 1.0 - exp(-dot(uRayleigh, vec3(0.6)) * uScale);
  vec3 sky = uSunlight * mix(vec3(0.3), uRayleigh / (uRayleigh.b + 1e-5), 0.8) * smoothstep(-0.18, 0.5, rise) * air * 0.32;
  vec3 colour = ground * (sun * max(0.0, dot(n, uSun)) * smoothstep(-0.03, 0.03, rise) + sky + uGlow * 0.0025);
  if (gloss > 0.0) {
    vec3 hv = normalize(uSun - ray);
    float rough = mix(0.10, 0.22, clamp(pixel * 400.0, 0.0, 1.0)), a2 = rough * rough * rough * rough;
    float nh = max(0.0, dot(n, hv)), dd = nh * nh * (a2 - 1.0) + 1.0;
    float fresnel = 0.02 + 0.98 * power(1.0 - dot(-ray, n), 5.0);
    float spark = min(60.0, a2 / (3.14159 * dd * dd)) * 0.25 * (0.02 + 0.98 * power(1.0 - dot(hv, -ray), 5.0));
    colour = mix(colour, colour * (1.0 - fresnel) + sky * 2.2 * fresnel + sun * spark * smoothstep(-0.02, 0.1, rise), gloss);
  }
  float bare = basin ? 0.0 : 1.0 - clamp(living, 0.0, 0.8);
  if (uGlitter > 0.0 && bare > 0.0) {
    // Crystal faces, never smaller than a few pixels, each throwing the star back when it is turned right.
    float size = exp2(ceil(log2(max(0.06, pixel * uRadius * 4000.0))));
    vec4 f = noised(vNear / size, 911u);
    vec3 face = normalize(up * 0.8 + f.yzw * 1.05), hv = normalize(uSun - ray);
    vec3 fire = 0.6 + 0.4 * cos(6.283 * (f.x * 2.0 + vec3(0.0, 0.33, 0.67)));
    float glint = pow(max(0.0, dot(face, hv)), 90.0) * 7.0 + pow(max(0.0, dot(face, hv)), 12.0) * 0.35;
    colour += bare * uGlitter * (sun * glint * fire * smoothstep(-0.02, 0.08, rise) + sky * 1.6 * power(1.0 - max(0.0, dot(-ray, face)), 3.0));
  }
  if (uAura.g > 0.0) {
    float v = abs(noise3(up * 700.0 + fine, uSeed + 350u)) * clamp(1.5 - 1500.0 * pixel, 0.0, 1.0) + abs(blotch) * 0.9;
    float near = 1.0 - smoothstep(0.0, 0.16, abs(noise3(vNear * 0.09, 913u))) * clamp(1.6 - far * 1.5, 0.0, 1.0);
    colour += uAura * bare * (0.15 + near * smoothstep(0.55, 0.0, v)) * mix(0.5, 0.07, smoothstep(-0.12, 0.15, rise));
  }
  if (uLava > 0.01) {
    float v = abs(noise3(up * 9.0 + 0.8 * blotch, uSeed + 340u)) + 0.6 * abs(noise3(up * 31.0, uSeed + 341u));
    float heat = smoothstep(0.10 + pixel * 3.0, 0.0, v) * smoothstep(0.05, 0.5, blotch + uLava - 0.55);
    colour += vec3(1.0, 0.20, 0.03) * heat * heat * 1.6 * uLava * (basin && t < uBoiling ? 0.0 : 1.0);
  }
  colour += molten;
  if (under) {
    float metres = far * 1000.0, depth = max(0.0, uDeep - dot(vNear - uEyeNear, uUp));
    vec3 light = uSunlight * max(0.0, rise) * exp(-depth * uMurk * 1.2) * 0.8;
    // Waves above gather the light into moving lines.
    vec3 c = vNear * 0.35;
    float line = pow(1.0 - abs(noise3(c + uTime * 0.25, 907u)), 7.0) + pow(1.0 - abs(noise3(c * 1.7 - uTime * 0.3, 908u)), 7.0);
    light *= 0.65 + 0.9 * line * exp(-depth * 0.06);
    light += uLamp * max(0.0, 0.15 + dot(n, -ray)) / (1.0 + metres * metres * 0.012) * exp(-metres * uMurk);
    colour = ground * (light * max(0.2, dot(n, uUp)) + uFog * 0.6);
    gl_FragColor = vec4(safe(mix(uFog, colour, exp(-metres * uMurk))), 1.0);
    return;
  }
  float cover = 1.0;
  gl_FragColor = vec4(safe(veil(uEye, ray, far, colour, cover)), 1.0);
}`;

/** The surface from below: the whole sky in a bright round window, and around it a mirror of the deep. */
const LID_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uFog, uMurk, uUp, uSun, uSunlight, uLidEye, uShallow;
uniform float uTime;
varying vec3 vAway;
${WAVES}
void main() {
  float metres = length(vAway);
  vec3 ray = vAway / metres;
  vec3 n = normalize(uUp + 1.6 * waves(uLidEye + vAway, uUp, metres * 0.0015));
  float c = max(0.0, dot(ray, n)), s2 = 1.77 * (1.0 - c * c), open = 1.0 - smoothstep(0.82, 1.0, s2);
  vec3 bent = normalize(ray * 1.33 - n * (1.33 * c - sqrt(max(0.0, 1.0 - s2))));
  float day = max(0.0, dot(uUp, uSun));
  vec3 sky = uSunlight * day * (vec3(0.22, 0.27, 0.32) + uShallow * 0.8) + uSunlight * (2.5 * pow(max(0.0, dot(bent, uSun)), 220.0) + 0.25 * pow(max(0.0, dot(bent, uSun)), 9.0));
  vec3 colour = mix(uFog * 1.15, sky, open);
  gl_FragColor = vec4(mix(uFog, colour, exp(-metres * uMurk)), 1.0);
}`;

const SKY_FRAGMENT = /* glsl */ `
precision highp int;
${NOISE}${AIR}${CLOUDS}${VEIL}
uniform vec3 uEye, uFog;
uniform float uUnder;
varying vec3 vRay;
void main() {
  if (uUnder > 0.5) { gl_FragColor = vec4(uFog, 1.0); return; }
  float cover = 0.0;
  vec3 light = veil(uEye, normalize(vRay), 1e19, vec3(0.0), cover);
  gl_FragColor = vec4(safe(light), clamp(cover, 0.0, 1.0));
}`;

const BEACON_FRAGMENT = /* glsl */ `
uniform vec3 uColour;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(uColour * exp(-d * d * 5.0) * (1.0 - d * d), 1.0);
}`;

interface Piece {
  tile: Tile;
  mesh: Mesh;
  centre: Vec;
  born: number;
  used: number;
}

export class PlanetModel {
  readonly scene = new Scene();
  look: Appearance;
  /** For tests and the performance readout. */
  readonly pieces = new Map<string, Piece>();
  drawn = 0;
  deepest = 0;
  private readonly seed: number;
  private sea: number;
  /** Set before update(): whether the eye is under the surface of the sea. */
  under = false;
  /** While under: metres down, what is left of the light there, and what the distance fades into. */
  deep = 0;
  readonly gloom = new Vector3(1, 1, 1);
  readonly fog = new Color();
  private readonly lid: Mesh<CircleGeometry, ShaderMaterial>;
  private eye: Vec = [0, 0, 0];
  private readonly uniforms: Record<string, IUniform>;
  private readonly surface: ShaderMaterial;
  private readonly sky: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly beacon: Points<BufferGeometry, ShaderMaterial>;

  constructor(seed: number, look: Appearance, quality: Quality) {
    this.seed = seed;
    this.look = look;
    this.sea = seaLevel(look.sea, seed, look.craters);
    const names = [
      "Radius", "Top", "Scale", "Haze", "Sea", "Water", "Relief", "Cratered", "Boiling", "Lava", "Glitter", "Gravity", "Glow", "Cover", "CloudHeight",
      "Time", "Grown", "Steps", "CloudOctaves", "Octaves", "Seed", "Freezing", "Under", "Deep", "Lamp",
    ];
    const vectors = [
      "Rayleigh", "Absorb", "HazeColour", "Sun", "Sunlight", "Eye", "EyeNear", "Temperature", "Life", "LifeColour", "Lowland", "Highland", "Centre", "Near", "Shallow", "Abyss", "SeaGlow", "Murk", "Ice", "Fog", "Up", "LidEye", "Aura",
    ];
    this.uniforms = Object.fromEntries([
      ...names.map((n) => [`u${n}`, { value: 0 }]), ...vectors.map((n) => [`u${n}`, { value: new Vector3() }]),
    ]);
    this.surface = new ShaderMaterial({ uniforms: this.uniforms, vertexShader: SURFACE_VERTEX, fragmentShader: SURFACE_FRAGMENT });
    this.sky = new Mesh(
      new SphereGeometry(1, 128, 64),
      new ShaderMaterial({
        uniforms: this.uniforms, side: BackSide, transparent: true, depthWrite: false,
        blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
        vertexShader: `varying vec3 vRay; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vRay = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: SKY_FRAGMENT,
      }),
    );
    this.sky.frustumCulled = false;
    this.beacon = new Points(
      new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array(3), 3)),
      new ShaderMaterial({
        uniforms: { uColour: { value: new Vector3() }, uSize: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
        vertexShader: `uniform float uSize; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = uSize; }`,
        fragmentShader: BEACON_FRAGMENT,
      }),
    );
    this.beacon.frustumCulled = false;
    this.lid = new Mesh(new CircleGeometry(1.5, 48), new ShaderMaterial({
      uniforms: this.uniforms, side: DoubleSide, fragmentShader: LID_FRAGMENT,
      vertexShader: `varying vec3 vAway; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vAway = w.xyz * 1000.0; gl_Position = projectionMatrix * viewMatrix * w; }`,
    }));
    this.lid.frustumCulled = false;
    this.scene.add(this.sky, this.beacon, this.lid);
    this.setQuality(quality);
  }

  setQuality(q: Quality): void {
    this.uniforms.uOctaves!.value = Math.min(OCTAVES, q.octaves);
    this.uniforms.uSteps!.value = q.airSteps;
    this.uniforms.uCloudOctaves!.value = q.cloudOctaves;
  }

  /** km above the planet's radius, of land or sea. */
  ground(direction: Vec): number {
    return Math.max(this.sea, landHeight(direction, this.seed, this.look.craters)) * this.look.relief;
  }

  /** km above the radius: bottom of the sea, or the ground where there is none. */
  bed(direction: Vec): number {
    return landHeight(direction, this.seed, this.look.craters) * this.look.relief;
  }

  /** The share of sea has changed: all shapes are made anew. */
  flood(share: number): void {
    this.sea = seaLevel(share, this.seed, this.look.craters);
    for (const piece of this.pieces.values()) this.remove(piece);
    this.pieces.clear();
  }

  isSea(direction: Vec): boolean {
    return landHeight(direction, this.seed, this.look.craters, 9) < this.sea;
  }

  private build(tile: Tile): Piece {
    const { radius, relief, craters } = this.look;
    const middle = tilePoint(tile, 0.5, 0.5);
    const centre = scale(middle, radius + Math.max(this.sea, landHeight(middle, this.seed, craters, 8)) * relief);
    const side = GRID + 1;
    const rim = 4 * GRID;
    const position = new Float32Array((side * side + rim) * 3);
    const morph = new Float32Array(position.length);
    const sink = new Float32Array((position.length / 3) * 2);
    let deepest = 0;
    const octaves = Math.min(OCTAVES, 7 + tile.level);
    let reach = 0;
    for (let j = 0, k = 0; j < side; j++)
      for (let i = 0; i < side; i++, k += 3) {
        const d = tilePoint(tile, i / GRID, j / GRID);
        const land = landHeight(d, this.seed, craters, octaves);
        const r = radius + Math.max(this.sea, land) * relief;
        sink[(k / 3) * 2] = Math.max(0, this.sea - land) * relief;
        deepest = Math.max(deepest, sink[(k / 3) * 2]!);
        for (let c = 0; c < 3; c++) position[k + c] = d[c]! * r - centre[c]!;
        reach = Math.max(reach, Math.hypot(position[k]!, position[k + 1]!, position[k + 2]!));
      }
    const at = (i: number, j: number) => (j * side + i) * 3;
    if (tile.level > 0)
      for (let j = 0; j < side; j++)
        for (let i = 0; i < side; i++) {
          if (!(i & 1) && !(j & 1)) continue;
          // Halfway between the two corners that the parent's larger triangle has here.
          const [a, b] = [at(i + (i & 1), j - (j & 1)), at(i - (i & 1), j + (j & 1))];
          for (let c = 0; c < 3; c++) morph[at(i, j) + c] = (position[a + c]! + position[b + c]!) / 2 - position[at(i, j) + c]!;
          const v = (at(i, j) / 3) * 2;
          sink[v + 1] = (sink[(a / 3) * 2]! + sink[(b / 3) * 2]!) / 2 - sink[v]!;
        }
    // A skirt around the edge hides hairline gaps next to coarser tiles.
    const edge: number[] = [];
    for (let i = 0; i < GRID; i++) edge.push(i);
    for (let j = 0; j < GRID; j++) edge.push(j * side + GRID);
    for (let i = GRID; i > 0; i--) edge.push(GRID * side + i);
    for (let j = GRID; j > 0; j--) edge.push(j * side);
    const drop = tileSize(tile.level) * radius * 0.03;
    edge.forEach((v, n) => {
      for (let c = 0; c < 3; c++) {
        position[(side * side + n) * 3 + c] = position[v * 3 + c]! - middle[c]! * drop;
        morph[(side * side + n) * 3 + c] = morph[v * 3 + c]!;
      }
      for (let c = 0; c < 2; c++) sink[(side * side + n) * 2 + c] = sink[v * 2 + c]!;
    });
    const index: number[] = [];
    // Sides of the cube run clockwise or not; turn triangles so that they always face out.
    const [p, q] = [tilePoint(tile, 1, 0.5), tilePoint(tile, 0.5, 1)].map((v) => [v[0] - middle[0], v[1] - middle[1], v[2] - middle[2]]) as [Vec, Vec];
    const outward = (p[1] * q[2] - p[2] * q[1]) * middle[0] + (p[2] * q[0] - p[0] * q[2]) * middle[1] + (p[0] * q[1] - p[1] * q[0]) * middle[2] > 0;
    const triangle = (a: number, b: number, c: number) => index.push(a, outward ? b : c, outward ? c : b);
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const [a, b, c, d] = [j * side + i, j * side + i + 1, (j + 1) * side + i, (j + 1) * side + i + 1];
        triangle(a, b, c);
        triangle(b, d, c);
      }
    edge.forEach((v, n) => {
      const [w, below, next] = [edge[(n + 1) % rim]!, side * side + n, side * side + ((n + 1) % rim)];
      index.push(v, below, w, w, below, next, v, w, below, w, next, below);
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("morph", new BufferAttribute(morph, 3));
    geometry.setAttribute("sink", new BufferAttribute(sink, 2));
    geometry.setIndex(index);
    geometry.boundingSphere = new Sphere(new Vector3(), reach * 1.05 + drop + deepest);
    const mesh = new Mesh(geometry, this.surface);
    const piece: Piece = { tile, mesh, centre, born: -1, used: 0 };
    const near = centre.map((x) => x * 1000 - 1024 * Math.round((x * 1000) / 1024));
    mesh.onBeforeRender = () => {
      this.uniforms.uCentre!.value.fromArray(centre);
      this.uniforms.uNear!.value.fromArray(near);
      this.uniforms.uEyeNear!.value.fromArray(this.eye.map((x, i) => x * 1000 - (centre[i]! * 1000 - near[i]!)));
      this.uniforms.uGrown!.value = Math.min(1, (this.uniforms.uTime!.value - piece.born) / GROWTH);
      this.surface.uniformsNeedUpdate = true;
    };
    this.scene.add(mesh);
    return piece;
  }

  /**
   * @param eye camera, km from this planet's centre
   * @param sunward direction to the star
   * @param light starlight on this planet, after exposure
   * @param pixel angle covered by one pixel
   * @param budget ms that may be spent on new tiles in this frame
   */
  update(eye: Vec, sunward: Vec, light: Vector3, seconds: number, pixel: number, quality: Quality, budget: number): void {
    const { look, uniforms: u } = this;
    this.eye = eye;
    const distance = length(eye);
    const top = look.radius + look.scaleHeight * 9 + look.cloudHeight;
    const set = (name: string, value: number) => void (u[`u${name}`]!.value = value);
    const vec = (name: string, value: readonly number[]) => u[`u${name}`]!.value.fromArray(value);
    set("Radius", look.radius); set("Top", top); set("Scale", look.scaleHeight); set("Haze", look.haze);
    set("Sea", this.sea); set("Water", look.sea); set("Relief", look.relief); set("Cratered", look.craters);
    set("Boiling", look.boiling); set("Lava", look.lava); set("Glitter", look.glitter); vec("Aura", look.aura); set("Gravity", 10 / look.relief); set("Cover", look.cloudCover);
    set("CloudHeight", look.cloudHeight); set("Time", seconds); set("Seed", this.seed >>> 0); set("Glow", 1);
    vec("Rayleigh", look.rayleigh); vec("Absorb", look.absorption); vec("HazeColour", look.hazeColour); vec("Eye", eye); vec("Sun", sunward);
    vec("Temperature", look.temperature); vec("Life", look.life); vec("LifeColour", look.lifeColour);
    vec("Lowland", look.lowland); vec("Highland", look.highland);
    u.uSunlight!.value.copy(light);
    vec("Shallow", look.shallow); vec("Abyss", look.abyss); vec("SeaGlow", look.seaGlow); vec("Murk", look.murk); vec("Ice", look.ice); set("Freezing", look.freezing);
    const up = unit(eye);
    this.deep = this.under ? Math.max(0, (look.radius + this.ground(up) - distance) * 1000) : 0;
    const day = Math.max(0, up[0] * sunward[0] + up[1] * sunward[1] + up[2] * sunward[2]);
    this.gloom.fromArray(look.murk.map((k) => Math.exp(-this.deep * k)));
    const lit = light.toArray().map((x, i) => (look.shallow[i]! * 1.6 + 0.01) * x * day * this.gloom.getComponent(i) + look.seaGlow[i]! * 0.5);
    this.fog.setRGB(lit[0]!, lit[1]!, lit[2]!);
    vec("Fog", lit); vec("Up", up); set("Under", Number(this.under)); set("Deep", this.deep);
    set("Lamp", 0.55 * (1 - Math.min(1, this.gloom.y * 2 * day)));
    this.lid.visible = this.under;
    if (this.under) {
      this.lid.position.fromArray(scale(up, this.deep / 1000));
      this.lid.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...up));
      vec("LidEye", eye.map((x) => (x * 1000) % 1024));
    }

    // Smaller than a few pixels: a point of light, like planets in our own sky.
    const width = (2 * look.radius) / distance / pixel;
    const dot = Math.min(1, Math.max(0, (5 - width) / 3));
    this.beacon.visible = dot > 0;
    this.beacon.position.set(-eye[0], -eye[1], -eye[2]);
    const facing = (1 + unit(eye).reduce((s, x, i) => s + x * sunward[i]!, 0)) / 2;
    this.beacon.material.uniforms.uSize!.value = 7;
    this.beacon.material.uniforms.uColour!.value.fromArray(look.highland).multiplyScalar((dot * (0.5 + 2.5 * facing)) / Math.max(...look.highland));

    this.sky.visible = this.under || width > 1.5 && look.rayleigh[2] * look.scaleHeight > 1e-4;
    this.sky.position.copy(this.beacon.position);
    this.sky.scale.setScalar(top * 1.01);

    for (const piece of this.pieces.values()) piece.mesh.visible = false;
    this.drawn = this.deepest = 0;
    // Tiles are chosen by the height above the ground below, or the sea floor: on a mountain, the ground underfoot is just as near.
    if (width > 1) this.selectTiles(eye, scale(up, 1 + (distance - look.radius - (this.under ? this.bed(up) : this.ground(up))) / look.radius), seconds, quality, budget);
    for (const [key, piece] of this.pieces)
      if (seconds - piece.used > KEEP) {
        this.remove(piece);
        this.pieces.delete(key);
      }
  }

  private selectTiles(eye: Vec, near: Vec, seconds: number, quality: Quality, budget: number): void {
    const high = scale(eye, 1 / this.look.radius);
    const highest = (this.look.relief * 1.2) / this.look.radius;
    const wanted: [number, Tile][] = [];
    /** The ground underfoot comes first, down to the finest; then whatever looks largest. */
    const closeness = (tile: Tile): number => {
      const c = tilePoint(tile, 0.5, 0.5);
      const [size, away] = [tileSize(tile.level), Math.hypot(near[0] - c[0], near[1] - c[1], near[2] - c[2])];
      return size / away + (away < size * 0.75 ? 1000 : 0);
    };
    const get = (tile: Tile, urgency = 0): Piece | undefined => {
      const piece = this.pieces.get(tileKey(tile));
      if (piece) piece.used = seconds;
      else wanted.push([urgency, tile]);
      return piece;
    };
    const draw = (tile: Tile, piece: Piece): void => {
      if (beyondHorizon(tile, high, highest)) return;
      if (needsSplit(tile, near, quality.tileDetail)) {
        // Four quarters replace a tile only together, so all are as urgent as the tile.
        const urgency = closeness(tile);
        const children = childrenOf(tile).map((t) => ({ t, piece: get(t, urgency) }));
        if (children.every((c) => c.piece)) {
          for (const c of children) draw(c.t, c.piece!);
          return;
        }
      }
      if (piece.born < 0) piece.born = seconds;
      piece.mesh.visible = true;
      piece.mesh.position.set(piece.centre[0] - eye[0], piece.centre[1] - eye[1], piece.centre[2] - eye[2]);
      this.drawn++;
      this.deepest = Math.max(this.deepest, tile.level);
    };
    for (let face = 0; face < 6; face++) {
      const tile = { face, level: 0, x: 0, y: 0 };
      let piece = get(tile);
      if (!piece) {
        // The six sides are always needed: never leave a hole.
        piece = this.build(tile);
        piece.used = seconds;
        this.pieces.set(tileKey(tile), piece);
        wanted.pop();
      }
      draw(tile, piece);
    }
    wanted.sort((a, b) => b[0] - a[0]);
    // Counted from here: looking through a thousand tiles must not eat up the time to build one.
    const until = performance.now() + budget;
    for (const [, tile] of wanted) {
      if (performance.now() > until) break;
      const piece = this.build(tile);
      piece.mesh.visible = false;
      piece.used = seconds;
      this.pieces.set(tileKey(tile), piece);
    }
  }

  private remove(piece: Piece): void {
    this.scene.remove(piece.mesh);
    piece.mesh.geometry.dispose();
  }

  dispose(): void {
    for (const piece of this.pieces.values()) this.remove(piece);
    this.pieces.clear();
    this.surface.dispose();
    for (const thing of [this.sky, this.beacon, this.lid]) {
      thing.geometry.dispose();
      thing.material.dispose();
    }
    this.scene.clear();
  }
}

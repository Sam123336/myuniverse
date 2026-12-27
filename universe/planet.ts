/** One planet: land in tiles that sharpen as you come near, sea, ice, clouds and air. */
import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor,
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
uniform vec3 uCentre;
uniform float uGrown;
varying vec3 vLocal;
void main() {
  vec3 p = position + morph * (1.0 - uGrown);
  vLocal = uCentre + p;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const SURFACE_FRAGMENT = /* glsl */ `
precision highp int;
${NOISE}${LAND}${AIR}${CLOUDS}${VEIL}
uniform vec3 uEye, uTemperature, uLife, uLifeColour, uLowland, uHighland;
uniform float uSea, uWater, uRelief, uCratered, uBoiling, uLava, uGravity, uGlow;
uniform int uOctaves;
varying vec3 vLocal;
float zone(vec3 z, float lat) { return mix(mix(z.x, z.y, smoothstep(0.12, 0.62, lat)), z.z, smoothstep(0.58, 0.95, lat)); }
void main() {
  vec3 up = normalize(vLocal), ray = vLocal - uEye;
  float far = length(ray); ray /= far;
  float pixel = sqrt(length(dFdx(up)) * length(dFdy(up)) + 1e-14);
  vec4 l = land(up, uSeed, uCratered, pixel, uOctaves);
  float above = (l.x - max(uSea, -0.55)) * uRelief;
  bool basin = l.x < uSea;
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

  float living = zone(uLife, lat) * smoothstep(-6.0, 6.0, t) * (1.0 - smoothstep(0.5, 3.5, above + 2.0 * blotch)) * (1.0 - smoothstep(0.03, 0.2, steep));
  ground = mix(ground, uLifeColour * (1.0 + 0.6 * fine), clamp(living * (0.75 + 0.9 * blotch), 0.0, 0.9));

  float cold = smoothstep(1.0, -9.0, t);
  vec3 white = vec3(0.80, 0.86, 0.92);
  if (basin) {
    float depth = (uSea - l.x) * uRelief;
    if (t > uBoiling) ground = mix(uHighland, vec3(0.74, 0.70, 0.62), 0.6) * (1.0 + 0.3 * fine);
    else {
      vec3 sea = mix(vec3(0.030, 0.105, 0.105), vec3(0.003, 0.014, 0.034), 1.0 - exp(-depth * 1.6));
      // Frozen sea: plates of ice, blue where they crack.
      float c1 = abs(noise3(up * 16.0 + 0.6 * blotch, uSeed + 320u)), c2 = abs(noise3(up * 47.0, uSeed + 321u));
      float crack = 1.0 - smoothstep(0.0, 0.05, c1) * smoothstep(0.0, 0.035 + 20.0 * pixel, c2 + 4.0 * pixel);
      vec3 ice = mix(white * (0.86 + 0.25 * blotch), vec3(0.16, 0.34, 0.46), 0.5 * crack);
      float frozen = smoothstep(0.25, 0.6, cold + 0.25 * fine);
      ground = mix(sea, ice, frozen);
      gloss = 1.0 - frozen;
      float ripple = clamp(1.0 - pixel * uRadius * 2.0, 0.0, 1.0);
      vec3 w = noised(up * uRadius * 1.3 + uTime * 0.08, uSeed + 330u).yzw + 0.6 * noised(up * uRadius * 4.1 - uTime * 0.13, uSeed + 331u).yzw;
      n = normalize(mix(up + 0.012 * ripple * w, normalize(up - slope * bump * 0.12), frozen));
    }
  } else {
    // Little water means frost in patches instead of an ice cap.
    float frost = cold * smoothstep(0.62 - uWater * 1.1, 0.75 - uWater * 0.5, 0.5 + 0.8 * blotch + 0.5 * fine + 0.25 * cold - 0.8 * steep);
    ground = mix(ground, white * (0.95 + 0.2 * fine), clamp(frost, 0.0, 1.0));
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
  if (uLava > 0.01) {
    float v = abs(noise3(up * 9.0 + 0.8 * blotch, uSeed + 340u)) + 0.6 * abs(noise3(up * 31.0, uSeed + 341u));
    float heat = smoothstep(0.10 + pixel * 3.0, 0.0, v) * smoothstep(0.05, 0.5, blotch + uLava - 0.55);
    colour += vec3(1.0, 0.20, 0.03) * heat * heat * 1.6 * uLava * (basin && t < uBoiling ? 0.0 : 1.0);
  }
  float cover = 1.0;
  gl_FragColor = vec4(safe(veil(uEye, ray, far, colour, cover)), 1.0);
}`;

const SKY_FRAGMENT = /* glsl */ `
precision highp int;
${NOISE}${AIR}${CLOUDS}${VEIL}
uniform vec3 uEye;
varying vec3 vRay;
void main() {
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
  private readonly sea: number;
  private readonly uniforms: Record<string, IUniform>;
  private readonly surface: ShaderMaterial;
  private readonly sky: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly beacon: Points<BufferGeometry, ShaderMaterial>;

  constructor(seed: number, look: Appearance, quality: Quality) {
    this.seed = seed;
    this.look = look;
    this.sea = seaLevel(look.sea, seed, look.craters);
    const names = [
      "Radius", "Top", "Scale", "Haze", "Sea", "Water", "Relief", "Cratered", "Boiling", "Lava", "Gravity", "Glow", "Cover", "CloudHeight",
      "Time", "Grown", "Steps", "CloudOctaves", "Octaves", "Seed",
    ];
    const vectors = [
      "Rayleigh", "Absorb", "HazeColour", "Sun", "Sunlight", "Eye", "Temperature", "Life", "LifeColour", "Lowland", "Highland", "Centre",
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
    this.scene.add(this.sky, this.beacon);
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

  private build(tile: Tile): Piece {
    const { radius, relief, craters } = this.look;
    const middle = tilePoint(tile, 0.5, 0.5);
    const centre = scale(middle, radius + Math.max(this.sea, landHeight(middle, this.seed, craters, 8)) * relief);
    const side = GRID + 1;
    const rim = 4 * GRID;
    const position = new Float32Array((side * side + rim) * 3);
    const morph = new Float32Array(position.length);
    const octaves = Math.min(OCTAVES, 7 + tile.level);
    let reach = 0;
    for (let j = 0, k = 0; j < side; j++)
      for (let i = 0; i < side; i++, k += 3) {
        const d = tilePoint(tile, i / GRID, j / GRID);
        const r = radius + Math.max(this.sea, landHeight(d, this.seed, craters, octaves)) * relief;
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
    geometry.setIndex(index);
    geometry.boundingSphere = new Sphere(new Vector3(), reach * 1.05 + drop);
    const mesh = new Mesh(geometry, this.surface);
    const piece: Piece = { tile, mesh, centre, born: -1, used: 0 };
    mesh.onBeforeRender = () => {
      this.uniforms.uCentre!.value.fromArray(centre);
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
    const distance = length(eye);
    const top = look.radius + look.scaleHeight * 9 + look.cloudHeight;
    const set = (name: string, value: number) => void (u[`u${name}`]!.value = value);
    const vec = (name: string, value: readonly number[]) => u[`u${name}`]!.value.fromArray(value);
    set("Radius", look.radius); set("Top", top); set("Scale", look.scaleHeight); set("Haze", look.haze);
    set("Sea", this.sea); set("Water", look.sea); set("Relief", look.relief); set("Cratered", look.craters);
    set("Boiling", look.boiling); set("Lava", look.lava); set("Gravity", 10 / look.relief); set("Cover", look.cloudCover);
    set("CloudHeight", look.cloudHeight); set("Time", seconds); set("Seed", this.seed >>> 0); set("Glow", 1);
    vec("Rayleigh", look.rayleigh); vec("Absorb", look.absorption); vec("HazeColour", look.hazeColour); vec("Eye", eye); vec("Sun", sunward);
    vec("Temperature", look.temperature); vec("Life", look.life); vec("LifeColour", look.lifeColour);
    vec("Lowland", look.lowland); vec("Highland", look.highland);
    u.uSunlight!.value.copy(light);

    // Smaller than a few pixels: a point of light, like planets in our own sky.
    const width = (2 * look.radius) / distance / pixel;
    const dot = Math.min(1, Math.max(0, (5 - width) / 3));
    this.beacon.visible = dot > 0;
    this.beacon.position.set(-eye[0], -eye[1], -eye[2]);
    const lit = (1 + unit(eye).reduce((s, x, i) => s + x * sunward[i]!, 0)) / 2;
    this.beacon.material.uniforms.uSize!.value = 7;
    this.beacon.material.uniforms.uColour!.value.fromArray(look.highland).multiplyScalar((dot * (0.5 + 2.5 * lit)) / Math.max(...look.highland));

    this.sky.visible = width > 1.5 && look.rayleigh[2] * look.scaleHeight > 1e-4;
    this.sky.position.copy(this.beacon.position);
    this.sky.scale.setScalar(top * 1.01);

    for (const piece of this.pieces.values()) piece.mesh.visible = false;
    this.drawn = this.deepest = 0;
    if (width > 1) this.selectTiles(eye, seconds, quality, budget);
    for (const [key, piece] of this.pieces)
      if (seconds - piece.used > KEEP) {
        this.remove(piece);
        this.pieces.delete(key);
      }
  }

  private selectTiles(eye: Vec, seconds: number, quality: Quality, budget: number): void {
    const near = scale(eye, 1 / this.look.radius);
    const highest = (this.look.relief * 1.2) / this.look.radius;
    const until = performance.now() + budget;
    const wanted: [number, Tile][] = [];
    const get = (tile: Tile): Piece | undefined => {
      const piece = this.pieces.get(tileKey(tile));
      if (piece) piece.used = seconds;
      else {
        const c = tilePoint(tile, 0.5, 0.5);
        wanted.push([tileSize(tile.level) / Math.hypot(near[0] - c[0], near[1] - c[1], near[2] - c[2]), tile]);
      }
      return piece;
    };
    const draw = (tile: Tile, piece: Piece): void => {
      if (beyondHorizon(tile, near, highest)) return;
      if (needsSplit(tile, near, quality.tileDetail)) {
        const children = childrenOf(tile).map((t) => ({ t, piece: get(t) }));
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
    for (const thing of [this.sky, this.beacon]) {
      thing.geometry.dispose();
      thing.material.dispose();
    }
    this.scene.clear();
  }
}

/**
 * Everything beyond this system. Stars are a repeatable catalogue with places in light years, drawn as
 * points in one call. Galaxies, dust and gas are painted once onto a cube around the camera.
 */
import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CubeCamera, HalfFloatType, LinearFilter, Mesh, Points,
  Scene, ShaderMaterial, Vector3, WebGLCubeRenderTarget, type WebGLRenderer,
} from "three";
import { random, type RandomState } from "../src/rng.ts";
import { blackbody } from "./appearance.ts";
import { NOISE } from "./shaders.ts";

export interface Catalogue {
  /** Light years from this system. */
  position: Float32Array;
  colour: Float32Array;
  /** How bright each star looks from here; 1 = the faintest naked-eye star. */
  brightness: Float32Array;
}

/** Light of the sun as seen from 1 light year, on the scale of `brightness`. */
const SUN_AT_1LY = 3900;
/** Half thickness of the galaxy's disc in light years. */
const DISC = 450;
const FARTHEST = 6000;

/** The brightest `count` or so stars around a system. Same seed, same sky. */
export function starCatalogue(seed: number, count: number): Catalogue {
  const rng: RandomState = { rngState: seed ^ 0x3c6ef372 };
  const position = new Float32Array(count * 3);
  const colour = new Float32Array(count * 3);
  const brightness = new Float32Array(count);
  // Twice as many stars for a limit 0.6 times as bright, as in the real sky.
  const faintest = (9000 / count) ** 1.2;
  for (let i = 0; i < count; ) {
    const mass = 0.25 * 60 ** random(rng);
    const giant = mass > 0.9 && random(rng) < 0.25;
    const luminosity = Math.min(8e4, mass ** 3.5 * (giant ? 60 : 1));
    const reach = Math.min(FARTHEST, Math.sqrt((luminosity * SUN_AT_1LY) / faintest));
    // Small stars are common but only visible nearby; keep each kind in proportion to its share and its reach.
    const share = mass ** -1.35 * (giant ? 0.12 : 1) * reach ** 2 * Math.min(reach, DISC);
    if (random(rng) * 9e6 > share) continue;
    const distance = Math.max(3, reach * Math.cbrt(random(rng)));
    const z = 2 * random(rng) - 1;
    if (random(rng) > Math.exp(-Math.abs(z * distance) / DISC)) continue;
    const angle = random(rng) * 2 * Math.PI;
    const r = Math.sqrt(1 - z * z);
    const at = new Vector3(r * Math.cos(angle), z, r * Math.sin(angle)).applyAxisAngle(GALAXY_AXIS, GALAXY_TILT).multiplyScalar(distance);
    at.toArray(position, i * 3);
    const temperature = giant ? 3300 + 1700 * random(rng) : Math.min(28000, 5772 * mass ** 0.55);
    colour.set(blackbody(temperature), i * 3);
    brightness[i] = (luminosity * SUN_AT_1LY) / distance ** 2;
    i++;
  }
  return { position, colour, brightness };
}

/** The galaxy lies at an angle to the planets' plane, as it does for us. */
const GALAXY_AXIS = new Vector3(0.8, 0, 0.6);
const GALAXY_TILT = 1.05;

const BACKDROP = /* glsl */ `
precision highp int;
${NOISE}
varying vec3 vDir;
uniform uint uSeed;
uniform vec3 uPole, uHeart;
float rnd(int i, uint s) { return hashf(ivec3(i, 7, 3), uSeed + s) * 0.5 + 0.5; }
vec3 towards(int i, uint s) {
  float z = rnd(i, s) * 2.0 - 1.0, a = rnd(i, s + 1u) * 6.28318, r = sqrt(1.0 - z * z);
  return vec3(r * cos(a), z, r * sin(a));
}
void main() {
  vec3 d = normalize(vDir);
  float lat = asin(clamp(dot(d, uPole), -1.0, 1.0)), heart = dot(normalize(d - uPole * dot(d, uPole)), uHeart);
  vec3 warp = vec3(fbm(d * 3.0, uSeed + 1u, 5), fbm(d * 3.0 + 9.0, uSeed + 2u, 5), fbm(d * 3.0 - 9.0, uSeed + 3u, 5));
  float wide = mix(0.10, 0.26, smoothstep(0.2, 1.0, heart));
  float bent = lat + 0.10 * warp.x;
  float band = exp(-bent * bent / (wide * wide)) * mix(0.35, 1.0, smoothstep(-0.8, 0.9, heart));
  float bulge = exp(-(pow(acos(clamp(dot(d, uHeart), -1.0, 1.0)) / 0.34, 2.0)));
  float clumps = 0.55 + 0.9 * fbm(d * 7.0 + warp, uSeed + 4u, 7);
  float dust = smoothstep(0.02, 0.62, fbm(d * vec3(5.0) + 1.6 * warp, uSeed + 5u, 8) + 0.42 * exp(-bent * bent / 0.0042) - 0.06);
  vec3 stars = mix(vec3(0.62, 0.70, 0.95), vec3(1.0, 0.80, 0.58), clamp(0.35 + 0.6 * heart, 0.0, 1.0));
  vec3 c = (band * clumps * 0.095 + bulge * 0.14) * stars;
  c *= mix(vec3(1.0), vec3(0.10, 0.065, 0.045), dust * clamp(band * 1.7 + bulge, 0.0, 1.0));
  // Star clouds too faint to be drawn one by one.
  float grain = noise3(d * 420.0, uSeed + 6u) * noise3(d * 260.0, uSeed + 7u);
  c *= 1.0 + 1.6 * max(0.0, grain) * (1.0 - dust);

  // A few glowing clouds: hydrogen red, oxygen teal, dust that mirrors blue stars.
  for (int i = 0; i < 6; i++) {
    vec3 o = normalize(towards(i, 20u) - uPole * dot(towards(i, 20u), uPole) * 0.75);
    float size = mix(0.12, 0.42, rnd(i, 22u)), r = distance(d, o) / size;
    if (r > 1.6) continue;
    vec3 q = (d - o) / size;
    vec3 w2 = vec3(fbm(q * 1.6, uSeed + 30u + uint(i), 5), fbm(q * 1.6 + 5.0, uSeed + 40u + uint(i), 5), fbm(q * 1.6 - 5.0, uSeed + 50u + uint(i), 5));
    float gas = fbm(q * 2.1 + 1.9 * w2, uSeed + 60u + uint(i), 8);
    float veil = pow(clamp(0.5 + gas * 1.1, 0.0, 1.0), 3.0) * exp(-r * r * 2.2);
    float thread = pow(1.0 - abs(noise3(q * 3.2 + 2.6 * w2, uSeed + 70u + uint(i))), 7.0) * veil;
    float kind = rnd(i, 23u);
    vec3 tint = kind < 0.5 ? vec3(0.62, 0.24, 0.24) : kind < 0.8 ? vec3(0.16, 0.42, 0.52) : vec3(0.24, 0.34, 0.72);
    c += (veil * tint * 0.075 + thread * mix(tint, vec3(1.0, 0.75, 0.6), 0.45) * 0.10) * (0.35 + 0.65 * rnd(i, 24u));
    c *= 1.0 - 0.6 * smoothstep(0.05, 0.5, -gas) * exp(-r * r * 2.5);
  }
  // Other galaxies.
  for (int i = 0; i < 70; i++) {
    vec3 o = towards(i, 100u);
    float size = 0.0015 + 0.010 * pow(rnd(i, 102u), 6.0);
    if (dot(d, o) < 1.0 - size * size * 30.0) continue;
    vec3 a = normalize(cross(o, towards(i, 103u))), b = cross(o, a);
    vec2 q = vec2(dot(d, a), dot(d, b) / mix(0.22, 1.0, rnd(i, 105u))) / size;
    float r = length(q), arms = 0.65 + 0.35 * sin(atan(q.y, q.x) * 2.0 + 4.5 * log(r + 0.12));
    c += (exp(-r * 1.6) * arms * vec3(0.55, 0.65, 1.0) + exp(-r * r * 9.0) * vec3(1.0, 0.82, 0.6)) * 0.10;
  }
  gl_FragColor = vec4(max(c, 0.0), 1.0);
}`;

export class Sky {
  readonly scene = new Scene();
  readonly backdrop: WebGLCubeRenderTarget;
  private readonly stars: Points<BufferGeometry, ShaderMaterial>;
  private readonly box: Mesh<BoxGeometry, ShaderMaterial>;

  constructor(renderer: WebGLRenderer, seed: number, count: number, size: number) {
    this.backdrop = new WebGLCubeRenderTarget(size, { type: HalfFloatType, minFilter: LinearFilter, generateMipmaps: false });
    const pole = new Vector3(0, 1, 0).applyAxisAngle(GALAXY_AXIS, GALAXY_TILT);
    const heart = new Vector3(0.3, 0, -1).applyAxisAngle(GALAXY_AXIS, GALAXY_TILT).normalize();
    const cube = new BoxGeometry(2, 2, 2);
    const painter = new ShaderMaterial({
      side: BackSide, depthWrite: false,
      uniforms: { uSeed: { value: (seed * 7919) >>> 0 }, uPole: { value: pole }, uHeart: { value: heart } },
      vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: BACKDROP,
    });
    const studio = new Scene();
    studio.add(new Mesh(cube, painter));
    new CubeCamera(0.1, 10, this.backdrop).update(renderer, studio);
    painter.dispose();

    this.box = new Mesh(cube, new ShaderMaterial({
      side: BackSide, depthTest: false, depthWrite: false,
      uniforms: { uCube: { value: this.backdrop.texture }, uDim: { value: 1 } },
      vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); }`,
      fragmentShader: `uniform samplerCube uCube; uniform float uDim; varying vec3 vDir;
        void main() { gl_FragColor = vec4(textureCube(uCube, vDir).rgb * uDim, 1.0); }`,
    }));
    const { position, colour, brightness } = starCatalogue(seed, count);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("colour", new BufferAttribute(colour, 3));
    geometry.setAttribute("brightness", new BufferAttribute(brightness, 1));
    this.stars = new Points(geometry, new ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uFrom: { value: new Vector3() }, uDim: { value: 1 }, uPixels: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 colour; attribute float brightness;
        uniform vec3 uFrom; uniform float uDim, uPixels;
        varying vec3 vLight; varying float vHalo;
        void main() {
          // Places are relative to the camera, so near stars shift against far ones on long journeys.
          vec3 p = position - uFrom;
          float b = brightness * dot(position, position) / max(dot(p, p), 1e-6);
          gl_Position = projectionMatrix * viewMatrix * vec4(normalize(p), 1.0);
          float big = clamp(log2(1.0 + b * 0.12), 0.0, 5.0);
          gl_PointSize = (2.2 + 1.5 * big) * uPixels;
          vHalo = clamp(big / 5.0, 0.0, 1.0);
          vLight = mix(colour, vec3(dot(colour, vec3(0.3333))), 0.25) * min(6.0, 0.10 + 0.34 * pow(b, 0.62)) * uDim;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vLight; varying float vHalo;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float core = exp(-d * d * mix(3.5, 26.0, vHalo)), halo = 0.05 * vHalo * pow(max(0.0, 1.0 - d), 2.5);
          gl_FragColor = vec4(vLight * (core + halo) * smoothstep(1.0, 0.7, d), 1.0);
        }`,
    }));
    this.stars.frustumCulled = this.box.frustumCulled = false;
    this.stars.renderOrder = 1;
    this.scene.add(this.box, this.stars);
  }

  /** @param from camera in light years from the system's star  @param dim 0..1, eyes used to bright light see few stars */
  update(from: [number, number, number], dim: number, pixels: number): void {
    const u = this.stars.material.uniforms;
    u.uFrom!.value.fromArray(from);
    u.uDim!.value = this.box.material.uniforms.uDim!.value = dim;
    u.uPixels!.value = pixels;
  }

  dispose(): void {
    this.backdrop.dispose();
    for (const thing of [this.box, this.stars]) {
      thing.geometry.dispose();
      thing.material.dispose();
    }
  }
}

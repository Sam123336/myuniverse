/** The star: a boiling surface, a corona with prominences at its edge, and the glare it has from afar. */
import { AdditiveBlending, Mesh, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry, Vector3, type IUniform } from "three";
import type { Star } from "../src/index.ts";
import { blackbody, starRadius } from "./appearance.ts";
import { length, type Vec } from "./coordinates.ts";
import { NOISE } from "./shaders.ts";

const SURFACE = /* glsl */ `
precision highp int;
${NOISE}
varying vec3 vNormal, vRay;
uniform float uTime, uPower, uSpots, uGrain;
uniform vec3 uColour, uCool, uHot;
void main() {
  vec3 n = normalize(vNormal);
  float facing = clamp(dot(n, -normalize(vRay)), 0.0, 1.0);
  float pixel = length(fwidth(n));
  vec3 drift = vec3(fbm(n * 4.0 + uTime * 0.010, 11u, 4), fbm(n * 4.0 - uTime * 0.008, 12u, 4), fbm(n * 4.0 + 5.0, 13u, 4));
  // Cells of rising gas, bright inside and dark where it sinks again. Two sizes, each fading before it can shimmer.
  float cells = 0.0, sum = 0.0;
  for (int i = 0; i < 4; i++) {
    float f = 16.0 * pow(2.6, float(i)) * uGrain, w = clamp(1.6 - f * pixel * 1.4, 0.0, 1.0) / (1.0 + 0.35 * float(i));
    float a = noise3(n * f + drift * 2.5 + uTime * 0.05 * float(i + 1), 20u + uint(i));
    cells += w * (0.55 - pow(1.0 - abs(a), 3.0)); sum += w;
  }
  float broad = fbm(n * 3.0 + drift * 1.4, 30u, 5);
  float belt = exp(-pow((abs(n.y) - 0.32) / 0.24, 2.0));
  float spotted = fbm(n * 5.5 + drift * 0.35, 40u, 5) + 0.28 * belt;
  float spot = smoothstep(0.56 - uSpots, 0.70 - uSpots, spotted), rim = smoothstep(0.42 - uSpots, 0.56 - uSpots, spotted);
  float heat = 0.50 + 0.34 * cells / max(1.0, sum * 0.7) + 0.38 * broad + 0.10 * rim - 0.85 * spot;
  float bright = pow(1.0 - facing, 2.2) * fbm(n * 14.0 + drift * 3.0, 50u, 4);
  heat += 0.9 * max(0.0, bright);
  vec3 c = mix(uCool, uColour, smoothstep(0.0, 0.5, heat));
  c = mix(c, uHot, smoothstep(0.5, 1.05, heat));
  float limb = 0.32 + 0.68 * pow(facing, 0.55);
  gl_FragColor = vec4(c * mix(vec3(limb), pow(vec3(limb), vec3(0.8, 1.15, 1.5)), 0.7) * (0.34 + 1.1 * pow(clamp(heat, 0.0, 1.3), 1.4)) * uPower, 1.0);
}`;

const CORONA = /* glsl */ `
precision highp int;
${NOISE}
varying vec2 vAt;
uniform float uTime, uFlares, uCoronaPower;
uniform vec3 uColour;
void main() {
  float r = length(vAt), a = atan(vAt.y, vAt.x);
  if (r < 0.985) discard;
  vec2 dir = vAt / r;
  float h = r - 1.0;
  float rays = fbm(vec3(dir * 2.6, uTime * 0.012), 60u, 5), threads = fbm(vec3(dir * 11.0, uTime * 0.02 + r * 0.35), 61u, 4);
  float glow = exp(-h * 7.0) * 0.4 + (0.055 / (h * h * 6.0 + 0.18)) * (0.55 + 0.8 * rays + 0.4 * threads);
  glow *= smoothstep(5.0, 1.6, r);
  vec3 c = mix(vec3(1.0), uColour, 0.55) * max(glow, 0.0);
  // Prominences: loops of cooler gas held up by magnetic fields, in a few places at a time.
  float where = smoothstep(0.30 - uFlares, 0.62 - uFlares, noise3(vec3(dir * 2.3, uTime * 0.006), 62u));
  vec3 q = vec3(dir * (7.0 + 9.0 * h), h * 13.0 - uTime * 0.03);
  float arch = pow(1.0 - abs(noise3(q + 1.3 * fbm(q * 0.7, 64u, 3), 63u)), 6.0);
  float reach = 0.05 + 0.16 * where;
  c += vec3(1.0, 0.24, 0.10) * where * arch * smoothstep(reach, 0.0, h) * 2.4;
  c += vec3(1.0, 0.36, 0.2) * smoothstep(0.012, 0.0, h) * 0.25;
  gl_FragColor = vec4(c * uCoronaPower * smoothstep(0.985, 1.0, r), 1.0);
}`;

const GLARE = /* glsl */ `
varying vec2 vAt;
uniform vec3 uColour; uniform float uGlare;
void main() {
  float r = length(vAt), a = atan(vAt.y, vAt.x);
  float fall = max(0.0, 1.0 - r);
  float spikes = pow(abs(cos(a * 2.0 + 0.4)), 90.0) + 0.5 * pow(abs(cos(a * 2.0 + 1.18)), 160.0);
  float light = exp(-r * r * 1500.0) * 26.0 + 0.0055 / (r * r + 0.003) * fall * fall + spikes * 0.09 * pow(fall, 7.0);
  gl_FragColor = vec4(mix(vec3(1.0), uColour, clamp(r * 5.0, 0.0, 0.75)) * light * uGlare, 1.0);
}`;

export class StarModel {
  readonly scene = new Scene();
  radius = 1;
  private readonly uniforms: Record<string, IUniform> = {
    uTime: { value: 0 }, uPower: { value: 1 }, uSpots: { value: 0 }, uGrain: { value: 1 }, uFlares: { value: 0 }, uCoronaPower: { value: 1 }, uGlare: { value: 1 },
    uColour: { value: new Vector3() }, uCool: { value: new Vector3() }, uHot: { value: new Vector3() },
  };
  private readonly ball: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly corona: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly glare: Mesh<PlaneGeometry, ShaderMaterial>;

  constructor(star: Star) {
    const flat = `varying vec2 vAt; void main() { vAt = position.xy * SIZE; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
    const glow = (size: string, fragmentShader: string) => new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending,
      vertexShader: flat.replace("SIZE", size), fragmentShader,
    }));
    this.ball = new Mesh(new SphereGeometry(1, 160, 80), new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `varying vec3 vNormal, vRay; void main() { vNormal = position; vec4 w = modelMatrix * vec4(position, 1.0); vRay = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: SURFACE,
    }));
    this.corona = glow("5.0", CORONA);
    this.glare = glow("1.0", GLARE);
    this.glare.renderOrder = 2;
    this.corona.renderOrder = 1;
    this.corona.frustumCulled = this.glare.frustumCulled = false;
    this.scene.add(this.ball, this.corona, this.glare);
    this.setStar(star);
  }

  setStar(star: Star): void {
    const { uniforms: u } = this;
    this.radius = starRadius(star);
    const t = star.temperature;
    u.uColour!.value.fromArray(blackbody(t * 0.86));
    u.uCool!.value.fromArray(blackbody(t * 0.5)).multiplyScalar(0.62);
    u.uHot!.value.fromArray(blackbody(t * 1.18)).multiplyScalar(1.25);
    // Cool stars boil through and through: more spots and flares, larger cells. Activity fades with age.
    const cool = Math.min(1, Math.max(0, (6600 - t) / 3000));
    const young = 1 - Math.min(1, (star.age ?? 0) / (star.lifetime ?? 1));
    u.uSpots!.value = -0.10 + 0.20 * cool + 0.12 * young;
    u.uFlares!.value = -0.05 + 0.15 * cool + 0.15 * young;
    u.uGrain!.value = 1.25 - 0.6 * cool;
  }

  /** @param eye camera, km from the star's centre  @param glare setting for the glow, 0..2 */
  update(eye: Vec, seconds: number, glare: number): void {
    const distance = length(eye);
    const angle = this.radius / distance;
    const u = this.uniforms;
    u.uTime!.value = seconds;
    // Eyes and cameras adapt: up close the surface shows its pattern, from afar it only dazzles.
    const close = Math.min(1, Math.max(0, (angle - 0.012) / 0.14));
    u.uPower!.value = 14 * (1 - close) ** 2 + 0.62;
    u.uCoronaPower!.value = (0.75 + 0.5 * (1 - close)) * glare;
    u.uGlare!.value = (1 - close) * glare;
    for (const mesh of [this.ball, this.corona, this.glare]) mesh.position.set(-eye[0], -eye[1], -eye[2]);
    this.ball.scale.setScalar(this.radius);
    this.corona.lookAt(0, 0, 0);
    this.glare.lookAt(0, 0, 0);
    // Up close the edge we see lies nearer than the middle, and so looks wider than a flat disc would.
    this.corona.scale.setScalar((this.radius * 5) / Math.sqrt(Math.max(0.05, 1 - angle * angle)));
    // A dazzling point keeps its size on the retina, however far away.
    this.glare.scale.setScalar(distance * 0.5 + this.radius * 3);
    this.corona.visible = angle > 0.0008;
  }

  dispose(): void {
    for (const mesh of [this.ball, this.corona, this.glare]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}

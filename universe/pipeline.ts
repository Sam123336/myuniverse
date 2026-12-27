/**
 * From scenes to screen. Bodies are drawn one after another, farthest first, each with its own depth
 * range: that way a planet's far side and a ship's rivets never compete for the same depth precision.
 */
import { ACESFilmicToneMapping, HalfFloatType, PerspectiveCamera, SRGBColorSpace, Vector2, WebGLRenderer, WebGLRenderTarget, type Scene } from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Pass } from "three/addons/postprocessing/Pass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import type { Quality } from "./quality.ts";
import { screen } from "./screen.ts";

export interface Layer {
  scene: Scene;
  near: number;
  far: number;
  /** Share depth with the layer before. Both must have the same range, in their own units. */
  sharesDepth?: boolean;
}

class LayersPass extends Pass {
  layers: Layer[] = [];
  readonly camera: PerspectiveCamera;
  constructor(camera: PerspectiveCamera) {
    super();
    this.camera = camera;
    this.needsSwap = false;
  }
  override render(renderer: WebGLRenderer, _write: WebGLRenderTarget, read: WebGLRenderTarget): void {
    renderer.setRenderTarget(read);
    renderer.clear();
    for (const { scene, near, far, sharesDepth } of this.layers) {
      this.camera.near = near;
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
      if (!sharesDepth) renderer.clearDepth();
      renderer.render(scene, this.camera);
    }
  }
}

/** Faint reflections inside the lens, darker corners, and grain that hides banding in dark skies. */
const LENS = {
  uniforms: { tDiffuse: { value: null }, uSun: { value: new Vector2() }, uFlare: { value: 0 }, uAspect: { value: 1 }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uFlare, uAspect, uTime; varying vec2 vUv;
    float ghost(vec2 p, float at, float size) {
      float d = length((p - uSun * at) * vec2(uAspect, 1.0)) / size;
      return smoothstep(1.0, 0.82, d) * (0.25 + 0.75 * d * d);
    }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec2 p = vUv * 2.0 - 1.0;
      if (uFlare > 0.001) {
        c += uFlare * (ghost(p, -0.35, 0.09) * vec3(0.5, 0.8, 1.0) + ghost(p, -0.72, 0.20) * vec3(0.9, 0.6, 0.35) * 0.5
          + ghost(p, 0.45, 0.05) * vec3(0.6, 1.0, 0.8) + ghost(p, -1.25, 0.34) * vec3(0.4, 0.5, 1.0) * 0.35);
      }
      c *= 1.0 - 0.22 * pow(length(p) * 0.72, 3.0);
      float g = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      c += g * (0.0035 + 0.02 * c);
      gl_FragColor = vec4(max(c, 0.0), 1.0);
    }`,
};

export class Pipeline {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(50, 1, 0.1, 10);
  private composer!: EffectComposer;
  private readonly layers = new LayersPass(this.camera);
  private readonly bloom = new UnrealBloomPass(new Vector2(256, 256), 0.32, 0.65, 1.0);
  private readonly lens = new ShaderPass(LENS);
  private readonly output = new OutputPass();
  /** 0.5..1, lowered when frames take too long. */
  resolution = 1;
  private readonly sharpness: number;
  private quality!: Quality;

  /** @param sharpness more pixels for small screens with very fine ones */
  constructor(canvas: HTMLCanvasElement, sharpness = 1) {
    this.sharpness = sharpness;
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.autoClear = false;
    this.renderer.info.autoReset = false;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.composer?.dispose();
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: quality.samples });
    this.composer = new EffectComposer(this.renderer, target);
    for (const pass of [this.layers, this.bloom, this.lens, this.output]) this.composer.addPass(pass);
    this.bloom.enabled = quality.bloom;
    this.resize();
  }

  get pixelRatio() {
    return Math.min(devicePixelRatio, this.quality.pixels * this.sharpness) * this.resolution;
  }

  resize(): void {
    const { width: w, height: h } = screen;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.lens.uniforms.uAspect!.value = w / h;
  }

  /** @param flare where the star is on screen, -1..1, and how strongly it shines into the lens */
  render(layers: Layer[], settings: { exposure: number; bloom: number }, flare: { x: number; y: number; power: number }, seconds: number): void {
    this.layers.layers = layers;
    this.renderer.toneMappingExposure = 2 ** settings.exposure;
    this.bloom.strength = 0.32 * settings.bloom;
    this.lens.uniforms.uSun!.value.set(flare.x, flare.y);
    this.lens.uniforms.uFlare!.value = flare.power;
    this.lens.uniforms.uTime!.value = seconds;
    this.renderer.info.reset();
    this.composer.render();
  }
}

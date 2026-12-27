/** Bodies from code: smooth skins over a spine, plus simple solids, merged into one geometry with moving limbs. */
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Vector3, type MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { NOISE } from "./shaders.ts";

/** A ring of a body: centre, half width, half height. */
export type Ring = [x: number, y: number, z: number, w: number, h?: number];
/** How a part swings: hinge height and position along the body, how far (radians), and when in the stride (0..1). */
export type Swing = [y: number, z: number, angle: number, phase: number];
export type Paint = number | ((x: number, y: number, z: number) => number);

/** While coarse, bodies are made with few corners, for the distance. */
export const making = { coarse: false };

/** Paint a solid, and say how it moves. */
export function part(geometry: BufferGeometry, paint: Paint, swing: Swing = [0, 0, 0, 0]): BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const at = g.getAttribute("position");
  const [colour, limb] = [new Float32Array(at.count * 3), new Float32Array(at.count * 4)];
  const c = new Color();
  for (let i = 0; i < at.count; i++) {
    c.set(typeof paint === "number" ? paint : paint(at.getX(i), at.getY(i), at.getZ(i))).toArray(colour, i * 3);
    limb.set(swing, i * 4);
  }
  g.setAttribute("color", new BufferAttribute(colour, 3));
  g.setAttribute("limb", new BufferAttribute(limb, 4));
  g.deleteAttribute("uv");
  return g;
}

/** A skin around a curved spine: necks, trunks, tails, legs. */
export function tube(rings: Ring[], paint: Paint, swing?: Swing, around = 12, detail = 4): BufferGeometry {
  if (making.coarse) [around, detail] = [Math.max(4, Math.min(7, Math.round(around / 3))), 1];
  const spine = new CatmullRomCurve3(rings.map(([x, y, z]) => new Vector3(x, y, z)), false, "centripetal");
  const sizes = new CatmullRomCurve3(rings.map(([, , , w, h = w], i) => new Vector3(w, h, i)), false, "catmullrom", 0.5);
  const n = (rings.length - 1) * detail;
  const position: number[] = [];
  const index: number[] = [];
  let side = new Vector3(1, 0, 0);
  for (let j = 0; j <= n; j++) {
    const [p, along, size] = [spine.getPoint(j / n), spine.getTangent(j / n), sizes.getPoint(j / n)];
    // Carry the side along, so that the skin never twists.
    side = side.clone().addScaledVector(along, -side.dot(along)).normalize();
    const up = new Vector3().crossVectors(along, side);
    for (let i = 0; i < around; i++) {
      const a = (i / around) * 2 * Math.PI;
      const q = p.clone().addScaledVector(side, Math.max(0.001, size.x) * Math.cos(a)).addScaledVector(up, Math.max(0.001, size.y) * Math.sin(a));
      position.push(q.x, q.y, q.z);
      if (j === 0) continue;
      const [b, c] = [(j - 1) * around, j * around];
      const k = (i + 1) % around;
      index.push(b + i, b + k, c + i, b + k, c + k, c + i);
    }
  }
  const caps = [0, n].map((j) => {
    const p = spine.getPoint(j / n);
    position.push(p.x, p.y, p.z);
    return position.length / 3 - 1;
  });
  for (let i = 0; i < around; i++) {
    const k = (i + 1) % around;
    index.push(caps[0]!, k, i, caps[1]!, n * around + i, n * around + k);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return part(g, paint, swing);
}

export const join = (parts: BufferGeometry[]): BufferGeometry => mergeGeometries(parts);
/** The same part on both sides of the body. */
export const both = (make: (side: number) => BufferGeometry[]): BufferGeometry[] => [...make(-1), ...make(1)];

/**
 * Give a skin fine relief (fur, scales, folds of cloth) without extra corners.
 * @param height GLSL body of `float relief_(vec3 p)`: metres of height at a point p of the resting body
 */
export function relief(material: MeshStandardMaterial, height: string): void {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    if (!shader.vertexShader.includes("vBody")) shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBody;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBody = position;");
    if (!shader.fragmentShader.includes("vBody")) shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `precision highp int;\n#include <common>\nvarying vec3 vBody;\n${NOISE}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", `float relief_(vec3 p) { ${height} }\nvoid main() {`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        { // Tilt the normal along the slope of the relief; far away it would only flicker.
          float near_ = smoothstep(30.0, 6.0, length(vViewPosition));
          if (near_ > 0.0) {
            float h_ = relief_(vBody) * near_;
            vec3 dx_ = dFdx(-vViewPosition), dy_ = dFdy(-vViewPosition), a_ = cross(dy_, normal), b_ = cross(normal, dx_);
            float det_ = dot(dx_, a_);
            normal = normalize(abs(det_) * normal - sign(det_) * (dFdx(h_) * a_ + dFdy(h_) * b_));
          }
        }`);
  };
}

/** Pieces of GLSL shared by several materials. */

export const NOISE = /* glsl */ `
uint hash3(ivec3 c, uint s) {
  uint h = uint(c.x) * 0x8da6b343u ^ uint(c.y) * 0xd8163841u ^ uint(c.z) * 0xcb1ab31fu ^ s;
  h ^= h >> 15; h *= 0x2c1b3c6du; h ^= h >> 12; h *= 0x297a2d39u; h ^= h >> 15;
  return h;
}
float hashf(ivec3 c, uint s) { return float(hash3(c, s)) / 2147483648.0 - 1.0; }
/** Noise -1..1 in x, its slope in yzw. */
vec4 noised(vec3 x, uint s) {
  vec3 fl = floor(x), w = x - fl;
  ivec3 i = ivec3(fl);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  vec3 du = 30.0 * w * w * (w * (w - 2.0) + 1.0);
  float a = hashf(i, s), b = hashf(i + ivec3(1,0,0), s), c = hashf(i + ivec3(0,1,0), s), d = hashf(i + ivec3(1,1,0), s);
  float e = hashf(i + ivec3(0,0,1), s), f = hashf(i + ivec3(1,0,1), s), g = hashf(i + ivec3(0,1,1), s), h = hashf(i + ivec3(1,1,1), s);
  float k1 = b - a, k2 = c - a, k3 = e - a, k4 = a - b - c + d, k5 = a - c - e + g, k6 = a - b - e + f;
  float k7 = -a + b + c - d + e - f - g + h;
  return vec4(a + k1*u.x + k2*u.y + k3*u.z + k4*u.x*u.y + k5*u.y*u.z + k6*u.z*u.x + k7*u.x*u.y*u.z,
    du * vec3(k1 + k4*u.y + k6*u.z + k7*u.y*u.z, k2 + k5*u.z + k4*u.x + k7*u.z*u.x, k3 + k6*u.x + k5*u.y + k7*u.x*u.y));
}
float noise3(vec3 x, uint s) { return noised(x, s).x; }
const mat3 TURN = mat3(0.0, -0.8, -0.6,  0.8, 0.36, -0.48,  0.6, -0.48, 0.64);
/** A power that never sees a number below 0, and a last guard: one bad pixel would spread through the glow. */
float power(float x, float n) { return pow(clamp(x, 0.0, 1.0), n); }
vec3 safe(vec3 c) { return vec3(c.x < 1e4 ? max(c.x, 0.0) : 0.0, c.y < 1e4 ? max(c.y, 0.0) : 0.0, c.z < 1e4 ? max(c.z, 0.0) : 0.0); }
float fbm(vec3 p, uint s, int n) {
  float sum = 0.0, a = 0.5;
  // Start turned: the grid behind the noise would draw straight lines of latitude.
  p = TURN * p;
  for (int i = 0; i < n; i++) { sum += a * noise3(p, s + uint(i) * 101u); p = TURN * p * 2.02; a *= 0.5; }
  return sum;
}`;

/** Same sum as landHeight in terrain.ts, plus its slope. Layers finer than a pixel fade out. */
export const LAND = /* glsl */ `
vec4 crater(vec3 x, uint s) {
  ivec3 i = ivec3(floor(x - 0.5));
  vec4 sum = vec4(0.0);
  for (int n = 0; n < 8; n++) {
    ivec3 c = i + ivec3(n & 1, (n >> 1) & 1, n >> 2);
    vec3 at = vec3(hashf(c, s), hashf(c, s + 1u), hashf(c, s + 2u)) * 0.5 + 0.5;
    float q = hashf(c, s + 3u) * 0.5 + 0.5, r = 0.08 + 0.22 * q * q;
    vec3 v = x - vec3(c) - 0.25 - 0.5 * at;
    float l = length(v), d = l / r;
    if (d < 1.0) sum += vec4(r * (1.4 * d*d*d*d - 1.0), v / max(l, 1e-6) * 5.6 * d*d*d);
    else if (d < 1.6) { float t = 1.0 - (d - 1.0) / 0.6; sum += vec4(r * 0.4 * t * t, -v / l * 1.3333 * t); }
  }
  return sum;
}
vec4 land(vec3 p, uint seed, float cratered, float pixel, int octaves) {
  float base = 0.0, ridges = 0.0, mask = 0.0, a = 0.5, b = 0.5, f = 1.7;
  vec3 dBase = vec3(0.0), dRidges = vec3(0.0), q = p * 1.7;
  mat3 m = mat3(1.0);
  for (int i = 0; i < octaves; i++) {
    float w = clamp(2.0 - 3.0 * f * pixel, 0.0, 1.0);
    if (w <= 0.0) break;
    vec4 v = noised(q, seed + uint(i) * 101u);
    vec3 g = (v.yzw * m) * f;
    if (i < 6) { base += a * v.x * w; dBase += a * g * w; }
    if (i == 3) mask = smoothstep(-0.08, 0.45, base);
    if (i >= 3) {
      float r = 1.0 - abs(v.x);
      ridges += b * (r * r - 0.5) * w; dRidges -= b * 2.0 * r * sign(v.x) * g * w;
      b *= i < 6 ? 0.5 : 0.62;
    }
    a *= 0.5; q = TURN * q * 2.02; m = TURN * m; f *= 2.02;
  }
  float k = 0.2 + 0.7 * mask;
  vec4 h = vec4(base + k * ridges, dBase + k * dRidges);
  if (cratered > 0.0) {
    float cf = 3.0;
    for (int i = 0; i < 4; i++) {
      float w = clamp(2.0 - 5.0 * cf * pixel, 0.0, 1.0);
      if (w <= 0.0) break;
      vec4 c = crater(p * cf, seed + 7000u + uint(i) * 13u) * w * cratered * 1.3 / pow(cf, 0.75);
      h += vec4(c.x, c.yzw * cf);
      cf *= 2.7;
    }
  }
  return h;
}`;

/**
 * Air: light scattered once by gas (Rayleigh) and haze (Mie), after Schueler's closed form for the path
 * sunlight takes. Lengths in km from the planet's centre.
 */
export const AIR = /* glsl */ `
uniform float uRadius, uTop, uScale, uHaze;
uniform vec3 uRayleigh, uAbsorb, uHazeColour, uSun, uSunlight;
float airmass(float x, float c) {
  float k = sqrt(1.5707963 * x);
  float up = k / ((k - 1.0) * abs(c) + 1.0);
  if (c >= 0.0) return up;
  float x0 = sqrt(max(0.0, 1.0 - c * c)) * x;
  return 2.0 * sqrt(1.5707963 * x0) * exp(min(x - x0, 40.0)) - up;
}
/** Share of sunlight that reaches a point. */
vec3 sunlightAt(vec3 p) {
  float r = max(length(p), uRadius * 0.999), c = dot(p, uSun) / r, h = max(0.0, r - uRadius);
  float gas = exp(-h / uScale) * uScale * airmass(r / uScale, c);
  float hz = uScale * 0.3, haze = exp(-h / hz) * hz * airmass(r / hz, c);
  return exp(-(uRayleigh + uAbsorb) * gas - uHaze * 1.1 * haze);
}
vec2 sphere(vec3 o, vec3 d, float r) {
  float b = dot(o, d);
  // Written so that small spheres of air around large planets keep their precision.
  vec3 q = o - b * d;
  float h = r * r - dot(q, q);
  if (h < 0.0) return vec2(1e20, -1e20);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
/** Light added between a and b along a ray; through: share of what lies behind that still comes through. */
vec3 scatter(vec3 o, vec3 d, float a, float b, int steps, out vec3 through) {
  through = vec3(1.0);
  if (b <= a) return vec3(0.0);
  float c = dot(d, uSun), g = 0.76;
  float pr = 0.0596831 * (1.0 + c * c);
  float pm = 0.1193662 * ((1.0 - g*g) * (1.0 + c*c)) / ((2.0 + g*g) * pow(1.0 + g*g - 2.0*g*c, 1.5));
  vec3 sum = vec3(0.0);
  // Densest where the ray comes closest to the ground: put the samples there.
  float low = clamp(-dot(o, d), a, b), prev = a;
  for (int i = 0; i < steps; i++) {
    float u = (float(i) + 1.0) / float(steps);
    float split = (low - a) / (b - a), t;
    if (u <= split) { float v = 1.0 - u / split; t = low - (low - a) * v * v; }
    else { float v = (u - split) / (1.0 - split); t = low + (b - low) * v * v; }
    float dt = t - prev;
    vec3 p = o + d * (t + prev) * 0.5;
    prev = t;
    float h = max(0.0, length(p) - uRadius);
    float gas = exp(-h / uScale) * dt, haze = exp(-h / (uScale * 0.3)) * uHaze * dt;
    vec3 loss = exp(-(uRayleigh + uAbsorb) * gas - haze * 1.1);
    vec3 sun = sunlightAt(p);
    // The even part stands for light scattered many times.
    vec3 lit = sun * (uRayleigh * gas * (pr + 0.045) + uHazeColour * haze * (pm + 0.03));
    sum += through * lit;
    through *= loss;
  }
  return sum * uSunlight * 3.14159;
}`;

export const CLOUDS = /* glsl */ `
uniform float uCover, uCloudHeight, uTime;
uniform int uCloudOctaves;
uniform uint uSeed;
float cloud(vec3 p, int n) {
  float a = uTime * 0.0006;
  p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
  // Air streams in belts and curls between them.
  vec3 w = vec3(fbm(p * 2.2, uSeed + 900u, 3), 0.0, fbm(p * 2.2 + 7.0, uSeed + 901u, 3));
  vec3 q = p + 0.36 * vec3(w.x, 0.25 * w.z, w.z);
  q += 0.045 * vec3(fbm(q * 9.0, uSeed + 902u, 3), 0.0, fbm(q * 9.0 + 4.0, uSeed + 903u, 3));
  float f = fbm(q * vec3(2.6, 4.6, 2.6) + vec3(a, 0.0, -a), uSeed + 950u, n);
  float cells = fbm(q * vec3(13.0, 17.0, 13.0), uSeed + 990u, max(2, n - 2));
  float x = f * 1.15 + cells * 0.62 + 0.10 * cos(p.y * 9.0);
  float edge = mix(0.62, -0.36, uCover);
  float d = smoothstep(edge, edge + 0.75, x);
  return d * (1.0 + 0.5 * cells);
}
/** Colour and cover of the cloud layer at a point on it. */
vec4 cloudAt(vec3 p, vec3 view, float away) {
  vec3 n = normalize(p);
  // Finer wisps as the layer comes nearer.
  int octaves = min(12, uCloudOctaves + int(clamp(log2(uRadius / (away + 1.0)), 0.0, 6.0)));
  float d = clamp(cloud(n, octaves), 0.0, 1.0);
  if (d <= 0.003) return vec4(0.0);
  vec3 side = normalize(uSun - n * dot(uSun, n) + 1e-5);
  float ahead = cloud(normalize(n + side * 0.006), max(3, uCloudOctaves - 2));
  float day = smoothstep(-0.12, 0.25, dot(n, uSun));
  float shade = clamp(1.0 - 0.6 * (ahead - d * 0.35), 0.25, 1.15) * mix(1.0, 0.72, d);
  float silver = power(dot(view, uSun), 12.0) * (1.0 - d) * 1.5;
  vec3 sun = sunlightAt(n * (uRadius + uCloudHeight)) * uSunlight;
  vec3 sky = uSunlight * (uRayleigh / (uRayleigh.b + 1e-5)) * 0.07 * day;
  return vec4(sun * max(0.0, dot(n, uSun) * 0.85 + 0.15) * (0.95 * shade + silver) + sky, d * 0.94);
}`;

/** Everything the air does to a view of `bg` at distance `end`: haze, blue distance, clouds. */
export const VEIL = /* glsl */ `
uniform int uSteps;
vec3 veil(vec3 o, vec3 d, float end, vec3 bg, inout float cover) {
  vec2 shell = sphere(o, d, uTop);
  float a = max(0.0, shell.x), b = min(end, shell.y);
  if (b <= a) return bg;
  vec3 through;
  vec4 c = vec4(0.0);
  float tc = 0.0;
  if (uCover > 0.01) {
    vec2 hit = sphere(o, d, uRadius + uCloudHeight);
    tc = hit.x > 0.0 ? hit.x : hit.y;
    if (tc > 0.0 && tc < end) {
      c = cloudAt(o + d * tc, d, tc);
      // Dissolve around the eye, so that passing through the layer is a mist and not a wall.
      c.a *= smoothstep(0.0, uCloudHeight * 1.2, tc);
      // Seen edge-on from below, the layer sinks into the haze.
      if (hit.x <= 0.0) c.a *= exp(-tc / (uCloudHeight * 28.0));
    }
  }
  vec3 open = scatter(o, d, a, b, uSteps, through);
  open += through * bg;
  float left = dot(through, vec3(0.3333));
  if (c.a > 0.003) {
    vec3 near = scatter(o, d, a, max(a, tc), max(4, uSteps / 2), through);
    open = mix(open, near + through * c.rgb, c.a);
    left *= 1.0 - c.a;
  }
  cover = 1.0 - left * (1.0 - cover);
  return open;
}`;

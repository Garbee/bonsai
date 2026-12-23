// Every pass shares one description of the scene, so the tree, the land and
// the water see the same sun, sky and mist. Distances are in meters, with y
// up and the foot of the pot at the origin.
const sceneShader = /* wgsl */`
diagnostic(off, derivative_uniformity);

struct Light { at: vec3f, reach: f32, color: vec3f, flicker: f32 }
struct Scene {
  viewProj: mat4x4f,
  shadowProj: mat4x4f,
  eye: vec3f, time: f32,
  right: vec3f, spanX: f32,
  up: vec3f, spanY: f32,
  back: vec3f, seed: f32,
  center: vec2f, size: vec2f,
  sun: vec3f, sunSize: f32,
  key: vec3f, mirror: f32,
  sunlight: vec3f, clouds: f32,
  zenith: vec3f, stars: f32,
  horizon: vec3f, mist: f32,
  glow: vec3f, aurora: f32,
  ground: vec3f, haze: f32,
  water: vec3f, level: f32,
  rock: vec3f, snow: f32,
  grass: vec3f, foot: f32,
  leaf: vec3f, peak: f32,
  blossom: vec3f, falling: f32,
  shore: vec4f,
  grove: vec4f,
  lights: array<Light, 6>,
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var noiseMap: texture_2d<f32>;
@group(0) @binding(2) var wrap: sampler;

const TAU = 6.2831853;

fn random(index: u32, salt: u32) -> vec4f {
  var v = vec4u(index, salt, u32(scene.seed), 7u) * 1664525u + 1013904223u;
  for (var i = 0; i < 2; i++) {
    v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
    v ^= v >> vec4u(16u);
  }
  return vec4f(v) / 4294967296.0;
}

// Smooth value noise from a single filtered fetch, between -1 and 1.
fn noise2(x: vec2f) -> f32 {
  let i = floor(x);
  let f = x - i;
  return textureSampleLevel(noiseMap, wrap, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0, 0.0).b * 2.0 - 1.0;
}

// The green channel repeats the red one at an offset, one slice further on.
fn noise3(x: vec3f) -> f32 {
  let i = floor(x);
  let f = x - i;
  let u = f * f * (3.0 - 2.0 * f);
  let slices = textureSampleLevel(noiseMap, wrap, (i.xy + vec2f(37, 239) * i.z + u.xy + 0.5) / 256.0, 0.0).rg;
  return mix(slices.r, slices.g, u.z) * 2.0 - 1.0;
}

fn fbm2(x: vec2f, octaves: i32) -> f32 {
  var p = x;
  var sum = 0.0;
  var weight = 0.5;
  for (var i = 0; i < octaves; i++) {
    sum += weight * noise2(p);
    p = vec2f(p.x * 1.62 - p.y * 1.21, p.x * 1.21 + p.y * 1.62) + 17.3;
    weight *= 0.5;
  }
  return sum;
}

fn shoreline(a: f32) -> f32 {
  let s = scene.shore;
  return 96.0 + 17.0 * sin(2.0 * a + s.x) + 11.0 * sin(3.0 * a + s.y) + 5.0 * sin(7.0 * a + s.z) + 2.0 * sin(17.0 * a + s.w);
}

// A flat-topped rock carries the pot and falls away into the lake.
fn islet(p: vec2f) -> f32 {
  let r = length(p);
  let d = p / max(r, 0.001);
  let edge = 0.475 + 0.045 * noise2(d * 1.7 + scene.shore.xy) + 0.02 * noise2(d * 6.0 + scene.shore.zw);
  let rough = 0.011 * noise2(p * 11.0) + 0.006 * noise2(p * 29.0 + 5.0);
  let top = smoothstep(0.31, 0.43, r) * (rough - 0.007);
  let drop = smoothstep(-0.05, 0.085, r - edge);
  let shelf = 0.028 * smoothstep(0.2, 0.75, drop) * noise2(p * 17.0 + 40.0);
  return mix(top, -0.3, drop) + shelf;
}

fn skyBase(d: vec3f) -> vec3f {
  let rise = max(d.y, 0.0);
  var color = mix(scene.horizon, scene.zenith, 1.0 - exp(-rise * 7.0));
  let facing = max(dot(d, scene.sun), 0.0);
  let low = exp(-rise * 2.2);
  color += scene.glow * (0.27 * pow(facing, 6.0) * low + 0.42 * pow(facing, 42.0) + 0.7 * pow(facing, 380.0));
  return color;
}

fn ambient(n: vec3f) -> vec3f {
  let rise = n.y * 0.5 + 0.5;
  let sky = mix(scene.horizon, scene.zenith, smoothstep(0.55, 1.0, rise));
  let toward = max(dot(n, normalize(vec3f(scene.sun.x, 0.25, scene.sun.z))), 0.0);
  return mix(scene.ground, sky, smoothstep(0.05, 0.75, rise)) + scene.glow * 0.3 * toward * toward;
}

// Distant land fades into the exact sky behind it. A lower layer of mist
// clings to the water and drifts past the shore.
fn weather(color: vec3f, p: vec3f) -> vec3f {
  let ray = p - scene.eye;
  let far = length(ray);
  let d = ray / far;
  let air = 1.0 - exp(-far * scene.haze);
  let drift = 0.72 + 0.5 * noise2(p.xz * 0.021 + vec2f(scene.time * 0.05, 0.0)) + 0.24 * noise2(p.xz * 0.07);
  let low = scene.mist * (1.0 - exp(-far * 0.012)) * exp(-max(p.y - scene.level, 0.0) / 9.0) * drift;
  let veil = skyBase(normalize(vec3f(d.x, max(d.y, 0.0) * 0.6 + 0.015, d.z)));
  return mix(color, veil, 1.0 - (1.0 - air) * (1.0 - clamp(low, 0.0, 0.94)));
}

// Alpha marks what lies behind the tree. Rays of light start there, so the
// canopy interrupts them.
fn behind(p: vec3f) -> f32 { return smoothstep(3.7, 4.5, distance(p, scene.eye)); }

fn finish(color: vec3f, p: vec3f) -> vec4f {
  return vec4f(min(weather(color, p), vec3f(48.0)), behind(p));
}
`;

const lightShader = /* wgsl */`
override MIRROR = false;
@group(1) @binding(0) var shadowMap: texture_depth_2d;
@group(1) @binding(1) var shadowTest: sampler_comparison;
@group(1) @binding(2) var reflected: texture_2d<f32>;
@group(1) @binding(3) var clampLinear: sampler;

fn sunShade(p: vec3f, n: vec3f, pixel: vec2f) -> f32 {
  let q = scene.shadowProj * vec4f(p + n * 0.0025, 1.0);
  let edge = max(abs(q.x), abs(q.y));
  if (edge > 0.98) { return 1.0; }
  let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
  // Rotate the samples at each pixel so their steps blur into a soft edge.
  let turn = TAU * fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715))));
  var light = 0.0;
  for (var i = 0; i < 12; i++) {
    let a = f32(i) * 2.4 + turn;
    let r = sqrt((f32(i) + 0.5) / 12.0) * 0.0032;
    light += textureSampleCompareLevel(shadowMap, shadowTest, uv + r * vec2f(cos(a), sin(a)), q.z + 0.0016);
  }
  return mix(light / 12.0, 1.0, smoothstep(0.86, 0.98, edge));
}

// The pot stands between some lamps and the rock behind it.
fn besidePot(p: vec3f, lamp: vec3f) -> f32 {
  let here = p.xz / vec2f(1.0, 0.65);
  let to = lamp.xz / vec2f(1.0, 0.65) - here;
  let t = clamp(dot(-here, to) / dot(to, to), 0.0, 1.0);
  let gap = length(here + to * t);
  return mix(1.0, smoothstep(0.27, 0.4, gap), step(0.001, t) * smoothstep(0.1, 0.02, p.y));
}

struct Surface { color: vec3f, rough: f32, metal: f32, thin: f32, open: f32, sun: f32 }

fn shade(p: vec3f, n: vec3f, s: Surface) -> vec3f {
  let v = normalize(scene.eye - p);
  let facing = max(dot(n, v), 0.02);
  let f0 = mix(vec3f(0.04), s.color, s.metal);
  let body = s.color * (1.0 - s.metal);

  // Light wraps around thin leaves and petals, and shines through them.
  let lit = dot(n, scene.key);
  let front = max(lit, 0.0);
  let through = s.thin * (0.62 * max(-lit, 0.0) + 0.55 * pow(max(dot(-v, scene.key), 0.0), 4.0) + 0.16);
  var color = body * scene.sunlight * s.sun * (front + through);

  let h = normalize(v + scene.key);
  let a = s.rough * s.rough;
  let nh = max(dot(n, h), 0.0);
  let spread = nh * nh * (a * a - 1.0) + 1.0;
  let fresnel = f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0);
  color += scene.sunlight * s.sun * front * fresnel * min(a * a / (spread * spread * (0.4 + 4.0 * a) * 3.1), 24.0);

  color += body * ambient(n) * s.open * (1.0 + 0.3 * s.thin);
  // Glazes mirror the same sky and shore that surround them.
  let r = reflect(-v, n);
  let soft = 0.05 + s.rough * 0.8;
  let above = smoothstep(-soft, soft, r.y);
  let around = mix(scene.ground * 0.6, skyBase(normalize(vec3f(r.x, abs(r.y) + 0.02, r.z))), above);
  let rim = f0 + (max(vec3f(1.0 - s.rough), f0) - f0) * pow(1.0 - facing, 5.0);
  color += around * rim * s.open * (1.0 - 0.7 * s.rough);

  for (var i = 0; i < 6; i++) {
    let light = scene.lights[i];
    if (light.reach <= 0.0) { break; }
    let to = light.at - p;
    let d2 = dot(to, to);
    let l = to / sqrt(d2);
    let fade = clamp(1.0 - d2 / (light.reach * light.reach), 0.0, 1.0);
    let pulse = besidePot(p, light.at) * (1.0 + light.flicker * (0.09 * sin(scene.time * 7.1 + f32(i) * 3.0) + 0.06 * sin(scene.time * 12.7 + f32(i))));
    let warm = max((dot(n, l) + 0.3 + 0.4 * s.thin) / (1.3 + 0.4 * s.thin), 0.0);
    let shine = pow(max(dot(n, normalize(v + l)), 0.0), 2.0 / (a * a + 0.004)) * (1.0 - s.rough) * 1.4;
    color += light.color * pulse * fade * fade / (d2 + 0.02) * (body * warm * (0.35 + 0.65 * s.open) + f0 * shine);
  }
  return color;
}

// Perturb a smooth normal by a height in meters, without texture tangents.
fn relief(p: vec3f, n: vec3f, height: f32) -> vec3f {
  let px = dpdx(p);
  let py = dpdy(p);
  let a = cross(py, n);
  let b = cross(n, px);
  let area = dot(px, a);
  let bent = abs(area) * n - sign(area) * (dpdx(height) * a + dpdy(height) * b);
  // A sliver seen edge-on covers no area and has no slope to measure.
  return select(n, normalize(bent), dot(bent, bent) > 1e-24);
}

fn speckle(p: vec3f) -> f32 { return noise3(p) * 0.6 + noise3(p * 2.7 + 4.0) * 0.4; }

const white = vec3f(0.92, 0.9, 0.89);
`;

// Shape the valley once. A ring of ridges surrounds the lake in every
// direction, with a gap ahead to leave the tree against open sky.
const landShader = /* wgsl */`
struct Ground { at: vec3f, sun: f32, normal: vec3f, wet: f32 }
struct Plant { at: vec3f, size: f32, yaw: f32, tint: f32, lit: f32, kind: f32 }

fn lattice(x: vec2f) -> f32 {
  let i = floor(x);
  let f = x - i;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let c = vec2i(i);
  let a = textureLoad(noiseMap, c & vec2i(255), 0).b;
  let b = textureLoad(noiseMap, (c + vec2i(1, 0)) & vec2i(255), 0).b;
  let d = textureLoad(noiseMap, (c + vec2i(0, 1)) & vec2i(255), 0).b;
  let e = textureLoad(noiseMap, (c + vec2i(1, 1)) & vec2i(255), 0).b;
  return mix(mix(a, b, u.x), mix(d, e, u.x), u.y) * 2.0 - 1.0;
}

// Sharp crests form where the noise crosses zero. Finer folds gather on
// the crests and leave the valley floors smooth.
fn ridges(x: vec2f) -> f32 {
  var p = x + 0.32 * vec2f(lattice(x * 1.3 + 9.0), lattice(x * 1.3 + 31.0));
  var sum = 0.0;
  var weight = 0.55;
  var gate = 1.0;
  for (var i = 0; i < 8; i++) {
    var fold = 1.0 - abs(lattice(p));
    fold *= fold;
    sum += fold * weight * gate;
    gate = clamp(fold * 1.7, 0.0, 1.0);
    p = vec2f(p.x * 1.66 - p.y * 1.17, p.x * 1.17 + p.y * 1.66) + 7.1;
    weight *= 0.5;
  }
  return sum;
}

fn landHeight(p: vec2f) -> f32 {
  let r = length(p);
  let d = p / max(r, 0.001);
  let inland = r - shoreline(atan2(d.x, -d.y));
  if (inland < 0.0) { return scene.level + inland * 0.07; }
  let bank = 0.35 * smoothstep(0.0, 3.0, inland) + 0.045 * min(inland, 30.0);
  let rolling = smoothstep(16.0, 190.0, inland) * (9.0 + 9.0 * lattice(p / 88.0) + 2.5 * lattice(p / 23.0));
  let gap = 1.0 - 0.7 * smoothstep(0.83, 0.985, dot(d, normalize(vec2f(scene.sun.x * 0.75, scene.sun.z))));
  let massif = scene.peak * gap * (0.86 + 0.34 * lattice(d * 2.6 + scene.shore.xy));
  let near = 0.32 * smoothstep(90.0, 420.0, inland) * (1.0 - smoothstep(520.0, 900.0, inland)) * ridges(p / 310.0 + 3.0);
  let high = smoothstep(420.0, 1650.0, inland) * ridges(p / 940.0 + scene.shore.zw);
  return scene.level + bank + rolling + massif * (near + high);
}

override rings = 176u;
override spokes = 97u;
override sectors = 24u;
@group(1) @binding(0) var<storage, read_write> ground: array<Ground>;

@compute @workgroup_size(8, 8) fn shapeLand(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= spokes * sectors || id.y >= rings) { return; }
  let sector = id.x / spokes;
  let spoke = id.x % spokes;
  let a = (f32(sector) + f32(spoke) / f32(spokes - 1u)) / f32(sectors) * TAU;
  let r = 58.0 * pow(4300.0 / 58.0, f32(id.y) / f32(rings - 1u));
  let p = vec2f(sin(a), -cos(a)) * r;
  let y = landHeight(p);
  let e = max(0.7, r * 0.004);
  let dx = landHeight(p + vec2f(e, 0.0)) - landHeight(p - vec2f(e, 0.0));
  let dz = landHeight(p + vec2f(0.0, e)) - landHeight(p - vec2f(0.0, e));
  // March toward the sun once to find which slopes the ridges shade.
  let flat = length(scene.key.xz);
  let toward = scene.key.xz / flat;
  let climb = scene.key.y / flat;
  var sun = 1.0;
  for (var i = 1; i <= 14; i++) {
    let t = r * 0.02 + 5.0 * f32(i * i);
    sun = min(sun, 1.0 - clamp((landHeight(p + toward * t) - y - t * climb) / (t * 0.11), 0.0, 1.0));
  }
  ground[(sector * rings + id.y) * spokes + spoke] = Ground(
    vec3f(p.x, y, p.y), sun, normalize(vec3f(-dx, 2.0 * e, -dz)), clamp(1.0 - (y - scene.level) / 0.5, 0.0, 1.0));
}

@group(1) @binding(1) var<storage, read_write> forest: array<Plant>;
@group(1) @binding(2) var<storage, read_write> planted: array<atomic<u32>>;

@compute @workgroup_size(64) fn plantForest(@builtin(global_invocation_id) id: vec3u) {
  let a = random(id.x, 11u);
  let b = random(id.x, 12u);
  let angle = a.x * TAU;
  let inland = 1.2 + 330.0 * pow(a.y, 2.1);
  let p = vec2f(sin(angle), -cos(angle)) * (shoreline(angle) + inland);
  let grove = 0.55 + 0.75 * lattice(p / 31.0 + 50.0);
  if (a.z > grove + 0.25 * smoothstep(60.0, 200.0, inland)) { return; }
  let y = landHeight(p);
  let steep = abs(landHeight(p + 2.0) - y);
  if (steep > 3.4) { return; }
  let kind = select(1.0, 0.0, b.x < scene.grove.x + 0.3 * lattice(p / 60.0));
  let size = mix(3.0, 8.6, b.y * b.y) * mix(0.62, 1.0, smoothstep(0.0, 14.0, inland)) * select(0.72, 1.0, kind == 0.0);
  let slot = atomicAdd(&planted[0], 1u);
  if (slot >= arrayLength(&forest)) { return; }
  forest[slot] = Plant(vec3f(p.x, y - 0.1, p.y), size, b.z * TAU, b.w, 0.0, kind);
}
`;

// Sort the plants in view by kind and distance, then let the GPU issue its
// own draw calls. The reflection shares them because it faces the same way.
const cullShader = /* wgsl */`
struct Plant { at: vec3f, size: f32, yaw: f32, tint: f32, lit: f32, kind: f32 }
struct Draw { indices: u32, instances: atomic<u32>, first: u32, base: i32, zero: u32 }
@group(1) @binding(0) var<storage, read> forest: array<Plant>;
@group(1) @binding(1) var<storage, read> planted: array<u32>;
@group(1) @binding(2) var<storage, read_write> visible: array<Plant>;
@group(1) @binding(3) var<storage, read_write> draws: array<Draw, 4>;

@compute @workgroup_size(64) fn cull(@builtin(global_invocation_id) id: vec3u) {
  let room = arrayLength(&forest);
  if (id.x >= min(planted[0], room)) { return; }
  var plant = forest[id.x];
  let q = scene.viewProj * vec4f(plant.at, 1.0);
  if (q.w < 1.0 || abs(q.x) > q.w * 1.04 + plant.size) { return; }
  let list = u32(plant.kind) * 2u + select(1u, 0u, q.w < 122.0);
  plant.kind = 0.0;
  visible[list * room + atomicAdd(&draws[list].instances, 1u)] = plant;
}
`;

// Pose the planted tree in the breeze once for each frame. The shadow,
// reflection, camera and picking passes all reuse the result.
const poseShader = /* wgsl */`
struct Rest { at: vec3f, motion: u32, normal: vec3f, flower: u32, flex: vec4f }
struct Motion { site: vec3f, kind: f32, origin: vec3f, phase: f32, along: vec3f, speed: f32, side: vec3f, spare: f32 }
struct Posed { at: vec3f, a: f32, normal: vec3f, b: f32 }
struct Growth { grown: f32, bloom: f32, foot: f32, count: f32 }
@group(1) @binding(0) var<storage, read> rest: array<Rest>;
@group(1) @binding(1) var<storage, read> motions: array<Motion>;
@group(1) @binding(2) var<storage, read_write> posed: array<Posed>;
@group(1) @binding(3) var<uniform> growth: Growth;

@compute @workgroup_size(64) fn pose(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&rest)) { return; }
  let v = rest[id.x];
  let m = motions[v.motion];
  let time = scene.time;
  var p = v.at;
  var n = v.normal;
  if (m.kind > 0.0) {
    // One gust rolls through nearby leaves and blossoms.
    let phase = 0.012 * m.site.x + 0.007 * m.site.z + 0.004 * m.site.y;
    let gust = 0.7 + 0.3 * sin(1.35 * time - 0.55 * phase);
    let sway = gust * (0.12 * sin(2.4 * time - phase) + 0.04 * sin(4.1 * time - 1.7 * phase));
    if (m.kind == 2.0) {
      let flutter = time * m.speed + m.phase;
      let curl = sway * m.along.x + 0.18 * gust * sin(flutter);
      let twist = 0.13 * gust * cos(flutter + m.phase);
      p += m.origin * (v.flex.x * curl + v.flex.y * twist) - m.along * v.flex.z * curl + m.side * v.flex.x * twist * 0.55;
    } else {
      if (m.speed > 0.0) {
        let lift = 0.14 * gust * sin(time * m.speed + m.phase);
        let reach = dot(p.xz - m.origin.xz, m.along.xz);
        let dy = p.y - m.origin.y;
        let shift = reach * (cos(lift) - 1.0) - dy * sin(lift);
        p = vec3f(p.x + m.along.x * shift, m.origin.y + reach * sin(lift) + dy * cos(lift), p.z + m.along.z * shift);
        n = normalize(n + 1.6 * lift * vec3f(m.along.x, 0.0, m.along.z));
      }
      let c = cos(sway);
      let s = sin(sway);
      let d = p.xy - m.site.xy;
      p = vec3f(m.site.xy + vec2f(d.x * c - d.y * s, d.x * s + d.y * c), p.z);
      n = vec3f(n.x * c + n.y * s, n.y * c - n.x * s, n.z);
    }
  }
  if (f32(v.flower) > growth.grown) { p = mix(m.site, p, growth.bloom); }
  posed[id.x].at = vec3f(p.x - 500.0, growth.foot - p.y, p.z) * 0.001;
  posed[id.x].normal = n;
}
`;

const treeShader = /* wgsl */`
struct TreeIn {
  @location(0) at: vec3f, @location(1) normal: vec3f,
  @location(2) tint: vec4f, @location(3) surface: vec4f, @location(4) kind: f32,
}
struct TreeOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec3f, @location(1) normal: vec3f,
  @location(2) tint: vec4f, @location(3) grain: vec4f, @location(4) kind: vec2f,
}
@vertex fn treeVertex(in: TreeIn) -> TreeOut {
  let a = in.surface.x * TAU / 256.0;
  return TreeOut(scene.viewProj * vec4f(in.at, 1.0), in.at, in.normal, in.tint,
    vec4f(cos(a), sin(a), in.surface.yz), vec2f(in.kind, in.surface.w));
}

@fragment fn treeColor(in: TreeOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let p = in.at;
  let v = normalize(scene.eye - p);
  let kind = in.kind.x;
  var n = normalize(in.normal);
  let rise = n.y;
  var s = Surface(pow(max(in.tint.rgb, vec3f(0.0)), vec3f(2.2)), 0.55, 0.0, 0.0, clamp(in.tint.a, 0.0, 1.0), 1.0);
  let sprinkle = speckle(p * 90.0);
  // Furrows run along each limb and wander around it. Wrapping them on a
  // circle leaves no seam. Fade the ones too fine for a pixel to hold.
  let round = in.grain.xy / max(length(in.grain.xy), 0.001);
  let along = in.grain.z;
  let turn = length(vec2f(length(dpdx(round)), length(dpdy(round))));
  let fade = vec4f(1.0) - smoothstep(vec4f(0.35), vec4f(1.0), vec4f(5.0, 12.0, 27.0, 1.0) * turn);
  let wander = round + 0.12 * vec2f(noise3(vec3f(round * 2.0, along * 0.05)), noise3(vec3f(round * 2.0, along * 0.05 + 40.0)));
  let bark = f32(abs(kind) < 0.5);
  let furrow = noise3(vec3f(wander * 5.0, along * 0.03)) * 0.6 * fade.x + noise3(vec3f(wander * 12.0, along * 0.06)) * 0.5 * fade.y;
  let rough = mix(speckle(p * 60.0), furrow, bark);
  let flecks = mix(noise3(p * 330.0), noise3(vec3f(wander * 27.0, along * 0.13)) * fade.z + 0.4 * sprinkle, bark);
  let bumped = relief(p, n, (rough * mix(0.0012, 0.0038, bark) + flecks * 0.0004) * in.grain.w);
  if (kind < 0.5) {
    n = bumped;
    if (front == (scene.mirror > 0.5)) { n = -n; }
    let gloss = in.kind.y;
    s.color *= max(1.0 + (mix(0.62, 1.15, bark) * rough + mix(0.36, 0.8, bark) * flecks) * in.grain.w, 0.12);
    s.color *= mix(vec3f(1.0), vec3f(0.8, 0.84, 0.9), bark);
    s.rough = mix(0.86, 0.17, clamp(gloss, 0.0, 1.0));
    s.metal = smoothstep(1.2, 1.4, gloss);
    if (gloss == 0.0) { s.open *= 0.8 + 0.28 * rough; }
  } else {
    // Leaves and petals have no inside. Light whichever face we can see.
    if (dot(n, v) < 0.0) { n = -n; }
    if (kind < 1.5) {
      s.color *= vec3f(1.0, 1.02, 0.86);
      s.thin = 0.85;
      s.rough = 0.42;
    } else {
      s.color *= vec3f(1.08, 0.98, 0.82);
      s.thin = 0.7;
      s.rough = 0.6;
      s.open = mix(s.open, 1.0, 0.6);
    }
  }
  if (kind < 1.5) {
    // Snow settles only on what faces the open sky.
    let bed = select(rise * 0.75 + 0.36 * s.open, s.open + 0.1 * rise, kind > 0.5) + 0.16 * sprinkle;
    let cover = scene.snow * smoothstep(0.76, 0.9, bed) * (1.0 - smoothstep(0.2, 0.6, in.kind.y));
    s.color = mix(s.color, white, cover);
    s.thin *= 1.0 - cover;
    s.rough = mix(s.rough, 0.7, cover);
  }
  // The rings of a limb differ in width. Step clear of them, or a low sun
  // casts the shadow of each ring on the next.
  s.sun = sunShade(p + n * 0.006 * bark, n, in.clip.xy);
  if (MIRROR && p.y < scene.level) { discard; }
  return finish(shade(p, n, s), p);
}

@fragment fn treePick(@location(5) @interpolate(flat) flower: u32) -> @location(0) u32 { return flower; }
struct PickOut { @builtin(position) clip: vec4f, @location(5) @interpolate(flat) flower: u32 }
@vertex fn pickVertex(@location(0) at: vec3f, @location(5) flower: u32) -> PickOut {
  return PickOut(scene.viewProj * vec4f(at, 1.0), flower);
}
`;

// Everything built from meshes: forest, rocks, village, bridge and boats.
const propShader = /* wgsl */`
struct PropIn {
  @location(0) at: vec4f, @location(1) normal: vec4f, @location(2) tint: vec4f,
  @location(3) place: vec4f, @location(4) manner: vec4f,
}
struct PropOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec3f, @location(1) normal: vec3f, @location(2) tint: vec4f,
  @location(3) @interpolate(flat) manner: vec4f, @location(4) local: vec4f,
}

fn standProp(in: PropIn) -> PropOut {
  let material = in.at.w;
  let size = in.place.w;
  let time = scene.time;
  let phase = in.manner.y * 40.0;
  var q = in.at.xyz;
  if (material == 5.0) { q.y += abs(q.x) * (0.25 + 0.6 * sin(time * 5.2 + phase)); }
  let c = cos(in.manner.x);
  let s = sin(in.manner.x);
  var p = vec3f(q.x * c + q.z * s, q.y, q.z * c - q.x * s) * size + in.place.xyz;
  var n = vec3f(in.normal.x * c + in.normal.z * s, in.normal.y, in.normal.z * c - in.normal.x * s);
  // Taller growth leans further in the same wind that moves the bonsai.
  let gust = sin(time * 1.4 + p.x * 0.05 + phase) + 0.5 * sin(time * 2.9 + p.z * 0.09 + phase);
  p.x += in.normal.w * gust * 0.012 * size;
  let bob = in.manner.w;
  if (bob > 0.0) {
    p += vec3f(0.3 * sin(time * 0.05 + phase), 0.05 * sin(time * 1.3 + phase), 0.3 * cos(time * 0.043 + phase)) * bob;
  }
  if (bob < 0.0) {
    let a = time * 0.03 * -bob + phase * 0.03;
    p += vec3f(9.0 * sin(a * 3.0 + phase), 1.4 * sin(time * 0.4 + phase), 9.0 * cos(a * 3.0 + phase));
  }
  return PropOut(scene.viewProj * vec4f(p, 1.0), p, n, in.tint, in.manner, vec4f(in.at.xyz, material));
}

@vertex fn propVertex(in: PropIn) -> PropOut { return standProp(in); }

@fragment fn propColor(in: PropOut) -> @location(0) vec4f {
  let p = in.at;
  let material = in.local.w;
  let v = normalize(scene.eye - p);
  var n = normalize(in.normal);
  let rise = n.y;
  if (dot(n, v) < 0.0) { n = -n; }
  if (MIRROR && p.y < scene.level) { discard; }
  var s = Surface(in.tint.rgb * in.tint.rgb, 0.85, 0.0, 0.0, in.tint.a, 1.0);
  if (material > 1.5 && material < 2.5) {
    let pulse = 0.9 + 0.1 * sin(scene.time * 3.0 + in.manner.y * 90.0 + in.local.x * 7.0);
    return finish(s.color * in.manner.z * pulse, p);
  }
  var cover = scene.snow * smoothstep(0.35, 0.7, rise);
  if (material < 0.5) {
    s.color *= 0.9 + 0.2 * noise3(in.local.xyz * 9.0);
  } else if (material < 1.5) {
    // A forest tree takes one shade between the two seasonal colors.
    let season = mix(scene.grass, scene.leaf, smoothstep(0.25, 0.95, in.manner.y));
    let own = mix(season, s.color, min(in.manner.z, 1.0));
    s.color = own * (0.62 + 0.75 * in.tint.g);
    s.thin = 0.45;
    // Snow lies in clumps. Coarser ones take over before they'd shimmer.
    let clump = mix(26.0, 9.0, smoothstep(0.02, 0.05, length(fwidth(in.local.xyz))));
    cover = scene.snow * 0.92 * smoothstep(0.5, 0.95, s.open + 0.3 * rise - 0.16 + 0.5 * noise3(in.local.xyz * clump + in.manner.y * 50.0));
  } else {
    let grit = speckle(p * 26.0);
    let coarse = speckle(p * 5.0 + 9.0);
    n = relief(p, n, grit * 0.006);
    s.color = scene.rock * (0.72 + 0.3 * grit + 0.34 * coarse) * (0.6 + 0.8 * in.tint.g);
    let moss = (1.0 - scene.snow) * smoothstep(0.25, 0.75, rise + 0.55 * coarse);
    s.color = mix(s.color, scene.grass * (0.55 + 0.3 * grit), moss * 0.85);
    let wet = smoothstep(0.05, 0.0, p.y - scene.level + 0.01 * grit);
    s.color *= 1.0 - 0.55 * wet;
    s.rough = mix(0.88, 0.25, wet);
    cover *= smoothstep(0.02, 0.05, p.y - scene.level) * smoothstep(-0.5, 0.3, rise + coarse);
  }
  s.color = mix(s.color, white, cover);
  s.sun = sunShade(p, n, in.clip.xy);
  return finish(shade(p, n, s), p);
}
`;

const groundShader = /* wgsl */`
struct GroundOut { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) normal: vec3f, @location(2) sun: vec2f }
@vertex fn landVertex(@location(0) at: vec4f, @location(1) normal: vec4f) -> GroundOut {
  return GroundOut(scene.viewProj * vec4f(at.xyz, 1.0), at.xyz, normal.xyz, vec2f(at.w, normal.w));
}

@fragment fn landColor(in: GroundOut) -> @location(0) vec4f {
  let p = in.at;
  if (MIRROR && p.y < scene.level) { discard; }
  let far = distance(p, scene.eye);
  var n = normalize(in.normal);
  // Fold the land finer than its mesh, down to what a pixel can hold. The
  // detail stays put in the ground, so slopes keep their texture at any range.
  let grain = max(length(dpdx(p)), length(dpdy(p)));
  let e = 0.3;
  var h = 0.0;
  var slope = vec2f(0.0);
  var size = 31.0;
  for (var i = 0; i < 6; i++) {
    let keep = smoothstep(2.0, 5.0, size / grain);
    if (keep <= 0.0) { break; }
    let q = p / size + f32(i) * 7.3;
    let here = noise3(q);
    h += 0.4 * keep * here;
    slope += keep * vec2f(noise3(q + vec3f(e, 0.0, 0.0)) - here, noise3(q + vec3f(0.0, 0.0, e)) - here);
    size *= 0.44;
  }
  n = normalize(n - vec3f(slope.x, 0.0, slope.y) * 0.5);

  let high = p.y / max(scene.peak, 1.0);
  let broad = noise2(p.xz / 46.0) + 0.5 * noise2(p.xz / 17.0);
  let steep = 1.0 - n.y;
  let strata = noise2(vec2f(p.y / 7.0 + broad, 3.0));
  let bare = scene.rock * (0.62 + 0.2 * h + 0.1 * strata);
  // Distant slopes are covered by a canopy too fine to plant tree by tree.
  let canopy = mix(scene.grass, scene.leaf, clamp(0.36 + 0.42 * broad, 0.0, 1.0)) * (0.5 + 0.34 * h);
  var color = mix(canopy, bare, smoothstep(0.24, 0.5, steep + 0.24 * high + 0.05 * h));
  let sand = (1.0 - smoothstep(0.1, 0.9, p.y - scene.level)) * (1.0 - scene.snow);
  color = mix(color, scene.rock * 1.15, sand * 0.7);
  let line = mix(0.92, -0.2, min(scene.snow * 1.15, 1.0));
  let cover = smoothstep(line, line + 0.3, high + 0.1 * h) * smoothstep(0.62, 0.36, steep + 0.08 * h);
  color = mix(color, white, clamp(cover, 0.0, 1.0));
  color *= 1.0 - 0.5 * in.sun.y;
  let s = Surface(color, 0.92, 0.0, 0.0, 0.72 + 0.28 * n.y, in.sun.x);
  return finish(shade(p, n, s), p);
}

const isletRings = 84u;
const isletSpokes = 220u;
@vertex fn isletVertex(@builtin(vertex_index) index: u32) -> GroundOut {
  let quad = index / 6u;
  let corner = array(vec2u(0, 0), vec2u(1, 0), vec2u(1, 1), vec2u(0, 0), vec2u(1, 1), vec2u(0, 1))[index % 6u];
  let ring = quad / isletSpokes + corner.x;
  let spoke = quad % isletSpokes + corner.y;
  let a = f32(spoke) / f32(isletSpokes) * TAU;
  // Spend most rings on the broken edge, where the rock meets the water.
  let r = mix(0.02, 0.36, min(f32(ring) / 18.0, 1.0)) + 0.32 * max(f32(ring) - 18.0, 0.0) / f32(isletRings - 18u);
  let p = vec2f(cos(a), sin(a)) * r;
  let y = islet(p);
  let e = 0.006;
  let n = normalize(vec3f(islet(p - vec2f(e, 0.0)) - islet(p + vec2f(e, 0.0)), 2.0 * e, islet(p - vec2f(0.0, e)) - islet(p + vec2f(0.0, e))));
  let at = vec3f(p.x, y, p.y);
  return GroundOut(scene.viewProj * vec4f(at, 1.0), at, n, vec2f(1.0));
}

@fragment fn isletColor(in: GroundOut) -> @location(0) vec4f {
  let p = in.at;
  if (MIRROR && p.y < scene.level) { discard; }
  let coarse = speckle(p * 13.0);
  let grit = speckle(p * 61.0);
  let fine = noise3(p * 260.0);
  let crack = smoothstep(0.075, 0.0, abs(noise3(p * vec3f(9.0, 23.0, 9.0) + 3.0)) + 0.05 * grit);
  var n = relief(p, normalize(in.normal), 0.0055 * coarse + 0.0017 * grit + 0.00018 * fine - 0.003 * crack);
  let rise = normalize(in.normal).y;
  var s = Surface(scene.rock * (0.66 + 0.3 * coarse + 0.2 * grit + 0.1 * fine) * (1.0 - 0.5 * crack), 0.8, 0.0, 0.0, 1.0, 1.0);

  // Moss and snow gather in the lee of the pot and thin out at the edge.
  let r = length(p.xz);
  let bed = coarse + 0.5 * grit + rise * 1.3 - 1.0 + 0.5 * noise2(p.xz * 5.0 + 60.0);
  let moss = (1.0 - scene.snow) * smoothstep(0.1, 0.42, bed) * smoothstep(0.0, 0.04, p.y - scene.level);
  let tuft = 0.55 + 0.35 * grit + 0.3 * fine;
  s.color = mix(s.color, scene.grass * tuft, moss);
  let fallen = scene.falling * smoothstep(0.52, 0.66, noise2(p.xz * 74.0)) * smoothstep(0.7, 0.95, rise);
  s.color = mix(s.color, scene.blossom, fallen);
  s.thin = 0.4 * moss;
  let cover = scene.snow * smoothstep(-0.25, 0.1, bed) * smoothstep(0.012, 0.03, p.y - scene.level + 0.01 * grit);
  s.color = mix(s.color, white, cover);
  let wet = smoothstep(0.03, 0.004, p.y - scene.level + 0.008 * coarse);
  s.color *= 1.0 - 0.6 * wet;
  s.rough = mix(mix(0.82, 0.7, cover), 0.2, wet);
  // The pot blocks the sky around its foot.
  let gap = length(p.xz / vec2f(1.0, 0.65)) - scene.foot;
  s.open = mix(0.42, 1.0, smoothstep(-0.02, 0.17, gap)) * (0.86 + 0.14 * smoothstep(0.3, 0.5, r));
  s.sun = sunShade(p, n, in.clip.xy);
  return finish(shade(p, n, s), p);
}

struct BladeOut { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) normal: vec3f, @location(2) tint: vec2f }
@vertex fn bladeVertex(@builtin(vertex_index) index: u32, @builtin(instance_index) blade: u32) -> BladeOut {
  let clump = random(blade / 9u, 21u);
  let a = random(blade, 22u);
  let angle = clump.x * TAU;
  let r = mix(0.37, 0.53, sqrt(clump.y));
  let root = vec2f(cos(angle), sin(angle)) * r + (a.xy - 0.5) * 0.034;
  let y = islet(root);
  let t = f32(index / 2u) / 3.0;
  let side = f32(index % 2u) * 2.0 - 1.0;
  let tall = mix(0.02, 0.085, clump.z * clump.z) * mix(0.55, 1.0, a.z) * f32(y > scene.level + 0.012);
  let bearing = angle + (a.w - 0.5) * 3.4;
  let lean = vec2f(cos(bearing), sin(bearing));
  let gust = 0.5 * sin(scene.time * 1.9 + root.x * 6.0 + a.z * 2.0) + 0.25 * sin(scene.time * 4.3 + a.w * 9.0);
  let bend = t * t * (0.5 + 0.55 * a.y + 0.22 * gust);
  let width = 0.0016 * (1.0 - t * t) * (0.7 + 0.6 * a.x);
  let across = vec2f(-lean.y, lean.x);
  let p = vec3f(root.x, y - 0.002, root.y) + tall * vec3f(lean.x * bend, t * (1.0 - 0.32 * bend), lean.y * bend) + vec3f(across.x, 0.0, across.y) * width * side;
  let n = normalize(vec3f(-lean.x * 0.5, 1.0, -lean.y * 0.5) + 0.5 * vec3f(across.x, 0.0, across.y) * side);
  return BladeOut(scene.viewProj * vec4f(p, 1.0), p, n, vec2f(t, a.w));
}
@fragment fn bladeColor(in: BladeOut) -> @location(0) vec4f {
  if (MIRROR && in.at.y < scene.level) { discard; }
  let v = normalize(scene.eye - in.at);
  var n = normalize(in.normal);
  if (dot(n, v) < 0.0) { n = -n; }
  var color = mix(scene.grass, scene.leaf, in.tint.y * 0.5) * (0.35 + 0.95 * in.tint.x);
  color = mix(color, white * 0.8, scene.snow * smoothstep(0.25, 0.9, in.tint.x));
  let s = Surface(color, 0.5, 0.0, 0.8, 0.4 + 0.6 * in.tint.x, sunShade(in.at, n, in.clip.xy));
  return finish(shade(in.at, n, s), in.at);
}
`;

const skyShader = /* wgsl */`
struct SkyOut { @builtin(position) clip: vec4f, @location(0) ray: vec3f }
@vertex fn skyVertex(@builtin(vertex_index) i: u32) -> SkyOut {
  let q = vec2f(select(-1.0, 3.0, i == 1u), select(-1.0, 3.0, i == 2u));
  let d = (q - scene.center) / vec2f(scene.spanX, scene.spanY);
  var ray = scene.right * d.x + scene.up * d.y - scene.back;
  // The reflection pass looks at the sky from below the water.
  if (scene.mirror > 0.5) { ray.y = -ray.y; }
  return SkyOut(vec4f(q, 0.0, 1.0), ray);
}

// Curtains of light hang from the sky in folds. Each has a crisp lower hem
// and dissolves upward into violet, crossed by fine drifting rays.
fn aurora(d: vec3f) -> vec3f {
  let rise = asin(clamp(d.y, 0.0, 1.0));
  let round = d.xz / max(length(d.xz), 0.001);
  let t = scene.time;
  var sum = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    let s = f32(i) * 5.3 + 2.0;
    let bend = round + 0.055 * vec2f(noise3(vec3f(round * 7.0, s + t * 0.03)), noise3(vec3f(round * 7.0, s + 30.0 - t * 0.03)));
    let hem = 0.075 + 0.05 * f32(i) + 0.06 * noise3(vec3f(bend * 2.3, s + t * 0.012)) + 0.02 * noise3(vec3f(bend * 9.0, s + t * 0.04));
    let tall = 0.1 + 0.055 * noise3(vec3f(bend * 3.1, s + 60.0));
    let above = rise - hem;
    let rays = 0.6 + 0.4 * noise3(vec3f(bend * 46.0, s + t * 0.09)) + 0.24 * noise3(vec3f(bend * 130.0, s + t * 0.2));
    let reach = smoothstep(-0.32, 0.4, noise3(vec3f(bend * 1.5, s + 90.0 + t * 0.016)));
    let body = smoothstep(-0.007, 0.016, above) * exp(-max(above, 0.0) / tall) * (1.0 + 1.6 * exp(-max(above, 0.0) * 46.0));
    let hue = mix(vec3f(0.1, 0.95, 0.5), vec3f(0.42, 0.2, 0.95), smoothstep(0.35, 1.9, above / tall));
    sum += body * max(rays, 0.0) * reach * hue;
  }
  return sum * 0.5 * smoothstep(0.02, 0.07, rise);
}

@fragment fn skyColor(in: SkyOut) -> @location(0) vec4f {
  let d = normalize(in.ray);
  let up = max(d.y, 0.0);
  var color = skyBase(d);
  let toward = dot(d, scene.sun);

  if (scene.stars > 0.0) {
    // Scatter one star in some cells of a grid wrapped around the sky.
    let grid = vec2f(atan2(d.x, -d.z) * 62.0, asin(clamp(d.y, -1.0, 1.0)) * 62.0);
    let cell = floor(grid);
    let chance = random(u32(cell.x + 400.0) * 977u + u32(cell.y + 400.0), 5u);
    let at = cell + 0.2 + 0.6 * chance.xy;
    let away = length((grid - at) * vec2f(cos(asin(up)), 1.0));
    let twinkle = 0.75 + 0.25 * sin(scene.time * (1.0 + 2.0 * chance.y) + chance.x * 40.0);
    let bright = smoothstep(0.62, 1.0, chance.z);
    color += scene.stars * (1.0 - 0.8 * scene.mirror) * bright * bright * twinkle * exp(-away * away * 220.0) * mix(vec3f(0.7, 0.82, 1.0), vec3f(1.0, 0.88, 0.72), chance.w) * smoothstep(0.0, 0.14, up) * 3.0;
  }
  if (scene.aurora > 0.0) { color += scene.aurora * aurora(d); }

  if (scene.sunSize == 0.0) {
    // A guiding star takes the place of the moon.
    let side = normalize(cross(vec3f(0.0, 1.0, 0.0), scene.sun));
    let q = abs(vec2f(dot(d, side), dot(d, cross(scene.sun, side)))) * 34.0;
    let spikes = exp(-q.x * 34.0 - q.y * 2.3) + exp(-q.y * 34.0 - q.x * 3.2) + 0.35 * exp(-abs(q.x - q.y) * 34.0 - (q.x + q.y) * 4.0);
    let r = dot(q, q);
    color += vec3f(1.0, 0.86, 0.6) * step(0.0, toward) * (spikes * 2.4 * (0.9 + 0.1 * sin(scene.time * 1.7)) + 9.0 * exp(-r * 140.0) + 0.16 * exp(-r * 2.4));
  } else {
    let away = acos(clamp(toward, -1.0, 1.0)) / scene.sunSize;
    if (scene.stars > 0.0) {
      // Seas and craters keep the moon from looking like a lamp.
      let side = normalize(cross(vec3f(0.0, 1.0, 0.0), scene.sun));
      let face = vec2f(dot(d, side), dot(d, cross(scene.sun, side))) / scene.sunSize;
      let seas = smoothstep(-0.1, 0.5, fbm2(face * 1.6 + 5.0, 5) + 0.12);
      let moon = vec3f(1.0, 0.95, 0.86) * (2.6 - 1.25 * seas) * (0.75 + 0.25 * sqrt(max(1.0 - away * away, 0.0)));
      color = mix(color, moon, smoothstep(1.02, 0.98, away));
    } else {
      color += scene.glow * 2.2 * exp(-away * 0.55) + vec3f(9.0, 6.3, 3.0) * smoothstep(1.1, 0.75, away);
    }
  }

  if (scene.clouds > 0.0 && d.y > 0.0) {
    let q = d.xz / (d.y + 0.13) * 0.62 + vec2f(scene.time * 0.0035, scene.shore.x);
    let warp = q + 0.3 * vec2f(noise2(q * 1.1), noise2(q * 1.1 + 19.0));
    let body = fbm2(warp * vec2f(1.0, 1.7) * 1.5, 6);
    let lean = normalize(scene.sun.xz) * 0.16;
    let ahead = fbm2((warp + lean) * vec2f(1.0, 1.7) * 1.5, 4);
    let cover = smoothstep(0.34 - 0.62 * scene.clouds, 0.92 - 0.3 * scene.clouds, body + 0.12);
    let lit = clamp(0.62 + 1.7 * (body - ahead), 0.0, 1.3);
    let tint = mix(mix(scene.horizon, scene.zenith, 0.6) * 0.95, scene.horizon * 1.25 + scene.glow * (0.12 + 0.8 * pow(max(toward, 0.0), 5.0)), lit);
    // The lake at our feet mirrors the sky overhead, where one cloud would
    // stretch into a slick.
    let seen = mix(0.8, 0.35 * smoothstep(0.55, 0.2, d.y), scene.mirror);
    color = mix(color, tint, cover * seen * smoothstep(0.015, 0.2, d.y));
  }
  return vec4f(min(color, vec3f(48.0)), 1.0);
}
`;

const waterShader = /* wgsl */`
struct WaterOut { @builtin(position) clip: vec4f, @location(0) at: vec3f }
@vertex fn waterVertex(@builtin(vertex_index) i: u32) -> WaterOut {
  let p = vec2f(select(-1.0, 1.0, (i & 1u) == 1u), select(-1.0, 1.0, i > 1u)) * 190.0;
  let at = vec3f(p.x, scene.level, p.y);
  return WaterOut(scene.viewProj * vec4f(at, 1.0), at);
}

fn slopes(p: vec2f, scale: f32, turn: vec2f, footprint: f32) -> vec2f {
  let uv = (vec2f(p.x * turn.x - p.y * turn.y, p.x * turn.y + p.y * turn.x) * scale) / 256.0;
  let lod = max(0.0, log2(footprint * scale) + 0.3);
  return textureSampleLevel(noiseMap, wrap, uv, lod).ba * 2.0 - 1.0;
}

fn project(d: vec3f) -> vec2f {
  let q = scene.center + vec2f(dot(d, scene.right) * scene.spanX, dot(d, scene.up) * scene.spanY) / max(-dot(d, scene.back), 0.05);
  return q * vec2f(0.5, -0.5) + 0.5;
}

@fragment fn waterColor(in: WaterOut) -> @location(0) vec4f {
  let p = in.at;
  let ray = p - scene.eye;
  let far = length(ray);
  let v = ray / far;
  let t = scene.time;
  let footprint = far / (scene.size.y * scene.spanY * 0.5) / sqrt(max(-v.y, 0.012));
  // Gusts ruffle some reaches of the lake and leave others like glass.
  let gust = smoothstep(-0.5, 0.75, noise2(p.xz * 0.045 + vec2f(t * 0.05, 0.0)) + 0.45 * noise2(p.xz * 0.17 - t * 0.03));
  var slope = slopes(p.xz + vec2f(0.05, 0.03) * t, 1.7, vec2f(0.94, 0.34), footprint) * 0.14;
  slope += slopes(p.xz + vec2f(-0.04, 0.07) * t, 5.3, vec2f(0.5, 0.866), footprint) * 0.24;
  slope += slopes(p.xz + vec2f(0.08, -0.05) * t, 13.7, vec2f(-0.7, 0.714), footprint) * 0.27;
  slope += slopes(p.xz + vec2f(-0.06, -0.09) * t, 34.0, vec2f(0.2, 0.98), footprint) * 0.18;
  // Small rings lap against the rock.
  let r = length(p.xz);
  let lap = exp(-max(r - 0.5, 0.0) * 3.0);
  slope += p.xz / max(r, 0.01) * 0.34 * lap * sin(r * 62.0 - t * 2.6 + 3.0 * noise2(p.xz * 3.0));
  slope *= mix(0.016, 0.075, gust);
  let n = normalize(vec3f(-slope.x, 1.0, -slope.y));

  var bounce = reflect(v, n);
  bounce.y = -abs(bounce.y);
  let own = in.clip.xy / scene.size;
  let shift = project(bounce) - project(v);
  // Ripples too fine to resolve smear the reflection toward the viewer.
  let smear = (0.004 + 0.016 * gust) * smoothstep(2.0, 40.0, far);
  var mirror = vec3f(0.0);
  for (var i = -2; i <= 2; i++) {
    let uv = clamp(own + shift + vec2f(0.0, f32(i) * smear), vec2f(0.002), vec2f(0.998));
    mirror += textureSampleLevel(reflected, clampLinear, uv, 0.0).rgb * 0.2;
  }

  // Close to the rock, look down through clear water to its flanks.
  let deep = clamp(scene.level - islet(p.xz + slope * 0.4), 0.0, 1.0);
  let light = ambient(vec3f(0.0, 1.0, 0.0)) + scene.sunlight * 0.16;
  let web = pow(1.0 - abs(noise2(p.xz * 19.0 + slope * 8.0 + t * 0.25)), 9.0);
  let bed = scene.rock * (0.6 + 0.2 * noise2(p.xz * 26.0)) * (light + scene.sunlight * web * 0.5);
  let clarity = exp(-deep * 13.0) * smoothstep(1.4, 0.55, r);
  let body = mix(scene.water * light, bed, clarity);

  let facing = max(-dot(v, n), 0.0);
  let fresnel = clamp(0.03 + 0.97 * pow(1.0 - facing, 4.2), 0.0, 1.0);
  var color = mix(body, mirror, fresnel);
  let h = normalize(scene.sun - v);
  let sharp = mix(1400.0, 260.0, gust);
  color += scene.glow * 5.0 * pow(max(dot(n, h), 0.0), sharp) * (0.35 + 0.65 * gust) * smoothstep(1.8, 7.0, far);
  let foam = smoothstep(0.022, 0.0, deep) * smoothstep(0.1, 0.5, noise2(p.xz * 55.0 + t * 0.2) + 0.3);
  color = mix(color, light * 0.9, foam * 0.4);
  return finish(color, p);
}
`;

// Each petal, snowflake or firefly follows a path that depends only on the
// time, so a still scene shows them in place and nothing needs simulating.
const driftShader = /* wgsl */`
override weatherKind = 0;
struct DriftOut { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) uv: vec2f, @location(2) normal: vec3f, @location(3) glow: f32 }

@vertex fn driftVertex(@builtin(vertex_index) index: u32, @builtin(instance_index) i: u32) -> DriftOut {
  let a = random(i, 31u);
  let b = random(i, 32u);
  let t = scene.time;
  let corner = vec2f(f32(index & 1u), f32(index >> 1u)) * 2.0 - 1.0;
  // Most drift around the tree. The rest fill the air over the lake.
  let reach = select(2.5, 11.0, a.w > 0.55);
  var p = vec3f(a.x - 0.5, 0.0, a.z - 0.5) * 2.0 * reach;
  var right = scene.right;
  var up = scene.up;
  var size = 0.0;
  var glow = 1.0;
  if (weatherKind == 3 || weatherKind == 4) {
    // Fireflies wander and pulse. Pollen hangs in the light.
    let slow = select(0.09, 0.22, weatherKind == 3);
    p += vec3f(sin(t * slow * (1.0 + b.x) + b.y * TAU), 0.0, cos(t * slow * (1.0 + b.z) + b.w * TAU)) * 0.4;
    p.y = scene.level + 0.06 + 1.5 * a.y * a.y * sqrt(reach / 2.5) + 0.07 * sin(t * 0.7 + b.x * TAU);
    size = select(0.0021, 0.0062, weatherKind == 3) * (0.5 + b.z);
    glow = select(0.4 + 0.3 * sin(t + b.w * TAU), pow(0.5 + 0.5 * sin(t * (0.6 + b.x) + b.y * TAU), 3.0), weatherKind == 3);
  } else {
    let snow = weatherKind == 2;
    let speed = select(0.13, 0.17, snow) * (0.6 + 0.8 * b.x) * sqrt(reach / 2.5);
    let height = 1.7 * sqrt(reach / 2.5);
    let cycle = select(1.75, 1.0, snow);
    let fall = fract(a.y + t * speed / (height * cycle)) * height * cycle;
    let sway = t * (0.5 + 0.6 * b.y) + b.z * TAU;
    p.x += 0.16 * sin(sway) + 0.1 * fall;
    p.z += 0.12 * cos(sway * 0.83);
    // A petal comes to rest on the lake or the rock before it falls again.
    let stone = length(p.xz) < 0.44;
    let floor = select(scene.level + 0.002, islet(p.xz) + 0.004, stone);
    let rest = height + scene.level - fall < floor;
    p.y = max(height + scene.level - fall, floor);
    size = select(0.0088, 0.0036, snow) * (0.55 + 0.75 * b.w) * select(1.0, 2.2, reach > 3.0);
    if (length(p.xz / vec2f(1.0, 0.65)) < scene.foot + 0.03 && rest) { size = 0.0; }
    if (!snow) {
      let spin = select(sway * 2.1, b.z * TAU, rest);
      let tip = select(sway * 1.7, 0.0, rest);
      right = vec3f(cos(spin), 0.0, sin(spin));
      up = vec3f(-sin(spin) * cos(tip), sin(tip), cos(spin) * cos(tip));
    }
  }
  let near = distance(p, scene.eye);
  size *= smoothstep(0.35, 0.9, near);
  // Keep the farthest specks at least a pixel wide and fade them instead.
  let least = near * 1.6 / (scene.size.y * scene.spanY);
  glow *= min(1.0, size * size / (least * least));
  size = select(max(size, least), 0.0, size == 0.0);
  p += (right * corner.x + up * corner.y * select(1.0, 0.72, weatherKind == 1)) * size;
  return DriftOut(scene.viewProj * vec4f(p, 1.0), p, corner, cross(right, up), glow);
}

@fragment fn driftColor(in: DriftOut) -> @location(0) vec4f {
  let r = length(in.uv);
  if (weatherKind == 1) {
    // A notched petal, paler toward its tip.
    let outline = r + 0.22 * smoothstep(0.35, 0.0, abs(in.uv.x)) * step(0.0, in.uv.y) * in.uv.y;
    let alpha = smoothstep(1.0, 0.82, outline) * in.glow;
    let shadow = sunShade(in.at, vec3f(0.0), in.clip.xy);
    let n = normalize(in.normal);
    let light = ambient(vec3f(0.0, 0.8, 0.0)) + scene.sunlight * shadow * (0.35 + 0.5 * abs(dot(n, scene.key)));
    let color = mix(scene.blossom, vec3f(1.0, 0.86, 0.87), 0.5 + 0.4 * in.uv.y) * light;
    return vec4f(weather(color, in.at) * alpha, alpha);
  }
  if (weatherKind == 2) {
    let alpha = smoothstep(1.0, 0.25, r) * 0.85 * in.glow;
    let light = ambient(vec3f(0.0, 0.6, 0.0)) * 1.25 + scene.sunlight * 0.22;
    return vec4f(light * alpha, alpha);
  }
  let core = exp(-r * r * 7.0) - 0.0009;
  let tint = select(scene.glow * 2.2, vec3f(1.6, 1.9, 0.34) * 3.4, weatherKind == 3);
  return vec4f(tint * max(core, 0.0) * in.glow, 0.0);
}
`;

const shadowShader = /* wgsl */`
@vertex fn shadowVertex(@location(0) at: vec3f) -> @builtin(position) vec4f {
  return scene.shadowProj * vec4f(at, 1.0);
}
@vertex fn propShadow(in: PropIn) -> @builtin(position) vec4f {
  return scene.shadowProj * vec4f(standProp(in).at, 1.0);
}
`;

const screenShader = /* wgsl */`
struct Finish { sun: vec2f, shafts: f32, exposure: f32, bloom: f32, time: f32, aspect: f32 }
@group(0) @binding(0) var<uniform> look: Finish;
@group(0) @binding(1) var smoothly: sampler;
@group(0) @binding(2) var a: texture_2d<f32>;
@group(0) @binding(3) var b: texture_2d<f32>;

struct ScreenOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f }
@vertex fn screen(@builtin(vertex_index) i: u32) -> ScreenOut {
  let q = vec2f(select(-1.0, 3.0, i == 1u), select(-1.0, 3.0, i == 2u));
  return ScreenOut(vec4f(q, 0.0, 1.0), q * vec2f(0.5, -0.5) + 0.5);
}

@fragment fn shrink(in: ScreenOut) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(a));
  var sum = textureSampleLevel(a, smoothly, in.uv, 0.0).rgb * 0.25;
  for (var i = 0; i < 4; i++) {
    let d = vec2f(select(-1.0, 1.0, (i & 1) == 1), select(-1.0, 1.0, i > 1));
    sum += textureSampleLevel(a, smoothly, in.uv + d * t, 0.0).rgb * 0.125;
    sum += textureSampleLevel(a, smoothly, in.uv + d * t * vec2f(2.0, 0.0), 0.0).rgb * 0.03125;
    sum += textureSampleLevel(a, smoothly, in.uv + d * t * vec2f(0.0, 2.0), 0.0).rgb * 0.03125;
  }
  return vec4f(sum, 1.0);
}

@fragment fn widen(in: ScreenOut) -> @location(0) vec4f {
  let t = 1.0 / vec2f(textureDimensions(a));
  var sum = vec3f(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let w = f32((2 - abs(x)) * (2 - abs(y))) / 16.0;
      sum += textureSampleLevel(a, smoothly, in.uv + vec2f(f32(x), f32(y)) * t, 0.0).rgb * w;
    }
  }
  return vec4f(sum, 1.0);
}

// Pull the bright sky toward the viewer in rays that the canopy interrupts.
@fragment fn shafts(in: ScreenOut) -> @location(0) vec4f {
  var sum = vec3f(0.0);
  let toward = (look.sun - in.uv);
  let jitter = fract(52.9829189 * fract(dot(in.clip.xy, vec2f(0.06711056, 0.00583715))));
  for (var i = 0; i < 26; i++) {
    let t = (f32(i) + jitter) / 26.0;
    let s = textureSampleLevel(a, smoothly, in.uv + toward * t * 0.82, 0.0);
    sum += min(s.rgb, vec3f(6.0)) * s.a * (1.0 - t * 0.55);
  }
  let away = length(toward * vec2f(look.aspect, 1.0));
  return vec4f(sum / 26.0 * look.shafts * exp(-away * 1.5), 1.0);
}

fn film(color: vec3f) -> vec3f {
  // A compact fit of the AgX display transform keeps bright petals and sky
  // from clipping to flat, saturated patches.
  var x = mat3x3f(0.842479, 0.0423282, 0.0423757, 0.0784336, 0.878469, 0.0784336, 0.0792237, 0.0791661, 0.879143) * max(color, vec3f(1e-6));
  x = clamp((log2(x) + 12.47393) / 16.5, vec3f(0.0), vec3f(1.0));
  let x2 = x * x;
  let x4 = x2 * x2;
  x = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  x = pow(max(x, vec3f(0.0)), vec3f(1.24));
  let gray = dot(x, vec3f(0.2126, 0.7152, 0.0722));
  x = gray + 1.42 * (x - gray);
  return mat3x3f(1.196879, -0.0528969, -0.0529716, -0.0980209, 1.151903, -0.0980435, -0.0990297, -0.0989612, 1.151074) * x;
}

@fragment fn develop(in: ScreenOut) -> @location(0) vec4f {
  var color = textureLoad(a, vec2i(in.clip.xy), 0).rgb;
  color = mix(color, textureSampleLevel(b, smoothly, in.uv, 0.0).rgb, look.bloom);
  color = film(color * look.exposure);
  let edge = (in.uv - 0.5) * vec2f(min(look.aspect, 1.3), 1.0);
  color *= 1.0 - 0.2 * dot(edge, edge);
  // A little grain hides banding across the wide, smooth sky.
  let dither = fract(52.9829189 * fract(dot(in.clip.xy + look.time, vec2f(0.06711056, 0.00583715)))) - 0.5;
  return vec4f(color + dither / 255.0, 1.0);
}
`;

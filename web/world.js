// The 3D view stands the tree in a valley that surrounds it. Start where the
// tree lines up with its painting. Then move in until the horizon, the lake
// and the canopy share one frame. The flower buttons use the same numbers.
const paintingLens = { tilt: .1, reach: 4300, size: 1, middle: 406 };
const worldLens = { tilt: .1, reach: 2200, size: .94, middle: 411 };
const lakeLevel = -.085;

// Colors are sRGB with a brightness. The sun's direction is an angle to the
// right of the view a tree opens with and a height, both in degrees.
const worldThemes = {
  valley: {
    zenith: ["#4d9fc4", 1], horizon: ["#ffe0b0", 1.3], glow: ["#ffab4d", 1.5], sunlight: ["#ffd596", 4.2],
    ground: ["#7d8560", .34], water: ["#3f7f78", .3], rock: ["#8b8574", 1], grass: ["#65842f", 1], leaf: ["#c79a35", 1],
    sun: [21, 8.6], sunSize: .015, clouds: .34, mist: .24, haze: .0003, peak: 300, firs: .35, drift: 4, motes: 420,
  },
  blossom: {
    zenith: ["#a5b2e0", 1.05], horizon: ["#ffcdb8", 1.35], glow: ["#ff9c80", 1.4], sunlight: ["#ffdcc4", 4],
    ground: ["#927a70", .36], water: ["#5d8893", .32], rock: ["#8e8580", 1], grass: ["#76924a", 1], leaf: ["#f58ba4", 1.45],
    sun: [21, 8.8], sunSize: .015, clouds: .45, mist: .24, haze: .0003, peak: 270, firs: .06, drift: 1, motes: 1500, falling: 1,
  },
  moonrise: {
    zenith: ["#28305f", .5], horizon: ["#8f86b8", .5], glow: ["#d9cdf2", .3], sunlight: ["#bcc6ff", 1.35],
    ground: ["#33385c", .22], water: ["#1b2750", .3], rock: ["#6f7090", 1], grass: ["#4c6656", 1], leaf: ["#55648a", 1],
    sun: [-16.2, 8.2], sunSize: .03, clouds: .42, mist: .5, haze: .00055, peak: 300, firs: .75, drift: 3, motes: 240,
    stars: .8, dark: true, exposure: 1.5, bloom: .06, shafts: .025,
  },
  noel: {
    zenith: ["#8e93cb", .8], horizon: ["#ffbf94", 1.15], glow: ["#ff8e55", 1.3], sunlight: ["#ffcb9e", 3],
    ground: ["#9a93a8", .42], water: ["#64748f", .32], rock: ["#7d7573", 1], grass: ["#4f6a51", 1], leaf: ["#5a6b4b", 1],
    sun: [21.5, 7.6], sunSize: .015, clouds: .5, mist: .24, haze: .0003, peak: 300, firs: .9, drift: 2, motes: 1700, snow: 1, bloom: .075,
  },
  evergreen: {
    zenith: ["#7fb0c8", 1], horizon: ["#fdeacb", 1.25], glow: ["#ffc77a", 1.1], sunlight: ["#ffecc8", 3.8],
    ground: ["#93a29c", .42], water: ["#4b8583", .32], rock: ["#7e8079", 1], grass: ["#3f6b45", 1], leaf: ["#35603f", 1],
    sun: [21, 8.6], sunSize: .015, clouds: .42, mist: .24, haze: .00028, peak: 300, firs: .95, drift: 2, motes: 1100, snow: .85,
  },
  starlight: {
    zenith: ["#0f2256", .4], horizon: ["#3d6a9e", .42], glow: ["#8fc3ff", .12], sunlight: ["#b4d6ff", 1.5],
    ground: ["#4a6590", .4], water: ["#0f2b4a", .3], rock: ["#69748a", 1], grass: ["#35564c", 1], leaf: ["#2f5550", 1],
    sun: [-16.4, 8.6], sunSize: 0, clouds: .12, mist: .36, haze: .0004, peak: 310, firs: 1, drift: 2, motes: 1000, snow: 1,
    stars: 1.1, aurora: .8, dark: true, exposure: 1.7, bloom: .06, shafts: .025,
  },
};

function lensAt(progress) {
  const mix = (a, b) => a + (b - a) * progress;
  const { tilt, reach, size, middle } = paintingLens;
  return {
    tilt: mix(tilt, worldLens.tilt), size: mix(size, worldLens.size), middle: mix(middle, worldLens.middle),
    // Move at an even pace to the eye, which slows down close to the tree.
    reach: 1 / mix(1 / reach, 1 / worldLens.reach),
  };
}

function linear([hex, brightness]) {
  return hex.slice(1).match(/../g).map(c => (parseInt(c, 16) / 255) ** 2.2 * brightness);
}

// Match the lens to the tree's place on the page, so the canvas can fill
// the window while the tree stays exactly where the layout puts it.
function worldCamera(angle, box, width, height, foot, { tilt, reach, size, middle }) {
  const level = Math.sqrt(1 - tilt * tilt);
  const c = Math.cos(angle), s = Math.sin(angle);
  const focal = size * reach / 1000;
  const right = [c, 0, s];
  const back = [-s * level, tilt, c * level];
  const up = [s * tilt, level, -c * tilt];
  const target = (foot - 400) / 1000, distance = reach / 1000;
  const eye = [back[0] * distance, target + back[1] * distance, back[2] * distance];
  return {
    right, up, back, eye,
    span: [2 * box.width * focal / width, 2 * box.height * 1.25 * focal / height],
    center: [2 * (box.left + box.width / 2) / width - 1, 1 - 2 * (box.top + box.height * middle / 800) / height],
  };
}

// Reversed, infinite depth keeps both a petal and a far summit in order.
function viewMatrix({ right, up, back, eye, span, center }, mirrored) {
  const near = .1;
  const rows = [
    right.map((v, i) => v * span[0] - back[i] * center[0]),
    up.map((v, i) => v * span[1] - back[i] * center[1]),
    [0, 0, 0],
    back.map(v => -v),
  ].map((row, i) => [...row, (i === 2 ? near : 0) - row.reduce((sum, v, j) => sum + v * eye[j], 0)]);
  if (mirrored) {
    for (const row of rows) {
      row[3] += 2 * lakeLevel * row[1];
      row[1] = -row[1];
    }
  }
  return [0, 1, 2, 3].flatMap(column => rows.map(row => row[column]));
}

function shadowMatrix(key, center, radius) {
  const flat = Math.hypot(key[0], key[2]);
  const side = [key[2] / flat, 0, -key[0] / flat];
  const top = [key[1] * side[2] - key[2] * side[1], key[2] * side[0] - key[0] * side[2], key[0] * side[1] - key[1] * side[0]];
  const rows = [side, top, key].map((axis, i) => {
    const scale = i === 2 ? .25 / radius : 1 / radius;
    return [...axis.map(v => v * scale), (i === 2 ? .5 : 0) - scale * axis.reduce((sum, v, j) => sum + v * center[j], 0)];
  });
  rows.push([0, 0, 0, 1]);
  return [0, 1, 2, 3].flatMap(column => rows.map(row => row[column]));
}

// Place the buildings, boats and stones that belong to a background. Each
// instance is a position, size, heading, tint, brightness and bob.
function furnish(theme, seed, shore) {
  const random = randomRange(seed ^ 0x71c5);
  const { snow = 0, dark } = worldThemes[theme];
  const props = {}, lights = [];
  const put = (mesh, x, y, z, size, yaw = 0, lit = 0, bob = 0) =>
    (props[mesh] ??= []).push([x, y, z, size, yaw, random(0, 1), lit, bob]);
  function ashore(mesh, angle, inland, size, lit = 0, yaw = 0, lift = 0) {
    const r = shoreline(angle, shore) + inland;
    const bank = .35 * Math.min(1, Math.max(0, inland / 3)) + .045 * Math.max(0, inland);
    put(mesh, Math.sin(angle) * r, lakeLevel + bank + lift, -Math.cos(angle) * r, size, yaw - angle, lit);
  }
  function light(x, y, z, reach, color, flicker = 1) {
    lights.push({ at: [x, y, z], reach, color: linear(color), flicker });
  }

  // Stones break the water around the tree and along the whole shore.
  const stones = ["boulder", "slab", "pebble"];
  for (let i = 0; i < 11; i++) {
    const angle = random(0, 6.28), r = .74 + 5 * random(0, 1) ** 1.8, size = random(.04, .13) * (.7 + r * .32);
    put(stones[i % 3], Math.sin(angle) * r, lakeLevel - size * .12, -Math.cos(angle) * r, size, random(0, 6.28));
  }
  for (let i = 0; i < 90; i++) ashore(stones[i % 3], random(0, 6.28), random(-2.4, 2.6), random(.35, 1.7), 0, random(0, 6), -.2);

  // A garden lantern shares the lake with the tree and warms the dusk.
  function lantern(x, z, brightness) {
    put("slab", x, lakeLevel - .025, z, .2, 1);
    put("pebble", x + .16, lakeLevel - .02, z + .1, .09, 2);
    put("lantern", x, lakeLevel + .085, z, .34, .5, dark ? 7 : snow ? 5 : 2.4);
    light(x, lakeLevel + .085 + .235, z, 1.7, ["#ffb25e", brightness]);
  }
  lantern(-.86, -.62, dark ? .5 : .28);

  if (theme === "valley") {
    for (let i = 0; i < 7; i++) put("bird", 7 + i * 1.9, 8.4 + 1.3 * Math.sin(i * 2.3), -58 - i * 2, .8, 2.1 + random(-.3, .3), 0, -1);
  }
  if (theme === "moonrise") {
    put("boat", 15, lakeLevel, -44, 1.7, .35, 7, .5);
    for (let i = 0; i < 26; i++) {
      const angle = i * 2.4, r = 1.15 + 15 * (i / 26) ** 1.5;
      const x = Math.sin(angle) * r, z = -Math.cos(angle) * r;
      put("float", x, lakeLevel, z, .075 + .004 * r, random(0, 6.28), 5, .12);
      if (i < 4) light(x, lakeLevel + .06, z, 1.35, ["#ffa551", .16]);
    }
  }
  if (theme === "noel") {
    // One village ahead of the tree and another across the water.
    for (const [middle, count] of [[-.35, 5], [.35, 4], [2.7, 6]]) {
      for (let i = 0; i < count; i++) {
        const angle = middle + (i - (count - 1) / 2) * .082 + random(-.016, .016);
        ashore(i === count >> 1 ? "church" : "house", angle, random(2, 13), random(3, 4.1), 4, random(-.75, .75), .25);
      }
      ashore("litFir", middle - Math.sign(middle) * .16, 3, 9.5, 8);
    }
  }
  if (theme === "blossom" || theme === "evergreen") {
    for (const angle of [-.31, 2.4]) ashore("bridge", angle, -2.5, 8.5, 0, 0, .25);
  }
  if (theme === "evergreen") for (const angle of [.25, .31, .38, -2.2, 2.05]) ashore("litFir", angle, 2, random(8.5, 11), 16);
  if (theme === "starlight") {
    for (const angle of [-.42, -.35, -.27, .24, .32, .37, .45, 1.6, 2.2, 2.9, -1.4, -2.3]) {
      ashore("litFir", angle, random(1.5, 6), random(7, 13), 8);
    }
    // The star and the first lantern leave the near side of the tree in the
    // dark. Light its flowers from there too.
    lantern(.86, .42, .8);
  }
  return { props, lights: lights.slice(0, 6) };
}

function createWorld(canvas, landscape) {
  const hdr = "rgba16float", depthFormat = "depth32float";
  const rings = 176, spokes = 97, sectors = 24, plants = 7000, blades = 1700;
  const pickWidth = 512, pickHeight = 410;
  let opening, engine;

  // A software adapter draws this scene too slowly to be worth offering.
  async function findAdapter() {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" }).catch(() => null);
    return adapter?.info?.isFallbackAdapter ? null : adapter;
  }

  async function start() {
    const adapter = await findAdapter();
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    const context = canvas.getContext("webgpu");
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: "opaque" });
    const { VERTEX, FRAGMENT, COMPUTE } = GPUShaderStage;
    const { UNIFORM, STORAGE, COPY_DST, INDEX, INDIRECT, MAP_READ, VERTEX: VERTICES } = GPUBufferUsage;
    const { TEXTURE_BINDING, RENDER_ATTACHMENT } = GPUTextureUsage;
    device.onuncapturederror = event => console.error(event.error.message);

    function buffer(size, usage) {
      return device.createBuffer({ size: Math.max(16, Math.ceil(size / 4) * 4), usage: usage | COPY_DST });
    }
    function upload(data, usage) {
      const result = buffer(data.byteLength, usage);
      device.queue.writeBuffer(result, 0, data);
      return result;
    }
    function layout(visibility, ...entries) {
      return device.createBindGroupLayout({
        entries: entries.map((entry, binding) => ({ binding, visibility, ...entry })),
      });
    }
    function group(layout, ...resources) {
      return device.createBindGroup({
        layout, entries: resources.map((resource, binding) => ({
          binding, resource: resource instanceof GPUBuffer ? { buffer: resource } : resource,
        })),
      });
    }

    const uniform = { buffer: {} }, texture = { texture: {} }, filter = { sampler: {} };
    const write = { buffer: { type: "storage" } }, read = { buffer: { type: "read-only-storage" } };
    const layouts = {
      scene: layout(VERTEX | FRAGMENT | COMPUTE, uniform, texture, filter),
      light: layout(FRAGMENT, { texture: { sampleType: "depth" } }, { sampler: { type: "comparison" } }, texture, filter),
      land: layout(COMPUTE, write, write, write),
      cull: layout(COMPUTE, read, read, write, write),
      pose: layout(COMPUTE, read, read, write, uniform),
      screen: layout(FRAGMENT, uniform, filter, texture, texture),
    };
    const layoutOf = (...names) => device.createPipelineLayout({ bindGroupLayouts: names.map(name => layouts[name]) });
    const module = (...code) => device.createShaderModule({ code: code.join("\n") });
    const modules = {
      tree: module(sceneShader, lightShader, treeShader), prop: module(sceneShader, lightShader, propShader),
      ground: module(sceneShader, lightShader, groundShader), sky: module(sceneShader, lightShader, skyShader),
      water: module(sceneShader, lightShader, waterShader), drift: module(sceneShader, lightShader, driftShader),
      shadow: module(sceneShader, lightShader, propShader, shadowShader), screen: module(screenShader),
      land: module(sceneShader, landShader), cull: module(sceneShader, cullShader), pose: module(sceneShader, poseShader),
    };

    // Compile everything in parallel, off the main thread.
    const jobs = [];
    const pipelines = {};
    function keep(name, promise) {
      jobs.push(promise.then(pipeline => { pipelines[name] = pipeline; }));
    }
    function compute(name, entryPoint, group, constants) {
      keep(entryPoint, device.createComputePipelineAsync({
        layout: layoutOf("scene", group), compute: { module: modules[name], entryPoint, constants },
      }));
    }
    compute("land", "shapeLand", "land", { rings, spokes, sectors });
    compute("land", "plantForest", "land");
    compute("cull", "cull", "cull");
    compute("pose", "pose", "pose");

    const slot = (arrayStride, stepMode, ...attributes) => ({
      arrayStride, stepMode, attributes: attributes.map(([shaderLocation, offset, format]) => ({ shaderLocation, offset, format })),
    });
    const posed = slot(32, "vertex", [0, 0, "float32x3"], [1, 16, "float32x3"]);
    const paint = slot(24, "vertex", [2, 0, "unorm8x4"], [3, 4, "float32x4"], [4, 20, "float32"]);
    const flower = slot(48, "vertex", [5, 28, "uint32"]);
    const mesh = slot(36, "vertex", [0, 0, "float32x4"], [1, 16, "float32x4"], [2, 32, "unorm8x4"]);
    const instance = slot(32, "instance", [3, 0, "float32x4"], [4, 16, "float32x4"]);
    const ground = slot(32, "vertex", [0, 0, "float32x4"], [1, 16, "float32x4"]);

    function render(name, [module, vertex, fragment], buffers, options = {}) {
      const { topology, blend, writeMask, constants, depthCompare = "greater", depthWriteEnabled = true } = options;
      for (const mirrored of options.mainOnly ? [false] : [false, true]) {
        const overrides = { ...constants, ...(mirrored && { MIRROR: 1 }) };
        keep(mirrored ? name + "Mirror" : name, device.createRenderPipelineAsync({
          layout: layoutOf("scene", "light"),
          vertex: { module: modules[module], entryPoint: vertex, buffers, constants },
          fragment: { module: modules[module], entryPoint: fragment, constants: overrides, targets: [{ format: hdr, blend, writeMask }] },
          primitive: { topology }, multisample: { count: mirrored ? 1 : 4 },
          depthStencil: { format: depthFormat, depthCompare, depthWriteEnabled },
        }));
      }
    }
    render("tree", ["tree", "treeVertex", "treeColor"], [posed, paint]);
    render("prop", ["prop", "propVertex", "propColor"], [mesh, instance]);
    render("land", ["ground", "landVertex", "landColor"], [ground]);
    render("islet", ["ground", "isletVertex", "isletColor"], []);
    render("blade", ["ground", "bladeVertex", "bladeColor"], [], { topology: "triangle-strip" });
    render("sky", ["sky", "skyVertex", "skyColor"], [], { depthCompare: "greater-equal", depthWriteEnabled: false });
    render("water", ["water", "waterVertex", "waterColor"], [], { topology: "triangle-strip", mainOnly: true });
    const over = { srcFactor: "one", dstFactor: "one-minus-src-alpha" };
    for (const kind of [1, 2, 3, 4]) {
      render("drift" + kind, ["drift", "driftVertex", "driftColor"], [], {
        topology: "triangle-strip", mainOnly: true, depthWriteEnabled: false, writeMask: 7,
        blend: { color: over, alpha: over }, constants: { weatherKind: kind },
      });
    }
    for (const [name, entryPoint, buffers] of [["treeShadow", "shadowVertex", [posed]], ["propShadow", "propShadow", [mesh, instance]]]) {
      keep(name, device.createRenderPipelineAsync({
        layout: layoutOf("scene"), vertex: { module: modules.shadow, entryPoint, buffers },
        depthStencil: { format: depthFormat, depthCompare: "greater", depthWriteEnabled: true },
      }));
    }
    keep("pick", device.createRenderPipelineAsync({
      layout: layoutOf("scene"), vertex: { module: modules.tree, entryPoint: "pickVertex", buffers: [posed, flower] },
      fragment: { module: modules.tree, entryPoint: "treePick", targets: [{ format: "r8uint" }] },
      depthStencil: { format: depthFormat, depthCompare: "greater", depthWriteEnabled: true },
    }));
    const mix = { srcFactor: "constant", dstFactor: "one-minus-constant" }, plus = { srcFactor: "one", dstFactor: "one" };
    for (const [name, target, blend] of [["shrink", hdr], ["widen", hdr, mix], ["shafts", hdr, plus], ["develop", format]]) {
      keep(name, device.createRenderPipelineAsync({
        layout: layoutOf("screen"), vertex: { module: modules.screen, entryPoint: "screen" },
        fragment: { module: modules.screen, entryPoint: name, targets: [{ format: target, blend: blend && { color: blend, alpha: blend } }] },
      }));
    }

    // White noise with mipmaps. The shaders smooth and layer it. Green holds
    // the red channel shifted, which joins two slices of a 3D field.
    const noise = device.createTexture({
      size: [256, 256], format: "rgba8unorm", mipLevelCount: 8, usage: TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const random = randomRange(0x2f6e);
    let level = Uint8Array.from({ length: 256 * 256 * 4 }, () => random(0, 256));
    for (let i = 0; i < 65536; i++) level[i * 4 + 1] = level[(((i >> 8) + 239 & 255) << 8 | (i + 37 & 255)) * 4];
    for (let mipLevel = 0, size = 256; mipLevel < 8; mipLevel++, size /= 2) {
      device.queue.writeTexture({ texture: noise, mipLevel }, level, { bytesPerRow: size * 4 }, [size, size]);
      const next = new Uint8Array(size * size);
      for (let i = 0; i < next.length; i++) {
        const at = (i >> 2) % (size / 2) * 8 + Math.floor((i >> 2) / (size / 2)) * size * 8 + (i & 3);
        next[i] = (level[at] + level[at + 4] + level[at + size * 4] + level[at + size * 4 + 4]) / 4;
      }
      level = next;
    }

    const wrap = device.createSampler({ addressModeU: "repeat", addressModeV: "repeat", magFilter: "linear", minFilter: "linear", mipmapFilter: "linear" });
    const smooth = device.createSampler({ magFilter: "linear", minFilter: "linear" });
    const compare = device.createSampler({ compare: "greater-equal", magFilter: "linear", minFilter: "linear" });
    const view = (width, height, format, options) => device.createTexture({
      size: [width, height], format, usage: RENDER_ATTACHMENT | TEXTURE_BINDING, ...options,
    });
    const blank = view(1, 1, hdr).createView();
    const shadowMap = view(2048, 2048, depthFormat).createView();
    const sceneSize = 624;
    const views = ["main", "mirror", "pick"].map(() => {
      const uniforms = buffer(sceneSize, UNIFORM);
      return { uniforms, group: group(layouts.scene, uniforms, noise.createView(), wrap) };
    });

    const { vertices, indices, meshes } = buildProps();
    const propVertices = upload(vertices, VERTICES), propIndices = upload(indices, INDEX);
    const landVertices = buffer(rings * spokes * sectors * 32, STORAGE | VERTICES);
    const forest = buffer(plants * 32, STORAGE), planted = buffer(4, STORAGE);
    const visible = buffer(plants * 32 * 4, STORAGE | VERTICES), draws = buffer(80, STORAGE | INDIRECT);
    const landGroup = group(layouts.land, landVertices, forest, planted);
    const cullGroup = group(layouts.cull, forest, planted, visible, draws);
    const strip = [];
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < spokes - 1; j++) {
        const a = i * spokes + j;
        strip.push(a, a + 1, a + spokes, a + spokes, a + 1, a + spokes + 1);
      }
    }
    const landIndices = upload(new Uint32Array(strip), INDEX);
    const growth = buffer(16, UNIFORM), look = buffer(32, UNIFORM);
    const resetDraws = new Uint32Array(["fir", "farFir", "broadleaf", "farBroadleaf"].flatMap(name => {
      const { first, count, base } = meshes[name];
      return [count, 0, first, base, 0];
    }));

    // Every petal in view reports its own message for pointers to select.
    const pickColor = view(pickWidth, pickHeight, "r8uint", { usage: RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const pickDepth = view(pickWidth, pickHeight, depthFormat).createView();
    const pickBuffer = device.createBuffer({ size: pickWidth * pickHeight, usage: COPY_DST | MAP_READ });
    await Promise.all(jobs);

    device.lost.then(() => {
      engine = opening = null;
      world.onlost?.();
    });

    let targets, land, plantedModel, treeBuffers, picking;
    let pickBusy = false, pickMissed = false, pickAt = 0;
    let quality = 1, slow = 0, timing = false;

    function resize() {
      const { clientWidth, clientHeight } = canvas;
      const density = Math.min(devicePixelRatio, 2, Math.sqrt(5200000 / (clientWidth * clientHeight))) * Math.sqrt(quality);
      const width = Math.max(16, Math.round(clientWidth * density)), height = Math.max(16, Math.round(clientHeight * density));
      if (targets?.width === width && targets.height === height) return;
      for (const old of targets?.textures ?? []) old.destroy();
      canvas.width = width;
      canvas.height = height;
      const textures = [];
      function target(w, h, format, options) {
        const texture = view(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)), format, options);
        textures.push(texture);
        return texture.createView();
      }
      const samples = { sampleCount: 4, usage: RENDER_ATTACHMENT };
      targets = {
        width, height, textures,
        color: target(width, height, hdr, samples), depth: target(width, height, depthFormat, samples),
        sharp: target(width, height, hdr),
        mirror: target(width / 2, height / 2, hdr), mirrorDepth: target(width / 2, height / 2, depthFormat),
        bloom: Array.from({ length: 6 }, (_, i) => target(width / 2 ** (i + 1), height / 2 ** (i + 1), hdr)),
      };
      targets.light = [targets.mirror, blank].map(mirror => group(layouts.light, shadowMap, compare, mirror, smooth));
      const screenGroup = (a, b = blank) => group(layouts.screen, look, smooth, a, b);
      targets.shrink = targets.bloom.map((_, i) => screenGroup(i ? targets.bloom[i - 1] : targets.sharp));
      targets.widen = targets.bloom.map(source => screenGroup(source));
      targets.shafts = screenGroup(targets.sharp);
      targets.develop = screenGroup(targets.sharp, targets.bloom[0]);
    }

    // Settle on the largest frame this GPU can finish in time.
    function measure() {
      if (timing) return;
      timing = true;
      const start = performance.now();
      device.queue.onSubmittedWorkDone().then(() => {
        timing = false;
        slow = Math.max(0, slow + (performance.now() - start > 26 ? 1 : -1));
        if (slow < 24 || quality < .3) return;
        slow = 0;
        quality *= .7;
      }, () => {});
    }

    function sceneData(theme, camera, matrix, eye, mirrored, size, time) {
      const at = worldThemes[theme], { shore, key, sun, lights, foot, seed } = land;
      const data = [
        ...matrix, ...land.shadow, ...eye, time, ...camera.right, camera.span[0], ...camera.up, camera.span[1],
        ...camera.back, seed & 65535, ...camera.center, ...size, ...sun, at.sunSize, ...key, mirrored ? 1 : 0,
        ...linear(at.sunlight), at.clouds, ...linear(at.zenith), at.stars ?? 0, ...linear(at.horizon), at.mist,
        ...linear(at.glow), at.aurora ?? 0, ...linear(at.ground), at.haze, ...linear(at.water), lakeLevel,
        ...linear(at.rock), at.snow ?? 0, ...linear(at.grass), foot, ...linear(at.leaf), at.peak,
        ...linear(["#f7a6b4", 1]), at.falling ?? 0, ...shore, at.firs, 0, 0, 0,
      ];
      for (let i = 0; i < 6; i++) {
        const light = lights[i];
        data.push(...(light ? [...light.at, light.reach, ...light.color, light.flicker] : Array(8).fill(0)));
      }
      return new Float32Array(data);
    }

    function polar(degrees, height) {
      const a = degrees * Math.PI / 180, b = height * Math.PI / 180;
      return [Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)];
    }

    function settle(tree, model, theme) {
      const vary = randomRange(tree.seed ^ 0x6d2b);
      const shore = [0, 0, 0, 0].map(() => vary(0, 6.28));
      const { sun: [heading, height] } = worldThemes[theme];
      // Lift the light a little above the sun so it reaches into the canopy.
      const key = polar(heading * 1.5, height + 15);
      const { props, lights } = furnish(theme, tree.seed, shore);
      const batches = Object.entries(props).map(([name, list]) => ({
        ...meshes[name], instances: upload(new Float32Array(list.flat()), VERTICES), length: list.length,
      }));
      for (const { instances } of land?.batches ?? []) instances.destroy();
      land = {
        seed: tree.seed, theme, holder: tree.holder, shore, key, sun: polar(heading, height), lights, batches,
        foot: Math.max(...model.foot.map(p => p.x)) / 1000 - .5, shadow: shadowMatrix(key, [0, .3, 0], .86), stale: true,
      };
    }

    function shapeValley(encoder) {
      device.queue.writeBuffer(planted, 0, new Uint32Array(1));
      const pass = encoder.beginComputePass();
      pass.setBindGroup(0, views[0].group);
      pass.setBindGroup(1, landGroup);
      pass.setPipeline(pipelines.shapeLand);
      pass.dispatchWorkgroups(Math.ceil(spokes * sectors / 8), Math.ceil(rings / 8));
      pass.setPipeline(pipelines.plantForest);
      pass.dispatchWorkgroups(Math.ceil(plants * 1.6 / 64));
      pass.end();
      land.stale = false;
    }

    function plantTree(model) {
      for (const old of Object.values(treeBuffers ?? {})) old.destroy?.();
      const { rest, paint, motions, indices, ends } = packTree(model);
      const count = rest.length / 12;
      treeBuffers = {
        rest: upload(rest, STORAGE | VERTICES), paint: upload(paint, VERTICES), motions: upload(motions, STORAGE),
        indices: upload(indices, INDEX), posed: buffer(count * 32, STORAGE | VERTICES), ends, count,
      };
      treeBuffers.group = group(layouts.pose, treeBuffers.rest, treeBuffers.motions, treeBuffers.posed, growth);
      plantedModel = model;
      // Treat every flower as visible until the first readback says otherwise.
      picking = {
        hits: new Uint8Array(pickWidth * pickHeight), visible: new Uint32Array(26).fill(pickWidth ** 2),
        width: pickWidth, height: pickHeight,
      };
    }

    function readPicking(count) {
      pickBusy = true;
      const model = plantedModel;
      pickBuffer.mapAsync(GPUMapMode.READ).then(() => {
        const hits = new Uint8Array(pickBuffer.getMappedRange()).slice();
        pickBuffer.unmap();
        pickBusy = false;
        if (model === plantedModel) {
          picking.hits = hits;
          picking.visible = new Uint32Array(count + 1);
          for (const id of hits) if (id) picking.visible[id]++;
        }
        world.onpick?.(pickMissed);
        pickMissed = false;
      }, () => { pickBusy = false; });
    }

    // Skip the parts of the valley outside the lens.
    function landInView(pass, camera) {
      const middle = Math.atan2(-camera.back[0], camera.back[2]);
      const [left, right] = [-1, 1].map(edge => Math.atan((edge - camera.center[0]) / camera.span[0]));
      const step = 2 * Math.PI / sectors;
      pass.setVertexBuffer(0, landVertices);
      pass.setIndexBuffer(landIndices, "uint32");
      for (let i = 0; i < sectors; i++) {
        const offset = (((i + .5) * step - middle) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
        if (offset + step / 2 < left - .05 || offset - step / 2 > right + .05) continue;
        pass.drawIndexed(strip.length, 1, 0, i * rings * spokes);
      }
    }

    function drawScene(pass, count, mirrored, camera, theme) {
      const pipeline = name => pass.setPipeline(pipelines[mirrored ? name + "Mirror" : name]);
      pass.setBindGroup(0, views[mirrored ? 1 : 0].group);
      pass.setBindGroup(1, targets.light[mirrored ? 1 : 0]);
      pipeline("tree");
      pass.setVertexBuffer(0, treeBuffers.posed);
      pass.setVertexBuffer(1, treeBuffers.paint);
      pass.setIndexBuffer(treeBuffers.indices, "uint32");
      pass.drawIndexed(treeBuffers.ends[count]);
      pipeline("islet");
      pass.draw(83 * 220 * 6);
      pipeline("blade");
      pass.draw(8, blades);
      pipeline("prop");
      pass.setVertexBuffer(0, propVertices);
      pass.setIndexBuffer(propIndices, "uint32");
      for (const { instances, length, first, count, base } of land.batches) {
        pass.setVertexBuffer(1, instances);
        pass.drawIndexed(count, length, first, base);
      }
      for (let i = 0; i < 4; i++) {
        pass.setVertexBuffer(1, visible, i * plants * 32, plants * 32);
        pass.drawIndexedIndirect(draws, i * 20);
      }
      pipeline("land");
      landInView(pass, camera);
      if (!mirrored) {
        pipeline("water");
        pass.draw(4);
      }
      pipeline("sky");
      pass.draw(3);
      const { drift, motes } = worldThemes[theme];
      if (!mirrored && drift) {
        pipeline("drift" + drift);
        pass.draw(4, motes);
      }
    }

    function screenPass(encoder, target, name, group, options = {}) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: target, loadOp: options.keep ? "load" : "clear", storeOp: "store" }],
      });
      pass.setPipeline(pipelines[name]);
      pass.setBindGroup(0, group);
      if (options.share) pass.setBlendConstant([options.share, options.share, options.share, 1]);
      pass.draw(3);
      pass.end();
    }

    function draw({ tree, model, frame, lens, angle, count, grown = count, bloom = 1, time }) {
      const still = time === undefined;
      time ??= 0;
      const theme = landscape.dataset.background in worldThemes ? landscape.dataset.background : "valley";
      canvas.dataset.tone = worldThemes[theme].dark ? "dark" : "light";
      canvas.hidden = false;
      resize();
      const page = canvas.getBoundingClientRect(), place = frame.getBoundingClientRect();
      const box = { left: place.left - page.left, top: place.top - page.top, width: place.width, height: place.height };
      if (land?.seed !== tree.seed || land.theme !== theme || land.holder !== tree.holder) settle(tree, model, theme);
      if (plantedModel !== model) plantTree(model);
      const foot = Math.max(...model.foot.map(p => p.y));
      const camera = worldCamera(angle, box, canvas.clientWidth, canvas.clientHeight, foot, lens);
      const { width, height } = targets;
      const { queue } = device;
      const eye = camera.eye, under = [eye[0], 2 * lakeLevel - eye[1], eye[2]];
      queue.writeBuffer(views[0].uniforms, 0, sceneData(theme, camera, viewMatrix(camera), eye, false, [width, height], time));
      queue.writeBuffer(views[1].uniforms, 0, sceneData(theme, camera, viewMatrix(camera, true), under, true, [width / 2, height / 2], time));
      queue.writeBuffer(growth, 0, new Float32Array([grown, bloom, foot, count]));
      queue.writeBuffer(draws, 0, resetDraws);

      const encoder = device.createCommandEncoder();
      if (land.stale) shapeValley(encoder);
      const work = encoder.beginComputePass();
      work.setBindGroup(0, views[0].group);
      work.setPipeline(pipelines.pose);
      work.setBindGroup(1, treeBuffers.group);
      work.dispatchWorkgroups(Math.ceil(treeBuffers.count / 64));
      work.setPipeline(pipelines.cull);
      work.setBindGroup(1, cullGroup);
      work.dispatchWorkgroups(Math.ceil(plants / 64));
      work.end();

      const depth = (view, storeOp = "discard") => ({ view, depthClearValue: 0, depthLoadOp: "clear", depthStoreOp: storeOp });
      const shade = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: depth(shadowMap, "store") });
      shade.setBindGroup(0, views[0].group);
      shade.setPipeline(pipelines.treeShadow);
      shade.setVertexBuffer(0, treeBuffers.posed);
      shade.setIndexBuffer(treeBuffers.indices, "uint32");
      shade.drawIndexed(treeBuffers.ends[count]);
      shade.end();

      const mirror = encoder.beginRenderPass({
        colorAttachments: [{ view: targets.mirror, loadOp: "clear", storeOp: "store" }],
        depthStencilAttachment: depth(targets.mirrorDepth),
      });
      drawScene(mirror, count, true, camera, theme);
      mirror.end();

      const main = encoder.beginRenderPass({
        colorAttachments: [{ view: targets.color, resolveTarget: targets.sharp, loadOp: "clear", storeOp: "discard" }],
        depthStencilAttachment: depth(targets.depth),
      });
      drawScene(main, count, false, camera, theme);
      main.end();

      const due = still || performance.now() - pickAt > 120;
      const picks = due && !pickBusy;
      if (due && pickBusy) pickMissed = true;
      if (picks) {
        const close = worldCamera(angle, { width: 1000, height: 800, left: 0, top: 0 }, 1000, 800, foot, lens);
        queue.writeBuffer(views[2].uniforms, 0, sceneData(theme, close, viewMatrix(close), eye, false, [pickWidth, pickHeight], time));
        const pass = encoder.beginRenderPass({
          colorAttachments: [{ view: pickColor.createView(), loadOp: "clear", storeOp: "store" }],
          depthStencilAttachment: depth(pickDepth),
        });
        pass.setBindGroup(0, views[2].group);
        pass.setPipeline(pipelines.pick);
        pass.setVertexBuffer(0, treeBuffers.posed);
        pass.setVertexBuffer(1, treeBuffers.rest);
        pass.setIndexBuffer(treeBuffers.indices, "uint32");
        pass.drawIndexed(treeBuffers.ends[count]);
        pass.end();
        encoder.copyTextureToBuffer({ texture: pickColor }, { buffer: pickBuffer, bytesPerRow: pickWidth }, [pickWidth, pickHeight]);
        pickAt = performance.now();
      }

      const { sun } = land, { exposure = 1.65, bloom: halo = .055, shafts: rays = .1 } = worldThemes[theme];
      const ahead = -sun.reduce((sum, v, i) => sum + v * camera.back[i], 0);
      const across = axis => sun.reduce((sum, v, i) => sum + v * axis[i], 0) / Math.max(.05, ahead);
      const sunX = (camera.center[0] + across(camera.right) * camera.span[0]) * .5 + .5;
      const sunY = .5 - (camera.center[1] + across(camera.up) * camera.span[1]) * .5;
      const shafts = rays / halo * Math.max(0, Math.min(1, (ahead - .3) * 2));
      queue.writeBuffer(look, 0, new Float32Array([sunX, sunY, shafts, exposure, halo, time % 61, width / height, 0]));
      targets.bloom.forEach((target, i) => screenPass(encoder, target, "shrink", targets.shrink[i]));
      for (let i = 4; i >= 0; i--) screenPass(encoder, targets.bloom[i], "widen", targets.widen[i + 1], { keep: true, share: .62 });
      if (shafts > 0) screenPass(encoder, targets.bloom[0], "shafts", targets.shafts, { keep: true });
      screenPass(encoder, context.getCurrentTexture().createView(), "develop", targets.develop);
      queue.submit([encoder.finish()]);
      if (picks) readPicking(count);
      measure();
      return picking;
    }

    return {
      draw,
      settled: () => device.queue.onSubmittedWorkDone().catch(() => {}),
      hide() {
        // Free the large frame buffers but keep the compiled pipelines.
        for (const texture of targets?.textures ?? []) texture.destroy();
        targets = null;
        canvas.width = canvas.height = 1;
      },
    };
  }

  const world = {
    supported: findAdapter().then(Boolean),
    async open() {
      opening ??= start().catch(error => {
        console.warn("3D is unavailable", error);
        return null;
      });
      engine = await opening;
      if (!engine) opening = null;
      return !!engine;
    },
    draw: options => engine.draw(options),
    // Resolves once the frames drawn so far have reached the screen.
    settled: () => engine?.settled(),
    hide() {
      canvas.hidden = true;
      engine?.hide();
    },
  };
  return world;
}

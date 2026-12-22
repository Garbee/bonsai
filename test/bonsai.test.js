import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

// Run the same classic scripts used by both the file and HTTP previews.
function preview(saved = null) {
  let seed = 0;
  const context = createContext({
    crypto: { getRandomValues: values => values.fill(seed++) },
    localStorage: {
      getItem: () => saved,
      setItem: (_, json) => { saved = json; },
    },
  });
  for (const file of ["bonsai.js", "holders.js", "model.js", "scenery.js", "view.js", "garden.js"]) {
    runInContext(readFileSync(new URL(`../web/${file}`, import.meta.url), "utf8"), context);
  }
  return context;
}

test("the seed reproduces the branches and the ordered flower sites", () => {
  const { generateBonsai } = preview();
  const tree = generateBonsai(42);
  const other = generateBonsai(43);
  assert.notDeepEqual(other.branches, tree.branches);
  assert.notDeepEqual(other.flowers, tree.flowers);
  assert.deepEqual(generateBonsai(42), tree);
  // Catch accidental changes to where previously saved messages appear.
  assert.deepEqual({ ...tree.flowers[0] }, { x: 520, y: 125 });
  assert.deepEqual({ ...tree.flowers[24] }, { x: 218, y: 390 });
});

test("all 25 flowers fit on the canopy with room for touch targets", () => {
  const { generateBonsai } = preview();
  for (let i = 0; i <= 256; i++) {
    const { flowers, pads } = generateBonsai(Math.floor(i * 0xffffffff / 256));
    assert.equal(flowers.length, 25);
    flowers.forEach(({ x, y }, index) => {
      assert.ok(x >= 45 && x <= 955 && y >= 45 && y <= 755);
      assert.ok(pads.some(p => ((x - p.x) / p.rx) ** 2 + ((y - p.y) / p.ry) ** 2 < 1.04));
      for (const other of flowers.slice(0, index)) {
        assert.ok(Math.hypot(other.x - x, other.y - y) >= 82);
      }
    });
  }
});

test("3D flower sites are stable and leave the 2D layout intact", () => {
  const { generateBonsai, modelBonsai } = preview();
  // Seed 20 includes a pad that forks straight from a trunk joint.
  for (const seed of [20, 42, 0xffffffff]) {
    const tree = generateBonsai(seed);
    const { flowers } = modelBonsai(tree);
    assert.deepEqual(tree, generateBonsai(seed));
    assert.equal(flowers.length, 25);
    assert.deepEqual(flowers, modelBonsai(tree).flowers);
  }
});

test("3D blossom shapes vary by tree seed and message position", () => {
  const { generateBonsai, modelBonsai } = preview();
  // Counting vertices distinguishes different petal counts and layers
  // without mistaking a change in position, rotation or tint for a new shape.
  function blossomSizes(seed) {
    const { vertices, flowers } = modelBonsai(generateBonsai(seed));
    const sizes = flowers.map(() => 0);
    for (const { flower } of vertices) {
      if (flower) sizes[flower - 1]++;
    }
    return sizes;
  }
  const sizes = blossomSizes(42);
  assert.ok(new Set(sizes).size > 1);
  assert.notDeepEqual(blossomSizes(43), sizes);
  assert.deepEqual(blossomSizes(42), sizes);
});

function render(drawModel, model, angle, count, grown, bloom, time) {
  let pixels;
  const context = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: image => { pixels = image.data; },
  };
  const canvas = { width: 200, height: 160, getContext: () => context };
  const { hits, visible } = drawModel(canvas, model, angle, count, grown, bloom, undefined, time);
  return { pixels, hits, visible };
}

test("wind rustles the 3D canopy and updates petal hits without moving the pot", () => {
  const { generateBonsai, modelBonsai, drawModel } = preview();
  const model = modelBonsai(generateBonsai(42));
  const at = time => render(drawModel, model, 0, 12, 12, 1, time);
  const first = at(0);
  const gust = at(.4);
  const canopyEnd = 110 * 200 * 4;
  assert.notDeepEqual(first.pixels.slice(0, canopyEnd), gust.pixels.slice(0, canopyEnd));
  assert.deepEqual(first.pixels.slice(canopyEnd), gust.pixels.slice(canopyEnd));
  assert.notDeepEqual(first.hits, gust.hits);
  for (let id = 1; id <= 12; id++) {
    assert.equal(gust.hits.filter(hit => hit === id).length, gust.visible[id]);
  }
  assert.deepEqual(at(0), first);
});

test("petals ruffle as a 3D flower opens and its center stays put", () => {
  const { generateBonsai, modelBonsai, drawModel, treeCamera } = preview();
  const model = modelBonsai(generateBonsai(42));
  // Isolate the flower so moving leaves can't account for a changed outline.
  model.triangles = model.triangles.filter(i => model.vertices[i].flower === 1);
  const at = (time, bloom) => render(drawModel, model, 0, 1, 0, bloom, time);
  const { x, y } = treeCamera(0)(model.flowers[0]);
  const center = Math.round(x / 5) + Math.round(y / 5) * 200;
  const heart = frame => frame.pixels.slice(center * 4, center * 4 + 4);
  assert.equal(at(.4, 0).visible[1], 0);
  for (const bloom of [.5, 1]) {
    const first = at(0, bloom), gust = at(.4, bloom);
    assert.notDeepEqual(first.hits, gust.hits);
    assert.equal(first.hits[center], 1);
    assert.equal(gust.hits[center], 1);
    assert.deepEqual(heart(first), heart(gust));
  }
});

function interactiveView(mode = "3d", onChange) {
  const app = preview();
  const frames = new Set(), angles = [], times = [];
  const background = { hidden: true, dataset: { background: "valley" } };
  const scene = { hidden: true, clientWidth: 1200, clientHeight: 900, builds: [], draws: [] };
  const motion = { matches: false };
  const doc = { hidden: false, addEventListener(name, callback) { this[name] = callback; } };
  Object.assign(app, {
    performance: { now: () => 0 },
    matchMedia: () => motion,
    requestAnimationFrame: callback => { frames.add(callback); return callback; },
    cancelAnimationFrame: callback => frames.delete(callback),
    ResizeObserver: class {
      constructor(resize) { scene.resize = resize; }
      observe(canvas) { assert.equal(canvas, scene); }
    },
    buildScenery(canvas, seed, theme) {
      scene.builds.push([seed, theme, canvas.width, canvas.height]);
      return time => scene.draws.push(time);
    },
    devicePixelRatio: 1,
    modelBonsai: () => ({ foot: [{ x: 500, y: 750, z: 0 }], flowers: [] }),
    modelTarget: () => ({}),
    drawBonsai() {},
    drawModel: ({ width, height }, _, angle, count, grown, bloom, target, time) => {
      assert.deepEqual([width, height], [2000, 1600]);
      angles.push(angle);
      times.push(time);
      return { hits: [], visible: [] };
    },
  });
  const canvas = {
    width: 2000, height: 1600, clientWidth: 900, style: {},
    ownerDocument: doc, classList: { toggle() {} }, removeAttribute() {},
    parentElement: { style: { setProperty() {} } },
    setAttribute() {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 720 }),
  };
  const right = {}, toggle = { setAttribute(name, value) { this[name] = value; } };
  const rotation = { hidden: true, querySelector: id => id === "#rotate-right" ? right : {} };
  const flowers = { children: [], childElementCount: 0, querySelector: () => null };
  const leaves = {};
  const scenery = app.createScenery(scene, background);
  const view = app.createTreeView(canvas, flowers, toggle, rotation, leaves, mode, onChange, scenery);
  view.render(42);
  function step(now) {
    assert.equal(frames.size, 1);
    const [callback] = frames;
    frames.clear();
    callback(now);
  }
  return { angles, background, canvas, doc, frames, leaves, motion, right, rotation, scene, step, times, toggle, view };
}

test("only 3D draws scenery, reusing the same landscape for wind, turns and messages", () => {
  const { background, scene, right, step, times, toggle, view } = interactiveView("2d");
  assert.equal(background.hidden, false);
  assert.equal(scene.hidden, true);
  assert.equal(scene.builds.length, 0);
  toggle.onclick();
  assert.equal(background.hidden, true);
  assert.equal(scene.hidden, false);
  step(100);
  right.onclick();
  step(250);
  view.render(42);
  assert.deepEqual(scene.draws, [...new Set(times)]);
  assert.deepEqual(scene.builds, [[42, "valley", 1200, 900]]);
  background.dataset.background = "moonrise";
  view.render(42);
  view.render(43);
  assert.deepEqual(scene.builds.slice(1), [[42, "moonrise", 1200, 900], [43, "moonrise", 1200, 900]]);
  toggle.onclick();
  scene.resize();
  assert.equal(scene.hidden, true);
  assert.equal(background.hidden, false);
  assert.equal(background.dataset.background, "moonrise");
  assert.equal(scene.builds.length, 3);
});

test("turning the plant leaves a still landscape untouched, even after the wind stops", () => {
  const { angles, frames, motion, right, scene, step } = interactiveView();
  step(100);
  const still = scene.draws.at(-1);
  assert.ok(still > 0);
  motion.matches = true;
  motion.onchange();
  right.onclick();
  step(120);
  assert.notEqual(angles.at(-1), 0);
  assert.deepEqual(scene.draws, [0, still]);
  scene.clientWidth = 390;
  scene.clientHeight = 844;
  scene.resize();
  scene.resize();
  assert.deepEqual(scene.builds.slice(1), [[42, "valley", 390, 844]]);
  assert.deepEqual(scene.draws, [0, still, still]);
  assert.equal(frames.size, 0);
});

test("only view=3d starts in 3D and the switch keeps its state across trees", () => {
  for (const mode of [null, "2d", "unknown"]) {
    const { angles, toggle, rotation, leaves } = interactiveView(mode);
    assert.equal(angles.length, 0);
    assert.equal(toggle["aria-checked"], "false");
    assert.equal(rotation.hidden, true);
    assert.equal(leaves.hidden, false);
  }

  const changes = [];
  const { angles, canvas, toggle, rotation, leaves, view } = interactiveView("3d", () => changes.push(view.threeD));
  assert.deepEqual(angles, [0]);
  assert.equal(toggle["aria-checked"], "true");
  assert.equal(rotation.hidden, false);
  assert.equal(leaves.hidden, true);
  assert.equal(canvas.tabIndex, 0);
  toggle.onclick();
  view.render(43);
  assert.equal(rotation.hidden, true);
  toggle.onclick();
  view.render(44);
  assert.equal(rotation.hidden, false);
  assert.deepEqual(changes, [false, true]);
});

test("wind runs only in a visible 3D view with motion enabled", () => {
  const { angles, doc, frames, motion, right, step, times, toggle } = interactiveView();
  step(10);
  assert.equal(times.length, 1);
  step(100);
  assert.ok(times[1] > times[0]);
  assert.deepEqual(angles, [0, 0]);
  doc.hidden = true;
  doc.visibilitychange();
  assert.equal(frames.size, 0);
  doc.hidden = false;
  doc.visibilitychange();
  step(200);
  motion.matches = true;
  motion.onchange();
  assert.equal(frames.size, 0);
  right.onclick();
  step(210);
  assert.equal(times.at(-1), undefined);
  assert.equal(frames.size, 0);
  motion.matches = false;
  motion.onchange();
  step(300);
  assert.ok(times.at(-1) > 0);
  toggle.onclick();
  assert.equal(frames.size, 0);
});

test("button, keyboard and drag turns keep the original resolution on every frame", () => {
  const { canvas, right, step, angles, frames } = interactiveView();
  right.onclick();
  step(100);
  step(250);
  canvas.onkeydown({ key: "ArrowLeft", preventDefault() {} });
  step(100);
  step(250);
  canvas.onpointerdown({ isPrimary: true, button: 0, pointerId: 1, clientX: 100, clientY: 50 });
  assert.equal(frames.size, 0);
  canvas.onpointermove({ pointerId: 1, clientX: 250 });
  step(300);
  canvas.onlostpointercapture({ pointerId: 1 });
  assert.ok(angles[1] > 0 && angles[1] < angles[2]);
  assert.ok(angles[3] < angles[2] && angles[3] > angles[4]);
  assert.ok(angles[5] > angles[4]);
  step(400);
  assert.equal(angles[6], angles[5]);
});

test("a new 3D blossom grows from its site without shrinking earlier flowers", () => {
  const { generateBonsai, modelBonsai, drawModel } = preview();
  const model = modelBonsai(generateBonsai(42));
  const before = render(drawModel, model, 0, 2);
  const start = render(drawModel, model, 0, 3, 2, 0);
  const halfway = render(drawModel, model, 0, 3, 2, .5);
  const end = render(drawModel, model, 0, 3, 2, 1);
  assert.deepEqual(start.pixels, before.pixels);
  assert.ok(halfway.visible[3] > 0 && halfway.visible[3] < end.visible[3]);
  assert.deepEqual(end, render(drawModel, model, 0, 3));
});

test("the 3D rendering changes with the viewing angle and repeats for the same seed", () => {
  const { generateBonsai, modelBonsai, drawModel } = preview();
  const tree = generateBonsai(42);
  const model = modelBonsai(tree);
  const front = render(drawModel, model, 0, 25);
  assert.ok(front.pixels.some(value => value > 0));
  assert.notDeepEqual(render(drawModel, model, Math.PI / 2, 25).pixels, front.pixels);
  assert.deepEqual(render(drawModel, model, 0, 25), front);
  assert.deepEqual(render(drawModel, modelBonsai(tree), 0, 25), front);
});

test("an overhanging branch casts shade but an unopened flower does not", () => {
  const { drawModel } = preview();
  const point = (x, y, z, flower = 0) => ({ x, y, z, r: 100, g: 100, b: 100, flower });
  const patch = [point(460, 370, 0), point(540, 370, 0), point(500, 440, 0)];
  const lit = render(drawModel, { vertices: patch, triangles: [0, 1, 2] }, 0, 0);
  function withCover(flower) {
    // The cover is above the patch in the camera, between it and the sun.
    const cover = [point(200, 200, -50, flower), point(580, 200, -50, flower),
      point(390, 200, 280, flower)];
    return render(drawModel, { vertices: [...patch, ...cover], triangles: [0, 1, 2, 3, 4, 5] }, 0, 0);
  }
  const center = (81 * 200 + 100) * 4;
  const shaded = withCover(0);
  assert.equal(shaded.pixels[center + 3], 255);
  assert.ok(shaded.pixels[center] < lit.pixels[center]);
  assert.deepEqual(withCover(1), lit);
});

test("each 3D holder has its own silhouette without moving the tree or its flowers", () => {
  const { generateBonsai, modelBonsai, drawModel, treeCamera } = preview();
  const tree = generateBonsai(42);
  const original = render(drawModel, modelBonsai(tree), 0, 25);
  const silhouettes = new Set();
  const holders = ["jade", "terracotta", "porcelain", "cranberry", "holly", "frost"];
  for (const holder of holders) {
    const model = modelBonsai({ ...tree, holder });
    for (const angle of [0, Math.PI / 4, Math.PI / 2]) {
      const foot = model.foot.map(treeCamera(angle));
      assert.ok(Math.max(...foot.map(p => p.y)) < 800, `${holder} foot clipped at ${angle}`);
    }
    const { pixels, hits } = render(drawModel, model, 0, 25);
    if (holder === "jade") assert.deepEqual(pixels, original.pixels);
    assert.deepEqual(hits, original.hits);
    const canopyEnd = 110 * 200 * 4;
    assert.deepEqual(pixels.slice(0, canopyEnd), original.pixels.slice(0, canopyEnd));
    const alpha = pixels.slice(canopyEnd).filter((_, i) => i % 4 === 3);
    silhouettes.add(alpha.join(""));
  }
  assert.equal(silhouettes.size, holders.length);
});

test("foliage hides both the petals and the click target until the tree turns", () => {
  const { generateBonsai, modelBonsai, drawModel } = preview();
  const model = modelBonsai(generateBonsai(42));
  // The first two sites on this tree face opposite sides of the canopy.
  const front = render(drawModel, model, 0, 2);
  const side = render(drawModel, model, Math.PI / 2, 2);
  const back = render(drawModel, model, Math.PI, 2);
  assert.deepEqual(front.pixels, render(drawModel, model, 0, 1).pixels);
  assert.deepEqual(render(drawModel, model, Math.PI, 1).pixels, render(drawModel, model, Math.PI, 0).pixels);
  assert.equal(front.visible[2], 0);
  assert.equal(back.visible[1], 0);
  assert.ok(front.visible[1] > side.visible[1] && side.visible[1] > 0);
  assert.ok(back.visible[2] > side.visible[2] && side.visible[2] > 0);
  for (const { hits, visible } of [front, side, back]) {
    for (const id of [1, 2]) {
      assert.equal(hits.filter(hit => hit === id).length, visible[id]);
    }
  }
});

test("the offline sample, manual creation and rollover each draw a seed exactly once", () => {
  const { loadGarden, newTree, addLocalMessage, saveGarden } = preview();
  assert.equal(loadGarden(undefined, true).trees[0].seed, 0);
  const garden = loadGarden();
  assert.equal(garden.trees[0].seed, 0);
  garden.current = garden.trees.push(newTree("Test", 1)) - 1;
  addLocalMessage(garden, { text: "Thanks!", sender: "Pat" });
  saveGarden(garden);
  const { trees } = loadGarden();
  assert.equal(trees[1].seed, 1);
  assert.equal(trees[1].messages[0].text, "Thanks!");
  assert.equal(trees[trees[1].next].seed, 2);
});

test("upgrading a garden preserves saved seeds and message order", () => {
  const old = { current: 1, trees: [
    { seed: 754, messages: [] },
    { messages: [{ text: "First" }, { text: "Second" }] },
  ] };
  const { loadGarden } = preview(JSON.stringify(old));
  const upgraded = loadGarden();
  old.trees[1].seed = 0;
  assert.deepEqual(JSON.parse(JSON.stringify(upgraded)), old);
  assert.deepEqual(loadGarden(), upgraded);
});

test("localStorage keeps only a bookmark and the last seen flower count for shared trees", () => {
  const { loadGarden, rememberTree, saveGarden } = preview();
  const garden = loadGarden();
  assert.equal(garden.trees.length, 0);
  const tree = { id: "first", title: "Thanks", seed: 42, limit: 1, number: 1, messages: [] };
  rememberTree(garden, tree);
  rememberTree(garden, { ...tree, messages: [{ text: "Thanks!", sender: "Pat" }] });
  rememberTree(garden, { ...tree, number: 2 });
  saveGarden(garden);
  assert.deepEqual(JSON.parse(JSON.stringify(loadGarden())), {
    current: 1,
    trees: [
      { id: "first", title: "Thanks", limit: 1, number: 1, count: 1 },
      { id: "first", title: "Thanks", limit: 1, number: 2, count: 0 },
    ],
  });
});

test("upgrading private messages keeps their local rollover separate from the shared link", () => {
  const tree = { id: "first", title: "Thanks", seed: 42, limit: 1, number: 1 };
  const old = { current: 0, trees: [
    { ...tree, messages: [{ text: "Private", sender: "Pat" }], next: 1 },
    { title: "Thanks", seed: 10, limit: 1, number: 2, messages: [] },
    { ...tree, id: "second", messages: [] },
  ] };
  const { loadGarden, rememberTree, saveGarden } = preview(JSON.stringify(old));
  const garden = loadGarden();
  assert.equal(garden.trees[0].id, undefined);
  assert.equal(garden.trees[garden.trees[0].next].seed, 10);
  assert.equal(garden.trees[2].id, "second");
  assert.equal(garden.trees[2].messages, undefined);
  rememberTree(garden, { ...tree, messages: [] });
  assert.equal(garden.current, 3);
  assert.equal(garden.trees[3].count, 0);
  saveGarden(garden);
  assert.deepEqual(loadGarden(), garden);
  assert.equal(loadGarden().trees[0].messages[0].text, "Private");
});

test("the offline collection includes synced rollovers and keeps private copies in place", () => {
  const { loadGarden, rememberTree, includeSavedTrees } = preview();
  const garden = loadGarden();
  const privateTree = { title: "Thanks", number: 1, messages: [{ text: "Private" }], next: 1 };
  garden.trees.push(privateTree, { ...privateTree, number: 2, messages: [] });
  const first = { id: "one", title: "Thanks", number: 1, limit: 1, messages: [] };
  rememberTree(garden, first);
  const synced = [
    { ...first, messages: [{ text: "Shared" }] },
    { ...first, number: 2 },
    { ...first, id: "two" },
  ];
  includeSavedTrees(garden, synced);
  includeSavedTrees(garden, synced);
  assert.equal(garden.current, 2);
  assert.equal(garden.trees.length, 5);
  assert.equal(garden.trees[0], privateTree);
  assert.equal(garden.trees[privateTree.next].number, 2);
  assert.equal(garden.trees[2].count, 1);
  assert.equal(garden.trees[2].messages, undefined);
  assert.equal(garden.trees[3].number, 2);
  assert.equal(garden.trees[4].id, "two");
});

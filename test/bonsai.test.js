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
  for (const file of ["bonsai.js", "holders.js", "model.js", "props.js", "world.js", "view.js", "garden.js"]) {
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

// Stand in for the GPU. Tests decide whether it opens and when it's lost.
function interactiveView(mode = "3d", { opens = true, gpu = true } = {}) {
  const app = preview();
  const frames = new Set(), draws = [], paintings = [], changes = [];
  const motion = { matches: false };
  const body = {
    style: { setProperty(name, value) { this[name] = value; } },
    classList: { toggle(name, on) { body[name] = on; } },
  };
  const doc = { hidden: false, body, addEventListener(name, callback) { this[name] = callback; } };
  Object.assign(app, {
    performance: { now: () => 0 },
    matchMedia: () => motion,
    requestAnimationFrame: callback => { frames.add(callback); return callback; },
    cancelAnimationFrame: callback => frames.delete(callback),
    addEventListener: (name, callback) => { app[name] = callback; },
    ResizeObserver: class {
      constructor(resize) { this.resize = resize; }
      observe(target) { target.resize = this.resize; }
    },
    drawBonsai: (canvas, tree) => paintings.push(tree.seed),
  });
  const canvas = {
    clientWidth: 900, style: {}, ownerDocument: doc,
    classList: { toggle(name, on) { canvas[name] = on; } },
    setAttribute() {}, setPointerCapture() {},
    removeAttribute(name) { if (name === "tabindex") delete canvas.tabIndex; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 900, height: 720 }),
  };
  const toggle = { hidden: true, setAttribute(name, value) { this[name] = value; } };
  const left = {}, right = {};
  const rotation = { querySelector: id => id === "#rotate-right" ? right : left };
  const buttons = Array.from({ length: 3 }, () => ({ hidden: false, style: {} }));
  const flowers = { children: buttons, childElementCount: buttons.length, querySelector: () => null };
  const world = gpu && {
    supported: Promise.resolve(true), hides: 0, visible: [0, 900, 900, 900],
    open: () => Promise.resolve(opens),
    settled: () => Promise.resolve(),
    draw(frame) {
      draws.push({ ...frame, depth: body.style["--depth"] ?? 0 });
      return { hits: new Uint8Array(512 * 410), visible: this.visible, width: 512, height: 410 };
    },
    hide() { this.hides++; },
  };
  const view = app.createTreeView(canvas, flowers, toggle, rotation, {}, mode, () => changes.push(view.threeD), world || undefined);
  view.render(42);
  let clock = 0;
  function step(now) {
    assert.equal(frames.size, 1);
    const [callback] = frames;
    frames.clear();
    clock = now;
    callback(now);
  }
  return {
    app, body, buttons, canvas, changes, doc, draws, flowers, frames, motion, paintings, right, rotation, step, toggle, view, world,
    depth: () => body.style["--depth"] ?? 0,
    // Run every frame until the view reaches the side the switch shows.
    async arrive() {
      await settle();
      const side = Number(view.threeD);
      do step(clock + 50); while (body.style["--depth"] !== side);
      return clock;
    },
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("only view=3d starts in 3D and the switch keeps its state across trees", async () => {
  for (const mode of [null, "2d", "unknown"]) {
    const { draws, toggle, rotation, view } = interactiveView(mode);
    await settle();
    assert.equal(draws.length, 0);
    assert.equal(view.threeD, false);
    assert.equal(toggle.hidden, false);
    assert.equal(toggle["aria-checked"], "false");
    assert.equal(rotation.hidden, true);
  }

  const { arrive, canvas, changes, draws, paintings, toggle, rotation, view } = interactiveView();
  assert.equal(toggle["aria-checked"], "true");
  assert.equal(toggle["aria-busy"], "true");
  await arrive();
  assert.equal(toggle["aria-busy"], "false");
  assert.equal(rotation.hidden, false);
  assert.equal(canvas.tabIndex, 0);
  view.render(43);
  assert.equal(draws.at(-1).tree.seed, 43);
  toggle.onclick();
  await arrive();
  assert.equal(rotation.hidden, true);
  assert.equal(canvas.tabIndex, undefined);
  view.render(44);
  toggle.onclick();
  await arrive();
  assert.equal(draws.at(-1).tree.seed, 44);
  assert.deepEqual(paintings, [42, 43, 44]);
  assert.deepEqual(changes, [false, true]);
});

test("the camera sets out from the painting and moves in without a jump", async () => {
  const { app, arrive, body, draws, toggle } = interactiveView("2d");
  toggle.onclick();
  await arrive();
  const [painting, valley] = ["paintingLens", "worldLens"].map(name => runInContext(name, app));
  // The first frame waits out of sight while the GPU catches up.
  assert.equal(draws[0].depth, 0);
  assert.ok(Math.abs(draws[0].lens.reach - painting.reach) < 1e-6);
  assert.ok(Math.abs(draws.at(-1).lens.reach - valley.reach) < 1e-6);
  assert.equal(draws.at(-1).depth, 1);
  assert.equal(body["in-valley"], true);
  for (let i = 1; i < draws.length; i++) {
    const step = draws[i].depth - draws[i - 1].depth;
    assert.ok(step >= 0 && step < .06);
    assert.ok(draws[i].lens.reach <= draws[i - 1].lens.reach);
  }
});

test("the switch turns back halfway and closes the valley only under the painting", async () => {
  const { arrive, body, depth, draws, frames, step, toggle, world } = interactiveView();
  await settle();
  step(0);
  step(800);
  const halfway = depth();
  assert.ok(halfway > .3 && halfway < .8);
  toggle.onclick();
  step(800);
  assert.equal(depth(), halfway);
  step(850);
  assert.ok(depth() < halfway);
  assert.equal(world.hides, 0);
  await arrive();
  assert.equal(depth(), 0);
  assert.equal(world.hides, 1);
  assert.equal(body["in-valley"], false);
  assert.equal(frames.size, 0);
  const drawn = draws.length;
  // A press during the wait cancels the crossing before anything is drawn.
  toggle.onclick();
  toggle.onclick();
  await settle();
  assert.equal(draws.length, drawn);
});

test("a turned tree faces the front again before its painting shows", async () => {
  const { arrive, draws, right, step, toggle } = interactiveView();
  const now = await arrive();
  right.onclick();
  step(now + 250);
  assert.ok(draws.at(-1).angle > .5);
  const turned = draws.length;
  toggle.onclick();
  await arrive();
  const back = draws.slice(turned);
  assert.ok(back.some(({ angle }) => angle > .1));
  for (const { angle, depth } of back) if (depth < .5) assert.ok(Math.abs(angle) < 1e-9);
});

test("flower buttons follow the camera and hide behind leaves only in the valley", async () => {
  const { app, arrive, buttons, step, toggle, view, world } = interactiveView("2d");
  const at = ({ x, y }) => [x / 10 + "%", y / 8 + "%"];
  const places = () => buttons.map(({ style }) => [style.left, style.top]);
  const tree = app.generateBonsai(42);
  const painted = Array.from(tree.flowers.slice(0, 3), at);
  assert.deepEqual(places(), painted);
  world.visible = [0, 900, 0, 900];
  toggle.onclick();
  await settle();
  step(0);
  step(300);
  assert.deepEqual(places(), painted);
  assert.ok(buttons.every(({ hidden }) => !hidden));
  await arrive();
  const project = app.treeCamera(0, app.lensAt(1));
  const sites = Array.from(app.modelBonsai(tree).flowers.slice(0, 3), site => at(project(site)));
  places().flat().forEach((place, i) => assert.ok(Math.abs(parseFloat(place) - parseFloat(sites.flat()[i])) < 1e-6));
  assert.deepEqual(buttons.map(({ hidden }) => hidden), [false, true, false]);
  // Paper gets the painting with every flower, whatever is on the screen.
  app.beforeprint();
  assert.deepEqual(places(), painted);
  assert.ok(buttons.every(({ hidden }) => !hidden));
  app.afterprint();
  assert.equal(buttons[1].hidden, true);
  assert.equal(view.threeD, true);
});

test("the tree turns to a covered flower once the view arrives", async () => {
  const { arrive, buttons, draws, flowers, step, world } = interactiveView();
  world.visible = [0, 900, 0, 900];
  flowers.querySelector = selector => selector === "[aria-current]" ? buttons[1] : null;
  const now = await arrive();
  assert.ok(draws.every(({ angle }) => angle === 0));
  step(now + 250);
  assert.notEqual(draws.at(-1).angle, 0);
});

test("the painting stays when WebGPU is missing, fails or is lost", async () => {
  const missing = interactiveView("3d", { gpu: false });
  await settle();
  assert.equal(missing.view.threeD, false);
  assert.equal(missing.toggle.hidden, true);
  assert.deepEqual(missing.paintings, [42]);

  const failed = interactiveView("3d", { opens: false });
  await settle();
  assert.equal(failed.draws.length, 0);
  assert.equal(failed.toggle["aria-checked"], "false");
  assert.equal(failed.toggle["aria-busy"], "false");
  assert.deepEqual(failed.changes, [false]);

  const lost = interactiveView();
  await lost.arrive();
  lost.world.onlost();
  assert.deepEqual(lost.changes, [false]);
  assert.equal(lost.depth(), 0);
  assert.equal(lost.frames.size, 0);
  // Someone can try again.
  lost.toggle.onclick();
  await lost.arrive();
  assert.equal(lost.depth(), 1);
});

test("reduced motion swaps the views at once and holds the scene still", async () => {
  const { canvas, depth, draws, frames, motion, right, step, toggle } = interactiveView("2d");
  motion.matches = true;
  toggle.onclick();
  await settle();
  step(0);
  assert.equal(depth(), 1);
  assert.equal(draws.length, 2);
  assert.equal(draws[1].time, undefined);
  assert.equal(frames.size, 0);
  right.onclick();
  step(10);
  assert.equal(draws.length, 3);
  canvas.resize();
  assert.equal(draws.length, 4);
  toggle.onclick();
  step(20);
  assert.equal(depth(), 0);
  assert.equal(frames.size, 0);
});

test("wind runs only in a visible 3D view with motion enabled", async () => {
  const { arrive, doc, draws, frames, motion, right, step, toggle } = interactiveView();
  const now = await arrive();
  const before = draws.at(-1).time;
  step(now + 50);
  assert.ok(draws.at(-1).time > before);
  assert.equal(draws.at(-1).angle, 0);
  doc.hidden = true;
  doc.visibilitychange();
  assert.equal(frames.size, 0);
  doc.hidden = false;
  doc.visibilitychange();
  step(now + 100);
  motion.matches = true;
  motion.onchange();
  assert.equal(frames.size, 0);
  right.onclick();
  step(now + 110);
  assert.equal(draws.at(-1).time, undefined);
  assert.equal(frames.size, 0);
  motion.matches = false;
  motion.onchange();
  step(now + 200);
  assert.ok(draws.at(-1).time > 0);
  toggle.onclick();
  await arrive();
  assert.equal(frames.size, 0);
});

test("the camera puts each flower under its button in any window", () => {
  const app = preview();
  const model = app.modelBonsai(app.generateBonsai(42));
  const foot = Math.max(...model.foot.map(p => p.y));
  for (const [width, height, box] of [
    [1440, 900, { left: 410, top: 210, width: 620, height: 496 }],
    [390, 844, { left: 16, top: 240, width: 358, height: 286.4 }],
  ]) {
    for (const [angle, near] of [[0, 0], [.4, .5], [.7, 1], [Math.PI, 1], [-2, 1]]) {
      const lens = app.lensAt(near);
      const project = app.treeCamera(angle, lens);
      const m = app.viewMatrix(app.worldCamera(angle, box, width, height, foot, lens));
      for (const { x, y, z } of model.flowers) {
        const at = [(x - 500) / 1000, (foot - y) / 1000, z / 1000, 1];
        const [cx, cy, , w] = [0, 1, 2, 3].map(row => at.reduce((sum, v, i) => sum + v * m[i * 4 + row], 0));
        const button = project({ x, y, z });
        assert.ok(Math.abs((cx / w + 1) / 2 * width - (box.left + button.x * box.width / 1000)) < .01);
        assert.ok(Math.abs((1 - cy / w) / 2 * height - (box.top + button.y * box.height / 800)) < .01);
      }
    }
  }
});

test("the GPU mesh keeps the shape and flower order of the 3D model", () => {
  const { generateBonsai, modelBonsai, packTree } = preview();
  const model = modelBonsai(generateBonsai(42));
  const { rest, indices, ends } = packTree(model);
  assert.deepEqual([...indices.slice(0, model.triangles.length)], [...model.triangles]);
  assert.ok(rest.length >= model.vertices.length * 12);
  model.vertices.forEach(({ x, y, z }, i) => {
    assert.deepEqual([...rest.slice(i * 12, i * 12 + 3)], [x, y, z].map(Math.fround));
    assert.ok(Math.abs(Math.hypot(...rest.slice(i * 12 + 4, i * 12 + 7)) - 1) < 1e-3);
  });
  // Unopened flowers sit past the end of what gets drawn.
  assert.equal(ends.length, 26);
  ends.forEach((end, count) => {
    const flowers = new Set(Array.from(indices.slice(0, end), i => model.vertices[i].flower ?? 0));
    assert.equal(Math.max(...flowers), count);
  });
});

test("lanterns light Starlight's flowers from both sides of the tree", () => {
  const { furnish } = preview();
  const { lights, props } = furnish("starlight", 42, [1, 2, 3, 4]);
  assert.equal(props.lantern.length, 2);
  const [a, b] = lights.map(({ at: [x, , z] }) => ({ x, z }));
  assert.ok(a.x * b.x + a.z * b.z < -.8 * Math.hypot(a.x, a.z) * Math.hypot(b.x, b.z));
  assert.equal(furnish("valley", 42, [1, 2, 3, 4]).props.lantern.length, 1);
});

test("trees and buildings on the shore agree with the land in the shader", () => {
  const app = preview();
  const source = readFileSync(new URL("../web/shaders.js", import.meta.url), "utf8");
  const [, formula] = source.match(/fn shoreline\(a: f32\)[^{]*{[^}]*return ([^;]+);/);
  const shader = runInContext(`(a, [x, y, z, w]) => { const { sin } = Math, s = { x, y, z, w }; return ${formula}; }`, app);
  for (let a = 0; a < 7; a += .37) {
    const phases = [a, 2 * a, 1, 5 - a];
    assert.ok(Math.abs(app.shoreline(a, phases) - shader(a, phases)) < 1e-9);
  }
});

test("the painted and the 3D tree line up where one fades into the other", () => {
  const { generateBonsai, modelBonsai, treeCamera, lensAt } = preview();
  const project = treeCamera(0, lensAt(0));
  for (const seed of [20, 42, 754]) {
    const tree = generateBonsai(seed);
    // Single flowers stand nearer or farther on their pads. Together they
    // show whether the tree itself has moved.
    const sites = modelBonsai(tree).flowers.map(project);
    for (const axis of ["x", "y"]) {
      const drift = sites.reduce((sum, site, i) => sum + site[axis] - tree.flowers[i][axis], 0) / sites.length;
      assert.ok(Math.abs(drift) < 10);
    }
  }
});

test("button, keyboard and drag turns move the camera on every frame", async () => {
  const { arrive, canvas, right, step, draws, frames } = interactiveView();
  await arrive();
  const angles = [];
  const turn = now => { step(now); angles.push(draws.at(-1).angle); };
  right.onclick();
  turn(100);
  turn(250);
  canvas.onkeydown({ key: "ArrowLeft", preventDefault() {} });
  turn(100);
  turn(250);
  canvas.onpointerdown({ isPrimary: true, button: 0, pointerId: 1, clientX: 100, clientY: 50 });
  assert.equal(frames.size, 0);
  canvas.onpointermove({ pointerId: 1, clientX: 250 });
  turn(300);
  canvas.onlostpointercapture({ pointerId: 1 });
  turn(400);
  assert.ok(angles[0] > 0 && angles[0] < angles[1]);
  assert.ok(angles[2] < angles[1] && angles[2] > angles[3]);
  assert.ok(angles[4] > angles[3]);
  assert.equal(angles[5], angles[4]);
});

test("each 3D holder has its own shape without moving the tree or its flowers", () => {
  const { generateBonsai, modelBonsai } = preview();
  const tree = generateBonsai(42);
  const original = modelBonsai(tree);
  const shapes = new Set();
  const holders = ["jade", "terracotta", "porcelain", "cranberry", "holly", "frost"];
  for (const holder of holders) {
    const model = modelBonsai({ ...tree, holder });
    assert.deepEqual(model.flowers, original.flowers);
    const canopy = ({ vertices }) => vertices.filter(v => v.y < 590).map(({ x, y, z }) => [x, y, z]);
    assert.deepEqual(canopy(model), canopy(original));
    shapes.add(JSON.stringify(model.vertices.filter(v => v.y > 640).map(({ x, y, z, r }) => [x, y, z, r])));
  }
  assert.equal(shapes.size, holders.length);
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

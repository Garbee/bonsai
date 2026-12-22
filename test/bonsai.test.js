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
  for (const file of ["bonsai.js", "model.js", "view.js", "garden.js"]) {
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

function render(drawModel, model, angle, count) {
  let pixels;
  const context = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: image => { pixels = image.data; },
  };
  const canvas = { width: 200, height: 160, getContext: () => context };
  const { hits, visible } = drawModel(canvas, model, angle, count);
  return { pixels, hits, visible };
}

test("the 3D rendering changes with the viewing angle and repeats for the same seed", () => {
  const { generateBonsai, modelBonsai, drawModel } = preview();
  const tree = generateBonsai(42);
  const front = render(drawModel, modelBonsai(tree), 0, 25);
  assert.ok(front.pixels.some(value => value > 0));
  assert.notDeepEqual(render(drawModel, modelBonsai(tree), Math.PI / 2, 25).pixels, front.pixels);
  assert.deepEqual(render(drawModel, modelBonsai(tree), 0, 25), front);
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
  const { loadGarden, newTree, addMessage, saveGarden } = preview();
  assert.equal(loadGarden(undefined, true).trees[0].seed, 0);
  const garden = loadGarden();
  assert.equal(garden.trees[0].seed, 0);
  garden.current = garden.trees.push(newTree("Test", 1)) - 1;
  addMessage(garden, { text: "Thanks!", sender: "Pat" });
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

test("the web preview waits for a tree link and preserves messages when reopened", () => {
  const { loadGarden, openTree, addMessage, saveGarden } = preview();
  const garden = loadGarden();
  assert.equal(garden.trees.length, 0);
  const tree = { id: "first", title: "Thanks", seed: 42, limit: 1 };
  openTree(garden, tree);
  addMessage(garden, { text: "Thanks!", sender: "Pat" });
  saveGarden(garden);
  const saved = loadGarden();
  openTree(saved, tree);
  assert.equal(saved.trees.length, 2);
  assert.equal(saved.trees[saved.current].seed, 42);
  assert.equal(saved.trees[0].messages[0].text, "Thanks!");
  assert.equal(saved.trees[saved.trees[0].next].number, 2);
});

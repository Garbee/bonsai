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
  for (const file of ["bonsai.js", "garden.js"]) {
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

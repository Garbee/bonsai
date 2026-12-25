import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

const web = new URL("../web/", import.meta.url);
const read = file => readFileSync(new URL(file, web), "utf8");

function open(localStorage) {
  const dataset = {};
  const context = createContext({ localStorage, document: { documentElement: { dataset } } });
  runInContext(read("font.js"), context);
  return { dataset, ...runInContext("({ chooseFont, currentFont })", context) };
}

function storage(saved) {
  const values = new Map(saved);
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("OpenDyslexic returns on the next visit until the reader switches back", () => {
  const localStorage = storage();
  const first = open(localStorage);
  assert.equal(first.currentFont(), "atkinson");
  first.chooseFont("opendyslexic", assert.fail);
  assert.equal(first.dataset.font, "opendyslexic");
  assert.equal(open(localStorage).currentFont(), "opendyslexic");
  first.chooseFont("atkinson", assert.fail);
  assert.ok(!("font" in first.dataset));
  assert.equal(open(localStorage).currentFont(), "atkinson");
});

test("an unknown saved font falls back to Atkinson Hyperlegible", () => {
  assert.equal(open(storage([["bonsai.font", "papyrus"]])).currentFont(), "atkinson");
});

test("blocked storage still changes the font for this visit", () => {
  const blocked = () => { throw new Error("blocked"); };
  const { chooseFont, currentFont } = open({ getItem: blocked, setItem: blocked });
  let warnings = 0;
  chooseFont("opendyslexic", () => warnings++);
  assert.equal(currentFont(), "opendyslexic");
  assert.equal(warnings, 1);
});

// A missing file or family wouldn't fail in a browser. It would quietly show
// a system font to someone who picked this one to be able to read.
test("every choice in the dialog names a font that ships with the app", () => {
  const css = read("style.css");
  const choices = [...read("index.html").matchAll(/name="font" value="(\w+)"/g)].map(match => match[1]);
  assert.deepEqual(choices, ["atkinson", "opendyslexic"]);
  const faces = [...css.matchAll(/@font-face \{\s*font-family: "?([^";]+)"?;[^}]*?url\(([^)]+)\)/g)];
  for (const [, , file] of faces) assert.ok(existsSync(new URL(file, web)), file);
  for (const choice of choices) {
    const [, family] = css.match(new RegExp(`\\[data-font="${choice}"\\] \\{\\s*--font: "?([^",]+)`));
    assert.ok(faces.some(face => face[1] === family), family);
  }
});

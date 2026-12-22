import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../web/haiku.js", import.meta.url), "utf8");
const { countSyllables, haikuLines } = runInNewContext(script + "\n({ countSyllables, haikuLines })");

test("a haiku starts with three empty counts and follows the 5–7–5 pattern", () => {
  const blank = haikuLines("");
  assert.deepEqual(Array.from(blank, row => row.target), [5, 7, 5]);
  assert.deepEqual(Array.from(blank, row => row.count), [0, 0, 0]);
  for (const poem of [
    "An old silent pond\nA frog jumps into the pond\nSplash! Silence again.",
    "A quiet morning\nSunlight dances on the leaves\nThanks for being here",
    "Haikus are easy\nBut sometimes they don’t make sense\nRefrigerator",
  ]) {
    assert.deepEqual(Array.from(haikuLines(poem), row => row.count), [5, 7, 5], poem);
  }
});

test("explicit breaks preserve blank and extra lines without adding more targets", () => {
  const lines = haikuLines("  Soft rain  \r\n\r\nOne two three four five six\nA little more\n");
  assert.deepEqual(Array.from(lines, row => row.line),
    ["  Soft rain  ", "", "One two three four five six", "A little more", ""]);
  assert.deepEqual(Array.from(lines, row => row.count), [2, 0, 6, 4, 0]);
  assert.deepEqual(Array.from(lines, row => row.target), [5, 7, 5, undefined, undefined]);
});

test("English estimates handle punctuation, contractions, vowel pairs and common endings", () => {
  for (const [line, expected] of [
    ["  … 🌸 — 123!?  ", 0],
    ["BLUE sky! Rain-soaked leaves…", 5],
    ["We're here—I didn’t go.", 6],
    ["little ripples", 4],
    ["walked, loved, wanted", 4],
    ["wishes, waves, roses", 5],
    ["beautiful butterfly", 6],
    ["playing café", 4],
  ]) {
    assert.equal(countSyllables(line), expected, line);
  }
});

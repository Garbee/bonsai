import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

function client(options = {}) {
  const context = createContext(options);
  for (const file of ["reader", "garden", "keepsake"]) {
    runInContext(readFileSync(new URL(`../web/${file}.js`, import.meta.url), "utf8"), context);
  }
  return context;
}

function storage() {
  const values = new Map();
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

const tree = { id: "test", number: 1, seed: 42, messages: [{ text: "Welcome!", sender: "Sam" }] };

test("the first visit establishes a baseline, then counts new messages per link and tree", () => {
  const localStorage = storage();
  const { visitFlowers } = client({ localStorage });
  const first = visitFlowers(tree);
  first.update(1);
  assert.equal(first.fresh.size, 0);
  first.update(3);
  assert.deepEqual([...first.fresh], [1, 2]);
  // A late POST response for the second flower leaves the third one new.
  first.update(3, 1);
  assert.deepEqual([...first.fresh], [2]);
  const full = { ...tree, messages: Array(5).fill(tree.messages[0]) };
  const returning = visitFlowers(full);
  returning.update(5);
  assert.deepEqual([...returning.fresh], [3, 4]);
  for (const other of [{ ...full, number: 2 }, { ...full, id: "other" }]) {
    const visit = visitFlowers(other);
    visit.update(5);
    assert.equal(visit.fresh.size, 0);
  }
  // A stale cache or another tab must not move the visit count backwards.
  first.update(3);
  const again = visitFlowers(full);
  again.update(5);
  assert.equal(again.fresh.size, 0);
  assert.deepEqual([...localStorage.values.values()], ["5", "5", "5"]);
});

test("a draft survives reload and rollover but stays in its tab and on its own link", () => {
  const sessionStorage = storage();
  const { saveDraft } = client({ sessionStorage });
  saveDraft({ ...tree, accessKey: "private" }, "Thank you", "Dee");
  assert.deepEqual([...sessionStorage.values.values()].map(value => JSON.parse(value)),
    [{ text: "Thank you", sender: "Dee" }]);
  const reloaded = client({ sessionStorage });
  assert.equal(reloaded.loadDraft({ ...tree, number: 2 }).text, "Thank you");
  assert.equal(reloaded.loadDraft({ ...tree, id: "other" }), null);
  assert.equal(client({ sessionStorage: storage() }).loadDraft(tree), null);
  reloaded.saveDraft(tree, "", "");
  assert.equal(reloaded.loadDraft(tree), null);
  assert.equal(sessionStorage.values.size, 0);
});

test("Haiku mode follows its draft and clears when switched off or discarded", () => {
  const sessionStorage = storage();
  const { saveDraft } = client({ sessionStorage });
  const poem = "Soft rain\nOn the leaves";
  saveDraft(tree, poem, "Dee", true);
  const reloaded = client({ sessionStorage });
  assert.equal(reloaded.loadDraft(tree).haiku, true);
  reloaded.saveDraft(tree, poem, "Dee", false);
  assert.deepEqual({ ...client({ sessionStorage }).loadDraft(tree) }, { text: poem, sender: "Dee" });
  reloaded.saveDraft(tree, "", "", true);
  assert.equal(reloaded.loadDraft(tree), null);
  assert.equal(sessionStorage.values.size, 0);
});

test("a message keeps its submission key until it changes or posts", () => {
  const sessionStorage = storage();
  const { saveDraft, submissionKey } = client({ sessionStorage, crypto });
  saveDraft(tree, "Thank you ", "Dee");
  const key = submissionKey(tree, "Thank you", "Dee");
  assert.match(key, /^[0-9a-f]{32}$/);
  assert.equal(submissionKey(tree, "Thank you", "Dee"), key);

  // Reloading, switching Haiku mode or undoing an edit still makes it a retry.
  const reloaded = client({ sessionStorage, crypto });
  reloaded.saveDraft(tree, "Thank you!", "Dee");
  reloaded.saveDraft(tree, "Thank you", "Dee", true);
  assert.equal(reloaded.submissionKey({ ...tree, number: 2 }, "Thank you", "Dee"), key);
  assert.equal(reloaded.loadDraft(tree).haiku, true);
  assert.notEqual(reloaded.submissionKey({ ...tree, id: "other" }, "Thank you", "Dee"), key);

  const edited = reloaded.submissionKey(tree, "Thank you!", "Dee");
  assert.notEqual(edited, key);
  assert.notEqual(reloaded.submissionKey(tree, "Thank you!", "Sam"), edited);
  // Posting clears the draft. The same words then make a second flower.
  const posted = reloaded.submissionKey(tree, "Thank you", "Dee");
  reloaded.saveDraft(tree, "", "");
  assert.notEqual(reloaded.submissionKey(tree, "Thank you", "Dee"), posted);
  const blocked = client({ crypto });
  assert.equal(blocked.submissionKey(tree, "Hi", ""), blocked.submissionKey(tree, "Hi", ""));
});

test("blocked storage still allows drafts and live arrival counts", () => {
  const { loadDraft, saveDraft, visitFlowers } = client();
  saveDraft(tree, "Hello", "");
  assert.equal(loadDraft(tree).text, "Hello");
  let warned = false;
  const visit = visitFlowers(tree, () => { warned = true; });
  visit.update(2);
  assert.equal(warned, true);
  assert.deepEqual([...visit.fresh], [1]);
});

test("the keepsake preserves message order, literal user text and line breaks without scripts or links", () => {
  const { keepsakeHTML } = client();
  const html = keepsakeHTML("Mira & </title>", [
    { sender: "<img>", text: "A & B\n<script>hello</script>" },
    { sender: "Dee", text: "🌸".repeat(150) },
  ], "data:image/jpeg;base64,AAAA");
  assert.ok(html.includes("Mira &amp; &lt;/title&gt;"));
  assert.ok(html.includes("From &lt;img&gt;"));
  assert.ok(html.includes("A &amp; B\n&lt;script&gt;hello&lt;/script&gt;"));
  assert.ok(html.indexOf("From Dee") > html.indexOf("From &lt;img&gt;"));
  assert.ok(html.includes("🌸".repeat(150)));
  assert.equal(html.match(/<article>/g).length, 2);
  assert.equal(html.match(/<img /g).length, 1);
  assert.doesNotMatch(html, /<script|https?:|\?tree=/i);
});

test("the keepsake embeds only the reader's font, without a switch, and works without it", async () => {
  let online = true;
  const { keepsakeFonts, keepsakeHTML } = client({
    AbortSignal,
    fetch: async file => ({ ok: online, blob: async () => file }),
    FileReader: class {
      readAsDataURL(file) {
        this.result = `data:font/woff2;base64,${file}`;
        queueMicrotask(() => this.onload());
      }
    },
  });
  const fontsFor = async (font, text) =>
    [...await keepsakeFonts(font, text)].map(({ data }) => data.split(",")[1]);
  assert.deepEqual(await fontsFor("atkinson", "Zoë’s “thank you” – €5 🌸"), ["atkinson.woff2"]);
  assert.deepEqual(await fontsFor("atkinson", "Dąbrowska"), ["atkinson.woff2", "atkinson-ext.woff2"]);
  assert.deepEqual(await fontsFor("opendyslexic", "Dąbrowska"), ["opendyslexic.woff2"]);

  const page = async font => keepsakeHTML("Mira", tree.messages, "data:image/jpeg;base64,AAAA",
    await keepsakeFonts(font, "Dąbrowska"));
  const families = { atkinson: '"Atkinson","Atkinson Extended",system-ui', opendyslexic: '"OpenDyslexic",system-ui' };
  for (const [font, family] of Object.entries(families)) {
    const html = await page(font);
    assert.match(html, /font-src data:/);
    assert.ok(html.includes(`font:1.1rem/1.6 ${family}`), font);
    assert.doesNotMatch(html, /<script|<input|<button|https?:/i);
  }

  online = false;
  assert.deepEqual(await fontsFor("opendyslexic", "Dąbrowska"), []);
  assert.doesNotMatch(await page("atkinson"), /@font-face|Atkinson/);
});

test("live updates preserve the selected flower, reading position and keyboard focus", () => {
  const handlers = {};
  const controls = new Map();
  function element() {
    return {
      children: [],
      classList: { toggle() {}, add() {} },
      setAttribute(key, value) { this[key] = value; },
      removeAttribute(key) { delete this[key]; },
      append(child) { this.children.push(child); },
      get childElementCount() { return this.children.length; },
      querySelector: get,
      focus() { document.activeElement = this; },
    };
  }
  function get(id) {
    if (!controls.has(id)) controls.set(id, element());
    return controls.get(id);
  }
  const document = {
    createElement: element,
    addEventListener(type, callback) { handlers[type] = callback; },
    querySelector: () => null,
  };
  const { createReader } = client({
    get, document, localStorage: storage(), warnStorage: assert.fail,
    setTimeout() {}, ResizeObserver: class { observe() {} },
  });
  const reader = createReader({ render() {}, reveal() {} });
  reader.show(tree);
  const flowers = get("flowers").children;
  const first = flowers[0];
  first.focus();
  const two = [...tree.messages, { sender: "Pat", text: "Two" }];
  reader.show({ ...tree, messages: two });
  assert.equal(flowers[0], first);
  assert.equal(document.activeElement, first);
  assert.equal(get("new-messages").textContent, "1 new");
  get("new-messages").onclick();
  assert.equal(get("message").textContent, "Two");
  assert.equal(flowers[1]["aria-current"], "true");
  assert.equal(get("forward").disabled, true);

  reader.show({ ...tree, messages: [...two, { sender: "Dan", text: "Three" }] });
  assert.equal(get("message").textContent, "Two");
  assert.equal(get("position").textContent, "2 of 3");
  assert.equal(get("forward").disabled, false);
  assert.equal(document.activeElement, get("close-reader"));
  handlers.keydown({ key: "ArrowRight", preventDefault() {} });
  assert.equal(get("message").textContent, "Three");
  assert.equal(get("new-messages").hidden, true);
  assert.equal(flowers[1]["aria-current"], undefined);
  assert.equal(flowers[2]["aria-current"], "true");
  handlers.keydown({ key: "Escape", preventDefault() {} });
  assert.equal(get("read").hidden, true);
  assert.equal(document.activeElement, get("read-all"));
});

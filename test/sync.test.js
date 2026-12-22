import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

const script = name => readFileSync(new URL(`../web/${name}.js`, import.meta.url), "utf8");

function client(fetch) {
  const context = createContext({
    fetch, AbortSignal, IDBKeyRange: { bound: (start, end) => ({ start, end }) },
    setTimeout: callback => queueMicrotask(callback),
  });
  runInContext(script("sync"), context);
  return context;
}

const first = {
  id: "a".repeat(32), number: 1, seed: 0, title: "Winter", limit: 2,
  background: "evergreen", holder: "holly", writable: true,
  messages: [{ text: "One", sender: "Pat" }, { text: "Two", sender: "Sam" }],
};
const next = { ...first, number: 2, seed: 0xffffffff, messages: [] };

test("only public tree data and ordered flowers enter the offline copy", () => {
  const { publicTree, syncStart } = client();
  const copy = publicTree(first.id, {
    ...first, accessKey: "private", messages: first.messages.map(m => ({ ...m, secret: true })),
  });
  assert.deepEqual(structuredClone(copy), first);
  assert.throws(() => publicTree("b".repeat(32), first));
  assert.throws(() => publicTree(first.id, { ...first, limit: 1 }));
  assert.throws(() => publicTree(first.id, { ...first, seed: null }));
  const saved = new Map([[2, next]]);
  assert.equal(syncStart(saved), 1);
  saved.set(1, { ...first, messages: [] });
  assert.equal(syncStart(saved), 1);
  saved.set(1, copy);
  assert.equal(syncStart(saved), 2);
});

test("offline reads keep each link and tree number separate and never lose a later flower", async () => {
  // Model the IndexedDB requests used by the reader and writer. Complete
  // transactions after all queued requests have delivered their results.
  const rows = new Map();
  function request(result) {
    const req = { result };
    queueMicrotask(() => req.onsuccess());
    return req;
  }
  const store = {
    get: key => request(rows.get(key.join("/"))),
    put: tree => rows.set([tree.id, tree.number].join("/"), structuredClone(tree)),
    getAll: ({ start, end }) => request([...rows.values()].filter(tree =>
      tree.id === start[0] && tree.number >= start[1] && tree.number <= end[1])),
  };
  const db = {
    transaction(name, mode) {
      assert.equal(name, "trees");
      const tx = { objectStore: () => store };
      if (mode === "readwrite") setImmediate(() => tx.oncomplete());
      return tx;
    },
  };
  const { saveSnapshots } = client();
  await saveSnapshots(db, [first, next]);
  const other = { ...first, id: "b".repeat(32), messages: [] };
  await saveSnapshots(db, [other, { ...first, messages: first.messages.slice(0, 1) }]);
  const { loadSnapshots } = client();
  assert.deepEqual(await loadSnapshots(db, first.id), [first, next]);
  assert.deepEqual(await loadSnapshots(db, other.id), [other]);
});

test("a reader retries from its last page, follows rollovers and ignores a cancelled response", async () => {
  const controller = new AbortController();
  const calls = [], received = [], failures = [];
  const replies = [
    Response.json([first], { headers: { ETag: '"one"' } }),
    new Response(null, { status: 304 }),
    null,
    Response.json([first, next]),
    Response.json([next]),
  ];
  const { watchTrees } = client(async (url, { headers }) => {
    calls.push([url.split("/").at(-1), headers["If-None-Match"]]);
    const response = replies.shift();
    if (!replies.length) controller.abort();
    if (!response) throw new Error("Offline");
    return response;
  });
  await watchTrees(first.id, 1, controller.signal,
    trees => received.push(structuredClone(trees)), missing => failures.push(missing));
  assert.deepEqual(calls, [
    ["1", undefined], ["1", '"one"'], ["1", '"one"'], ["1", undefined], ["2", undefined],
  ]);
  assert.deepEqual(failures, [false]);
  assert.deepEqual(received, [[first], [first, next]]);
});

test("offline navigation reuses the shell without intercepting API calls or credentials", async () => {
  const handlers = {};
  const origin = "https://bonsai.example";
  const assets = ["/index.html", "/tree.js", "/evergreen.webp"];
  const cache = { match: path => assets.find(asset => asset === path) };
  const context = createContext({
    URL, assets, cacheName: "bonsai-assets-test", importScripts() {},
    self: { location: { origin }, addEventListener: (type, handler) => { handlers[type] = handler; } },
    caches: { open: async () => cache },
  });
  runInContext(script("sw"), context);
  function offline(path, method = "GET") {
    let result;
    const request = { method, url: new URL(path, origin).href };
    handlers.fetch({ request, respondWith: response => { result = response; } });
    return result;
  }
  assert.equal(await offline(`/?tree=${first.id}&number=2`), "/index.html");
  assert.equal(await offline("/evergreen.webp"), "/evergreen.webp");
  assert.equal(offline("https://another.example/tree.js"), undefined);
  assert.equal(offline("/api/config"), undefined);
  assert.equal(offline(`/api/trees/${first.id}/sync/1`), undefined);
  assert.equal(offline(`/api/trees/${first.id}/messages`, "POST"), undefined);
  assert.equal(offline("/api/trees", "POST"), undefined);
});

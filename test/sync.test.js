import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createContext, runInContext } from "node:vm";

const script = name => readFileSync(new URL(`../web/${name}.js`, import.meta.url), "utf8");

function client(fetch, delays = []) {
  const context = createContext({
    fetch, AbortSignal, IDBKeyRange: { bound: (start, end) => ({ start, end }) },
    setTimeout: (callback, delay) => {
      delays.push(delay);
      queueMicrotask(callback);
    },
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

test("a reader without a wait checks back later and stays connected", async () => {
  const controller = new AbortController();
  const tags = [], delays = [], received = [], failures = [];
  const busy = after => new Response(null, { status: 429, headers: after && { "Retry-After": after } });
  const replies = [
    busy("30"), Response.json([first], { headers: { ETag: '"one"' } }),
    busy("20"), busy("Wed, 23 Dec 2026 12:00:00 GMT"), busy(), Response.json([first, next]),
  ];
  const { watchTrees } = client(async (url, { headers }) => {
    tags.push(headers["If-None-Match"]);
    const response = replies.shift();
    if (!replies.length) controller.abort();
    return response;
  }, delays);
  await watchTrees(first.id, 1, controller.signal,
    trees => received.push(trees.length), missing => failures.push(missing));
  assert.deepEqual(tags, [undefined, undefined, '"one"', '"one"', '"one"', '"one"']);
  assert.deepEqual(delays, [5000, 20000, 10000, 10000]);
  // Only a reader with nothing to show yet reports a problem.
  assert.deepEqual(failures, [false]);
  assert.deepEqual(received, [1]);
});

function serviceWorker(fetch) {
  const handlers = {};
  const origin = "https://bonsai.example";
  const assets = ["/index.html", "/tree.js", "/evergreen.webp"];
  const cache = { match: path => assets.find(asset => asset === path) };
  const context = createContext({
    URL, assets, cacheName: "bonsai-assets-test", importScripts() {}, fetch, AbortSignal,
    self: { location: { origin }, addEventListener: (type, handler) => { handlers[type] = handler; } },
    caches: { open: async () => cache },
  });
  runInContext(script("sw"), context);
  let page = 0;
  return function requestAsset(path, method = "GET", clientId = String(page)) {
    let result;
    const request = { method, url: new URL(path, origin).href };
    const navigation = ["/", "/index.html"].includes(new URL(request.url).pathname);
    handlers.fetch({
      request, clientId: navigation ? "" : clientId, resultingClientId: navigation ? String(++page) : "",
      respondWith: response => { result = response; },
    });
    return result;
  };
}

test("a navigation checks the build once and uses new assets on the first reload", async () => {
  const calls = [];
  let updated = false;
  const request = serviceWorker(async (path, { headers, cache }) => {
    calls.push([path, headers["If-None-Match"], cache]);
    return updated ? new Response("new " + path) : new Response(null, { status: 304 });
  });
  const link = `/?tree=${first.id}&number=2`;
  assert.equal(await request(link), "/index.html");
  assert.equal(await request("/tree.js"), "/tree.js");
  assert.deepEqual(calls, [["/index.html", '"bonsai-assets-test"', "no-store"]]);

  updated = true;
  assert.equal(await (await request(link)).text(), "new /index.html");
  assert.equal(await request("/tree.js", "GET", "1"), "/tree.js");
  assert.equal(await (await request("/tree.js")).text(), "new /tree.js");
  assert.equal(await (await request("/evergreen.webp")).text(), "new /evergreen.webp");
  assert.deepEqual(calls.map(([path]) => path), ["/index.html", "/index.html", "/tree.js", "/evergreen.webp"]);
});

test("a failed update leaves the previous offline build available", async () => {
  const replies = [new Response("new page"), new Response(null, { status: 503 })];
  const request = serviceWorker(async () => replies.shift());
  assert.equal(await (await request("/")).text(), "new page");
  assert.equal(await request("/index.html"), "/index.html");
  assert.equal(await request("/tree.js"), "/tree.js");
});

test("offline navigation reuses the shell without intercepting API calls or credentials", async () => {
  const calls = [];
  const offline = serviceWorker(async path => {
    calls.push(path);
    throw new Error("Offline");
  });
  assert.equal(await offline(`/?tree=${first.id}&number=2`), "/index.html");
  assert.equal(await offline("/evergreen.webp"), "/evergreen.webp");
  assert.deepEqual(calls, ["/index.html"]);
  assert.equal(offline("https://another.example/tree.js"), undefined);
  assert.equal(offline("/api/config"), undefined);
  assert.equal(offline(`/api/trees/${first.id}/sync/1`), undefined);
  assert.equal(offline(`/api/trees/${first.id}/messages`, "POST"), undefined);
  assert.equal(offline("/api/trees", "POST"), undefined);
});

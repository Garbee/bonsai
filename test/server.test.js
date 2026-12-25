import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { Agent, get } from "node:http";
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";

const binary = resolve(process.env.CARGO_TARGET_DIR || "target", "debug", "server");

function environment(t) {
  const dir = mkdtempSync(join(tmpdir(), "bonsai-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const env = { ...process.env, BONSAI_DATABASE_PATH: join(dir, "test.sqlite") };
  delete env.BONSAI_ALLOW_PUBLIC_TREE_CREATION;
  delete env.BONSAI_TRUST_PROXY;
  return env;
}

// Trust the forwarded address by default so that create() can use a new one
// each time and stay clear of the rate limit.
async function serve(t, env, executable = binary) {
  const server = spawn(executable, ["serve", "127.0.0.1:0"], {
    env: { BONSAI_TRUST_PROXY: "true", ...env },
    cwd: dirname(env.BONSAI_DATABASE_PATH),
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(server, "exit");
  t.after(async () => {
    server.kill();
    await exited;
  });
  const output = createInterface({ input: server.stdout });
  const [line] = await Promise.race([once(output, "line", { signal: AbortSignal.timeout(5000) }), exited]);
  assert.match(line, /^Bonsai at http:\/\/127\.0\.0\.1:\d+\/$/);
  return new URL(line.slice("Bonsai at ".length)).origin;
}

let clients = 0;
function create(base, title, limit, appearance = {}, client = `192.0.2.${++clients}`) {
  return fetch(`${base}/api/trees`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": client },
    body: JSON.stringify({ title, limit, ...appearance }),
  });
}

function postMessage(base, id, key, body = { text: "Thanks!" }, extra = {}) {
  const headers = { "Content-Type": "application/json", ...extra };
  if (key !== undefined) headers.Authorization = `Bearer ${key}`;
  return fetch(`${base}/api/trees/${id}/messages`, {
    method: "POST", headers, body: JSON.stringify(body),
  });
}

// Skip fetch's connection pool and decoding to see what a new client gets.
async function getRaw(url, headers = {}, agent = false) {
  const request = get(url, { agent, headers, signal: AbortSignal.timeout(5000) });
  const [response] = await once(request, "response");
  const body = Buffer.concat(await response.toArray());
  return { status: response.statusCode, headers: response.headers, body, reused: request.reusedSocket };
}

function rotateTreeKey(env, id) {
  const output = execFileSync(binary, ["rotate-tree-key", id], { env, encoding: "utf8" });
  assert.match(output.trim(), /^Access key: [0-9a-f]{40}$/);
  return output.trim().split(" ").at(-1);
}

test("server help explains the commands without opening a database", t => {
  const env = environment(t);
  function help(...args) {
    const { status, stdout, stderr } = spawnSync(binary, args, { env, encoding: "utf8" });
    assert.equal(status, 0, stderr);
    assert.equal(stderr, "");
    assert.equal(existsSync(env.BONSAI_DATABASE_PATH), false);
    return stdout;
  }

  const overview = help("--help");
  assert.equal(help("-h"), overview);
  assert.equal(help("help"), overview);
  assert.match(overview, /initialize the SQLite database and exit/);
  assert.match(overview, /127\.0\.0\.1:5173/);
  assert.match(overview, /BONSAI_DATABASE_PATH/);
  assert.match(overview, /data\/bonsai\.sqlite/);
  assert.match(overview, /BONSAI_ALLOW_PUBLIC_TREE_CREATION/);
  assert.match(overview, /server create-tree "[^"]+" \d+/);

  for (const syntax of ["serve [ADDRESS]", "create-tree TITLE [LIMIT] [OPTIONS]", "show-tree TREE_ID", "rotate-tree-key TREE_ID"]) {
    assert.ok(overview.includes(syntax));
    const [command] = syntax.split(" ");
    const details = help("help", command);
    assert.ok(details.startsWith(`usage: server ${syntax}\n`));
    assert.equal(help(command, "--help"), details);
    assert.equal(help(command, "-h"), details);
  }
  assert.equal(help("rotate-key", "--help"), help("rotate-tree-key", "--help"));
  const create = help("create-tree", "--help");
  assert.match(create, /1 to 25 flowers/);
  assert.match(create, /--background NAME/);
  assert.match(create, /--holder NAME/);
  assert.match(create, /noel, evergreen, starlight/);
  assert.match(create, /cranberry, holly, frost/);
  assert.equal(help("create-tree", "--help", "10"), create);
  assert.equal(help("create-tree", "Thanks", "-h"), create);
  assert.match(help("show-tree", "--help"), /\?tree=/);
});

test("invalid commands and arguments point to help on stderr", t => {
  const env = environment(t);
  for (const args of [["unknown"], ["help", "unknown"], ["create-tree"], ["serve", "a", "b"]]) {
    const { status, stdout, stderr } = spawnSync(binary, args, { env, encoding: "utf8" });
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.match(stderr, /usage: server /);
    assert.match(stderr, /--help/);
  }
  assert.equal(existsSync(env.BONSAI_DATABASE_PATH), false);
});

test("a standalone binary serves every web asset from an otherwise empty directory", async t => {
  const env = environment(t);
  const executable = join(dirname(env.BONSAI_DATABASE_PATH), "server");
  copyFileSync(binary, executable);
  const base = await serve(t, env, executable);
  const web = new URL("../web/", import.meta.url);
  const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css",
    ".js": "text/javascript",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
    ".webmanifest": "application/manifest+json",
  };
  for (const file of readdirSync(web).filter(file => !file.startsWith("."))) {
    const response = await fetch(`${base}/${file}`);
    assert.equal(response.status, 200, file);
    assert.equal(response.headers.get("content-type"), types[extname(file)], file);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync(new URL(file, web)), file);
  }
  const home = await fetch(`${base}/?tree=${"a".repeat(32)}`);
  assert.equal(await home.text(), readFileSync(new URL("index.html", web), "utf8"));
  const manifest = await fetch(`${base}/assets.js`);
  assert.equal(manifest.headers.get("content-type"), "text/javascript");
  const { assets, cacheName } = runInNewContext(`${await manifest.text()}\n({ assets, cacheName })`);
  assert.match(cacheName, /^bonsai-assets-[0-9a-f]{64}$/);
  assert.deepEqual([...assets].sort(), readdirSync(web)
    .filter(file => !file.startsWith(".") && file !== "sw.js").map(file => "/" + file).sort());
  const tag = `W/"${cacheName}"`;
  assert.equal(home.headers.get("etag"), tag);
  for (const path of ["/index.html", "/tree.js", "/style.css", "/flower.svg"]) {
    // The service worker sends the plain name.
    for (const known of [tag, `"${cacheName}"`]) {
      const unchanged = await fetch(base + path, { headers: { "If-None-Match": known } });
      assert.equal(unchanged.status, 304);
      assert.equal(unchanged.headers.get("etag"), tag);
      assert.equal(await unchanged.text(), "");
    }
    const updated = await fetch(base + path, { headers: { "If-None-Match": '"older-build"' } });
    assert.equal(updated.status, 200);
    assert.equal(updated.headers.get("etag"), tag);
    assert.deepEqual(Buffer.from(await updated.arrayBuffer()), readFileSync(new URL("." + path, web)));
  }
  const head = await fetch(`${base}/landscape.webp`, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-type"), "image/webp");
  assert.equal(await head.text(), "");
  for (const path of ["/missing.js", "/server", "/web/index.html", "/Cargo.toml", "/api/trees", "/api/trees/invalid"]) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  assert.equal((await fetch(base, { method: "PUT" })).status, 405);
  assert.equal(existsSync(env.BONSAI_DATABASE_PATH), false);
});

test("text assets are compressed only for clients that accept gzip", async t => {
  const base = await serve(t, environment(t));
  const web = new URL("../web/", import.meta.url);
  for (const file of ["index.html", "style.css", "shaders.js", "flower.svg", "manifest.webmanifest"]) {
    const original = readFileSync(new URL(file, web));
    const plain = await getRaw(`${base}/${file}`);
    assert.equal(plain.headers["content-encoding"], undefined, file);
    assert.deepEqual(plain.body, original, file);
    // The second request reuses the result of the first.
    for (let i = 0; i < 2; i++) {
      const zipped = await getRaw(`${base}/${file}`, { "Accept-Encoding": "br, gzip" });
      assert.equal(zipped.headers["content-encoding"], "gzip", file);
      assert.equal(Number(zipped.headers["content-length"]), zipped.body.length, file);
      assert.ok(zipped.body.length < original.length, file);
      assert.deepEqual(gunzipSync(zipped.body), original, file);
      assert.equal(zipped.headers["content-type"], plain.headers["content-type"], file);
    }
    assert.equal(plain.headers.vary, "accept-encoding", file);
  }
  for (const file of ["landscape.webp", "icon-192.png", "atkinson.woff2"]) {
    const image = await getRaw(`${base}/${file}`, { "Accept-Encoding": "gzip" });
    assert.equal(image.headers["content-encoding"], undefined, file);
    assert.equal(image.headers.vary, undefined, file);
    assert.deepEqual(image.body, readFileSync(new URL(file, web)), file);
  }
});

test("the web manifest describes an app with icons of the declared sizes", () => {
  const web = new URL("../web/", import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL("manifest.webmanifest", web), "utf8"));
  assert.equal(manifest.name, "Bonsai");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.display, "standalone");
  const icons = manifest.icons.map(({ src, sizes, purpose }) => {
    const png = readFileSync(new URL(src, web));
    assert.equal(png.toString("latin1", 1, 4), "PNG");
    assert.equal(sizes, `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, src);
    return `${purpose} ${sizes}`;
  });
  // Browsers offer to install an app only when it has both sizes.
  for (const purpose of ["any", "maskable"]) {
    for (const size of ["192x192", "512x512"]) assert.ok(icons.includes(`${purpose} ${size}`));
  }
});

test("only explicit opt-in allows public creation, even with a direct POST", async t => {
  const env = environment(t);
  for (const setting of [undefined, "", "false", "0", "1", "TRUE", "typo"]) {
    const settings = setting === undefined ? env : { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: setting };
    const base = await serve(t, settings);
    const config = await fetch(`${base}/api/config`);
    assert.deepEqual(await config.json(), { allowPublicTreeCreation: false });
    assert.equal((await create(base, "Thanks", 5)).status, 403);
    assert.equal(existsSync(env.BONSAI_DATABASE_PATH), false);
  }
});

test("the CLI can create a tree with public creation disabled", async t => {
  const env = environment(t);
  const base = await serve(t, env);
  const missing = await fetch(`${base}/api/trees/${"0".repeat(32)}`);
  assert.equal(missing.status, 404);
  assert.equal((await fetch(`${base}/api/trees/${"0".repeat(32)}/sync/1`)).status, 404);
  assert.equal((await postMessage(base, "0".repeat(32), "a".repeat(40))).status, 403);
  assert.equal(existsSync(env.BONSAI_DATABASE_PATH), false);
  const [link, keyLine] = execFileSync(binary, ["create-tree", "  Thank you  "], { env, encoding: "utf8" }).trim().split("\n");
  assert.match(link, /^\/\?tree=[a-f0-9]{32}$/);
  assert.match(keyLine, /^Access key: [0-9a-f]{40}$/);
  const id = new URL(link, base).searchParams.get("tree");
  const response = await fetch(`${base}/api/trees/${id}`);
  const tree = await response.json();
  assert.deepEqual(tree, {
    id, title: "Thank you", limit: 25, seed: tree.seed, number: 1, messages: [], writable: true,
    background: "valley", holder: "jade",
  });
  assert.ok(Number.isInteger(tree.seed) && tree.seed >= 0 && tree.seed <= 0xffffffff);
  assert.equal((await create(base, "Another", 5)).status, 403);
  const key = keyLine.split(" ").at(-1);
  assert.equal((await postMessage(base, id, key)).status, 201);
  const replacement = rotateTreeKey(env, id);
  assert.notEqual(replacement, key);
  assert.equal((await postMessage(base, id, key)).status, 403);
  assert.equal((await postMessage(base, id, replacement)).status, 201);
  const saved = JSON.parse(execFileSync(binary, ["show-tree", id], { env, encoding: "utf8" }));
  assert.deepEqual(saved, { ...tree, messages: Array(2).fill({ text: "Thanks!", sender: "Anonymous" }) });
});

test("the CLI accepts independent background and holder choices with or without a limit", t => {
  const env = environment(t);
  function plant(...options) {
    const output = execFileSync(binary, ["create-tree", "Spring", ...options], { env, encoding: "utf8", stdio: "pipe" });
    const id = output.split("\n")[0].slice("/?tree=".length);
    return JSON.parse(execFileSync(binary, ["show-tree", id], { env, encoding: "utf8" }));
  }
  for (const args of [
    ["--holder", "gold"], ["--background", "unknown"], ["--background"],
    ["--holder", "jade", "--holder", "terracotta"], ["--typo", "valley"],
  ]) {
    assert.throws(() => plant(...args));
  }
  assert.equal(existsSync(env.BONSAI_DATABASE_PATH), false);
  const spring = plant("--background", "blossom");
  assert.equal(spring.background, "blossom");
  assert.equal(spring.holder, "jade");
  assert.equal(spring.limit, 25);
  const night = plant("7", "--holder", "terracotta", "--background", "moonrise");
  assert.equal(night.background, "moonrise");
  assert.equal(night.holder, "terracotta");
  assert.equal(night.limit, 7);
  for (const [background, holder] of [["noel", "holly"], ["evergreen", "frost"], ["starlight", "cranberry"]]) {
    const winter = plant("--background", background, "--holder", holder);
    assert.equal(winter.background, background);
    assert.equal(winter.holder, holder);
  }
});

test("a shared link keeps its appearance through messages, rollover and restart", async t => {
  const env = environment(t);
  const base = await serve(t, { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  for (const appearance of [
    { background: "pink" }, { holder: "stone" }, { background: 3 }, { holder: null },
  ]) {
    assert.equal((await create(base, "Invalid", 1, appearance)).status, 400);
  }
  assert.equal(existsSync(env.BONSAI_DATABASE_PATH), false);
  const created = await create(base, "Spring", 1, { background: "blossom", holder: "porcelain" });
  assert.equal(created.status, 201);
  const id = new URL(created.headers.get("location"), base).searchParams.get("tree");
  const { accessKey } = await created.json();
  const posted = await postMessage(base, id, accessKey);
  assert.equal(posted.status, 201);
  const reader = await serve(t, env);
  const url = `${reader}/api/trees/${id}`;
  for (const response of [posted, await fetch(url), await fetch(`${url}/2`)]) {
    const tree = await response.json();
    assert.equal(tree.background, "blossom");
    assert.equal(tree.holder, "porcelain");
  }
});

test("existing keyed trees keep their original look and messages before and after upgrade", async t => {
  const env = environment(t);
  const base = await serve(t, { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  const created = await create(base, "Existing", 5);
  const id = new URL(created.headers.get("location"), base).searchParams.get("tree");
  const { accessKey } = await created.json();
  const db = new DatabaseSync(env.BONSAI_DATABASE_PATH);
  t.after(() => db.close());
  db.exec("ALTER TABLE forms DROP COLUMN background; ALTER TABLE forms DROP COLUMN holder;");
  const read = async () => (await fetch(`${base}/api/trees/${id}`)).json();
  const old = await read();
  assert.equal(old.background, "valley");
  assert.equal(old.holder, "jade");
  assert.ok(!db.prepare("PRAGMA table_info(forms)").all().some(row => row.name === "holder"));
  const posted = await postMessage(base, id, accessKey);
  assert.equal(posted.status, 201);
  const saved = { ...old, messages: [{ text: "Thanks!", sender: "Anonymous" }] };
  assert.deepEqual(await posted.json(), saved);
  const other = await create(base, "New", 1, { background: "moonrise", holder: "terracotta" });
  assert.equal(other.status, 201);
  assert.deepEqual(await read(), saved);
  assert.equal((await postMessage(base, id, accessKey)).status, 201);
});

test("expanding the original appearance choices preserves existing trees and keys", async t => {
  const env = environment(t);
  const base = await serve(t, { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  const created = await create(base, "Autumn", 1, { background: "moonrise", holder: "porcelain" });
  const id = new URL(created.headers.get("location"), base).searchParams.get("tree");
  const { accessKey } = await created.json();
  const saved = await (await postMessage(base, id, accessKey)).json();

  // Restore the narrower CHECK constraints used before the Christmas collection.
  const db = new DatabaseSync(env.BONSAI_DATABASE_PATH);
  t.after(() => db.close());
  db.exec(`
    ALTER TABLE forms DROP COLUMN background;
    ALTER TABLE forms DROP COLUMN holder;
    ALTER TABLE forms ADD COLUMN background TEXT NOT NULL DEFAULT 'valley'
      CHECK (background IN ('valley', 'blossom', 'moonrise'));
    ALTER TABLE forms ADD COLUMN holder TEXT NOT NULL DEFAULT 'jade'
      CHECK (holder IN ('jade', 'terracotta', 'porcelain'));
    UPDATE forms SET background = 'moonrise', holder = 'porcelain';
    PRAGMA user_version = 0;
  `);
  const url = `${base}/api/trees/${id}`;
  assert.deepEqual(await (await fetch(url)).json(), saved);
  assert.equal(db.prepare("PRAGMA user_version").get().user_version, 0);

  const winter = await create(base, "Christmas", 1, { background: "noel", holder: "cranberry" });
  assert.equal(winter.status, 201);
  const winterId = new URL(winter.headers.get("location"), base).searchParams.get("tree");
  assert.equal((await postMessage(base, winterId, (await winter.json()).accessKey)).status, 201);
  execFileSync(binary, [], { env });
  const next = await (await fetch(`${base}/api/trees/${winterId}/2`)).json();
  assert.equal(next.background, "noel");
  assert.equal(next.holder, "cranberry");
  assert.deepEqual(await (await fetch(url)).json(), saved);
  assert.equal((await postMessage(base, id, accessKey)).status, 201);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.throws(() => db.exec("UPDATE forms SET holder = 'unknown'"), /CHECK constraint/);
  assert.throws(() => db.exec("UPDATE forms SET background = 'unknown'"), /CHECK constraint/);
});

test("rotating one tree's key leaves another tree on the same server untouched", async t => {
  const env = environment(t);
  const base = await serve(t, { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  async function plant(limit) {
    const response = await create(base, "Same name", limit);
    const id = new URL(response.headers.get("location"), base).searchParams.get("tree");
    const { accessKey } = await response.json();
    return { id, accessKey };
  }
  const a = await plant(1);
  const b = await plant(5);
  for (const command of ["rotate-tree-key", "rotate-key"]) {
    assert.throws(() => execFileSync(binary, [command], { env, stdio: "pipe" }), /usage: server/);
  }
  assert.equal((await postMessage(base, a.id, a.accessKey)).status, 201);
  assert.equal((await postMessage(base, b.id, b.accessKey)).status, 201);
  const replacement = rotateTreeKey(env, a.id);
  assert.equal((await postMessage(base, a.id, a.accessKey)).status, 403);
  assert.equal((await postMessage(base, a.id, b.accessKey)).status, 403);
  assert.equal((await postMessage(base, b.id, replacement)).status, 403);
  const rollover = await postMessage(base, a.id, replacement);
  assert.equal(rollover.status, 201);
  assert.equal((await rollover.json()).number, 2);
  const second = await postMessage(base, b.id, b.accessKey);
  assert.equal(second.status, 201);
  assert.equal((await second.json()).messages.length, 2);
});

test("opted-in creation validates input and existing links work after opting out", async t => {
  const env = environment(t);
  const base = await serve(t, { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  const config = await fetch(`${base}/api/config`);
  assert.deepEqual(await config.json(), { allowPublicTreeCreation: true });
  for (const [name, limit] of [
    [" ", 1], ["Too many", 26], ["None", 0], ["Half", 1.5], ["String", "2"], ["Null", null],
    ["🌸".repeat(17), 1], ["Bad\0name", 1], [12, 1],
  ]) {
    assert.equal((await create(base, name, limit)).status, 400);
  }
  for (const body of ["{", "null", JSON.stringify({ title: "Big", padding: "x".repeat(1024) }), "x".repeat(4096)]) {
    const response = await fetch(`${base}/api/trees`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body,
    });
    assert.equal(response.status, 400);
  }
  const plain = await fetch(`${base}/api/trees`, { method: "POST", body: '{"title":"Plain"}' });
  assert.equal(plain.status, 400);
  assert.equal(existsSync(env.BONSAI_DATABASE_PATH), false);
  const created = await create(base, "Pat's tree", 5);
  assert.equal(created.status, 201);
  const id = new URL(created.headers.get("Location"), base).searchParams.get("tree");
  const closed = await serve(t, env);
  const saved = await fetch(`${closed}/api/trees/${id}`);
  assert.equal(saved.status, 200);
  const tree = await saved.json();
  assert.equal(tree.title, "Pat's tree");
  assert.equal(tree.limit, 5);
  assert.deepEqual(await (await fetch(`${base}/api/trees/${id}`)).json(), tree);
});

test("HTTP creation supports Unicode and the CLI can read the default limit", async t => {
  const env = environment(t);
  const base = await serve(t, { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  const created = await fetch(`${base}/api/trees`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ title: "  春の木 🌸  " }),
  });
  assert.equal(created.status, 201);
  const link = created.headers.get("location");
  assert.match(link, /^\/\?tree=[a-f0-9]{32}$/);
  const id = new URL(link, base).searchParams.get("tree");
  const tree = JSON.parse(execFileSync(binary, ["show-tree", id], { env, encoding: "utf8" }));
  assert.equal(tree.title, "春の木 🌸");
  assert.equal(tree.limit, 25);
});

test("a public link can read, but only its form's key can add a shared message", async t => {
  const env = environment(t);
  const base = await serve(t, { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  const created = await create(base, "Thanks", 1);
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("cache-control"), "no-store");
  const link = created.headers.get("location");
  assert.match(link, /^\/\?tree=[a-f0-9]{32}$/);
  const id = new URL(link, base).searchParams.get("tree");
  const { accessKey } = await created.json();
  assert.match(accessKey, /^[a-f0-9]{40}$/);
  const other = await (await create(base, "Thanks", 1)).json();
  assert.notEqual(other.accessKey, accessKey);
  assert.ok(!readFileSync(env.BONSAI_DATABASE_PATH).includes(accessKey));

  const url = `${base}/api/trees/${id}`;
  for (const key of [undefined, "", id, "0".repeat(40), other.accessKey]) {
    const response = await postMessage(base, id, key, { accessKey, text: "Unwanted" });
    assert.equal(response.status, 403);
    assert.equal(await response.text(), "");
  }
  for (const body of [
    {}, { text: "  \n" }, { text: "a\0" }, { text: 5 }, { text: "a".repeat(301) },
    { text: "OK", sender: 22 }, { text: "OK", sender: "a".repeat(61) }, { text: "OK", extra: "a".repeat(25000) },
  ]) {
    assert.equal((await postMessage(base, id, accessKey, body)).status, 400);
  }
  assert.deepEqual((await (await fetch(url)).json()).messages, []);
  assert.equal((await fetch(`${url}/2`)).status, 404);

  const posted = await postMessage(base, id, accessKey, { text: "  春 🌸  ", sender: " Pat " });
  assert.equal(posted.status, 201);
  const first = await posted.json();
  assert.deepEqual(first, {
    id, title: "Thanks", seed: first.seed, limit: 1, number: 1, writable: true,
    background: "valley", holder: "jade",
    messages: [{ text: "春 🌸", sender: "Pat" }],
  });
  const reader = await serve(t, env);
  const shared = `${reader}/api/trees/${id}`;
  assert.deepEqual(await (await fetch(shared)).json(), first);
  assert.equal((await postMessage(reader, id, other.accessKey)).status, 403);
  assert.deepEqual((await (await fetch(`${shared}/2`)).json()).messages, []);
  const second = await (await postMessage(reader, id, accessKey)).json();
  assert.equal(second.number, 2);
  assert.deepEqual(second.messages, [{ text: "Thanks!", sender: "Anonymous" }]);
  assert.deepEqual(await (await fetch(`${shared}/2`)).json(), second);
  assert.deepEqual(await (await fetch(shared)).json(), first);
});

test("messages accept exactly 300 UTF-16 code units and reject one more", async t => {
  const base = await serve(t, { ...environment(t), BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  const created = await create(base, "Thanks", 5);
  const id = new URL(created.headers.get("location"), base).searchParams.get("tree");
  const { accessKey } = await created.json();
  const text = "🌸".repeat(150);
  assert.equal((await postMessage(base, id, accessKey, { text: text + "!" })).status, 400);
  const posted = await postMessage(base, id, accessKey, { text });
  assert.equal(posted.status, 201);
  assert.deepEqual((await posted.json()).messages, [{ text, sender: "Anonymous" }]);
});

test("initialization limits new SQL writes without changing longer messages", t => {
  const env = environment(t);
  execFileSync(binary, ["create-tree", "Thanks", "2"], { env });
  const db = new DatabaseSync(env.BONSAI_DATABASE_PATH);
  t.after(() => db.close());
  // Simulate a database created before the limit.
  db.exec("DROP TRIGGER IF EXISTS limit_message_length");
  const insert = db.prepare(`
    INSERT INTO feedback (tree_id, position, message, recipient_name)
    SELECT tree_id, next_position, ?, 'Thanks' FROM growing_trees
  `);
  const previous = "a".repeat(1000);
  insert.run(previous);
  execFileSync(binary, [], { env });
  execFileSync(binary, [], { env });

  assert.throws(() => insert.run("🌸".repeat(151)), /300 UTF-16 code units/);
  assert.equal(db.prepare("SELECT message FROM feedback").get().message, previous);
  assert.equal(db.prepare("SELECT next_position FROM growing_trees").get().next_position, 2);
  insert.run("b".repeat(300));
  assert.equal(db.prepare("SELECT number FROM growing_trees").get().number, 2);
});

test("old forms stay read-only until the operator issues a key", async t => {
  const env = environment(t);
  const db = new DatabaseSync(env.BONSAI_DATABASE_PATH);
  db.exec(readFileSync(new URL("../crates/server/sql/trees.sql", import.meta.url), "utf8"));
  db.exec("DROP TABLE form_keys; CREATE TABLE feedback(id INTEGER PRIMARY KEY, message TEXT NOT NULL);" +
    "INSERT INTO feedback(message) VALUES ('Private');");
  const { public_id: id } = db.prepare("INSERT INTO forms(title, recipient_mode) VALUES ('Old', 'open') RETURNING public_id").get();
  db.close();
  const base = await serve(t, env);
  const read = async () => (await fetch(`${base}/api/trees/${id}`)).json();
  const before = await read();
  assert.equal(before.writable, false);
  assert.deepEqual(before.messages, []);
  assert.deepEqual(await (await fetch(`${base}/api/trees/${id}/sync/1`)).json(), [before]);
  assert.equal((await postMessage(base, id, "f".repeat(40))).status, 403);
  execFileSync(binary, [], { env });
  assert.deepEqual(await read(), before);
  assert.equal((await postMessage(base, id, "f".repeat(40))).status, 403);
  const key = rotateTreeKey(env, id);
  assert.deepEqual(await read(), { ...before, writable: true });
  assert.equal((await postMessage(base, id, key)).status, 201);
  assert.deepEqual((await read()).messages, [{ text: "Thanks!", sender: "Anonymous" }]);
});

test("concurrent posts fill each tree exactly once and keep the form key", async t => {
  const env = environment(t);
  const base = await serve(t, { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  const created = await create(base, "Team", 2);
  const id = new URL(created.headers.get("location"), base).searchParams.get("tree");
  const { accessKey } = await created.json();
  const texts = Array.from({ length: 6 }, (_, index) => `Message ${index}`);
  await Promise.all(texts.map(async text => {
    const response = await postMessage(base, id, accessKey, { text });
    assert.equal(response.status, 201);
    assert.equal((await response.json()).messages.at(-1).text, text);
  }));
  const saved = [];
  for (const number of [1, 2, 3, 4]) {
    const tree = await (await fetch(`${base}/api/trees/${id}/${number}`)).json();
    assert.equal(tree.messages.length, number === 4 ? 0 : 2);
    saved.push(...tree.messages.map(message => message.text));
  }
  assert.deepEqual(saved.sort(), texts);
});

test("a retried message adds one flower and gets its original response", async t => {
  const env = environment(t);
  const base = await serve(t, { ...env, BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  async function plant(limit) {
    const response = await create(base, "Team", limit);
    const id = new URL(response.headers.get("location"), base).searchParams.get("tree");
    return { id, key: (await response.json()).accessKey };
  }
  const { id, key } = await plant(2);
  const other = await plant(2);
  // A server can run for a while before the operator upgrades its database.
  const db = new DatabaseSync(env.BONSAI_DATABASE_PATH);
  t.after(() => db.close());
  db.exec("DROP TABLE submissions");

  const retry = { "Idempotency-Key": "a".repeat(32) };
  const message = { text: "Thanks!", sender: "Pat" };
  // Attempts that overlap settle on one flower too.
  const attempts = await Promise.all(Array.from({ length: 5 }, () => postMessage(base, id, key, message, retry)));
  assert.deepEqual(attempts.map(r => r.status), Array(5).fill(201));
  const [first, ...repeats] = await Promise.all(attempts.map(r => r.json()));
  assert.deepEqual(first.messages, [message]);
  for (const repeat of repeats) assert.deepEqual(repeat, first);

  // The original response comes back after a rollover and a restart.
  assert.equal((await postMessage(base, id, key, { text: "Full" })).status, 201);
  assert.equal((await postMessage(base, id, key, { text: "Next tree" })).status, 201);
  const restarted = await serve(t, env);
  const late = await postMessage(restarted, id, key, { ...message, text: " Thanks! " }, retry);
  assert.equal(late.status, 201);
  assert.deepEqual(await late.json(), first);

  assert.equal((await postMessage(base, id, key, { ...message, text: "Changed" }, retry)).status, 422);
  assert.equal((await postMessage(base, id, key, { ...message, sender: "Sam" }, retry)).status, 422);
  assert.equal((await postMessage(base, id, other.key, message, retry)).status, 403);
  for (const invalid of ["", "short", "a".repeat(129)]) {
    assert.equal((await postMessage(base, id, key, message, { "Idempotency-Key": invalid })).status, 400);
  }
  const trees = await (await fetch(`${base}/api/trees/${id}/sync/1`)).json();
  assert.deepEqual(trees.map(tree => tree.messages.map(m => m.text)), [["Thanks!", "Full"], ["Next tree"]]);

  // Another link has its own keys. A new key can repeat the same words.
  assert.equal((await postMessage(base, other.id, other.key, message, retry)).status, 201);
  const again = await postMessage(base, other.id, other.key, message, { "Idempotency-Key": "b".repeat(32) });
  assert.deepEqual((await again.json()).messages, [message, message]);
});

test("waiting readers leave room for everyone else", { timeout: 20000 }, async t => {
  const base = await serve(t, { ...environment(t), BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  const created = await create(base, "Team", 5);
  const id = new URL(created.headers.get("location"), base).searchParams.get("tree");
  const { accessKey } = await created.json();
  const url = `${base}/api/trees/${id}/sync/1`;
  const tag = (await fetch(url)).headers.get("etag");
  const readers = [], refused = [];
  async function join(client, count) {
    for (let i = 0; i < count; i++) {
      const reader = fetch(url, { headers: { "If-None-Match": tag, "X-Forwarded-For": client } });
      readers.push(reader);
      reader.then(r => { if (r.status === 429) refused.push(r); }, () => {});
    }
    // Let the server accept this group before the next one arrives.
    assert.equal((await getRaw(`${base}/api/config`)).status, 200);
  }
  async function expectRefused(count) {
    while (refused.length < count) await sleep(10);
    await sleep(100);
    assert.equal(refused.length, count);
  }

  // One address gets 64 waits.
  await join("198.51.100.1", 70);
  await expectRefused(6);
  assert.equal(refused[0].headers.get("retry-after"), "10");
  // Together, readers get 384.
  for (let i = 2; i <= 6; i++) await join(`198.51.100.${i}`, 64);
  await expectRefused(6);
  await join("198.51.100.7", 3);
  await expectRefused(9);

  // Catching up doesn't need a wait, and neither does anything else.
  assert.equal((await getRaw(url)).status, 200);
  assert.equal((await getRaw(`${base}/`)).status, 200);
  assert.equal((await postMessage(base, id, accessKey)).status, 201);
  const statuses = (await Promise.all(readers)).map(r => r.status);
  assert.equal(statuses.filter(status => status === 200).length, 384);
  assert.equal(statuses.filter(status => status === 429).length, 9);
  // Their slots are free again.
  const next = (await fetch(url)).headers.get("etag");
  const waiting = fetch(url, { headers: { "If-None-Match": next, "X-Forwarded-For": "198.51.100.1" } });
  assert.equal(await Promise.race([waiting.then(r => r.status), sleep(300, "waiting")]), "waiting");
  assert.equal((await postMessage(base, id, accessKey)).status, 201);
  assert.equal((await waiting).status, 200);
});

test("one address can't hold every connection", async t => {
  const base = await serve(t, { ...environment(t), BONSAI_TRUST_PROXY: "" });
  const sockets = [];
  let closed = 0;
  t.after(() => sockets.forEach(socket => socket.destroy()));
  for (let i = 0; i < 135; i++) {
    const socket = connect(new URL(base).port, "127.0.0.1");
    socket.on("error", () => {}).on("close", () => { closed++; }).resume();
    await once(socket, "connect");
    sockets.push(socket);
  }
  // Silent connections last 10 seconds. Those over the limit close at once.
  const deadline = Date.now() + 3000;
  while (closed < 7 && Date.now() < deadline) await sleep(10);
  await sleep(100);
  assert.equal(closed, 7);
  sockets.forEach(socket => socket.destroy());
  await sleep(100);
  assert.equal((await getRaw(`${base}/api/config`)).status, 200);
});

// Stand in for a proxy that keeps its connections to the server open.
async function fillConnections(t, url, client) {
  const agent = new Agent({ keepAlive: true });
  t.after(() => agent.destroy());
  // Requests that start together each open their own connection.
  const responses = await Promise.all(Array.from({ length: 128 }, () => getRaw(url, { "X-Forwarded-For": client }, agent)));
  assert.deepEqual(responses.map(r => r.status), Array(128).fill(200));
  assert.ok(responses.every(r => !r.reused));
  return agent;
}

test("one address can't hold every connection through a trusted proxy", async t => {
  const base = await serve(t, environment(t));
  const url = `${base}/api/config`;
  const from = (client, path = "/api/config") => getRaw(base + path, { "X-Forwarded-For": client });
  const agent = await fillConnections(t, url, "198.51.100.1");
  // The responses are complete, but the connections are still open. Clients
  // can forge every entry except the last.
  for (const [client, path] of [
    ["198.51.100.1"], ["198.51.100.1", "/"], ["198.51.100.1", "/missing"], ["203.0.113.9, 198.51.100.1"],
  ]) {
    const { status, headers } = await from(client, path);
    assert.equal(status, 503, `${client} ${path}`);
    assert.equal(headers["retry-after"], "10");
    assert.match(headers["content-security-policy"], /default-src 'self'/);
    assert.equal(headers["x-content-type-options"], "nosniff");
    assert.equal(headers["referrer-policy"], "no-referrer");
    assert.equal(headers["cache-control"], "no-store");
  }
  assert.equal((await from("198.51.100.2")).status, 200);
  assert.equal((await from("198.51.100.1, 198.51.100.2")).status, 200);

  // A refused connection has no slot, so it can't stay open.
  const socket = connect(new URL(base).port, "127.0.0.1");
  t.after(() => socket.destroy());
  let refusal = "";
  socket.setEncoding("utf8").on("data", chunk => { refusal += chunk; });
  socket.write("GET /api/config HTTP/1.1\r\nHost: x\r\nX-Forwarded-For: 198.51.100.1\r\n\r\n");
  await once(socket, "close", { signal: AbortSignal.timeout(3000) });
  assert.match(refusal, /^HTTP\/1\.1 503 /);

  agent.destroy();
  await sleep(100);
  assert.equal((await from("198.51.100.1")).status, 200);
});

test("a connection the proxy reuses counts toward the visitor it serves now", async t => {
  const base = await serve(t, environment(t));
  const url = `${base}/api/config`;
  const from = (client, agent) => getRaw(url, { "X-Forwarded-For": client }, agent);
  const agent = await fillConnections(t, url, "198.51.100.1");
  assert.equal((await from("198.51.100.1")).status, 503);
  // A visitor at the limit can still use the connections they have.
  const again = await from("198.51.100.1", agent);
  assert.ok(again.reused);
  assert.equal(again.status, 200);
  assert.equal((await from("198.51.100.1")).status, 503);
  // Serving someone else on one of them makes room for a new one.
  const other = await from("198.51.100.2", agent);
  assert.ok(other.reused);
  assert.equal(other.status, 200);
  assert.equal((await from("198.51.100.1")).status, 200);
});

test("sync distributes only committed flowers for the requested link, including rollover", async t => {
  const base = await serve(t, { ...environment(t), BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  async function plant() {
    const response = await create(base, "Team", 2, { background: "noel", holder: "frost" });
    const id = new URL(response.headers.get("location"), base).searchParams.get("tree");
    return { id, key: (await response.json()).accessKey };
  }
  const { id, key } = await plant();
  const other = await plant();
  const url = `${base}/api/trees/${id}`;
  for (const path of ["/sync/0", "/sync/2"]) {
    assert.equal((await fetch(url + path)).status, 404);
  }
  const first = await postMessage(base, id, key, { text: "First", position: 2, number: 3 });
  const page = await fetch(url + "/sync/1");
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.deepEqual(await page.json(), [await first.json()]);
  const tag = page.headers.get("etag");
  assert.ok(tag);
  const waiting = fetch(url + "/sync/1", {
    headers: { "If-None-Match": tag }, signal: AbortSignal.timeout(5000),
  });
  assert.equal((await postMessage(base, other.id, other.key, { text: "Unrelated" })).status, 201);
  assert.equal((await postMessage(base, id, other.key, { text: "Rejected" })).status, 403);
  const final = await postMessage(base, id, key, { text: "Second", sender: "Sam" });
  const update = await waiting;
  assert.equal(update.status, 200);
  assert.notEqual(update.headers.get("etag"), tag);
  // A proxy that compresses responses weakens the tag. It still has to wait.
  const weak = `W/${update.headers.get("etag")}`;
  const signal = AbortSignal.timeout(300);
  await assert.rejects(fetch(url + "/sync/1", { headers: { "If-None-Match": weak }, signal }), { name: "TimeoutError" });
  const next = await (await fetch(url + "/2")).json();
  const batch = await update.json();
  assert.deepEqual(batch, [await final.json(), next]);
  assert.deepEqual(batch[0].messages.map(m => m.text), ["First", "Second"]);
  assert.equal(batch[1].number, 2);
  assert.equal(batch[1].holder, "frost");
  assert.deepEqual(batch[1].messages, []);
  assert.ok(!JSON.stringify(batch).includes(key));
  assert.deepEqual(await (await fetch(url + "/sync/2")).json(), [next]);
});

test("sync bounds history pages and lets a returning reader catch up in order", async t => {
  const base = await serve(t, { ...environment(t), BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" });
  const created = await create(base, "Team", 1);
  const id = new URL(created.headers.get("location"), base).searchParams.get("tree");
  const { accessKey } = await created.json();
  const url = `${base}/api/trees/${id}/sync/`;
  const tag = (await fetch(url + 1)).headers.get("etag");
  const expected = [];
  for (let i = 1; i <= 17; i++) {
    expected.push(await (await postMessage(base, id, accessKey, { text: "Flower " + i })).json());
  }
  const first = await fetch(url + 1, { headers: { "If-None-Match": tag }, signal: AbortSignal.timeout(5000) });
  assert.deepEqual(await first.json(), expected.slice(0, 16));
  const second = await (await fetch(url + 16)).json();
  assert.deepEqual(second.slice(0, -1), expected.slice(15));
  assert.equal(second.at(-1).number, 18);
  assert.deepEqual(second.at(-1).messages, []);
});

test("each address can create one tree every five minutes", async t => {
  const env = { ...environment(t), BONSAI_ALLOW_PUBLIC_TREE_CREATION: "true" };
  const base = await serve(t, env);
  const client = "198.51.100.1";
  // A rejected request doesn't use up the allowance.
  assert.equal((await create(base, "", 5, {}, client)).status, 400);
  const attempts = await Promise.all(Array.from({ length: 5 }, () => create(base, "Thanks", 5, {}, client)));
  assert.deepEqual(attempts.map(r => r.status).sort(), [201, 429, 429, 429, 429]);
  const wait = Number(attempts.find(r => r.status === 429).headers.get("retry-after"));
  assert.ok(wait > 290 && wait <= 300, String(wait));
  assert.equal((await create(base, "Thanks", 5, {}, `203.0.113.5, ${client}`)).status, 429);
  assert.equal((await create(base, "Thanks", 5, {}, "198.51.100.2")).status, 201);

  // Without a trusted proxy, the header can't be used to dodge the limit.
  const direct = await serve(t, { ...env, BONSAI_TRUST_PROXY: "" });
  assert.equal((await create(direct, "Thanks", 5)).status, 201);
  assert.equal((await create(direct, "Thanks", 5)).status, 429);
});

test("every response carries the security headers", async t => {
  const base = await serve(t, environment(t));
  for (const path of ["/", "/tree.js", "/sw.js", "/assets.js", "/api/config", "/api/trees/invalid", "/missing"]) {
    const { headers } = await fetch(base + path);
    const policy = headers.get("content-security-policy");
    assert.match(policy, /default-src 'self'/, path);
    assert.match(policy, /frame-ancestors 'none'/, path);
    assert.doesNotMatch(policy, /unsafe/, path);
    assert.equal(headers.get("x-content-type-options"), "nosniff", path);
    assert.equal(headers.get("referrer-policy"), "no-referrer", path);
    assert.equal(headers.get("cache-control"), "no-store", path);
  }
});

test("stalled clients are disconnected", { timeout: 20000 }, async t => {
  const base = await serve(t, environment(t));
  const post = `POST /api/trees/${"0".repeat(32)}/messages HTTP/1.1\r\nHost: x\r\n` +
    `Authorization: Bearer ${"0".repeat(40)}\r\nContent-Type: application/json\r\nContent-Length: 99\r\n\r\n{`;
  const stalls = {
    silent: "", headers: "GET / HTTP/1.1\r\nHost: x\r\n", body: post,
    idle: "GET /api/config HTTP/1.1\r\nHost: x\r\n\r\n",
  };
  const responses = await Promise.all(Object.values(stalls).map(async data => {
    const socket = connect(new URL(base).port, "127.0.0.1");
    t.after(() => socket.destroy());
    let response = "";
    socket.setEncoding("utf8").on("data", chunk => { response += chunk; });
    socket.write(data);
    await once(socket, "close", { signal: AbortSignal.timeout(15000) });
    return response;
  }));
  assert.match(responses[2], /^HTTP\/1\.1 408 /);
  assert.match(responses[3], /^HTTP\/1\.1 200 /);
});

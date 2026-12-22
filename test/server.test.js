import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";

const binary = resolve(process.env.CARGO_TARGET_DIR || "target", "debug", "server");

function environment(t) {
  const dir = mkdtempSync(join(tmpdir(), "bonsai-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const env = { ...process.env, BONSAI_DATABASE_PATH: join(dir, "test.sqlite") };
  delete env.BONSAI_ALLOW_PUBLIC_TREE_CREATION;
  return env;
}

async function serve(t, env, executable = binary) {
  const server = spawn(executable, ["serve", "127.0.0.1:0"], {
    env,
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

function create(base, title, limit) {
  return fetch(`${base}/api/trees`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, limit }),
  });
}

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
    ".webp": "image/webp",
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
  assert.equal(existsSync(env.BONSAI_DATABASE_PATH), false);
  const link = execFileSync(binary, ["create-tree", "  Thank you  "], { env, encoding: "utf8" }).trim();
  assert.match(link, /^\/\?tree=[a-f0-9]{32}$/);
  const id = new URL(link, base).searchParams.get("tree");
  const response = await fetch(`${base}/api/trees/${id}`);
  const tree = await response.json();
  assert.deepEqual(tree, { id, title: "Thank you", limit: 25, seed: tree.seed });
  assert.ok(Number.isInteger(tree.seed) && tree.seed >= 0 && tree.seed <= 0xffffffff);
  assert.equal((await create(base, "Another", 5)).status, 403);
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

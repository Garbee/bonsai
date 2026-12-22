import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { previewServer } from "../crates/server/http.js";

function environment(t) {
  const dir = mkdtempSync(join(tmpdir(), "bonsai-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const env = { ...process.env, BONSAI_DATABASE_PATH: join(dir, "test.sqlite") };
  delete env.BONSAI_ALLOW_PUBLIC_TREE_CREATION;
  return env;
}

async function serve(t, env) {
  const server = previewServer(env);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

function create(base, title, limit) {
  return fetch(`${base}/api/trees`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, limit }),
  });
}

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
  const binary = join(env.CARGO_TARGET_DIR || "target", "debug", "server");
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
  for (const [name, limit] of [[" ", 1], ["Too many", 26], ["None", 0], ["Half", 1.5]]) {
    assert.equal((await create(base, name, limit)).status, 400);
  }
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

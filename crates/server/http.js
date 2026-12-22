import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const binary = join(process.env.CARGO_TARGET_DIR || "target", "debug", "server");
const types = new Map([
  ["html", "text/html; charset=utf-8"],
  ["css", "text/css"],
  ["js", "text/javascript"],
  ["svg", "image/svg+xml"],
  ["webp", "image/webp"],
]);

async function readTree(request) {
  const type = request.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return;
  let body = "";
  request.setEncoding("utf8");
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1024) return;
  }
  let tree;
  try {
    tree = JSON.parse(body);
  } catch {
    return;
  }
  const { title, limit = 25 } = tree ?? {};
  if (typeof title !== "string" || !title.trim() || title.length > 32 || title.includes("\0")) return;
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) return;
  return { title, limit };
}

export function previewServer(env = process.env) {
  const allowPublicTreeCreation = env.BONSAI_ALLOW_PUBLIC_TREE_CREATION === "true";

  return createServer(async (request, response) => {
    const path = request.url.split("?")[0];
    response.setHeader("Cache-Control", "no-store");
    try {
      if (request.method === "POST" && path === "/api/trees") {
        if (!allowPublicTreeCreation) return response.writeHead(403).end();
        const tree = await readTree(request);
        if (!tree) return response.writeHead(400).end();
        const { stdout } = await run(binary, ["create-tree", tree.title, String(tree.limit)], { env });
        return response.writeHead(201, { Location: stdout.trim() }).end();
      }

      if (request.method !== "GET" && request.method !== "HEAD") return response.writeHead(405).end();
      if (path === "/api/config") {
        return response.writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify({ allowPublicTreeCreation }));
      }
      const match = path.match(/^\/api\/trees\/([a-f0-9]{32})$/);
      if (match) {
        const { stdout } = await run(binary, ["show-tree", match[1]], { env });
        if (stdout.trim() === "null") return response.writeHead(404).end();
        return response.writeHead(200, { "Content-Type": "application/json" }).end(stdout);
      }

      const file = path === "/" ? "/index.html" : path;
      const type = types.get(file.match(/^\/[\w-]+\.(\w+)$/)?.[1]);
      if (!type) return response.writeHead(404).end();
      const content = await readFile(new URL(`../../web${file}`, import.meta.url));
      response.writeHead(200, { "Content-Type": type }).end(content);
    } catch (error) {
      if (error.code === "ENOENT") return response.writeHead(404).end();
      console.error(error);
      response.writeHead(500).end();
    }
  });
}

if (import.meta.main) {
  previewServer().listen(5173, "127.0.0.1", () => console.log("Bonsai at http://127.0.0.1:5173/"));
}

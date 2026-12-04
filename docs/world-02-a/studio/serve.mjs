import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build } from "vite";

const { values } = parseArgs({ options: { port: { type: "string", default: "4312" } } });
const port = Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Port must be an integer from 0 through 65535.");

const built = await build({
  root: fileURLToPath(new URL("./", import.meta.url)),
  configFile: false,
  envDir: false,
  publicDir: false,
  build: { write: false, target: "es2022", chunkSizeWarningLimit: 1024 },
  logLevel: "warn",
});
const staticFiles = new Map();
for (const result of Array.isArray(built) ? built : [built]) {
  for (const entry of result.output) {
    staticFiles.set(`/${entry.fileName}`, Buffer.from(entry.type === "asset" ? entry.source : entry.code));
  }
}
staticFiles.set("/", staticFiles.get("/index.html"));

const models = new Map([
  ["/assets/underground_club.glb", new URL("../../world-01-b/underground_club.glb", import.meta.url)],
  ["/assets/underground_club_art.glb", new URL("../../world-art-01/underground_club_art.glb", import.meta.url)],
  ["/assets/underground_club_art02.glb", new URL("../../world-art-02/underground_club_art02.glb", import.meta.url)],
  ["/assets/underground_club_baked.glb", new URL("../../world-opt-01/underground_club_baked.glb", import.meta.url)],
  ["/assets/house-lightmap.png", new URL("../../world-opt-01/house-lightmap.png", import.meta.url)],
  ["/assets/house-bake.json", new URL("../../world-opt-01/house-bake.json", import.meta.url)],
  ["/assets/club_plan.json", new URL("../../world-01-b/club_plan.json", import.meta.url)],
  ["/assets/avatar.glb", new URL("../avatar/avatar.glb", import.meta.url)],
]);
const types = new Map([
  [".glb", "model/gltf-binary"], [".json", "application/json"], [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"], [".html", "text/html; charset=utf-8"], [".png", "image/png"],
]);

const server = createServer(async (request, response) => {
  if (request.headers.host !== `127.0.0.1:${server.address().port}`) {
    response.writeHead(403).end();
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { allow: "GET, HEAD" }).end();
    return;
  }
  try {
    const path = new URL(request.url, "http://127.0.0.1").pathname;
    if (path === "/favicon.ico") {
      response.writeHead(204).end();
      return;
    }
    const source = models.get(path);
    const data = source ? await readFile(source) : staticFiles.get(path);
    if (!data) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      "content-type": types.get(extname(path === "/" ? "/index.html" : path)) ?? "application/octet-stream",
      "content-length": data.length,
      "cache-control": "no-store",
    });
    response.end(request.method === "HEAD" ? undefined : data);
  } catch (error) {
    response.writeHead(error?.code === "ENOENT" ? 404 : 500).end();
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`WORLD_STUDIO http://127.0.0.1:${server.address().port}/`);
});

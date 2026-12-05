import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { access, cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({ options: {
  root: { type: "string" },
  dependencies: { type: "string" },
  output: { type: "string" },
  viewport: { type: "string" },
} });
const root = resolve(values.root ?? join(here, "../.."));
const fixtureDocs = join(root, "docs", "world-art-03");
try {
  await access(join(fixtureDocs, "club-plan-candidate.json"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  throw new Error(
    "Historical ART-03 fixture missing. Export Git revision " +
    "54416fbafa57c8a7d549c2ae56b937e995716313 and pass --root <archive>. " +
    "For the connected local /venue, use check-venue-integration.mjs."
  );
}
const dependencies = resolve(values.dependencies ?? root);
const require = createRequire(join(dependencies, "package.json"));
const { chromium } = require("playwright");
const next = require.resolve("next/dist/bin/next");
const tempParent = await realpath(tmpdir());
const scratch = await mkdtemp(join(tempParent, "kc-world-art03-auth-"));
const app = join(scratch, "app");
const evidence = { status: "FAIL", scope: "One PC, separate authenticated Chrome and Edge Next.js clients, isolated PGlite and loopback HTTP polling", runs: {} };
const variantFiles = [
  ["venue", "model", "public/world/underground_club_art_03.glb"],
  ["venue", "plan", "docs/world-art-03/club-plan-candidate.json"],
  ["venue", "lightmapManifest", "docs/world-art-03/house-bake-candidate.json"],
];
const canvas = (page) => page.getByTestId("world-play-canvas");
const snapshot = (page) => page.evaluate(() => window.venueRenderSnapshot());
const execute = promisify(execFile);
const viewportMatch = /^([1-9]\d{2,3})x([1-9]\d{2,3})$/.exec(values.viewport ?? "1440x960");
assert.ok(viewportMatch, "Use --viewport WIDTHxHEIGHT.");
const viewport = { width: Number(viewportMatch[1]), height: Number(viewportMatch[2]) };
const balancedBuffer = [Math.floor(viewport.width * 0.65), Math.floor(viewport.height * 0.65)];
evidence.viewport = viewport;
evidence.expectedBalancedBuffer = balancedBuffer;

async function port() {
  const socket = createServer();
  await new Promise((done, fail) => {
    socket.once("error", fail);
    socket.listen(0, "127.0.0.1", done);
  });
  const bound = socket.address().port;
  await new Promise((done) => socket.close(done));
  return bound;
}

function spawnLocal(args, environment) {
  const instance = spawn(process.execPath, args, { cwd: app, env: environment, windowsHide: true });
  const completed = new Promise((done, fail) => {
    instance.once("error", fail);
    instance.once("close", (code) => done(code));
  });
  for (const stream of [instance.stdout, instance.stderr]) stream.pipe(process.stdout, { end: false });
  return { instance, completed };
}

function resultSamples(samples) {
  const frameMs = samples.slice(1).map((value, index) => value - samples[index]);
  const sorted = [...frameMs].sort((a, b) => a - b);
  return {
    frames: frameMs.length, fps: Number((1000 * frameMs.length / (samples.at(-1) - samples[0])).toFixed(3)),
    frameP95Ms: Number(sorted[Math.ceil(frameMs.length * 0.95) - 1].toFixed(3)),
  };
}

let server;
let failure;
const browsers = [];
try {
  await mkdir(app);
  for (const item of ["src", "public", "scripts", "package.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs", "docs/world-02-a/studio"]) {
    await cp(join(root, item), join(app, item), { recursive: true });
  }
  await symlink(join(dependencies, "node_modules"), join(app, "node_modules"), "junction");
  const origin = `http://127.0.0.1:${await port()}`;
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(SUPABASE_|NEXT_PUBLIC_SUPABASE_|VERCEL(?:_|$)|DATABASE_URL$|POSTGRES_URL$|WEBRTC_|KC_|WORLD_|BETTER_AUTH_|npm_|NODE_ENV$)/i.test(key)));
  Object.assign(environment, {
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_ENV: "production",
    WORLD_LOCAL_PREVIEW: "1",
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    KC_DATABASE_FILE: join(scratch, "database.tar.gz"),
    KC_TRACK_STORAGE_DIR: join(scratch, "tracks"),
    KC_MEDIA_STORAGE_DIR: join(scratch, "artwork"),
  });
  assert.equal(await spawnLocal(["scripts/migrate-database.mjs"], environment).completed, 0);
  assert.equal(await spawnLocal([next, "build", "--webpack"], { ...environment, npm_lifecycle_event: "build" }).completed, 0);
  const candidate = JSON.parse(await readFile(join(root, "public/world/manifest.json"), "utf8"));
  for (const [section, field, relative] of variantFiles) {
    const name = relative.split("/").at(-1);
    const bytes = await readFile(join(root, relative));
    candidate[section][field] = {
      url: `/world/${name}`, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    await writeFile(join(app, "public", "world", name), bytes);
  }
  evidence.candidate = candidate.venue;
  server = spawnLocal([next, "start", "--hostname", "127.0.0.1", "--port", new URL(origin).port], environment);
  const deadline = Date.now() + 30_000;
  let online = false;
  while (!online && server.instance.exitCode === null && Date.now() < deadline) {
    online = await fetch(`${origin}/api/venue/identity`, { signal: AbortSignal.timeout(2000) })
      .then((response) => response.ok, () => false);
    if (!online) await pause(200);
  }
  assert.ok(online, "The isolated venue server did not start.");
  assert.equal((await fetch(`${origin}/api/venue/world`)).status, 401);

  for (const channel of ["chrome", "msedge"]) {
    browsers.push(await chromium.launch({ channel, headless: true, args: ["--enable-unsafe-swiftshader", "--disable-background-networking"] }));
  }
  let variant = "baseline";
  const clients = [];
  const unexpected = [];
  const errors = [];
  for (const [index, browser] of browsers.entries()) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, serviceWorkers: "block" });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin && url.pathname === "/world/manifest.json" && variant === "candidate") {
        return route.fulfill({ json: candidate, headers: { "cache-control": "no-store" } });
      }
      if (url.origin === origin || ["data:", "blob:"].includes(url.protocol)) return route.continue();
      unexpected.push(url.origin);
      return route.abort();
    });
    await context.routeWebSocket(/.*/, (socket) => {
      if (new URL(socket.url()).host === new URL(origin).host) socket.connectToServer();
      else {
        unexpected.push(new URL(socket.url()).origin);
        socket.close();
      }
    });
    const name = `Local Audience ${index + 1}`;
    const signup = await context.request.post(`${origin}/api/auth/sign-up/email`, {
      headers: { Origin: origin },
      data: { name, email: `world-art03-${randomUUID()}@example.test`, password: `Local!${randomUUID()}` },
    });
    assert.equal(signup.status(), 200);
    const identity = await (await context.request.get(`${origin}/api/venue/identity`)).json();
    assert.equal(identity.mode, "local");
    assert.deepEqual(identity.iceServers, []);
    assert.equal(identity.identity.displayName, name);
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    clients.push({ page, id: identity.identity.publicId, browser: browser.version() });
  }
  assert.notEqual(clients[0].id, clients[1].id);
  const ids = clients.map(({ id }) => id);

  for (variant of ["baseline", "candidate"]) {
    if (variant === "candidate") {
      await Promise.all(clients.map(({ page }) => page.goto("about:blank")));
      // Let any previous five-second room leases expire before assigning the same spawn slots.
      await pause(5250);
    }
    const shared = [];
    for (const { page, browser, id } of clients) {
      const roomRequests = { get: 0, post: 0 };
      const record = (response) => {
        const path = new URL(response.url()).pathname;
        if (path === "/api/venue/world" && response.ok()) {
          const method = response.request().method().toLowerCase();
          roomRequests[method] += 1;
        }
      };
      page.on("response", record);
      const modelUrl = variant === "candidate" ? candidate.venue.model.url : "/world/underground_club_baked.glb";
      const model = page.waitForResponse((response) => new URL(response.url()).pathname === modelUrl && response.ok());
      await page.goto(`${origin}/venue?worldDiagnostics=1`);
      await model;
      await page.waitForFunction((id) => {
        const state = window.venueRenderSnapshot?.();
        return state?.ready && state.player?.id === id
          && document.querySelector('[data-world-connection="connected"]');
      }, id, { timeout: 45_000 });
      shared.push({ page, browser, roomRequests, record });
    }
    await Promise.all(shared.map(async ({ page }) => {
      await page.waitForFunction((ids) => {
        const state = window.venueRenderSnapshot?.();
        return state?.ready && state.actors.length === 2 && state.frames >= 45
          && ids.every((id) => state.actors.some((actor) => actor.id === id))
          && document.querySelector('[data-world-connection="connected"]');
      }, ids, { timeout: 45_000 });
      await page.getByTestId("world-panel-settings").click();
      await page.getByTestId("world-quality").selectOption("balanced");
      await page.getByTestId("world-dock-close").click();
      await page.waitForFunction(() => window.venueRenderSnapshot().quality === "balanced");
    }));
    await pause(400);
    const before = await Promise.all(shared.map(async ({ page }) => snapshot(page)));
    const performance = await Promise.all(shared.map(async ({ page }, index) => {
      const rAF = await page.evaluate(() => new Promise((done, fail) => {
        const timestamps = [];
        const sample = (timestamp) => {
          const state = window.venueRenderSnapshot();
          if (!state.ready || state.actors.length !== 2) {
            fail(new Error("Two-avatar condition ended during sample."));
            return;
          }
          timestamps.push(timestamp);
          if (timestamps.length >= 91) done(timestamps);
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }));
      const state = before[index];
      assert.deepEqual(state.drawingBuffer, balancedBuffer);
      const gpu = await canvas(page).evaluate((element) => {
        const gl = element.getContext("webgl2");
        const extension = gl.getExtension("WEBGL_debug_renderer_info");
        return gl.getParameter(extension?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
      });
      return {
        ...resultSamples(rAF), camera: state.camera, drawingBuffer: state.drawingBuffer,
        drawCalls: state.drawCalls, triangles: state.triangles, gpu,
      };
    }));

    const transport = [];
    for (const [index, { page }] of shared.entries()) {
      const other = shared[1 - index].page;
      const id = ids[index];
      const remoteBefore = (await snapshot(other)).actors.find((actor) => actor.id === id);
      await canvas(page).click();
      await page.keyboard.down("w");
      try {
        await pause(550);
      } finally {
        await page.keyboard.up("w");
      }
      const change = await other.waitForFunction(({ id, previousY }) => {
        const target = window.venueRenderSnapshot().actors.find((actor) => actor.id === id);
        return target?.y > previousY + 0.45 && target.clip === "Idle" && target.y;
      }, { id, previousY: remoteBefore.y });
      transport.push(Number(((await change.jsonValue()) - remoteBefore.y).toFixed(3)));
    }
    evidence.runs[variant] = {
      browsers: shared.map(({ page, browser, roomRequests, record }, index) => {
        page.off("response", record);
        assert.ok(roomRequests.get > 0 && roomRequests.post > 0);
        return { browser, roomRequests, ...performance[index] };
      }),
      peerMovementYMetres: transport,
    };
    console.log(`Authenticated ${variant}: ${performance.map(({ fps }) => fps).join(" / ")} FPS.`);
  }
  for (const [index, before] of evidence.runs.baseline.browsers.entries()) {
    const after = evidence.runs.candidate.browsers[index];
    assert.deepEqual(before.camera, after.camera);
    assert.deepEqual(before.drawingBuffer, after.drawingBuffer);
  }
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  evidence.status = "PASS";
} catch (error) {
  failure = error;
  evidence.failure = error.message;
} finally {
  for (const browser of browsers) await browser.close();
  if (server?.instance.exitCode === null) {
    if (process.platform === "win32") await execute("taskkill.exe", ["/PID", String(server.instance.pid), "/T", "/F"]);
    else server.instance.kill("SIGTERM");
    await server.completed;
  }
  const output = values.output ?? join(fixtureDocs, "authenticated-evidence.json");
  await writeFile(output, `${JSON.stringify(evidence, null, 2)}\n`);
  assert.ok((await realpath(scratch)).startsWith(join(tempParent, "kc-world-art03-auth-")));
  await rm(scratch, { recursive: true, force: true });
}
if (failure) throw failure;

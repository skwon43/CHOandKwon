import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const reportDir = dirname(fileURLToPath(import.meta.url));
const repo = join(reportDir, "..", "..");
const temp = await realpath(tmpdir());
const prefix = "kc-world02-venue-";
const scratch = await mkdtemp(join(temp, prefix));

async function loopbackPort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

function start(args, env, path = process.execPath) {
  const child = spawn(path, args, { cwd: repo, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let transcript = "";
  child.stdout.on("data", (value) => { transcript += value.toString(); });
  child.stderr.on("data", (value) => { transcript += value.toString(); });
  const completed = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal, transcript }));
  });
  return { child, completed, log: () => transcript };
}

async function requireSuccess(process, label) {
  const result = await process.completed;
  if (result.code !== 0) throw new Error(`${label} exited ${result.code ?? result.signal}\n${result.transcript}`);
  return result.transcript;
}

async function waitForDevServer(origin, child) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (child.exitCode !== null) throw new Error("Next exited before test startup.");
    try {
      const response = await fetch(`${origin}/api/venue/identity`, { signal: AbortSignal.timeout(4_000) });
      if (response.ok && (await response.json()).mode === "local") return;
    } catch {
      // The development server may still be compiling the first request.
    }
    await pause(350);
  }
  throw new Error("The isolated venue identity route did not respond in local mode.");
}

let dev;
let status = "FAIL";
let transcript = "";
try {
  const port = await loopbackPort();
  const origin = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    DATABASE_URL: "",
    POSTGRES_URL: "",
    SUPABASE_DATABASE_URL: "",
    SUPABASE_DB_CA_CERT_BASE64: "",
    SUPABASE_URL: "",
    SUPABASE_SECRET_KEY: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
    SUPABASE_PUBLISHABLE_KEY: "",
    SUPABASE_ANON_KEY: "",
    NEXT_TELEMETRY_DISABLED: "1",
    NODE_ENV: "development",
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    BETTER_AUTH_URL: origin,
    KC_DATABASE_FILE: join(scratch, "database.tar.gz"),
    KC_TRACK_STORAGE_DIR: join(scratch, "tracks"),
    KC_MEDIA_STORAGE_DIR: join(scratch, "artwork"),
    KC_SHOWCASE_TEST_ORIGIN: origin,
  };
  transcript += await requireSuccess(start(["scripts/migrate-database.mjs"], env), "Local migration");
  dev = start(["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", String(port)], env);
  await waitForDevServer(origin, dev.child);
  for (const route of ["/", "/venue", "/auth", "/api/showcase/session"]) {
    const response = await fetch(new URL(route, origin), { signal: AbortSignal.timeout(25_000) });
    if (!response.ok) throw new Error(`Warmup failed for ${route} with HTTP ${response.status}`);
    await response.arrayBuffer();
  }
  const npmCli = join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  transcript += await requireSuccess(start([npmCli, "run", "test:venue", "--", origin], env), "Unmodified venue browser test");
  status = "PASS";
} catch (error) {
  transcript += `\n${error.message}\n`;
  process.exitCode = 1;
} finally {
  if (dev) {
    dev.child.kill();
    await dev.completed;
    transcript += `\n--- isolated Next server ---\n${dev.log()}`;
  }
  await writeFile(join(reportDir, "venue-regression.log"), `Venue browser regression: ${status}\n${transcript}`);
  console.log(`Venue browser regression: ${status}`);
  if (status === "FAIL") console.log(transcript);
  const target = await realpath(scratch);
  if (dirname(target) === temp && basename(target).startsWith(prefix)) {
    await rm(target, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  }
}

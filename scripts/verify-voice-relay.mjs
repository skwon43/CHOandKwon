// Test only: two local clients and a private, short-lived TURN server.
// No LAN port, no credentials on disk and no forwarding to other peers.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

const [transport, ...args] = process.argv.slice(2);
assert.ok(transport === "udp" || transport === "tcp");
assert.ok(!args.includes("--turnix"), "Keep local and external relay tests separate");
assert.ok(!process.env.VERCEL && !process.env.VERCEL_ENV);
const image =
  "coturn/coturn@sha256:974824bdefa8759b7aa4508daf5066fdd9f5411e925055b6132fb2904aecca01";
const name = `kc-voice-${randomUUID()}`;
const secret = randomBytes(32).toString("hex");
function docker(...params) {
  const result = spawnSync("docker", params, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 90000,
    env: { ...process.env, KC_LOOPBACK_SECRET: secret },
  });
  if (params[0] === "stop" && result.stderr?.includes("No such container")) return "";
  assert.equal(
    result.status,
    0,
    `Docker ${params[0]} failed. Check Docker Desktop and the coturn image.`,
  );
  return result.stdout.trim();
}
const port = `3478/${transport}`;
docker(
  "run",
  "--rm",
  "-d",
  "--name",
  name,
  "-p",
  `127.0.0.1::${port}`,
  "--cap-drop=ALL",
  "--cap-add=NET_BIND_SERVICE",
  "--security-opt=no-new-privileges",
  "--memory=128m",
  "-e",
  "KC_LOOPBACK_SECRET",
  "--entrypoint",
  "/bin/sh",
  image,
  "-ec",
  'ip="$(hostname -i)"; exec turnserver -n --no-tls --no-tcp-relay --no-multicast-peers --realm=kc.test --log-file=stdout --listening-ip="$ip" --relay-ip="$ip" --denied-peer-ip=0.0.0.0-255.255.255.255 --allowed-peer-ip="$ip" --total-quota=24 --use-auth-secret --static-auth-secret="$KC_LOOPBACK_SECRET"',
);
try {
  const binding = docker("port", name, port);
  assert.match(binding, /^127\.0\.0\.1:\d+$/);
  const result = spawnSync(
    process.execPath,
    [
      "scripts/verify-venue-local.mjs",
      "voice",
      ...args,
      ...(args.includes("--bad-relay") ? [] : ["--relay-only"]),
    ],
    {
      windowsHide: true,
      stdio: "inherit",
      env: {
        ...process.env,
        KC_LOOPBACK_RELAY: `turn:${binding}?transport=${transport}`,
        KC_LOOPBACK_SECRET: secret,
      },
    },
  );
  process.exitCode = result.status ?? 1;
} finally {
  docker("stop", "-t", "1", name);
}

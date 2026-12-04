import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  browserTestBase,
  requireIsolatedShowcaseOrigin,
} from "./showcase-browser-fixture.mjs";
import { parseServerTiming, summarizeMilliseconds } from "./world-chat-measurement.mjs";

const base = browserTestBase(process.argv[2]);
requireIsolatedShowcaseOrigin(base);
const directory = process.env.KC_WORLD_CHAT_EVIDENCE;
assert.ok(directory, "Use a dedicated local evidence directory.");
const samplesPerCondition = Number(process.argv[3] ?? "12");
assert.ok(Number.isInteger(samplesPerCondition) && samplesPerCondition >= 2);
const baseline = process.argv.includes("--baseline");
const runId = randomUUID();
const prefix = `Local timing ${runId.slice(0, 8)} `;
const chatPath = "/api/venue/world/chat";
const worldPath = "/api/venue/world";
const conditions = {
  leaseOnly: [1800, 1800],
  positionSync: [135, 340],
};

async function request(route, { account, body, headers, signal } = {}) {
  const requestHeaders = new Headers(headers);
  requestHeaders.set("Origin", base.origin);
  if (account) requestHeaders.set("Cookie", account.cookie);
  if (body) requestHeaders.set("Content-Type", "application/json");
  const start = performance.timeOrigin + performance.now();
  const response = await fetch(new URL(route, base), {
    method: body ? "POST" : "GET",
    headers: requestHeaders,
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(40_000)])
      : AbortSignal.timeout(40_000),
  });
  const headersAt = performance.timeOrigin + performance.now();
  const raw = await response.text();
  return {
    response,
    status: response.status,
    timing: parseServerTiming(response.headers.get("server-timing")),
    start,
    headersAt,
    end: performance.timeOrigin + performance.now(),
    bytes: Buffer.byteLength(raw),
    payload: raw ? JSON.parse(raw) : null,
  };
}

async function createAccount(index) {
  const signup = await request("/api/auth/sign-up/email", {
    body: {
      name: `Timing listener ${index + 1}`,
      email: `timing-${runId}-${index}@example.test`,
      password: `LocalTiming!${randomUUID()}`,
    },
  });
  assert.equal(signup.status, 200);
  const cookie = signup.response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  assert.ok(cookie);
  const account = { cookie, connectionId: randomUUID() };
  const identity = await request("/api/venue/identity", { account });
  assert.equal(identity.status, 200);
  assert.equal(identity.payload.mode, "local");
  account.publicId = identity.payload.identity.publicId;
  return account;
}

function phaseSampler(account, interval, poseUpdates, signal) {
  const received = new Map();
  const counts = {
    world: 0,
    pose: 0,
    rejoin: 0,
    polls: 0,
    emptyJson: 0,
    noContent: 0,
    bodyBytes: 0,
    failed: {},
  };
  let joined = false;
  let poseStep = 0;
  let position;
  let cursor = 0;

  const failures = (name) => {
    if (!signal.aborted) counts.failed[name] = (counts.failed[name] ?? 0) + 1;
  };
  const loop = async (task, delay) => {
    while (!signal.aborted) {
      try {
        await task();
      } catch (error) {
        failures(error.name);
      }
      await pause(delay, undefined, { signal }).catch(() => {});
    }
  };

  async function updateWorld() {
    const pose = joined && poseUpdates && position;
    const direction = Math.floor(poseStep++ / 6) % 2 === 0 ? 1 : -1;
    if (pose) counts.pose++;
    counts.world++;
    const result = await request(worldPath, {
      account,
      signal,
      body: {
        type: joined ? "sync" : "join",
        connectionId: account.connectionId,
        ...(pose
          ? {
              pose: {
                x: position.x + direction * 0.09,
                y: position.y,
                heading: direction * 0.4,
                clip: "Walk",
              },
            }
          : {}),
      },
    });
    if (result.status !== 200) {
      failures(`world:${result.status}`);
      return;
    }
    if (joined && !result.payload.active) counts.rejoin++;
    joined = result.payload.active;
    position = result.payload.guests.find(({ id }) => id === account.publicId);
  }

  async function poll() {
    if (!joined) return;
    counts.polls++;
    const result = await request(`${chatPath}?after=${cursor}`, {
      account,
      signal,
      headers: {
        "X-World-Connection-Id": account.connectionId,
        Prefer: "return=minimal",
      },
    });
    counts.bodyBytes += result.bytes;
    if (result.status === 204) {
      counts.noContent++;
      return;
    }
    if (result.status !== 200) {
      failures(`poll:${result.status}`);
      return;
    }
    const { messages, serverTime } = result.payload;
    if (!messages.length) counts.emptyJson++;
    for (const message of messages) {
      if (message.senderId !== account.publicId && message.text.startsWith(prefix)) {
        received.set(message.text, { ...result, serverTime });
      }
    }
    cursor = messages.at(-1)?.id ?? cursor;
  }

  const loops = [loop(updateWorld, interval), loop(poll, 900)];
  return { counts, received, loops, isJoined: () => joined };
}

function tagged(prefixName, metrics) {
  return Object.fromEntries(
    Object.entries(metrics).map(([name, value]) => [`${prefixName}_${name}`, value]),
  );
}

async function until(check, timeoutMs) {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const result = check();
    if (result || performance.now() >= deadline) return result;
    await pause(40);
  }
}

const report = {
  status: "FAIL",
  baseline,
  origin: base.origin,
  samplesPerCondition,
  conditionWorldIntervalsMs: conditions,
  pollIntervalMs: 900,
  metricNotes: {
    clock:
      "Browser and server are on the same loopback host. Raw cross-process differences use that host's clock.",
    storedAt:
      "Message time is assigned inside the save transaction, before insert/commit. Receiver polling can begin before this value.",
    phases:
      "Server-Timing entries can be nested. Snapshot includes queue, export and file stages; transaction includes lease, advisory and insert.",
    workload:
      "Both API clients poll at fixed 900 ms after each response. Moving + idle simulates normal presence; lease-only keeps both real sessions alive at 1800 ms.",
    percentile: "p95 is nearest rank; n=12 makes it the largest observed sample.",
    transport:
      "No-op incremental polls opt in to HTTP 204. Completed response body is the API delivery point.",
  },
  phases: [],
  results: {},
};

async function runPhase(label, count, accounts) {
  const controller = new AbortController();
  const samplers = accounts.map((account, index) =>
    phaseSampler(
      account,
      conditions[label][index],
      label === "positionSync" && index === 0,
      controller.signal,
    ),
  );
  const phase = {
    label,
    samples: [],
    rejected: [],
    counters: samplers.map(({ counts }) => counts),
  };
  report.phases.push(phase);
  try {
    assert.ok(await until(() => samplers.every(({ isJoined }) => isJoined()), 15_000));
    await pause(1100);
    for (let index = 0; index < count; index++) {
      const sender = index % 2;
      const text = `${prefix}${report.phases.length}-${index}`;
      await until(() => samplers.every(({ isJoined }) => isJoined()), 12_000);
      const started = performance.now();
      try {
        const sent = await request(chatPath, {
          account: accounts[sender],
          headers: { "X-World-Connection-Id": accounts[sender].connectionId },
          body: { clientId: randomUUID(), text },
        });
        if (sent.status !== 200) {
          phase.rejected.push({ index, status: sent.status });
          continue;
        }
        const delivered = await until(
          () => samplers[1 - sender].received.get(text),
          35_000,
        );
        if (!delivered) {
          phase.rejected.push({ index, status: "receiver-timeout" });
          continue;
        }
        const storedAt = sent.payload.message.sentAt;
        phase.samples.push({
          sendToReceiverBody: delivered.end - sent.start,
          sendToStoredAt: storedAt - sent.start,
          sendToAckBody: sent.end - sent.start,
          storedAtToAckHeaders: sent.headersAt - storedAt,
          storedAtToPollStart: delivered.start - storedAt,
          storedAtToPollRead: delivered.serverTime - storedAt,
          receiverResponseBody: delivered.end - delivered.start,
          ...tagged("post", sent.timing),
          ...tagged("poll", delivered.timing),
        });
      } catch (error) {
        phase.rejected.push({ index, status: error.name });
      } finally {
        await pause(Math.max(0, 2200 - (performance.now() - started)));
      }
    }
  } finally {
    controller.abort();
    await Promise.all(samplers.flatMap(({ loops }) => loops));
  }
}

await mkdir(directory, { recursive: true });
try {
  const accounts = [await createAccount(0), await createAccount(1)];
  const firstHalf = Math.ceil(samplesPerCondition / 2);
  const secondHalf = samplesPerCondition - firstHalf;
  for (const [label, count] of [
    ["leaseOnly", firstHalf],
    ["positionSync", firstHalf],
    ["positionSync", secondHalf],
    ["leaseOnly", secondHalf],
  ]) {
    await runPhase(label, count, accounts);
    console.log(
      `Measured ${label} block with ${report.phases.at(-1).samples.length}/${count} deliveries`,
    );
  }
  for (const label of Object.keys(conditions)) {
    const samples = report.phases
      .filter((phase) => phase.label === label)
      .flatMap((phase) => phase.samples);
    report.results[label] = summarizeMilliseconds(samples);
  }
  for (const [label, metrics] of Object.entries(report.results)) {
    assert.equal(metrics.sendToReceiverBody?.count, samplesPerCondition, label);
    if (!baseline) {
      assert.equal(
        metrics.post_snapshot?.count,
        samplesPerCondition,
        "Expected local Server-Timing",
      );
    }
  }
  report.status = "PASS";
} catch (error) {
  report.error = error.message;
  throw error;
} finally {
  await writeFile(
    path.join(
      directory,
      baseline ? "world-chat-timing-baseline.json" : "world-chat-timing.json",
    ),
    `${JSON.stringify(report, null, 2)}\n`,
  );
}

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const snapshot = (page) => page.evaluate(() => window.venueRenderSnapshot());
const positionTolerance = 0.14;
const rounded = (number) => Number(number.toFixed(4));

async function hold(page, key, action) {
  await page.keyboard.down(key);
  try {
    return await action();
  } finally {
    await page.keyboard.up(key);
  }
}

export async function steer(page, axis, target) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const value = (await snapshot(page)).player[axis];
    const direction = Math.sign(target - value);
    if (Math.abs(target - value) < positionTolerance) return;
    const key = axis === "x" ? (direction > 0 ? "d" : "a") : (direction > 0 ? "w" : "s");
    await hold(page, key, () => page.waitForFunction(({ axis, target, direction }) => {
      const value = window.venueRenderSnapshot?.().player?.[axis];
      return Number.isFinite(value) && direction * (target - value) <= 0.055;
    }, { axis, target, direction }, { timeout: 12_000 }));
    await page.waitForFunction(() => window.venueRenderSnapshot?.().player?.clip === "Idle");
  }
  const actual = (await snapshot(page)).player[axis];
  assert.ok(Math.abs(actual - target) < positionTolerance, axis + " approached " + actual + " for " + target);
}

async function beginSample(page) {
  await page.evaluate(() => {
    const sample = { frame: 0, points: [] };
    window.worldPolishTraversalSample = sample;
    let lastFrame = null;
    function tick() {
      const state = window.venueRenderSnapshot?.();
      if (state?.player && state.frames !== lastFrame) {
        const { x, y, floor, lastCollision } = state.player;
        sample.points.push({ x, y, floor, lastCollision, cameraHeight: state.camera?.position?.[2],
          cameraCollision: state.camera?.lastCollision });
        lastFrame = state.frames;
      }
      sample.frame = requestAnimationFrame(tick);
    }
    sample.frame = requestAnimationFrame(tick);
  });
}

function finishSample(page) {
  return page.evaluate(() => {
    const sample = window.worldPolishTraversalSample;
    if (!sample) return [];
    cancelAnimationFrame(sample.frame);
    delete window.worldPolishTraversalSample;
    return sample.points;
  });
}

function summarize(points, uphill) {
  assert.ok(points.length >= 12, "The actual /venue crossing should span a sequence of rendered frames.");
  const collisions = [...new Set(points.map(({ lastCollision }) => lastCollision).filter(Boolean))];
  assert.deepEqual(collisions, []);
  let maxFloorStep = 0;
  let maxCameraRise = 0;
  let cameraChange;
  let rampFrames = 0;
  for (const [index, point] of points.entries()) {
    const expected = Math.min(0.45, Math.max(0, (Math.abs(point.x) - 5.2) * 0.15));
    assert.ok(Math.abs(point.floor - expected) < 0.015, "Player should be grounded on the authored incline.");
    if (point.floor > .025 && point.floor < .425) rampFrames += 1;
    if (!index) continue;
    const previous = points[index - 1];
    const rise = point.floor - previous.floor;
    assert.ok((uphill ? rise : -rise) >= -0.035,
      "The avatar should not bounce in the opposite vertical direction. " + JSON.stringify({ uphill, before: previous, after: point }));
    maxFloorStep = Math.max(maxFloorStep, Math.abs(rise));
    if (Number.isFinite(point.cameraHeight) && Number.isFinite(previous.cameraHeight)) {
      const change = Math.abs(point.cameraHeight - previous.cameraHeight);
      if (change > maxCameraRise) {
        maxCameraRise = change;
        cameraChange = { before: previous, after: point };
      }
    }
  }
  assert.ok(rampFrames >= 4, "Expected several intermediate ramp frames. Observed " + rampFrames);
  assert.ok(maxFloorStep < 0.10, "The lounge entry should not make a sharp vertical jump.");
  assert.ok(maxCameraRise < 0.22, "Follow camera height changed by " + rounded(maxCameraRise) + " m. " + JSON.stringify(cameraChange));
  return {
    frames: points.length, rampFrames, maxFloorStepM: rounded(maxFloorStep),
    reachedLanding: points.some(({ floor }) => Math.abs(floor - (uphill ? 0.45 : 0)) < 0.002),
    maxCameraHeightChangeM: rounded(maxCameraRise),
  };
}

async function walkRamp(page, target, uphill, continuous) {
  await beginSample(page);
  let points;
  try {
    const sign = Math.sign(target);
    if (continuous) {
      const direction = uphill ? sign : -sign;
      await hold(page, direction > 0 ? "d" : "a", () => page.waitForFunction(({ direction, target }) => {
        const x = window.venueRenderSnapshot()?.player?.x;
        return Number.isFinite(x) && direction * (target - x) <= 0.055;
      }, { direction, target }, { timeout: 12_000 }));
      await page.waitForFunction(() => window.venueRenderSnapshot()?.player?.clip === "Idle");
    } else {
      const checkpoints = uphill ? [5.7, 6.5, 7.3, 8.1] : [7.9, 7.1, 6.3, 5.5];
      for (const checkpoint of checkpoints) await steer(page, "x", sign * checkpoint);
      await steer(page, "x", target);
    }
  } finally {
    points = await finishSample(page);
  }
  return summarize(points, uphill);
}

async function observe(observer, id, x, y, floor) {
  const reached = await observer.waitForFunction(({ id, x, y, floor }) => {
    const actor = window.venueRenderSnapshot?.().actors.find((entry) => entry.id === id);
    if (
      !actor?.target || Math.hypot(actor.x - x, actor.y - y) > 0.18 ||
      Math.abs(actor.floor - floor) > 0.025 || Math.abs(actor.target.floor - floor) > 0.003
    ) return false;
    return { x: actor.x, y: actor.y, renderedFloor: actor.floor, authoritativeFloor: actor.target.floor };
  }, { id, x, y, floor }, { timeout: 12_000 }).catch(async (error) => {
    const actor = (await snapshot(observer)).actors.find((entry) => entry.id === id);
    throw new Error("Remote pose did not settle at " + JSON.stringify({ x, y, floor, actor }), { cause: error });
  });
  const actor = await reached.jsonValue();
  return Object.fromEntries(Object.entries(actor).map(([key, value]) => [key, rounded(value)]));
}


async function verifySofa(page, observer, id, screenshots) {
  const { seats } = await page.evaluate(() => fetch("/world/art-03/seat-anchors.json").then((r) => r.json()));
  const seat = seats.find(({ seatId }) => seatId === "FrontLoungeRear-05");
  const [x, , z] = seat.approachPosition;
  await steer(page, "x", 0);
  await steer(page, "y", -z);
  await steer(page, "x", x);
  await page.waitForFunction((seatId) => window.venueRenderSnapshot()?.seatPrompt?.seatId === seatId, seat.seatId);
  await page.waitForFunction(({ id, x, y }) => {
    const actor = window.venueRenderSnapshot()?.actors.find((item) => item.id === id);
    return actor?.target?.clip === "Idle" && Math.hypot(actor.target.x - x, actor.target.y - y) <= 0.25;
  }, { id, x, y: -z }, { timeout: 10_000 });
  const command = (type) => page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/venue/world" &&
    response.request().method() === "POST" && response.request().postDataJSON()?.type === type);
  const [sat] = await Promise.all([command("sit"), page.keyboard.press("e")]);
  assert.equal(sat.status(), 200);
  assert.equal((await sat.json()).guests.find((actor) => actor.id === id)?.seat?.seatId, seat.seatId);
  const seated = await observer.waitForFunction(({ id, seatId }) => {
    const actor = window.venueRenderSnapshot()?.actors.find((item) => item.id === id);
    return actor?.seat?.seatId === seatId && actor.seat.phase === "seated" &&
      actor.seatAnimation === "Sofa Sit Idle" && actor.seatProgress > 0.97;
  }, { id, seatId: seat.seatId }, { timeout: 10_000 });
  assert.equal(await seated.jsonValue(), true);
  if (screenshots) await page.getByTestId("world-play-canvas").screenshot({ path: join(screenshots, "seated-sofa.png") });
  const [stood] = await Promise.all([command("stand"), page.keyboard.press("e")]);
  assert.equal(stood.status(), 200);
  assert.equal((await stood.json()).guests.find((actor) => actor.id === id)?.seat?.phase, "standing");
  const [exitX, floor, exitZ] = seat.exitPosition;
  await observer.waitForFunction(({ id, exitX, exitZ, floor }) => {
    const actor = window.venueRenderSnapshot()?.actors.find((item) => item.id === id);
    return actor && !actor.seat && Math.hypot(actor.x - exitX, actor.y + exitZ) < 0.14 &&
      Math.abs(actor.floor - floor) < 0.07;
  }, { id, exitX, exitZ, floor }, { timeout: 10_000 });
  return { seatId: seat.seatId, sharedSeatedPose: true, sharedStandAndExit: true };
}

async function authoredLanding(page, id, side, centre, uphill) {
  const target = await page.waitForFunction(({ id, side, centre, uphill }) => {
    const actor = window.venueRenderSnapshot()?.actors.find((candidate) => candidate.id === id);
    const pose = actor?.target;
    const floor = uphill ? 0.45 : 0;
    return pose?.clip === "Idle" && Math.abs(pose.y - centre) < 0.25 && Math.abs(pose.floor - floor) < 0.004 &&
      (uphill ? side * pose.x >= 8.45 : side * pose.x <= 5.1) && pose;
  }, { id, side, centre, uphill }, { timeout: 12_000 });
  return target.jsonValue();
}

export async function verifyTraversal(clients, { screenshots, continuousRamp = false } = {}) {
  const [{ page, id }, { page: observer }] = clients;
  await page.bringToFront();
  assert.ok(id);
  assert.equal(Math.abs((await snapshot(page)).camera.yaw) < 0.01, true, "Start with the default camera heading.");
  await page.getByTestId("world-play-canvas").focus();
  if (screenshots) await mkdir(screenshots, { recursive: true });
  await steer(page, "x", 0);
  const routes = [];
  for (const { side, centre, label } of [
    { side: -1, centre: -1.075, label: "west-hall" },
    { side: 1, centre: 3, label: "east-stage-side" },
  ]) {
    await steer(page, "y", centre);
    await steer(page, "x", side * 4.75);
    const up = await walkRamp(page, side * 9, true, continuousRamp);
    assert.ok(up.reachedLanding, label + " did not reach the upper floor.");
    if (screenshots) await page.getByTestId("world-play-canvas").screenshot({
      path: join(screenshots, "traversal-" + label + ".png"),
    });
    const ascentObserved = await authoredLanding(page, id, side, centre, true)
      .then((pose) => observe(observer, id, pose.x, pose.y, .45))
      .catch((error) => ({ error: error.message }));
    const down = await walkRamp(page, side * 4.75, false, continuousRamp);
    assert.ok(down.reachedLanding, label + " did not return to the lower floor.");
    const descentObserved = await authoredLanding(page, id, side, centre, false)
      .then((pose) => observe(observer, id, pose.x, pose.y, 0))
      .catch((error) => ({ error: error.message }));
    routes.push({ label, up, down, ascentObserved, descentObserved });
    console.log("Lounge route", routes.at(-1));
    await steer(page, "x", 0);
  }

  await steer(page, "y", -4.75);
  await hold(page, "a", () => page.waitForFunction(() => {
    const player = window.venueRenderSnapshot?.().player;
    return player?.lastCollision === "WestTerraceEdge2"
      && player.x <= -7.7 && player.x >= -7.91 && player.floor === 0;
  }, undefined, { timeout: 12_000 }));
  const guarded = (await snapshot(page)).player;
  const guard = {
    collision: guarded.lastCollision, position: [guarded.x, guarded.y, guarded.floor].map(rounded),
    observer: await (async () => {
      const { actor } = await page.waitForFunction((id) => {
        const actor = window.venueRenderSnapshot()?.actors.find((candidate) => candidate.id === id)?.target;
        return actor?.clip === "Idle" && actor.x < -7.4 && actor.x > -8.0 && actor.floor === 0 && { actor };
      }, id, { timeout: 12_000 }).then((value) => value.jsonValue());
      return observe(observer, id, actor.x, actor.y, 0);
    })(),
  };
  const seat = await verifySofa(page, observer, id, screenshots);
  return { input: "Native WASD events on /venue", routes, guard, seat };
}

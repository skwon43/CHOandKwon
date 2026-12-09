import assert from "node:assert/strict";

const rendered = (page) => page.evaluate(() => window.venueRenderSnapshot());
const coordinateTolerance = 0.11;

async function walkAxis(page, axis, target) {
  for (let trial = 0; trial < 5; trial += 1) {
    const now = (await rendered(page)).player[axis];
    if (Math.abs(target - now) < coordinateTolerance) return;
    const positive = target > now;
    const key = axis === "x" ? (positive ? "d" : "a") : (positive ? "w" : "s");
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(({ target, axis, positive }) => {
        const delta = target - window.venueRenderSnapshot().player[axis];
        return (positive ? delta : -delta) < 0.055;
      }, { target, axis, positive }, { timeout: 22_000 }).catch(async (error) => {
        const { player } = await rendered(page);
        throw new Error("Could not reach " + axis + "=" + target + ": " + JSON.stringify({
          x: player.x, y: player.y, floor: player.floor, collision: player.lastCollision,
        }), { cause: error });
      });
    } finally {
      await page.keyboard.up(key);
    }
    await page.waitForFunction(() => window.venueRenderSnapshot().player.clip === "Idle");
  }
  const current = (await rendered(page)).player[axis];
  assert.ok(Math.abs(current - target) < coordinateTolerance, "Could not steer toward the seat " + axis);
}

async function seatCommand(page, type, account) {
  const [response] = await Promise.all([
    page.waitForResponse((item) => {
      const request = item.request();
      return new URL(item.url()).pathname === "/api/venue/world"
        && request.method() === "POST" && request.postDataJSON()?.type === type;
    }, { timeout: 10_000 }),
    page.keyboard.press("e"),
  ]);
  assert.equal(response.status(), 200, "Native E seat command");
  const state = await response.json();
  assert.equal(state.seatRejection, undefined, "Authority rejected " + type);
  return state.guests.find(({ id }) => id === account)?.seat;
}

export async function verifySeatedView(page, id, anchors, {
  seatId = "FrontLoungeRear-05", waypoints = [], beforeSit, capture, afterStand,
} = {}) {
  const seat = anchors.seats.find((entry) => entry.seatId === seatId);
  assert.ok(seat, "Expected retained entry lounge seat");
  const [approachX, approachFloor, approachZ] = seat.approachPosition;
  await page.bringToFront();
  const canvas = page.getByTestId("world-play-canvas");
  await page.getByTestId("world-dock-close").waitFor({ state: "hidden" });
  await canvas.click({ position: { x: 330, y: 285 } });
  await canvas.focus();
  await page.waitForFunction(() => document.activeElement?.matches('[data-testid="world-play-canvas"]'));
  for (const [axis, value] of [...waypoints, ["y", -approachZ], ["x", approachX]]) {
    await walkAxis(page, axis, value);
    await page.waitForFunction(({ id, axis, value }) => {
      const actor = window.venueRenderSnapshot().actors.find((entry) => entry.id === id);
      return actor?.target?.clip === "Idle" && Math.abs(actor.target[axis] - value) < 0.30;
    }, { id, axis, value }, { timeout: 16_000 }).catch(async (error) => {
      const state = await rendered(page);
      const target = state.actors.find((actor) => actor.id === id)?.target;
      throw new Error("Server did not reach " + axis + "=" + value + ": " + JSON.stringify(target), { cause: error });
    });
  }
  await page.waitForFunction((seatId) => {
    const prompt = window.venueRenderSnapshot().seatPrompt;
    return prompt?.seatId === seatId && prompt.state === "available";
  }, seatId, { timeout: 8_000 });
  await page.waitForFunction(({ id, x, y, floor }) => {
    const actor = window.venueRenderSnapshot().actors.find((entry) => entry.id === id);
    const target = actor?.target;
    return target?.clip === "Idle" && Math.hypot(target.x - x, target.y - y) < 0.19
      && Math.abs(target.floor - floor) < 0.02;
  }, { id, x: approachX, y: -approachZ, floor: approachFloor }, { timeout: 24_000 }).catch(async (error) => {
    const state = await rendered(page);
    const { x, y, floor } = state.player;
    const target = state.actors.find((actor) => actor.id === id)?.target;
    throw new Error("The authoritative approach did not settle: " + JSON.stringify({ x, y, floor, target }), { cause: error });
  });

  await beforeSit?.();
  const sitting = await seatCommand(page, "sit", id);
  assert.equal(sitting?.seatId, seatId);
  assert.equal(sitting.phase, "sitting");
  const pose = await page.waitForFunction((seatId) => {
    const state = window.venueRenderSnapshot();
    return state.player.seat?.seatId === seatId && state.player.seat.phase === "seated"
      && state.player.seatAnimation === "Sofa Sit Idle" && state.player.seatProgress >= 0.97
      && state.actors.find((actor) => actor.id === state.player.id);
  }, seatId, { timeout: 9_000 });
  const { x: renderedX, y: renderedY, floor: renderedHeight } = await pose.jsonValue();
  assert.ok(Math.hypot(renderedX - seat.position[0], renderedY + seat.position[2]) < 0.08);
  assert.ok(Math.abs(renderedHeight - seat.position[1]) < 0.06);
  const seatedCapture = await capture?.();

  const standing = await seatCommand(page, "stand", id);
  assert.equal(standing?.seatId, seatId);
  assert.equal(standing.phase, "standing");
  const stood = await page.waitForFunction(({ exitPosition }) => {
    const { player } = window.venueRenderSnapshot();
    return !player.seat && player.seatAnimation === null
      && Math.hypot(player.x - exitPosition[0], player.y + exitPosition[2]) < 0.12
      && Math.abs(player.floor - exitPosition[1]) < 0.06 && player;
  }, seat, { timeout: 9_000 });
  const { x, y, floor } = await stood.jsonValue();
  await afterStand?.();
  return {
    seatId,
    inputs: ["WASD", "E", "E"],
    serverPhases: [sitting.phase, "seated", standing.phase, "released"],
    animation: "Sofa Sit Idle",
    renderedSeated: [renderedX, renderedHeight, -renderedY],
    expectedExit: seat.exitPosition,
    renderedExit: [x, floor, -y],
    ...(seatedCapture && { capture: seatedCapture }),
  };
}

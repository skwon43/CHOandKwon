import assert from "node:assert/strict";
import { join } from "node:path";
import { steer } from "../world-polish-01/verify-traversal.mjs";

const stairX = -5.65;
const stageY = 8.1;
const stageFloor = 0.75;
const stageBoundary = "StageAudienceBoundary";
const canvas = (page) => page.getByTestId("world-play-canvas");

async function approachWestStair({ page }) {
  await page.bringToFront();
  await canvas(page).click({ position: { x: 330, y: 285 } });
  await canvas(page).focus();
  await page.waitForFunction(() => document.activeElement?.matches('[data-testid="world-play-canvas"]'));
  await steer(page, "y", 4.8);
  await steer(page, "x", stairX);
}

async function authority({ id, page }, role, floor, [min, max]) {
  let actor;
  let last;
  await page.waitForResponse(async (response) => {
    if (response.request().method() !== "POST" || new URL(response.url()).pathname !== "/api/venue/world" || !response.ok()) return false;
    const next = (await response.json().catch(() => null))?.guests?.find(({ id: candidate }) => candidate === id);
    if (next) last = { role: next.role, y: next.y, floor: next.floor };
    if (next?.role !== role || Math.abs(next.floor - floor) >= 0.02 || next.y < min || next.y > max) return false;
    actor = next;
    return true;
  }, { timeout: 14_000 }).catch((error) => {
    throw new Error("Stage authority " + role + " floor " + floor + " and y " + min + "…" + max
      + " did not settle. Last response " + JSON.stringify(last ?? null), { cause: error });
  });
  return { role: actor.role, y: actor.y, floor: actor.floor };
}

async function attemptAudienceCrossing(audience) {
  await audience.page.keyboard.down("w");
  try {
    return await audience.page.waitForFunction((boundary) => {
      const player = window.venueRenderSnapshot().player;
      return player?.lastCollision === boundary && Math.abs(player.floor) < 0.02 && { y: player.y, floor: player.floor, boundary };
    }, stageBoundary, { timeout: 8_000 }).then((value) => value.jsonValue());
  } finally {
    await audience.page.keyboard.up("w");
  }
}

export async function verifyStageAccess(audience, performer, output) {
  await approachWestStair(audience);
  const [audienceAuthority, blocked] = await Promise.all([
    authority(audience, "audience", 0, [5.4, 6.25]), attemptAudienceCrossing(audience),
  ]);
  await canvas(audience.page).screenshot({ path: join(output, "stage-audience-boundary.png") });

  await approachWestStair(performer);
  const [performerAuthority] = await Promise.all([
    authority(performer, "performer", stageFloor, [7.5, 8.5]), steer(performer.page, "y", stageY),
  ]);
  const granted = await performer.page.waitForFunction((floor) => {
    const player = window.venueRenderSnapshot().player;
    return Math.abs(player.floor - floor) < 0.02 && { y: player.y, floor: player.floor };
  }, stageFloor, { timeout: 9_000 }).then((value) => value.jsonValue());
  const peerFloor = await audience.page.waitForFunction(({ id, expected }) => {
    const peer = window.venueRenderSnapshot().actors.find((actor) => actor.id === id);
    return peer?.target && peer.y > 7.5 && Math.abs(peer.floor - expected) < 0.04 && { floor: peer.floor, authorityFloor: peer.target.floor };
  }, { id: performer.id, expected: stageFloor }, { timeout: 12_000 }).then((value) => value.jsonValue());
  assert.equal(peerFloor.authorityFloor, stageFloor);
  await canvas(performer.page).screenshot({ path: join(output, "stage-performer-access.png") });
  return { input: "Native WASD on the same west stair route", audience: { ...blocked, authority: audienceAuthority },
    performer: { ...granted, authority: performerAuthority, peerFloor } };
}

import assert from "node:assert/strict";
import path from "node:path";

export async function verifyVenueHud({ artist, fan, shot, root }) {
  const click = (id) => fan.getByTestId(id).click();
  const close = () => click("world-dock-close");
  const fits = async (id) => {
    const control = fan.getByTestId(id);
    await control.waitFor();
    await fan.waitForTimeout(230);
    const rect = await control.boundingBox();
    const { width, height } = fan.viewportSize();
    assert.ok(
      rect &&
        rect.x >= -1 &&
        rect.y >= -1 &&
        rect.x + rect.width <= width + 1 &&
        rect.y + rect.height <= height + 1,
      `${id} out of bounds ${JSON.stringify(rect)}`,
    );
  };
  await shot("HUD");
  await click("world-panel-mix");
  await fits("listener-mix");
  await shot("listener");
  await close();
  await click("world-panel-roster");
  await click("world-panel-friends");
  await shot("friends");
  await fan.keyboard.press("Escape");
  await click("world-panel-chat");
  await fits("world-chat");
  await shot("chat");
  await click("world-panel-chat");
  await click("world-focus");
  await fan.getByTestId("world-stage-card").waitFor({ state: "hidden" });
  await shot("focus");
  await fan.keyboard.press("Escape");
  await fits("world-stage-card");
  console.log("PASS listener, roster, chat, focus and Escape");
  const gain = artist.getByRole("slider", { name: "Input gain" });
  if (!(await gain.isVisible()))
    await artist.locator("summary").filter({ hasText: "Live vocal controls" }).click();
  await gain.scrollIntoViewIfNeeded();
  await artist.screenshot({ path: path.join(root, "desk.jpg") });
  const initial = Number(await gain.inputValue());
  await gain.press("ArrowUp");
  const afterKey = Number(await gain.inputValue());
  assert.ok(afterKey > initial);
  const box = await gain.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await artist.mouse.move(x, y);
  await artist.mouse.down();
  await artist.mouse.move(x, y - 30, { steps: 5 });
  await artist.mouse.up();
  assert.ok(Number(await gain.inputValue()) > afterKey);
  console.log("PASS dial keyboard/pointer", initial, afterKey, await gain.inputValue());
  const device = await fan.context().newCDPSession(fan);
  await device.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  for (const [width, height] of [
    [390, 844],
    [320, 620],
    [820, 420],
  ]) {
    await fan.setViewportSize({ width, height });
    await fits("world-stage-card");
    await fits("encore");
    const movement = fan.getByTestId("move-W");
    await fits("move-W");
    const size = await movement.boundingBox();
    assert.ok(size.width >= 44 && size.height >= 44);
    await movement.click({ trial: true });
    await fan.getByTestId("world-panel-chat").click({ trial: true });
    await shot(`hud-${width}`);
    await click("world-panel-mix");
    await fits("world-dock-close");
    if (width < 500) await click("panel-grip");
    await shot(`mix-${width}`);
    await close();
    await click("world-panel-chat");
    await fits("world-chat");
    await shot(`chat-${width}`);
    await click("world-panel-chat");
    await fan.getByTestId("world-chat").waitFor({ state: "hidden" });
    console.log("PASS size", width, height);
  }
  await device.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await device.detach();
  await fan.setViewportSize({ width: 1440, height: 810 });
  await artist.locator("summary").filter({ hasText: "Live vocal controls" }).click();
}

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
  await fan
    .locator('[data-world-connection="connected"]')
    .waitFor({ state: "attached" });
  await shot("HUD");
  // Measure each short effect on its first painted frame. Polling from the
  // test process can miss the entire animation when two WebGL tabs are busy.
  const screens = [fan, artist];
  await Promise.all(
    screens.map((page) =>
      page.evaluate(() => {
        window.__reactionFrames = {};
        const watch = new MutationObserver((entries) => {
          for (const record of entries) {
            for (const el of record.addedNodes) {
              if (
                !(el instanceof HTMLElement) ||
                !el.matches('[data-testid^="burst-"]')
              )
                continue;
              requestAnimationFrame(() => {
                const rect = el.getBoundingClientRect();
                const icon = el.querySelector("svg");
                window.__reactionFrames[el.dataset.kind] = {
                  opacity: Number(getComputedStyle(el).opacity),
                  particles: el.querySelectorAll("i svg").length,
                  inView:
                    rect.top > 0 &&
                    rect.left > 0 &&
                    rect.bottom < innerHeight &&
                    rect.right < innerWidth,
                  animated: icon
                    ?.getAnimations()
                    .some((a) => a.playState === "running"),
                };
              });
            }
          }
        });
        watch.observe(document.querySelector("[data-world-hud]"), {
          subtree: true,
          childList: true,
        });
        window.__stopReactionWatch = () => watch.disconnect();
      }),
    ),
  );
  for (const kind of ["clap", "heart", "fire"]) {
    await click(`react-${kind}`);
    await Promise.all(
      screens.map(async (page) => {
        await page.waitForFunction((name) => window.__reactionFrames[name], kind, {
          timeout: 12000,
        });
        const frame = await page.evaluate(
          (name) => window.__reactionFrames[name],
          kind,
        );
        assert.equal(frame.particles, 7);
        assert.ok(
          frame.opacity > 0.5 && frame.inView && frame.animated,
          JSON.stringify({ kind, listener: page === fan, frame }),
        );
        if (page === fan && kind === "heart") {
          await fan.waitForTimeout(340);
          await shot("heart");
        }
      }),
    );
    await fan.waitForTimeout(850);
  }
  await Promise.all(
    screens.map((page) => page.evaluate(() => window.__stopReactionWatch())),
  );
  console.log("PASS clap, heart and fire on listener and artist");
  await click("world-panel-dance");
  await fits("world-dance-9");
  await shot("dance");
  await close();
  await click("world-header-settings");
  await fits("world-quality");
  assert.equal(await fan.getByTestId("listener-mix").count(), 0);
  await shot("settings");
  const fx = fan.getByTestId("fx-level");
  assert.equal(await fx.inputValue(), "35");
  await fx.fill("0");
  assert.ok(await fan.getByTestId("fx-fog").isDisabled());
  await fx.fill("35");
  for (const kind of ["fog", "confetti"]) {
    const count = await fan.evaluate(() => window.__stageSounds.length);
    await click(`fx-${kind}`);
    await fan.waitForFunction(
      ({ kind, count }) => window.__stageSounds.slice(count).includes(kind),
      { kind, count },
      { timeout: 4000 },
    );
  }
  await shot("sound");
  await fan.getByRole("button", { name: "Mute", exact: true }).click();
  assert.ok(await fan.getByTestId("fx-confetti").isDisabled());
  await fan.getByRole("button", { name: "Unmute", exact: true }).click();
  assert.ok(await fan.getByTestId("fx-confetti").isEnabled());
  await close();
  console.log("PASS stage sounds off, previews and dance pad");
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
    await fits("react-heart");
    await fan.getByTestId("react-heart").click({ trial: true });
    await shot(`hud-${width}`);
    await click("world-panel-dance");
    await fits("world-dance-9");
    const pad = fan.getByTestId("world-dance-9").locator("..");
    const overflow = await pad.evaluate(
      (el) => el.parentElement.scrollHeight - el.parentElement.clientHeight,
    );
    assert.ok(overflow <= 1, `dance pad overflows by ${overflow} at ${width}`);
    await fan.getByTestId("world-dance-9").click({ trial: true });
    await shot(`dance-${width}`);
    await close();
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

import assert from "node:assert/strict";

export function installBrowserOverhead() {
  const commits = [];
  performance.setResourceTimingBufferSize(2500);
  window.venueBrowserOverhead = { commits, injected: false };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    inject() {
      window.venueBrowserOverhead.injected = true;
      return 1;
    },
    onCommitFiberRoot() {
      commits.push(performance.now());
    },
  };
}

export async function measureBrowserOverhead({ context, page, measure, warm, synthetic, onTrial }) {
  const client = await context.newCDPSession(page);
  await client.send("Performance.enable");
  const metrics = async () => {
    const { metrics } = await client.send("Performance.getMetrics");
    return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
  };
  const canvas = page.getByTestId("world-play-canvas");

  async function trial(condition, intervals) {
    await warm();
    const before = await metrics();
    const { fps, frameP95Ms, drawCalls, triangles, gpu, telemetry } = await measure(intervals);
    assert.match(gpu, /ANGLE.*Iris.*Xe.*D3D11/i);
    assert.ok(telemetry.timerQueryAvailable && telemetry.gpuSubmissionMs?.samples);
    const after = await metrics();
    const activity = await page.evaluate(({ start, stop }) => {
      const { injected, commits } = window.venueBrowserOverhead;
      const root = "/api/venue/world";
      const requests = performance.getEntriesByType("resource").flatMap((entry) => {
        const { pathname, search } = new URL(entry.name);
        if (entry.startTime < start || entry.startTime > stop) return [];
        if (pathname !== root && !pathname.startsWith(root + "/")) return [];
        return [{ route: pathname + search, startTime: entry.startTime, endTime: entry.responseEnd,
          status: entry.responseStatus }];
      });
      return { injected, commits: commits.filter((ms) => ms >= start && ms <= stop), requests };
    }, { start: telemetry.trialStartedAt, stop: telemetry.endedAt });
    assert.ok(activity.injected, "React did not attach the diagnostic commit hook.");
    const elapsed = (telemetry.endedAt - telemetry.trialStartedAt) / 1000;
    const keys = ["TaskDuration", "ScriptDuration", "LayoutDuration", "LayoutCount", "RecalcStyleDuration",
      "RecalcStyleCount", "JSHeapUsedSize", "Nodes", "JSEventListeners"];
    await onTrial({ condition, elapsed, counterWindowSeconds: after.Timestamp - before.Timestamp,
      intervals, fps, frameP95Ms, drawCalls, triangles, gpu,
      cpu: telemetry.cpuRenderCallbackMs, gpuMs: telemetry.gpuSubmissionMs,
      disjoints: telemetry.disjoints, activity, longEntries: telemetry.activity,
      metrics: Object.fromEntries(keys.map((key) => [key, { before: before[key], after: after[key] }])) });
  }

  try {
    await trial("quiet", 650);

    // Keep the same actors and last accepted pose while one synthetic response waits.
    const pause = Promise.withResolvers();
    synthetic.pausePresence = pause.promise;
    try {
      await trial("hold-presence-response", 240);
    } finally {
      delete synthetic.pausePresence;
      pause.resolve();
    }

    // CSS removes only browser layout and painting; scene label and sight checks still run.
    const stylesheet = await page.addStyleTag({ content: '[data-testid="world-avatar-label"] { display: none !important; }' });
    try {
      await trial("hide-nameplate-layout", 240);
    } finally {
      await stylesheet.evaluate((element) => element.remove());
    }

    const points = await page.evaluate(() => window.venueRenderSnapshot(true).actors
      .filter(({ pickAnchor }) => pickAnchor).slice(1, 7).map(({ pickAnchor }) => pickAnchor));
    if (points.length > 0) {
      await canvas.evaluate((element, targets) => {
        let next = 0;
        window.venueHoverProbe = setInterval(() => {
          const { x, y } = targets[next++ % targets.length];
          element.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", clientX: x, clientY: y }));
        }, 110);
      }, points);
      try {
        await trial("hover-without-selection", 240);
      } finally {
        await canvas.evaluate((element) => {
          clearInterval(window.venueHoverProbe);
          element.dispatchEvent(new PointerEvent("pointerleave"));
        });
      }
    }

    const local = synthetic.guests[0];
    const seatId = "FrontLoungeRear-05";
    synthetic.guests[0] = { ...local, seat: { seatId, phase: "seated", startedAt: Date.now() } };
    try {
      await page.waitForFunction((seatId) => window.venueRenderSnapshot().player.seat?.seatId === seatId, seatId);
      await trial("one-seated-avatar", 180);
    } finally {
      synthetic.guests[0] = local;
    }
    await page.waitForFunction(() => !window.venueRenderSnapshot().player.seat);

    let chatId = 0;
    synthetic.chatMessages = () => [{ id: ++chatId, senderId: local.id, displayName: local.displayName,
      text: "Local performance check", sentAt: Date.now() }];
    try {
      await page.locator('[data-world-chat-bubble][data-placed]').first().waitFor({ state: "visible" });
      await trial("active-chat-bubble", 180);
    } finally {
      delete synthetic.chatMessages;
    }
    await page.locator('[data-world-chat-bubble][data-placed]').first().waitFor({ state: "hidden" });

    await page.evaluate(() => window.setVenueRenderReview({ freezeAnimations: true }));
    await trial("frozen-animation-visible-avatars", 240);
    await page.evaluate(() => window.setVenueRenderReview({ freezeAnimations: true, avatars: false }));
    await trial("frozen-animation-venue-only", 240);
    await page.evaluate(() => window.setVenueRenderReview(null));
    await trial("quiet-repeat", 240);
  } finally {
    await client.detach();
  }
}

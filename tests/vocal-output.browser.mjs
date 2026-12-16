import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { chromium } from "playwright";

const source = await readFile("src/showcase/live-vocal-chain.ts", "utf8");
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
try {
  const page = await browser.newPage();
  const result = await page.evaluate(async (code) => {
    const moduleUrl = URL.createObjectURL(
      new Blob([code], { type: "text/javascript" }),
    );
    const { createLiveVocalChain, defaultVocalSettings } = await import(moduleUrl);
    const ctx = new AudioContext({ sampleRate: 48000 });
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.05;
    const source = ctx.createMediaStreamDestination();
    tone.connect(gain).connect(source);
    tone.start();
    const settings = {
      ...defaultVocalSettings,
      compression: 0,
      reverb: 0,
      inputGainDb: 0,
      highpassHz: 40,
    };
    const chain = await createLiveVocalChain(source.stream, settings);
    const meter = document.createElement("meter");
    meter.min = -60;
    meter.max = 0;
    chain.monitor({ current: meter });
    async function measure(hz, patch) {
      tone.frequency.value = hz;
      chain.update({ ...settings, ...patch });
      await new Promise((resolve) => setTimeout(resolve, 500));
      return meter.value;
    }
    let base = await measure(440, {});
    for (let i = 0; i < 8 && base <= -40; i++) base = await measure(440, {});
    const boost = await measure(440, { inputGainDb: 6 });
    const bass = await measure(60, {});
    const cut = await measure(60, { highpassHz: 180 });
    await chain.close();
    tone.stop();
    await ctx.close();
    return {
      base,
      gainDb: boost - base,
      cutDb: cut - bass,
      ended: !chain.stream.active,
    };
  }, stripTypeScriptTypes(source));
  console.log(browser.version(), result);
  assert.ok(
    result.base > -40 &&
      Math.abs(result.gainDb - 6) < 1 &&
      result.cutDb < -10 &&
      result.ended,
  );
} finally {
  await browser.close();
}

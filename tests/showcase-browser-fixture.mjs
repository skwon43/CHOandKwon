import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const fixtureDurationSeconds = 90;
export const showcaseAudioSelector = '[data-playback-engine="showcase"]';

export async function assertIdleAudio(page) {
  assert.equal(
    await page
      .locator("audio")
      .evaluateAll((elements) =>
        elements.every(
          (element) => element.paused && !element.currentSrc && !element.srcObject,
        ),
      ),
    true,
    "Before opting in, audio elements must be idle and have no source.",
  );
}

export function browserTestBase(value) {
  const base = new URL(value ?? "http://127.0.0.1:3000");
  assert.equal(base.protocol, "http:", "Use the local HTTP test server.");
  assert.equal(base.hostname, "127.0.0.1", "Use the local loopback server.");
  assert.ok(base.href === `${base.origin}/`, "Pass the server origin only.");
  return base;
}

export function requireIsolatedShowcaseOrigin(base) {
  assert.ok(
    process.env.KC_SHOWCASE_TEST_ORIGIN === base.origin,
    "Set KC_SHOWCASE_TEST_ORIGIN to the matching loopback origin after starting the server with fresh test DB and track storage paths.",
  );
}

export async function confirmWorldVenueDeparture(page) {
  await page.getByTestId("world-header-leave").click();
  await page
    .getByRole("dialog", { name: "Leave the venue?" })
    .getByRole("link", { name: "Leave venue", exact: true })
    .click();
}

export async function verifyEmptyShowcase(page) {
  const player = page.locator('[data-mode="showcase"]');
  await player
    .getByRole("heading", { name: "No performance is live right now.", exact: true })
    .waitFor();
  await player.locator('[data-connection="connected"]').waitFor();
  await player.getByText("Waiting for the next performance", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Join listening", exact: true }).click();
  await page.getByRole("button", { name: "End listening", exact: true }).waitFor();
  assert.equal(await page.locator(showcaseAudioSelector).getAttribute("src"), null);
  await assertIdleAudio(page);
}

export function fixtureWav(seconds = fixtureDurationSeconds) {
  const sampleRate = 8_000;
  const dataSize = sampleRate * 2 * seconds;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write("RIFF");
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataSize, 40);
  for (let sample = 0; sample < dataSize / 2; sample++) {
    const amplitude = Math.sin((2 * Math.PI * 220 * sample) / sampleRate) * 400;
    wav.writeInt16LE(Math.round(amplitude), 44 + sample * 2);
  }
  return wav;
}

export async function seedActiveShowcase(
  browser,
  base,
  { navigationTimeoutMs = 12_000, register } = {},
) {
  requireIsolatedShowcaseOrigin(base);
  const context = await browser.newContext();
  const headers = { Origin: base.origin };
  const requestOptions = { headers, maxRedirects: 0 };
  const sessionUrl = new URL("/api/showcase/session", base).href;
  try {
    const bootstrap = await context.request.get(
      new URL("/api/venue/identity", base).href,
      requestOptions,
    );
    assert.equal(bootstrap.status(), 200);
    assert.equal(
      (await bootstrap.json()).mode,
      "local",
      "The showcase fixture requires the local presence transport.",
    );
    const emptyResponse = await context.request.get(sessionUrl, requestOptions);
    assert.equal(emptyResponse.status(), 200);
    const emptySession = await emptyResponse.json();
    assert.equal(emptySession.track, null, "Use a fresh showcase test database.");
    assert.deepEqual(emptySession.schedule, []);

    const runId = randomUUID();
    const title = `Showcase Test ${runId.slice(0, 8)}`;
    if (register) {
      await register(context, base.origin);
    } else {
      const page = await context.newPage();
      await page.goto(new URL("/auth", base).href);
      assert.equal(new URL(page.url()).origin, base.origin);
      await page.getByLabel("Display name").fill("Showcase Test Artist");
      await page.getByLabel("Email").fill(`showcase-${runId}@example.test`);
      await page.getByLabel("Password").fill(`LocalShowcase!${randomUUID()}`);
      await page.locator('form button[type="submit"]').click();
      await page.waitForURL(new URL("/profile", base).href, {
        timeout: navigationTimeoutMs,
      });
    }

    const upload = await context.request.post(new URL("/api/tracks", base).href, {
      ...requestOptions,
      multipart: {
        title,
        contentType: "human",
        rightsConfirmed: "true",
        file: {
          name: "showcase-test.wav",
          mimeType: "audio/wav",
          buffer: fixtureWav(),
        },
      },
    });
    assert.equal(upload.status(), 201, "Upload the test artist's recorded track.");
    const { publicId: trackPublicId } = await upload.json();
    assert.equal(typeof trackPublicId, "string");

    const queue = await context.request.post(
      new URL("/api/showcase/queue", base).href,
      {
        ...requestOptions,
        data: { trackPublicId },
      },
    );
    assert.equal(queue.status(), 201, "Start the test artist's performance.");

    const sessionResponse = await context.request.get(sessionUrl, requestOptions);
    assert.equal(sessionResponse.status(), 200);
    const session = await sessionResponse.json();
    assert.equal(session.track?.title, title);
    assert.equal(session.track.durationSeconds, fixtureDurationSeconds);
    assert.equal(session.loop, false);
    assert.equal(session.schedule.length, 1);
    assert.equal(session.schedule[0].status, "live");
    assert.equal(session.schedule[0].id, session.track.id);
    assert.equal(
      session.track.src,
      `/api/showcase/performances/${session.track.id}/audio`,
    );
    return {
      title,
      src: new URL(session.track.src, base).href,
      duration: fixtureDurationSeconds,
      loop: false,
    };
  } finally {
    await context.close();
  }
}

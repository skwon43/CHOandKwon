import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
assert.equal(base.hostname, "127.0.0.1");
const unique = process.env.KC_SHOWCASE_TEST_ID ?? `${Date.now()}`;
const password = "LocalShowcase!Password";

function wav(seconds) {
  const sampleRate = 8_000;
  const dataSize = sampleRate * 2 * seconds;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

async function register(page, email, name) {
  await page.goto(new URL("/auth", base).href);
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(new URL("/profile", base).href, { timeout: 12_000 });
}

async function upload(page, title, seconds) {
  await page.goto(new URL("/tracks", base).href);
  await page.getByLabel("Title").first().fill(title);
  await page.getByLabel("Audio file").setInputFiles({
    name: `${title.toLowerCase().replaceAll(" ", "-")}.wav`,
    mimeType: "audio/wav",
    buffer: wav(seconds),
  });
  await page.getByLabel(/I confirm/).check();
  await page.getByRole("button", { name: "Upload track" }).click();
  await page.getByText("Track uploaded and validated.").waitFor();
  const result = await page.evaluate(async () => {
    const response = await fetch("/api/tracks");
    return response.json();
  });
  return result.tracks.find((track) => track.title === title);
}

async function queue(page, trackPublicId) {
  return page.evaluate(async (id) => {
    const response = await fetch("/api/showcase/queue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trackPublicId: id }),
    });
    return { status: response.status, body: await response.json() };
  }, trackPublicId);
}

const browser = await chromium.launch({
  channel: "chrome",
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
try {
  const firstContext = await browser.newContext();
  const secondContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  const firstArtist = await firstContext.newPage();
  const secondArtist = await secondContext.newPage();
  const listener = await listenerContext.newPage();
  await firstContext.grantPermissions(["microphone"], { origin: base.origin });
  for (const page of [firstArtist, secondArtist, listener])
    page.setDefaultTimeout(10_000);

  await register(firstArtist, `showcase-one-${unique}@example.test`, "Showcase One");
  await register(secondArtist, `showcase-two-${unique}@example.test`, "Showcase Two");

  const firstTrack = await upload(firstArtist, "Showcase First", 12);
  const secondTrack = await upload(secondArtist, "Showcase Second", 3);
  assert.ok(firstTrack?.publicId);
  assert.ok(secondTrack?.publicId);

  assert.equal((await queue(firstArtist, firstTrack.publicId)).status, 201);
  assert.equal((await queue(secondArtist, secondTrack.publicId)).status, 201);
  assert.equal((await queue(secondArtist, secondTrack.publicId)).status, 409);
  assert.equal((await queue(secondArtist, firstTrack.publicId)).status, 404);

  await listener.goto(new URL("/venue", base).href);
  const schedule = await listener.evaluate(async () =>
    (await fetch("/api/showcase/session", { cache: "no-store" })).json(),
  );
  assert.equal(schedule.schedule.length, 2);
  assert.equal(schedule.schedule[0].title, "Showcase First");
  assert.equal(schedule.schedule[0].status, "live");
  assert.equal(schedule.schedule[1].title, "Showcase Second");
  assert.equal(schedule.schedule[1].status, "scheduled");
  assert.ok(
    Date.parse(schedule.schedule[1].startsAt) >=
      Date.parse(schedule.schedule[0].endsAt),
  );
  assert.equal(schedule.track.id, schedule.schedule[0].id);

  const audioRange = await listener.evaluate(async (id) => {
    const response = await fetch(`/api/showcase/performances/${id}/audio`, {
      headers: { Range: "bytes=0-9" },
    });
    return {
      status: response.status,
      bytes: (await response.arrayBuffer()).byteLength,
    };
  }, schedule.track.id);
  assert.deepEqual(audioRange, { status: 206, bytes: 10 });

  await firstArtist.goto(new URL("/venue", base).href);
  await firstArtist.getByRole("heading", { name: "Showcase First" }).waitFor();
  await firstArtist.getByRole("button", { name: "Start microphone" }).click();
  await firstArtist
    .getByText("Your microphone is live for connected audience members.")
    .waitFor();
  await listener.getByText("Artist microphone connected.").waitFor({
    timeout: 12_000,
  });
  await listener.getByRole("button", { name: /Applause/ }).click();
  await firstArtist.getByText("Audience · Applause").waitFor();

  assert.equal(
    await listener.evaluate(
      async (id) => (await fetch(`/api/showcase/performances/${id}/audio`)).status,
      schedule.schedule[1].id,
    ),
    404,
  );
  assert.equal(
    await secondArtist.evaluate(
      async (id) => (await fetch(`/api/tracks/${id}`, { method: "DELETE" })).status,
      secondTrack.publicId,
    ),
    409,
  );
  assert.equal(
    await listener.evaluate(
      async (id) =>
        (
          await fetch("/api/showcase/queue", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ trackPublicId: id }),
          })
        ).status,
      firstTrack.publicId,
    ),
    401,
  );

  await listener.goto(new URL("/venue", base).href);
  await listener.getByRole("heading", { name: "Showcase First" }).waitFor();
  await listener.getByRole("heading", { name: "Performance schedule" }).waitFor();
  await listener.getByRole("button", { name: "Join listening" }).click();
  await listener.getByRole("heading", { name: "Showcase Second" }).waitFor({
    timeout: 20_000,
  });
  await listener.waitForFunction(() => {
    const audio = document.querySelector("audio");
    return audio instanceof HTMLAudioElement && audio.currentTime > 0;
  });

  console.log(
    JSON.stringify(
      {
        browser: browser.version(),
        twoAccountsInQueue: true,
        firstComeFirstServed: true,
        nonOverlappingSchedule: true,
        ownerOnlyQueueAuthorization: true,
        scheduledAudioHiddenUntilLive: true,
        activeAudioRangePlayback: true,
        liveMicrophoneWebRtc: true,
        audienceReactionDelivered: true,
        trackCannotBeDeletedDuringPerformance: true,
        automaticTrackTransition: true,
        sharedListenerPlayback: true,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}

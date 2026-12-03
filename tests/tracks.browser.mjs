import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
assert.equal(base.hostname, "127.0.0.1");
const unique = process.env.KC_TRACK_TEST_ID ?? `${Date.now()}`;
const password = "LocalPhase04!Password";
const firstEmail = `track-owner-${unique}@example.test`;
const secondEmail = `track-other-${unique}@example.test`;

function wav(seconds = 1) {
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
function mp3(frames = 40) {
  const size = 417;
  const buffer = Buffer.alloc(size * frames);
  for (let offset = 0; offset < buffer.length; offset += size) {
    buffer[offset] = 0xff;
    buffer[offset + 1] = 0xfb;
    buffer[offset + 2] = 0x90;
    buffer[offset + 3] = 0;
  }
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
async function upload(page, { title, name, mimeType, buffer }) {
  await page.goto(new URL("/tracks", base).href);
  await page.getByLabel("Title").first().fill(title);
  await page.getByLabel("Audio file").setInputFiles({ name, mimeType, buffer });
  await page.getByLabel(/I confirm/).check();
  await page.getByRole("button", { name: "Upload track" }).click();
  await page.getByText("Track uploaded and validated.").waitFor();
  return page.evaluate(async () => {
    const r = await fetch("/api/tracks");
    return r.json();
  });
}
async function apiUpload(page, { name, mimeType, buffer, rights = true }) {
  return page.evaluate(
    async (input) => {
      const bytes = Uint8Array.from(atob(input.base64), (c) => c.charCodeAt(0));
      const form = new FormData();
      form.set("title", "Rejected test");
      form.set("description", "");
      form.set("contentType", "human");
      form.set("rightsConfirmed", String(input.rights));
      form.set("file", new File([bytes], input.name, { type: input.mimeType }));
      const response = await fetch("/api/tracks", { method: "POST", body: form });
      return response.status;
    },
    { name, mimeType, base64: buffer.toString("base64"), rights },
  );
}

const browsers = [];
try {
  const chrome = await chromium.launch({ channel: "chrome" });
  browsers.push(chrome);
  const edge = await chromium.launch({ channel: "msedge" });
  browsers.push(edge);
  const ownerContext = await chrome.newContext();
  const otherContext = await edge.newContext();
  const anonymousContext = await chrome.newContext({
    viewport: { width: 390, height: 840 },
  });
  const owner = await ownerContext.newPage();
  const other = await otherContext.newPage();
  const anonymous = await anonymousContext.newPage();
  for (const page of [owner, other, anonymous]) page.setDefaultTimeout(10_000);
  await register(owner, firstEmail, "Track Owner");
  const first = await upload(owner, {
    title: "Local WAV",
    name: "local.wav",
    mimeType: "audio/wav",
    buffer: wav(2),
  });
  assert.equal(first.tracks[0].durationSeconds, 2);
  const publicId = first.tracks[0].publicId;
  const preview = await owner.evaluate(async (id) => {
    const full = await fetch(`/api/tracks/${id}/audio`);
    const fullBytes = await full.arrayBuffer();
    const range = await fetch(`/api/tracks/${id}/audio`, {
      headers: { Range: "bytes=0-9" },
    });
    const rangeBytes = await range.arrayBuffer();
    const invalid = await fetch(`/api/tracks/${id}/audio`, {
      headers: { Range: "bytes=999999-1000000" },
    });
    const head = await fetch(`/api/tracks/${id}/audio`, { method: "HEAD" });
    return {
      fullStatus: full.status,
      fullLength: fullBytes.byteLength,
      contentType: full.headers.get("content-type"),
      rangeStatus: range.status,
      rangeLength: rangeBytes.byteLength,
      contentRange: range.headers.get("content-range"),
      invalidStatus: invalid.status,
      invalidRange: invalid.headers.get("content-range"),
      headStatus: head.status,
    };
  }, publicId);
  assert.deepEqual(preview, {
    fullStatus: 200,
    fullLength: wav(2).length,
    contentType: "audio/wav",
    rangeStatus: 206,
    rangeLength: 10,
    contentRange: `bytes 0-9/${wav(2).length}`,
    invalidStatus: 416,
    invalidRange: `bytes */${wav(2).length}`,
    headStatus: 200,
  });
  await owner
    .getByRole("article", { name: "Local WAV", exact: true })
    .getByRole("button", { name: "Preview track", exact: true })
    .click();
  const previewPlayer = owner.locator(`audio[src="/api/tracks/${publicId}/audio"]`);
  await previewPlayer.waitFor({ state: "attached" });
  await previewPlayer.evaluate(async (audio) => {
    audio.currentTime = 1;
    await audio.play();
  });
  await owner.waitForFunction((id) => {
    const audio = document.querySelector(`audio[src="/api/tracks/${id}/audio"]`);
    return audio instanceof HTMLAudioElement && audio.currentTime > 1;
  }, publicId);
  await previewPlayer.evaluate((audio) => audio.pause());
  const publicTrack = await owner.evaluate(async (id) => {
    const response = await fetch(`/api/tracks/public/${id}`);
    return { status: response.status, body: await response.json() };
  }, publicId);
  assert.equal(publicTrack.status, 200);
  assert.equal(publicTrack.body.title, "Local WAV");
  for (const privateKey of ["email", "userId", "storageKey", "filename"])
    assert.equal(privateKey in publicTrack.body, false);
  const second = await upload(owner, {
    title: "Local MP3",
    name: "local.mp3",
    mimeType: "audio/mpeg",
    buffer: mp3(),
  });
  assert.ok(second.tracks.some((track) => track.title === "Local MP3"));
  const duplicate = await upload(owner, {
    title: "Local WAV duplicate",
    name: "local.wav",
    mimeType: "audio/wav",
    buffer: wav(2),
  });
  assert.equal(duplicate.tracks.length, 3);
  const duplicateId = duplicate.tracks.find(
    (track) => track.title === "Local WAV duplicate",
  ).publicId;
  const ownDelete = await owner.evaluate(
    async (id) => (await fetch(`/api/tracks/${id}`, { method: "DELETE" })).status,
    duplicateId,
  );
  assert.equal(ownDelete, 204);
  assert.equal(
    await owner.evaluate(
      async (id) => (await fetch(`/api/tracks/${id}/audio`)).status,
      duplicateId,
    ),
    404,
  );
  const afterDelete = await owner.evaluate(async () =>
    (await fetch("/api/tracks")).json(),
  );
  assert.equal(afterDelete.tracks.length, 2);
  assert.equal(
    await apiUpload(owner, { name: "fake.mp3", mimeType: "audio/mpeg", buffer: wav() }),
    415,
  );
  assert.equal(
    await apiUpload(owner, { name: "fake.txt", mimeType: "text/plain", buffer: wav() }),
    415,
  );
  assert.equal(
    await apiUpload(owner, {
      name: "missing.wav",
      mimeType: "audio/wav",
      buffer: wav(),
      rights: false,
    }),
    400,
  );
  assert.equal(
    await apiUpload(owner, {
      name: "long.wav",
      mimeType: "audio/wav",
      buffer: wav(601),
    }),
    415,
  );
  const oversized = await owner.evaluate(async () => {
    const form = new FormData();
    form.set("title", "Oversized");
    form.set("description", "");
    form.set("contentType", "human");
    form.set("rightsConfirmed", "true");
    form.set(
      "file",
      new File([new Uint8Array(50 * 1024 * 1024 + 1)], "large.wav", {
        type: "audio/wav",
      }),
    );
    return (await fetch("/api/tracks", { method: "POST", body: form })).status;
  });
  assert.equal(oversized, 400);
  await owner.reload();
  const wavTitle = owner.locator(`input[id="title-${publicId}"]`);
  await wavTitle.waitFor();
  assert.equal(await wavTitle.inputValue(), "Local WAV");
  const card = owner.locator("form").filter({ has: wavTitle });
  const availability = card.getByRole("checkbox", {
    name: "Available for the showcase queue",
  });
  await wavTitle.fill("Local WAV edited");
  await availability.uncheck();
  await card.getByRole("button", { name: "Save changes" }).click();
  await owner.getByText("Track changes saved.").waitFor();
  await owner.reload();
  assert.equal(await wavTitle.inputValue(), "Local WAV edited");
  assert.equal(await availability.isChecked(), false);
  const inactive = await owner.evaluate(
    async (id) => (await fetch(`/api/tracks/public/${id}`)).status,
    publicId,
  );
  assert.equal(inactive, 404);
  await register(other, secondEmail, "Other Artist");
  assert.equal(
    await other.evaluate(
      async (id) => (await fetch(`/api/tracks/${id}/audio`)).status,
      publicId,
    ),
    404,
  );
  const forbidden = await other.evaluate(async (id) => {
    const update = await fetch(`/api/tracks/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Taken",
        description: "",
        contentType: "human",
        rightsConfirmed: true,
        active: true,
      }),
    });
    const remove = await fetch(`/api/tracks/${id}`, { method: "DELETE" });
    return [update.status, remove.status];
  }, publicId);
  assert.deepEqual(forbidden, [404, 404]);
  const crossOrigin = await ownerContext.request.put(
    new URL(`/api/tracks/${publicId}`, base).href,
    {
      headers: {
        "Content-Type": "application/json",
        Origin: "http://untrusted.example",
      },
      data: {
        title: "Cross origin",
        description: "",
        contentType: "human",
        rightsConfirmed: true,
        active: true,
      },
    },
  );
  assert.equal(crossOrigin.status(), 403);
  await anonymous.goto(new URL("/tracks", base).href);
  await anonymous.waitForURL(/\/auth/);
  assert.equal(
    await anonymous
      .evaluate(async () => [
        (await fetch("/api/tracks")).status,
        (await fetch("/api/tracks", { method: "POST", body: new FormData() })).status,
      ])
      .then((x) => x.join(",")),
    "401,401",
  );
  assert.equal(
    await anonymous.evaluate(
      async (id) => (await fetch(`/api/tracks/${id}/audio`)).status,
      publicId,
    ),
    401,
  );
  await owner.setViewportSize({ width: 390, height: 840 });
  await owner.goto(new URL("/tracks", base).href);
  assert.equal(
    await owner.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
  console.log(
    JSON.stringify(
      {
        chrome: chrome.version(),
        edge: edge.version(),
        wavUpload: true,
        mp3Upload: true,
        duplicatePolicy: "allowed",
        forgedHeaderRejected: true,
        wrongExtensionRejected: true,
        oversizedRejected: true,
        rightsRequired: true,
        longDurationRejected: true,
        publicResponseRedacted: true,
        ownerPreviewPlayback: true,
        rangeAndHeadPreview: true,
        previewAuthorization: true,
        deletedPreviewBlocked: true,
        ownerUpdate: true,
        ownerDelete: true,
        inactivePublicTrackHidden: true,
        crossAccountMutationBlocked: true,
        crossOriginMutationBlocked: true,
        anonymousBlocked: true,
        reloadPersistence: true,
        mobile390px: true,
        persistenceAccount: firstEmail,
        persistenceTitle: "Local WAV edited",
      },
      null,
      2,
    ),
  );
} finally {
  await Promise.all(browsers.map((browser) => browser.close()));
}

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { crc32 } from "node:zlib";
import { chromium } from "playwright";
import sharp from "sharp";
import { browserTestBase } from "./showcase-browser-fixture.mjs";

const base = browserTestBase(process.argv[2]);
assert.equal(
  process.env.KC_MEDIA_TEST_ORIGIN,
  base.origin,
  "Use a fresh isolated server.",
);
const id = process.env.KC_MEDIA_TEST_ID;
assert.match(id ?? "", /^[\da-f]{12}$/);
const persist = process.argv.includes("--persist");
const directory = process.env.KC_MEDIA_SCREENSHOT_DIR;
const password = "Isolated-Media-01!";
const sameOrigin = { headers: { Origin: base.origin }, maxRedirects: 0 };
const viewport = { width: 390, height: 844 };
const mobileOptions = {
  viewport,
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
};
const urls = (kind, target) => `/api/media/${kind}/${target}`;
const square = { x: 40, y: 60, width: 900, height: 900 };

async function requestJson(request, route) {
  const response = await request.get(new URL(route, base).href);
  assert.equal(response.status(), 200, route);
  return response.json();
}

async function account(browser, role, name) {
  const context = await browser.newContext(role === "artist" ? mobileOptions : {});
  const email = `media-${role}-${id}@example.test`;
  const route = persist ? "sign-in" : "sign-up";
  const response = await context.request.post(
    new URL(`/api/auth/${route}/email`, base).href,
    {
      ...sameOrigin,
      data: persist
        ? { email, password }
        : { email, password, name: name ?? "Local Listener" },
    },
  );
  assert.equal(response.ok(), true, `${route} (${role}): ${response.status()}`);
  if (!persist && name) {
    const profile = await context.request.put(new URL("/api/profile", base).href, {
      ...sameOrigin,
      data: {
        displayName: name,
        artistName: name,
        bio: "Original sounds from the local MEDIA-01 fixture.",
        location: "",
        timeZone: "UTC",
        preferredLocale: "en",
      },
    });
    assert.equal(profile.ok(), true, `profile setup: ${profile.status()}`);
  }
  const { publicId } = await requestJson(context.request, "/api/profile");
  return { context, publicId };
}

function wav(seconds) {
  const rate = 8_000;
  const size = seconds * rate * 2;
  const bytes = Buffer.alloc(44 + size);
  bytes.write("RIFF");
  bytes.writeUInt32LE(36 + size, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(size, 40);
  for (let i = 0; i < size / 2; i++) {
    bytes.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 350),
      44 + i * 2,
    );
  }
  return bytes;
}

async function createTrack(owner, title, length) {
  const response = await owner.context.request.post(new URL("/api/tracks", base).href, {
    ...sameOrigin,
    multipart: {
      title,
      description: "Synthetic audio created for this isolated test.",
      contentType: "human",
      rightsConfirmed: "true",
      file: { name: "fixture.wav", buffer: wav(length), mimeType: "audio/wav" },
    },
  });
  assert.equal(response.status(), 201, title);
  const { publicId } = await response.json();
  return { title, publicId };
}

async function imageFixture(width, height, format, hue, withMetadata = false) {
  const bytes = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3;
      const u = x / width;
      const v = y / height;
      const radius = Math.hypot(u - 0.52, v - 0.42);
      const tone =
        radius < 0.25 ? 170 : (Math.floor((radius + u / 4) * 48) % 3) * 28 + 15;
      bytes[offset] = Math.round((tone + hue + 60 * u) % 256);
      bytes[offset + 1] = Math.round((tone / 2 + 140 * v + hue) % 256);
      bytes[offset + 2] = Math.round((tone + hue * 2 + 64 * u * v) % 256);
    }
  }
  const encoder = sharp(bytes, { raw: { width, height, channels: 3 } });
  if (withMetadata)
    encoder.withExif({ IFD0: { Artist: "Synthetic MEDIA-01 fixture" } });
  const buffer = await encoder.toFormat(format).toBuffer();
  return { name: `test-artwork.${format}`, mimeType: `image/${format}`, buffer };
}

function putImage(request, route, file, crop, rightsConfirmed = "true") {
  return request.put(new URL(route, base).href, {
    ...sameOrigin,
    multipart: { file, crop: JSON.stringify(crop), rightsConfirmed },
  });
}

async function stored(request, route, width, height) {
  const response = await request.get(new URL(route, base).href);
  assert.equal(response.status(), 200, route);
  assert.equal(response.headers()["content-type"], "image/webp");
  assert.match(response.headers()["cache-control"], /no-store/);
  assert.equal(response.headers()["x-content-type-options"], "nosniff");
  const bytes = await response.body();
  const info = await sharp(bytes).metadata();
  assert.deepEqual([info.width, info.height], [width, height]);
  assert.equal(info.exif ?? info.iptc ?? info.xmp, undefined);
  return bytes;
}

async function uploadInEditor(page, formName, route, file) {
  const form = page.getByRole("form", { name: formName, exact: true });
  await form.getByLabel("Choose image").setInputFiles(file);
  const crop = form.locator('figure img[src^="blob:"]');
  await crop.waitFor();
  await crop.evaluate((image) => image.decode());
  const zoom = form.getByRole("slider", { name: "Zoom", exact: true });
  await zoom.press("ArrowRight");
  assert.equal(await zoom.inputValue(), "101");
  const horizontal = form.getByRole("slider", {
    name: "Horizontal position",
    exact: true,
  });
  await horizontal.press("End");
  assert.equal(await horizontal.inputValue(), "100");
  assert.equal(
    await horizontal.evaluate(
      (input) => input === document.activeElement && input.matches(":focus-visible"),
    ),
    true,
  );
  const expectedCropRatio = formName === "Profile banner" ? 8 / 3 : 1;
  const cropRatio = await crop.evaluate((image) => {
    const box = image.parentElement.getBoundingClientRect();
    return box.width / box.height;
  });
  assert.ok(Math.abs(cropRatio - expectedCropRatio) < 0.01);
  await form
    .getByRole("checkbox", {
      name: "I have permission to upload and display this image.",
    })
    .check();
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" &&
      new URL(response.url()).pathname === route,
  );
  await form.getByRole("button", { name: "Save image", exact: true }).click();
  assert.ok((await saved).ok(), `${formName} save`);
  await form.getByText("Image saved.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
}

async function removeInEditor(page, formName, route) {
  const form = page.getByRole("form", { name: formName, exact: true });
  const removed = page.waitForResponse(
    (response) =>
      response.request().method() === "DELETE" &&
      new URL(response.url()).pathname === route,
  );
  await form.getByRole("button", { name: "Remove image", exact: true }).click();
  assert.equal((await removed).status(), 204);
  await form.getByText("Image removed.", { exact: true }).waitFor();
}

function artworkSizes(page) {
  return page.locator("main .service-artwork").evaluateAll((artwork) =>
    artwork.map((element) => {
      const { width, height } = element.getBoundingClientRect();
      return [width, height];
    }),
  );
}

async function measurePage(browser, route) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(new URL(route, base).href, { waitUntil: "load" });
    await page.getByRole("heading", { level: 1 }).waitFor();
    return await page.evaluate(async () => {
      const images = [...document.images];
      for (const image of images) image.loading = "eager";
      await Promise.all(images.map((image) => image.decode().catch(() => {})));
      const sources = new Set(images.map((image) => image.currentSrc || image.src));
      const entries = performance
        .getEntriesByType("resource")
        .filter((entry) => entry.initiatorType === "img" || sources.has(entry.name));
      const media = entries.filter((entry) =>
        new URL(entry.name).pathname.startsWith("/api/media/"),
      );
      return {
        readyMs: Math.round(performance.now()),
        imageCount: entries.length,
        imageBytesTransferred: entries.reduce(
          (total, entry) => total + entry.transferSize,
          0,
        ),
        registeredImages: media.length,
        registeredBytesTransferred: media.reduce(
          (total, entry) => total + entry.transferSize,
          0,
        ),
      };
    });
  } finally {
    await context.close();
  }
}

async function timedUpload(action) {
  let sampler;
  let lines;
  const readings = [];
  const pid = process.env.KC_MEDIA_SERVER_PID;
  try {
    if (process.platform === "win32" && /^\d{1,10}$/.test(pid ?? "")) {
      sampler = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          `$sample = Get-Process -Id ${pid}; while (!$sample.HasExited) { $sample.Refresh(); [Console]::WriteLine($sample.WorkingSet64); Start-Sleep -Milliseconds 25 }`,
        ],
        { windowsHide: true },
      );
      lines = createInterface({ input: sampler.stdout });
      lines.on("line", (line) => {
        if (/^\d+$/.test(line.trim())) readings.push(Number(line));
      });
      for (let attempt = 0; attempt < 80 && readings.length < 3; attempt++)
        await delay(25);
    }
    const baseline = readings.at(-1);
    const start = performance.now();
    const response = await action();
    const uploadMs = Math.round(performance.now() - start);
    if (sampler) await delay(50);
    const peak = readings.length ? Math.max(...readings) : null;
    return {
      response,
      uploadMs,
      rssBaselineBytes: baseline ?? null,
      rssPeakBytes: peak,
      rssIncreaseBytes: baseline && peak ? Math.max(0, peak - baseline) : null,
    };
  } finally {
    lines?.close();
    sampler?.kill();
  }
}

async function capture(browser, sessions, artistId) {
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  const screens = [
    ["home", "/", sessions.guest],
    ["discover", "/discover", sessions.guest],
    ["artists", "/discover/artists", sessions.guest],
    ["artist-profile", `/discover/artists/${artistId}`, sessions.guest],
    ["library", "/library", sessions.viewer],
    ["studio", "/tracks", sessions.artist],
  ];
  for (const [label, options] of [
    ["1440x900", { viewport: { width: 1440, height: 900 } }],
    ["390x844", mobileOptions],
  ]) {
    for (const [name, route, storageState] of screens) {
      const context = await browser.newContext({
        ...options,
        storageState,
        reducedMotion: "reduce",
      });
      try {
        const page = await context.newPage();
        await page.goto(new URL(route, base).href, { waitUntil: "networkidle" });
        await page.getByRole("heading", { level: 1 }).waitFor();
        const actual = page.locator('main img[src*="/api/media/"]');
        await actual.first().waitFor();
        await page.evaluate(async () => {
          for (const image of document.images) image.loading = "eager";
          await Promise.all(
            [...document.images].map((image) => image.decode().catch(() => {})),
          );
          await document.fonts.ready;
        });
        assert.ok(
          await actual.first().evaluate((image) => image.naturalWidth > 0),
          `${name} art decoded`,
        );
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          options.viewport.width,
          name,
        );
        await page.screenshot({
          path: path.join(directory, `${name}-${label}.png`),
          fullPage: true,
        });
      } finally {
        await context.close();
      }
    }
  }
}

async function exercise(browser) {
  const guest = await browser.newContext();
  assert.equal((await requestJson(guest.request, "/api/venue/identity")).mode, "local");
  const artist = await account(browser, "artist", "Cinder Atlas");
  const avatar = urls("artist-avatar", artist.publicId);
  const banner = urls("artist-banner", artist.publicId);
  if (persist) {
    const { tracks } = await requestJson(artist.context.request, "/api/tracks");
    const track = tracks.find((item) => item.title === "Midnight Spectrum");
    assert.ok(track);
    await stored(guest.request, avatar, 512, 512);
    await stored(guest.request, banner, 1600, 600);
    await stored(guest.request, urls("track-cover", track.publicId), 1024, 1024);
    return { restartPersistence: true };
  }

  assert.deepEqual(
    (await requestJson(guest.request, "/api/showcase/session")).schedule,
    [],
  );
  const nextArtist = await account(browser, "next", "Pale Signals");
  const viewer = await account(browser, "viewer");
  const track = await createTrack(artist, "Midnight Spectrum", 480);
  const privateTrack = await createTrack(artist, "Muted Record", 4);
  const nextTrack = await createTrack(nextArtist, "After the Static", 120);
  const cover = urls("track-cover", track.publicId);
  const hiddenCover = urls("track-cover", privateTrack.publicId);
  const following = await viewer.context.request.put(
    new URL(`/api/engagement/follows/${artist.publicId}`, base).href,
    sameOrigin,
  );
  const saved = await viewer.context.request.put(
    new URL(`/api/engagement/saved-tracks/${track.publicId}`, base).href,
    sameOrigin,
  );
  assert.equal(following.status(), 200);
  assert.equal(saved.status(), 200);
  for (const [owner, item] of [
    [artist, track],
    [nextArtist, nextTrack],
  ]) {
    const result = await owner.context.request.post(
      new URL("/api/showcase/queue", base).href,
      {
        ...sameOrigin,
        data: { trackPublicId: item.publicId },
      },
    );
    assert.equal(result.status(), 201);
  }

  const before = {
    home: await measurePage(browser, "/"),
    discover: await measurePage(browser, "/discover"),
  };
  assert.equal(before.home.registeredImages + before.discover.registeredImages, 0);
  const jpg = await imageFixture(1250, 1140, "jpeg", 25, true);
  const png = await imageFixture(1830, 830, "png", 120);
  const webp = await imageFixture(1260, 1160, "webp", 170);
  const largeJpg = await imageFixture(3600, 3000, "jpeg", 75);
  const request = artist.context.request;
  const ownerPage = await artist.context.newPage();
  await ownerPage.goto(new URL("/profile", base).href);
  await uploadInEditor(ownerPage, "Profile photo", avatar, jpg);
  await uploadInEditor(ownerPage, "Profile banner", banner, png);
  await ownerPage.goto(new URL("/tracks", base).href);
  const article = ownerPage.getByRole("article", { name: track.title, exact: true });
  await article.getByText("Track artwork", { exact: true }).click();
  await uploadInEditor(ownerPage, "Track artwork", cover, webp);

  const uploadSample = await timedUpload(() =>
    putImage(request, avatar, largeJpg, square),
  );
  assert.ok(
    uploadSample.response.ok(),
    `timed upload: ${uploadSample.response.status()}`,
  );
  assert.ok(
    (
      await putImage(
        nextArtist.context.request,
        urls("artist-avatar", nextArtist.publicId),
        jpg,
        square,
      )
    ).ok(),
  );
  assert.ok(
    (
      await putImage(
        nextArtist.context.request,
        urls("track-cover", nextTrack.publicId),
        webp,
        square,
      )
    ).ok(),
  );
  assert.ok((await putImage(request, hiddenCover, webp, square)).ok());

  const a = await stored(guest.request, avatar, 512, 512);
  const b = await stored(guest.request, banner, 1600, 600);
  const c = await stored(guest.request, cover, 1024, 1024);
  assert.ok(a.length > 0 && b.length > 0 && c.length > 0);
  assert.ok(
    [401, 403, 404].includes(
      (await guest.request.get(new URL(`${avatar}/owner`, base).href)).status(),
    ),
  );
  assert.ok(
    [401, 403, 404].includes(
      (await putImage(viewer.context.request, cover, png, square)).status(),
    ),
  );
  assert.ok(
    [401, 403, 404].includes(
      (
        await viewer.context.request.delete(new URL(avatar, base).href, sameOrigin)
      ).status(),
    ),
  );
  assert.equal(
    (
      await request.delete(new URL(avatar, base).href, {
        headers: { Origin: "https://other.example.test" },
      })
    ).status(),
    403,
  );
  assert.ok((await putImage(request, avatar, jpg, square, "false")).status() >= 400);
  const damaged = { ...jpg, buffer: jpg.buffer.subarray(0, 300) };
  const oversized = { ...jpg, buffer: Buffer.alloc(10 * 1024 * 1024 + 1) };
  const overPixels = { ...png, buffer: Buffer.from(png.buffer) };
  overPixels.buffer.writeUInt32BE(6_000, 16);
  overPixels.buffer.writeUInt32BE(5_000, 20);
  overPixels.buffer.writeUInt32BE(crc32(overPixels.buffer.subarray(12, 29)), 29);
  for (const [file, status] of [
    [damaged, 415],
    [oversized, 413],
    [overPixels, 413],
    [{ ...png, mimeType: "image/jpeg" }, 415],
  ]) {
    assert.equal(
      (await putImage(request, avatar, file, square)).status(),
      status,
      file.name,
    );
  }
  assert.deepEqual(await stored(guest.request, avatar, 512, 512), a);

  const after = {
    home: await measurePage(browser, "/"),
    discover: await measurePage(browser, "/discover"),
  };
  assert.ok(
    after.home.registeredImages >= 3,
    "The home page must request registered artwork.",
  );
  assert.ok(
    after.discover.registeredImages >= 3,
    "Discovery must request registered artwork.",
  );
  const failurePage = await guest.newPage();
  await failurePage.goto(new URL("/discover", base).href, { waitUntil: "networkidle" });
  const artworkBeforeFailure = await artworkSizes(failurePage);
  assert.ok(artworkBeforeFailure.length > 0);
  await failurePage.route("**/api/media/**", (route) => route.abort());
  await failurePage.reload({ waitUntil: "networkidle" });
  await failurePage.evaluate(async () => {
    const images = [...document.images].filter((image) =>
      image.src.includes("/api/media/"),
    );
    for (const image of images) image.loading = "eager";
    await Promise.all(images.map((image) => image.decode().catch(() => {})));
  });
  const failedArtwork = failurePage.locator("main .service-artwork");
  assert.ok(await failedArtwork.count());
  assert.ok(
    await failedArtwork
      .first()
      .evaluate((art) => art.getBoundingClientRect().width > 0),
  );
  assert.deepEqual(await artworkSizes(failurePage), artworkBeforeFailure);
  assert.equal(
    await failurePage.evaluate(
      () =>
        [...document.images].filter(
          (image) => image.src.includes("/api/media/") && image.naturalWidth > 0,
        ).length,
    ),
    0,
  );

  const simultaneous = await Promise.all([
    putImage(request, hiddenCover, png, { ...square, width: 700, height: 700 }),
    putImage(request, hiddenCover, webp, square),
  ]);
  for (const response of simultaneous)
    assert.ok(response.ok(), `concurrent replacement: ${response.status()}`);
  await stored(guest.request, hiddenCover, 1024, 1024);
  const deletions = await Promise.all(
    [1, 2].map(() => request.delete(new URL(hiddenCover, base).href, sameOrigin)),
  );
  for (const response of deletions) assert.equal(response.status(), 204);
  assert.equal(
    (await guest.request.get(new URL(hiddenCover, base).href)).status(),
    404,
  );
  const [mixedReplacement, mixedRemoval] = await Promise.all([
    putImage(request, hiddenCover, webp, square),
    request.delete(new URL(hiddenCover, base).href, sameOrigin),
  ]);
  assert.ok(mixedReplacement.ok(), `mixed replacement: ${mixedReplacement.status()}`);
  assert.equal(mixedRemoval.status(), 204);
  const mixedFinal = await guest.request.get(new URL(hiddenCover, base).href);
  if (mixedFinal.ok()) await stored(guest.request, hiddenCover, 1024, 1024);
  else assert.equal(mixedFinal.status(), 404);
  assert.ok((await putImage(request, hiddenCover, webp, square)).ok());

  const updateTrack = (active, rightsConfirmed) =>
    request.put(new URL(`/api/tracks/${privateTrack.publicId}`, base).href, {
      ...sameOrigin,
      data: {
        title: privateTrack.title,
        description: "",
        contentType: "human",
        active,
        rightsConfirmed,
      },
    });
  for (const [active, rights] of [
    [false, true],
    [true, false],
  ]) {
    assert.ok((await updateTrack(active, rights)).ok());
    assert.equal(
      (await guest.request.get(new URL(hiddenCover, base).href)).status(),
      404,
    );
    await stored(request, `${hiddenCover}/owner`, 1024, 1024);
  }
  assert.ok((await updateTrack(true, true)).ok());
  await stored(guest.request, hiddenCover, 1024, 1024);
  assert.equal(
    (
      await request.delete(
        new URL(`/api/tracks/${privateTrack.publicId}`, base).href,
        sameOrigin,
      )
    ).status(),
    204,
  );
  assert.equal(
    (await guest.request.get(new URL(hiddenCover, base).href)).status(),
    404,
  );
  const audio = await guest.request.get(
    new URL(`/api/tracks/${track.publicId}/audio`, base).href,
  );
  assert.ok(
    [401, 403, 404].includes(audio.status()),
    "Public artwork must not authorize source audio.",
  );

  await capture(
    browser,
    {
      guest: await guest.storageState(),
      artist: await artist.context.storageState(),
      viewer: await viewer.context.storageState(),
    },
    artist.publicId,
  );
  await ownerPage.goto(new URL("/profile", base).href);
  await removeInEditor(ownerPage, "Profile photo", avatar);
  assert.equal((await guest.request.get(new URL(avatar, base).href)).status(), 404);
  assert.ok((await putImage(request, avatar, largeJpg, square)).ok());
  assert.deepEqual(await stored(guest.request, avatar, 512, 512), a);

  const artworkDir = process.env.KC_MEDIA_STORAGE_DIR;
  let localArtworkObjects = null;
  if (artworkDir && path.basename(artworkDir) === `media-${id}-artwork`) {
    const files = await readdir(path.join(artworkDir, "normalized"), {
      withFileTypes: true,
    });
    localArtworkObjects = files.filter((entry) => entry.isFile()).length;
    assert.equal(localArtworkObjects, 5, "Old objects must be cleaned up locally.");
  }

  const { uploadMs, rssBaselineBytes, rssPeakBytes, rssIncreaseBytes } = uploadSample;
  const report = {
    browser: browser.version(),
    syntheticFixture: true,
    dimensionsAndMetadata: true,
    mobileCropAndRegistration: true,
    mobileRemovalAndRestore: true,
    ownershipAndOrigin: true,
    failedReplacementKeptImage: true,
    concurrentReplaceAndDelete: true,
    localArtworkObjects,
    privateAndDeletedTrackArtHidden: true,
    sourceAudioRestricted: true,
    failedImageFallback: true,
    before,
    after,
    processing: { uploadMs, rssBaselineBytes, rssPeakBytes, rssIncreaseBytes },
    sizes: [
      { kind: "avatar", inputBytes: largeJpg.buffer.length, outputBytes: a.length },
      { kind: "banner", inputBytes: png.buffer.length, outputBytes: b.length },
      { kind: "cover", inputBytes: webp.buffer.length, outputBytes: c.length },
    ],
  };
  if (directory)
    await writeFile(
      path.join(directory, "media-verification.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    );
  return report;
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  console.log(JSON.stringify(await exercise(browser), null, 2));
} finally {
  await browser.close();
}

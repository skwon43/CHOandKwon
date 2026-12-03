import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { cropForPreview, readPreviewHeader } from "../src/media/editor-preview";

describe("artwork preview preflight", () => {
  const source = () =>
    sharp({ create: { width: 117, height: 83, channels: 3, background: "#883322" } });

  test.each(["jpeg", "png", "webp"] as const)(
    "reads actual %s dimensions before image decode",
    async (format) => {
      const bytes = await source().toFormat(format).toBuffer();
      expect(readPreviewHeader(new Uint8Array(bytes).buffer)).toEqual({
        width: 117,
        height: 83,
        contentType: `image/${format}`,
      });
    },
  );

  test("supports lossless WebP and transparent extended WebP headers", async () => {
    const lossless = await source().webp({ lossless: true }).toBuffer();
    const transparent = await sharp({
      create: { width: 19, height: 271, channels: 4, background: "#77339955" },
    })
      .webp()
      .toBuffer();

    expect(readPreviewHeader(new Uint8Array(lossless).buffer)).toMatchObject({
      width: 117,
      height: 83,
    });
    expect(readPreviewHeader(new Uint8Array(transparent).buffer)).toMatchObject({
      width: 19,
      height: 271,
    });
  });

  test("rejects executable text and JPEG segments whose lengths exceed the file", () => {
    const text = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    );
    const truncated = new Uint8Array(30);
    truncated.set([0xff, 0xd8, 0xff, 0xe1, 0x7f, 0xff]);

    expect(readPreviewHeader(text.buffer)).toBeNull();
    expect(readPreviewHeader(truncated.buffer)).toBeNull();
  });
});

describe("artwork crop controls", () => {
  test("centers a 1:1 crop in the displayed source dimensions", () => {
    expect(
      cropForPreview({ width: 1200, height: 800 }, "artist-avatar", {
        zoom: 100,
        horizontal: 50,
        vertical: 50,
      }),
    ).toEqual({ x: 200, y: 0, width: 800, height: 800 });
  });

  test("places an exact 8:3 banner crop at the edge without escaping the source", () => {
    const source = { width: 729, height: 901 };
    const crop = cropForPreview(source, "artist-banner", {
      zoom: 175,
      horizontal: 100,
      vertical: 100,
    });
    expect(crop.width * 3).toBe(crop.height * 8);
    expect(crop.x + crop.width).toBe(source.width);
    expect(crop.y + crop.height).toBe(source.height);
  });

  test("keeps an exact positive crop for a minimum-size source at maximum zoom", () => {
    expect(
      cropForPreview({ width: 8, height: 3 }, "artist-banner", {
        zoom: 300,
        horizontal: 0,
        vertical: 100,
      }),
    ).toEqual({ x: 0, y: 0, width: 8, height: 3 });
  });
});

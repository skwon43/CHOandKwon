import { crc32 } from "node:zlib";
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import {
  type ArtworkCrop,
  type ArtworkKind,
  artworkSpecs,
  MAX_ARTWORK_BYTES,
} from "../src/media/artwork";
import { processArtwork } from "../src/media/image-processing";

const square = { x: 0, y: 0, width: 80, height: 80 };

function source(width = 160, height = 120) {
  return sharp({ create: { width, height, channels: 3, background: "#a74e42" } });
}

describe("artwork processing", () => {
  test.each<{
    format: "jpeg" | "png" | "webp";
    kind: ArtworkKind;
    crop: ArtworkCrop;
  }>([
    { format: "jpeg", kind: "artist-avatar", crop: square },
    {
      format: "png",
      kind: "artist-banner",
      crop: { x: 0, y: 30, width: 160, height: 60 },
    },
    { format: "webp", kind: "track-cover", crop: { ...square, x: 8, y: 10 } },
  ])("normalizes $format uploads for $kind", async ({ format, kind, crop }) => {
    const input = await source().toFormat(format).toBuffer();
    const output = await processArtwork(kind, input, crop, `image/${format}`);
    const metadata = await sharp(output.bytes).metadata();
    expect(output.mimeType).toBe("image/webp");
    expect(metadata).toMatchObject({
      format: "webp",
      width: artworkSpecs[kind].width,
      height: artworkSpecs[kind].height,
    });
  });

  test("drops authored and GPS metadata from the stored image", async () => {
    const original = await source()
      .jpeg()
      .withExif({
        IFD0: { Artist: "Synthetic artwork test creator" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "1/1 2/1 3/1" },
      })
      .toBuffer();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    const output = await processArtwork("artist-avatar", original, square);
    const metadata = await sharp(output.bytes).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.iptc).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
    expect(output.bytes.includes("Synthetic artwork test creator")).toBe(false);
  });

  test("crops the requested pixels after applying EXIF orientation", async () => {
    const blue = await sharp({
      create: { width: 80, height: 80, channels: 3, background: "#1749ed" },
    })
      .png()
      .toBuffer();
    const original = await source(160, 80)
      .composite([{ input: blue, left: 80, top: 0 }])
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();

    const leftBeforeRotation = await processArtwork("artist-avatar", original, square);
    const rightBeforeRotation = await processArtwork("artist-avatar", original, {
      ...square,
      y: 80,
    });
    const redSample = await sharp(leftBeforeRotation.bytes)
      .resize(1, 1)
      .raw()
      .toBuffer();
    const blueSample = await sharp(rightBeforeRotation.bytes)
      .resize(1, 1)
      .raw()
      .toBuffer();
    expect(redSample[0]).toBeGreaterThan(redSample[2]);
    expect(blueSample[2]).toBeGreaterThan(blueSample[0]);
  });

  test("rejects mismatched MIME, executable-shaped input and trailing data", async () => {
    const image = await source().png().toBuffer();
    for (const [input, declared] of [
      [image, "image/jpeg"],
      [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/png"],
      [Buffer.concat([image, Buffer.from("trailing bytes")]), "image/png"],
    ] as const) {
      await expect(
        processArtwork("artist-avatar", input, square, declared),
      ).rejects.toMatchObject({
        code: "invalid_format",
      });
    }
  });

  test("rejects compressed corruption and out-of-bounds or distorted crops", async () => {
    const image = await source().png().toBuffer();
    const damaged = Buffer.from(image);
    const payloadStart = damaged.indexOf("IDAT") + 4;
    damaged[payloadStart] = 0;
    await expect(
      processArtwork("artist-avatar", damaged, square),
    ).rejects.toMatchObject({
      code: "invalid_image",
    });
    await expect(
      processArtwork("artist-avatar", image, { ...square, y: 90 }),
    ).rejects.toMatchObject({
      code: "invalid_crop",
    });
    await expect(processArtwork("artist-banner", image, square)).rejects.toMatchObject({
      code: "invalid_crop",
    });
  });

  test("rejects a byte limit breach and a valid header above the decoded pixel limit", async () => {
    const image = await source().png().toBuffer();
    image.writeUInt32BE(6000, 16);
    image.writeUInt32BE(4100, 20);
    image.writeUInt32BE(crc32(image.subarray(12, 29)), 29);
    await expect(processArtwork("artist-avatar", image, square)).rejects.toMatchObject({
      code: "too_large",
    });
    await expect(
      processArtwork("artist-avatar", Buffer.alloc(MAX_ARTWORK_BYTES + 1), square),
    ).rejects.toMatchObject({
      code: "too_large",
    });
  });
});

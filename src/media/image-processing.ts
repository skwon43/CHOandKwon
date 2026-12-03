import sharp from "sharp";
import {
  type ArtworkCrop,
  type ArtworkKind,
  artworkSpecs,
  MAX_ARTWORK_BYTES,
  MAX_ARTWORK_PIXELS,
} from "./artwork";

type ErrorCode =
  | "invalid_format"
  | "invalid_image"
  | "invalid_crop"
  | "too_large"
  | "busy";

export class ArtworkProcessingError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
    this.name = "ArtworkProcessingError";
  }
}

const acceptedFormats = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngEnd = Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
const parallelDecodes = 2;
let activeDecodes = 0;

function detectFormat(input: Buffer): keyof typeof acceptedFormats | null {
  if (
    input.length >= 5 &&
    input[0] === 0xff &&
    input[1] === 0xd8 &&
    input[2] === 0xff &&
    input.at(-2) === 0xff &&
    input.at(-1) === 0xd9
  )
    return "jpeg";
  if (
    input.length >= 45 &&
    input.subarray(0, 8).equals(pngSignature) &&
    input.subarray(-12).equals(pngEnd)
  ) {
    for (let start = 8; start + 12 <= input.length; ) {
      const chunkEnd = start + 12 + input.readUInt32BE(start);
      if (chunkEnd > input.length) return null;
      const chunk = input.toString("ascii", start + 4, start + 8);
      if (chunk === "acTL") return null;
      if (chunk === "IEND") return chunkEnd === input.length ? "png" : null;
      start = chunkEnd;
    }
  }
  if (
    input.length >= 20 &&
    input.toString("ascii", 0, 4) === "RIFF" &&
    input.toString("ascii", 8, 12) === "WEBP" &&
    input.readUInt32LE(4) === input.length - 8
  )
    return "webp";
  return null;
}

function validateCrop(
  kind: ArtworkKind,
  crop: ArtworkCrop,
  width: number,
  height: number,
) {
  const spec = artworkSpecs[kind];
  if (
    ![crop.x, crop.y, crop.width, crop.height].every(Number.isSafeInteger) ||
    crop.x < 0 ||
    crop.y < 0 ||
    crop.width < 1 ||
    crop.height < 1 ||
    crop.x + crop.width > width ||
    crop.y + crop.height > height ||
    crop.width * spec.ratioHeight !== crop.height * spec.ratioWidth
  )
    throw new ArtworkProcessingError("invalid_crop");
}

export async function processArtwork(
  kind: ArtworkKind,
  input: Buffer,
  crop: ArtworkCrop,
  declaredContentType?: string,
): Promise<{ bytes: Buffer; width: number; height: number; mimeType: "image/webp" }> {
  if (input.length > MAX_ARTWORK_BYTES) throw new ArtworkProcessingError("too_large");
  const format = detectFormat(input);
  if (
    !format ||
    (declaredContentType && declaredContentType !== acceptedFormats[format])
  ) {
    throw new ArtworkProcessingError("invalid_format");
  }
  if (activeDecodes >= parallelDecodes) throw new ArtworkProcessingError("busy");

  activeDecodes++;
  try {
    const source = sharp(input, {
      limitInputPixels: MAX_ARTWORK_PIXELS,
      failOn: "warning",
      sequentialRead: true,
    });
    const metadata = await source.metadata();
    if (metadata.format !== format || (metadata.pages ?? 1) > 1) {
      throw new ArtworkProcessingError("invalid_image");
    }
    const { width, height } = metadata.autoOrient;
    if (!width || !height) throw new ArtworkProcessingError("invalid_image");
    if (width * height > MAX_ARTWORK_PIXELS) {
      throw new ArtworkProcessingError("too_large");
    }
    validateCrop(kind, crop, width, height);

    // Decode the whole source before cutting pixels, so corruption outside the crop is checked.
    const { data, info } = await source
      .autoOrient()
      .toColourspace("srgb")
      .raw()
      .toBuffer({
        resolveWithObject: true,
      });
    const spec = artworkSpecs[kind];
    const bytes = await sharp(data, {
      raw: { width: info.width, height: info.height, channels: info.channels },
      limitInputPixels: MAX_ARTWORK_PIXELS,
    })
      .extract({ left: crop.x, top: crop.y, width: crop.width, height: crop.height })
      .resize(spec.width, spec.height, { fit: "fill" })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();
    return { bytes, width: spec.width, height: spec.height, mimeType: "image/webp" };
  } catch (error) {
    if (error instanceof ArtworkProcessingError) throw error;
    if (error instanceof Error && /pixel limit/i.test(error.message)) {
      throw new ArtworkProcessingError("too_large");
    }
    throw new ArtworkProcessingError("invalid_image");
  } finally {
    activeDecodes--;
  }
}

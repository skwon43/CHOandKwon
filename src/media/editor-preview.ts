import type { ArtworkCrop, ArtworkKind } from "./artwork";
import { artworkSpecs } from "./artwork";

type ImageSize = { width: number; height: number };
export type PreviewContentType = "image/jpeg" | "image/png" | "image/webp";

const jpegFrames = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

// Dimensions are checked before the browser creates a decoded preview.
function jpegSize(data: DataView): ImageSize | null {
  let offset = 2;
  while (offset + 4 <= data.byteLength) {
    if (data.getUint8(offset++) !== 0xff) return null;
    while (offset < data.byteLength && data.getUint8(offset) === 0xff) offset++;
    if (offset + 3 > data.byteLength) return null;
    const marker = data.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const length = data.getUint16(offset);
    if (length < 2 || offset + length > data.byteLength) return null;
    if (jpegFrames.has(marker)) {
      if (length < 8) return null;
      return {
        width: data.getUint16(offset + 5),
        height: data.getUint16(offset + 3),
      };
    }
    offset += length;
  }
  return null;
}

function webpSize(data: DataView): ImageSize | null {
  const chunk = data.getUint32(12);
  const length = data.getUint32(16, true);
  if (length > data.byteLength - 20) return null;

  switch (chunk) {
    case 0x56503858: // VP8X
      if (length < 10 || (data.getUint8(20) & 0x02) !== 0) return null;
      return {
        width: 1 + (data.getUint32(24, true) & 0xffffff),
        height: 1 + (data.getUint32(26, true) >>> 8),
      };
    case 0x56503820: // VP8
      if (length < 10 || (data.getUint32(22) & 0xffffff) !== 0x9d012a) return null;
      return {
        width: data.getUint16(26, true) & 0x3fff,
        height: data.getUint16(28, true) & 0x3fff,
      };
    case 0x5650384c: {
      // VP8L
      if (length < 5 || data.getUint8(20) !== 0x2f) return null;
      const dimensions = data.getUint32(21, true);
      return {
        width: 1 + (dimensions & 0x3fff),
        height: 1 + ((dimensions >>> 14) & 0x3fff),
      };
    }
    default:
      return null;
  }
}

export function readPreviewHeader(input: ArrayBuffer):
  | (ImageSize & {
      contentType: PreviewContentType;
    })
  | null {
  const data = new DataView(input);
  if (data.byteLength < 24) return null;

  if (data.getUint16(0) === 0xffd8) {
    const size = jpegSize(data);
    return size && { ...size, contentType: "image/jpeg" };
  }

  if (data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a) {
    if (data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452) return null;
    return {
      width: data.getUint32(16),
      height: data.getUint32(20),
      contentType: "image/png",
    };
  }

  if (data.getUint32(0) === 0x52494646 && data.getUint32(8) === 0x57454250) {
    const size = webpSize(data);
    return size && { ...size, contentType: "image/webp" };
  }

  return null;
}

export function cropForPreview(
  source: ImageSize,
  kind: ArtworkKind,
  {
    zoom,
    horizontal,
    vertical,
  }: { zoom: number; horizontal: number; vertical: number },
): ArtworkCrop {
  const { ratioWidth, ratioHeight } = artworkSpecs[kind];
  const size = Math.min(source.width / ratioWidth, source.height / ratioHeight);
  const units = Math.max(1, Math.floor((size * 100) / zoom));
  const width = units * ratioWidth;
  const height = units * ratioHeight;
  return {
    x: Math.round(((source.width - width) * horizontal) / 100),
    y: Math.round(((source.height - height) * vertical) / 100),
    width,
    height,
  };
}

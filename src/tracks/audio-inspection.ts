const WAV_MIME_TYPES = new Set(["audio/wav", "audio/x-wav", "audio/wave"]);

export const MAX_TRACK_BYTES = 50 * 1024 * 1024;
export const MAX_TRACK_DURATION_SECONDS = 10 * 60;

export type InspectedAudio = {
  mimeType: "audio/mpeg" | "audio/wav";
  durationSeconds: number;
};

function inspectWav(bytes: Buffer): InspectedAudio | null {
  if (
    bytes.length < 44 ||
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.toString("ascii", 8, 12) !== "WAVE"
  )
    return null;

  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (offset + 8 <= bytes.length) {
    const chunkId = bytes.toString("ascii", offset, offset + 4);
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd > bytes.length) return null;
    if (chunkId === "fmt ") {
      if (chunkSize < 16) return null;
      const format = bytes.readUInt16LE(dataStart);
      const channels = bytes.readUInt16LE(dataStart + 2);
      const sampleRate = bytes.readUInt32LE(dataStart + 4);
      byteRate = bytes.readUInt32LE(dataStart + 8);
      const bitsPerSample = bytes.readUInt16LE(dataStart + 14);
      if (
        ![1, 3].includes(format) ||
        channels < 1 ||
        channels > 8 ||
        sampleRate < 8_000 ||
        sampleRate > 192_000 ||
        ![8, 16, 24, 32].includes(bitsPerSample) ||
        byteRate !== sampleRate * channels * (bitsPerSample / 8)
      )
        return null;
    }
    if (chunkId === "data") dataSize = chunkSize;
    offset = dataEnd + (chunkSize % 2);
  }
  if (!byteRate || !dataSize) return null;
  const durationSeconds = dataSize / byteRate;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return null;
  return { mimeType: "audio/wav", durationSeconds };
}

const BITRATES = {
  v1l1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  v1l2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  v1l3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2l1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  v2l23: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
} as const;

function id3Size(bytes: Buffer) {
  if (bytes.length < 10 || bytes.toString("ascii", 0, 3) !== "ID3") return 0;
  const sizeBytes = [bytes[6], bytes[7], bytes[8], bytes[9]];
  if (sizeBytes.some((value) => value > 0x7f)) return -1;
  const bodySize = sizeBytes.reduce((size, value) => (size << 7) | value, 0);
  return 10 + bodySize + ((bytes[5] & 0x10) === 0x10 ? 10 : 0);
}

function mp3Frame(bytes: Buffer, offset: number) {
  if (offset + 4 > bytes.length) return null;
  const header = bytes.readUInt32BE(offset);
  if ((header & 0xffe00000) >>> 0 !== 0xffe00000) return null;
  const versionBits = (header >>> 19) & 3;
  const layerBits = (header >>> 17) & 3;
  const bitrateIndex = (header >>> 12) & 15;
  const sampleIndex = (header >>> 10) & 3;
  const padding = (header >>> 9) & 1;
  if (
    versionBits === 1 ||
    layerBits === 0 ||
    bitrateIndex === 0 ||
    bitrateIndex === 15 ||
    sampleIndex === 3
  )
    return null;

  const version = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 2.5;
  const layer = 4 - layerBits;
  const table =
    version === 1
      ? layer === 1
        ? BITRATES.v1l1
        : layer === 2
          ? BITRATES.v1l2
          : BITRATES.v1l3
      : layer === 1
        ? BITRATES.v2l1
        : BITRATES.v2l23;
  const bitrate = table[bitrateIndex] * 1_000;
  const baseSampleRate = [44_100, 48_000, 32_000][sampleIndex];
  const sampleRate = baseSampleRate / (version === 1 ? 1 : version === 2 ? 2 : 4);
  const frameLength =
    layer === 1
      ? Math.floor((12 * bitrate) / sampleRate + padding) * 4
      : Math.floor(
          ((layer === 3 && version !== 1 ? 72 : 144) * bitrate) / sampleRate + padding,
        );
  const samples = layer === 1 ? 384 : layer === 3 && version !== 1 ? 576 : 1_152;
  if (frameLength < 24 || offset + frameLength > bytes.length) return null;
  return { frameLength, duration: samples / sampleRate };
}

function inspectMp3(bytes: Buffer): InspectedAudio | null {
  let offset = id3Size(bytes);
  if (offset < 0 || offset >= bytes.length) return null;
  while (offset + 4 <= bytes.length && !mp3Frame(bytes, offset)) offset += 1;
  let durationSeconds = 0;
  let frameCount = 0;
  while (offset + 4 <= bytes.length) {
    const frame = mp3Frame(bytes, offset);
    if (!frame) break;
    durationSeconds += frame.duration;
    frameCount += 1;
    offset += frame.frameLength;
  }
  if (frameCount < 2 || durationSeconds <= 0) return null;
  return { mimeType: "audio/mpeg", durationSeconds };
}

export function inspectAudio(
  bytes: Buffer,
  filename: string,
  declaredMimeType: string,
): InspectedAudio | null {
  const extension = filename.slice(filename.lastIndexOf(".")).toLowerCase();
  if (extension === ".wav" && WAV_MIME_TYPES.has(declaredMimeType))
    return inspectWav(bytes);
  if (extension === ".mp3" && declaredMimeType === "audio/mpeg")
    return inspectMp3(bytes);
  return null;
}

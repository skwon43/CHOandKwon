import { describe, expect, it } from "vitest";
import { inspectAudio } from "../src/tracks/audio-inspection";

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

function mp3(frameCount = 40) {
  const frameLength = 417;
  const buffer = Buffer.alloc(frameLength * frameCount);
  for (let offset = 0; offset < buffer.length; offset += frameLength) {
    buffer[offset] = 0xff;
    buffer[offset + 1] = 0xfb;
    buffer[offset + 2] = 0x90;
    buffer[offset + 3] = 0x00;
  }
  return buffer;
}

describe("audio inspection", () => {
  it("calculates WAV duration from validated chunks", () =>
    expect(inspectAudio(wav(2), "test.wav", "audio/wav")?.durationSeconds).toBe(2));
  it("calculates MP3 duration from MPEG frames", () =>
    expect(inspectAudio(mp3(), "test.mp3", "audio/mpeg")?.durationSeconds).toBeCloseTo(
      1.045,
      2,
    ));
  it("rejects MIME, extension, and forged headers", () => {
    expect(inspectAudio(wav(), "test.mp3", "audio/mpeg")).toBeNull();
    expect(inspectAudio(Buffer.from("ID3fake"), "test.mp3", "audio/mpeg")).toBeNull();
    expect(inspectAudio(wav(), "test.wav", "text/plain")).toBeNull();
  });
});

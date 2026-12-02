import { describe, expect, test } from "vitest";
import { normalizeAudioMimeType, trackUploadIntentSchema } from "../src/tracks/schema";

const valid = {
  title: "Basement Signal",
  description: "Original test audio",
  contentType: "human" as const,
  rightsConfirmed: true as const,
  filename: "basement-signal.wav",
  fileSize: 1_024,
  mimeType: "audio/wav" as const,
};

describe("direct track upload declarations", () => {
  test("accepts a bounded MP3 or WAV declaration", () => {
    expect(trackUploadIntentSchema.safeParse(valid).success).toBe(true);
    expect(
      trackUploadIntentSchema.safeParse({
        ...valid,
        filename: "demo.mp3",
        mimeType: "audio/mpeg",
      }).success,
    ).toBe(true);
  });

  test("rejects path-like filenames and oversized files", () => {
    expect(
      trackUploadIntentSchema.safeParse({ ...valid, filename: "../demo.wav" }).success,
    ).toBe(false);
    expect(
      trackUploadIntentSchema.safeParse({
        ...valid,
        fileSize: 50 * 1024 * 1024 + 1,
      }).success,
    ).toBe(false);
  });

  test("normalizes browser WAV MIME variants", () => {
    expect(normalizeAudioMimeType("audio/x-wav")).toBe("audio/wav");
    expect(normalizeAudioMimeType("application/octet-stream")).toBe(
      "application/octet-stream",
    );
  });
});

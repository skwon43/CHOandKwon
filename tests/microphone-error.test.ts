import { describe, expect, test } from "vitest";
import { captureMicrophoneError } from "../src/showcase/microphone-error";

describe("microphone capture errors", () => {
  test.each([
    ["NotAllowedError", "permission"],
    ["SecurityError", "permission"],
    ["NotFoundError", "missingInput"],
    ["OverconstrainedError", "missingInput"],
    ["NotReadableError", "device"],
  ])("maps %s to the applicable recovery message", (name, expected) => {
    expect(captureMicrophoneError(new DOMException("", name))).toBe(expected);
  });
});

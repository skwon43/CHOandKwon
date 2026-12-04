import { describe, expect, it } from "vitest";
import { worldChatBubbleText } from "../src/venue/world-avatar-chat";

describe("avatar chat bubble text", () => {
  it("keeps Hangul, emoji, and markup as plain text in a compact line", () => {
    expect(worldChatBubbleText(" 안녕!\n\t <b>공연</b> 🎧 ")).toBe(
      "안녕! <b>공연</b> 🎧",
    );
  });

  it("truncates at 60 visible characters without splitting a joined emoji", () => {
    const emoji = "👩🏾‍🎤";
    expect(worldChatBubbleText(emoji.repeat(60))).toBe(emoji.repeat(60));
    expect(worldChatBubbleText(emoji.repeat(61))).toBe(`${emoji.repeat(59)}…`);
  });
});

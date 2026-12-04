import { describe, expect, it } from "vitest";
import {
  placeWorldChatBubble,
  worldChatBubbleText,
} from "../src/venue/world-avatar-chat";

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

describe("avatar chat bubble placement", () => {
  const viewport = { width: 390, height: 740, safeTop: 117 };
  const anchor = {
    x: 195,
    y: 300,
    bubble: { width: 142, height: 31 },
    label: { width: 78, height: 20 },
  };

  it("keeps the group on its head anchor when there is enough room", () => {
    expect(placeWorldChatBubble(anchor, viewport, [])).toEqual({
      box: { left: 124, right: 266, top: 241, bottom: 300 },
      bubbleShift: 0,
      labelShift: 0,
    });
  });

  it("moves the painted group inside the narrow viewport and clear of the HUD", () => {
    expect(placeWorldChatBubble({ ...anchor, x: 18, y: 105 }, viewport, [])).toEqual({
      box: { left: 8, right: 150, top: 117, bottom: 176 },
      bubbleShift: 61,
      labelShift: 29,
    });
  });

  it("lifts a colliding group, then hides a third when it cannot stay near its anchor", () => {
    const first = placeWorldChatBubble(anchor, viewport, []);
    if (!first) throw new Error("Expected space for the first group.");
    const second = placeWorldChatBubble(anchor, viewport, [first.box]);
    if (!second) throw new Error("Expected space for the second group.");
    expect(second.box.bottom).toBe(first.box.top - 6);
    expect(placeWorldChatBubble(anchor, viewport, [first.box, second.box])).toBeNull();
  });

  it("leaves horizontally separated groups at the same height", () => {
    const first = placeWorldChatBubble({ ...anchor, x: 82 }, viewport, []);
    if (!first) throw new Error("Expected space for the first group.");
    const second = placeWorldChatBubble({ ...anchor, x: 310 }, viewport, [first.box]);
    expect(second?.box.top).toBe(first.box.top);
  });
});

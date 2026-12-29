import { describe, expect, it, vi } from "vitest";
import { waitForIceGathering, watchVoiceTrack } from "../src/showcase/voice-connection";
import { checkedGain, networkWarning } from "../src/showcase/voice-diagnostics";

describe("live soundcheck", () => {
  it("leaves silence, transients and normal levels alone", () => {
    expect(checkedGain(-40, 25, 0)).toBeNull();
    expect(checkedGain(-5, 1, 0)).toBeNull();
    expect(checkedGain(-12, 25, 0)).toBeNull();
    expect(checkedGain(-22, 25, 10)).toBe(12);
    expect(checkedGain(-1, 25, 0)).toBe(-6);
    expect(networkWarning({ connected: 1 })).toBe(false);
    expect(networkWarning({ connected: 1, jitter: 53 })).toBe(true);
  });
  it("recovers sustained RTP mute only while subscribed", () => {
    vi.useFakeTimers();
    try {
      const track = Object.assign(new EventTarget(), {
        muted: true,
        readyState: "live",
      });
      const recover = vi.fn();
      const release = watchVoiceTrack(track as unknown as MediaStreamTrack, recover);
      track.dispatchEvent(new Event("mute"));
      vi.advanceTimersByTime(900);
      track.dispatchEvent(new Event("unmute"));
      vi.advanceTimersByTime(2000);
      expect(recover).not.toHaveBeenCalled();
      track.dispatchEvent(new Event("mute"));
      vi.advanceTimersByTime(1800);
      track.dispatchEvent(new Event("mute"));
      release();
      vi.advanceTimersByTime(2000);
      expect(recover).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  it("settles an already available TURN candidate without waiting for deadline", async () => {
    vi.useFakeTimers();
    try {
      const peer = Object.assign(new EventTarget(), {
        localDescription: {
          sdp: "a=candidate:1 1 udp 1 127.0.0.1 1 typ relay rport 1",
        },
      });
      const finished = vi.fn();
      const task = waitForIceGathering(
        peer as unknown as RTCPeerConnection,
        new AbortController().signal,
        true,
      ).then(finished);
      await vi.advanceTimersByTimeAsync(141);
      expect(finished).toHaveBeenCalledOnce();
      await task;
    } finally {
      vi.useRealTimers();
    }
  });
});

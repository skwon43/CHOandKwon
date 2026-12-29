import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  waitForIceGathering,
  watchVoiceConnection,
} from "../src/showcase/voice-connection";

class Peer extends EventTarget {
  connectionState: RTCPeerConnectionState = "new";
  iceGatheringState = "gathering";
  get rtc() {
    return this as unknown as RTCPeerConnection;
  }
  state(value: RTCPeerConnectionState) {
    this.connectionState = value;
    this.dispatchEvent(new Event("connectionstatechange"));
  }
  candidate(type: string) {
    this.dispatchEvent(
      Object.assign(new Event("icecandidate"), { candidate: { type } }),
    );
  }
}
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
describe("voice ICE timing and reconnection", () => {
  it.each([true, false])(
    "settles only after the requested candidate is available, relay=%s",
    async (relay) => {
      const peer = new Peer();
      const done = vi.fn();
      const result = waitForIceGathering(
        peer.rtc,
        new AbortController().signal,
        relay,
      ).then(done);
      peer.candidate("host");
      if (relay) peer.candidate("srflx");
      await vi.advanceTimersByTimeAsync(300);
      expect(done).not.toHaveBeenCalled();
      peer.candidate(relay ? "relay" : "srflx");
      await vi.advanceTimersByTimeAsync(140);
      expect(done).toHaveBeenCalledOnce();
      await result;
      expect(vi.getTimerCount()).toBe(0);
    },
  );
  it.each([true, false])("bounds unavailable ICE servers, relay=%s", async (relay) => {
    const peer = new Peer();
    const done = vi.fn();
    void waitForIceGathering(peer.rtc, new AbortController().signal, relay).then(done);
    await vi.advanceTimersByTimeAsync(relay ? 2500 : 1200);
    expect(done).toHaveBeenCalledOnce();
  });
  it("clears both timers on cancellation", async () => {
    const peer = new Peer();
    const controller = new AbortController();
    const ready = waitForIceGathering(peer.rtc, controller.signal, true);
    peer.candidate("relay");
    controller.abort();
    await ready;
    expect(vi.getTimerCount()).toBe(0);
  });
  it("retains brief interruptions, recovers prolonged loss, and respects stop", () => {
    const peer = new Peer();
    const retry = vi.fn();
    const stop = watchVoiceConnection(peer.rtc, retry);
    peer.state("disconnected");
    vi.advanceTimersByTime(1100);
    peer.state("connected");
    vi.advanceTimersByTime(2000);
    expect(retry).not.toHaveBeenCalled();
    peer.state("disconnected");
    vi.advanceTimersByTime(1400);
    expect(retry).toHaveBeenCalledOnce();
    peer.state("disconnected");
    stop();
    vi.advanceTimersByTime(5000);
    expect(retry).toHaveBeenCalledOnce();
  });
  it("recovers immediately on a failed peer", () => {
    const peer = new Peer();
    const retry = vi.fn();
    const stop = watchVoiceConnection(peer.rtc, retry);
    peer.state("disconnected");
    peer.state("failed");
    expect(retry).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    stop();
  });
});

import { describe, expect, it } from "vitest";
import { iceUrls, voiceRelay } from "../src/showcase/ice-servers";
import { summarizeVoice } from "../src/showcase/voice-diagnostics";

describe("live voice networking", () => {
  it("accepts the documented STUN format and normalizes legacy URLs", () => {
    expect(
      iceUrls(
        "stun:host:3478,stun://host:3478,stun:[::1]:3478,turn:test,stun:user@host,stun:x:0,stun:x:65536,stun:x?q",
        "stun",
      ),
    ).toEqual(["stun:host:3478", "stun:[::1]:3478"]);
  });
  it("requires a relay URL and a server secret, with a limited lifetime", () => {
    const secret = "local-test-only-".repeat(3);
    const urls = "turn:host:3478?transport=udp,turns:host:5349?transport=tcp";
    expect(voiceRelay({ urls }, "peer")).toBeUndefined();
    expect(voiceRelay({ urls: "stun:host", secret }, "peer")).toBeUndefined();
    const relay = voiceRelay({ urls, secret }, "peer", 100000);
    expect(relay?.username).toBe("1000:peer");
    expect(relay?.urls).toEqual(urls.split(","));
    expect(relay?.credential).toBeTruthy();
    expect(JSON.stringify(relay)).not.toContain(secret);
  });
  it("uses selected pair and excludes raw addresses and ids", () => {
    const result = summarizeVoice(
      new Map([
        ["transport", { type: "transport", selectedCandidatePairId: "active" }],
        [
          "active",
          {
            type: "candidate-pair",
            currentRoundTripTime: 0.058,
            remoteCandidateId: "private",
          },
        ],
        ["private", { type: "remote-candidate", candidateType: "relay" }],
        [
          "rx",
          {
            type: "inbound-rtp",
            kind: "audio",
            packetsReceived: 95,
            packetsLost: 5,
            jitter: 0.012,
          },
        ],
      ]),
      false,
      1,
    );
    expect(result).toEqual({
      connected: 1,
      route: "relay",
      rtt: 58,
      jitter: 12,
      loss: 5,
    });
  });
  it("reports sender RTCP and leaves missing stats unknown", () => {
    expect(
      summarizeVoice(
        new Map([
          [
            "remote",
            {
              type: "remote-inbound-rtp",
              kind: "audio",
              fractionLost: 0.024,
              roundTripTime: 0.043,
            },
          ],
        ]),
        true,
        3,
      ),
    ).toMatchObject({ loss: 2.4, connected: 3, rtt: 43 });
    expect(summarizeVoice(new Map(), true, 1).loss).toBeUndefined();
  });
});

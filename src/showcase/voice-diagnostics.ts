type Stat = {
  type: string;
  kind?: string;
  mediaType?: string;
  selectedCandidatePairId?: string;
  state?: string;
  nominated?: boolean;
  currentRoundTripTime?: number;
  localCandidateId?: string;
  remoteCandidateId?: string;
  candidateType?: string;
  jitter?: number;
  packetsLost?: number;
  packetsReceived?: number;
  fractionLost?: number;
  roundTripTime?: number;
};
export type VoiceSample = {
  connected: number;
  // Configuration is distinct from the route actually selected by ICE.
  configured?: "waiting" | "direct" | "stun" | "turn";
  route?: "relay" | "direct";
  rtt?: number;
  jitter?: number;
  loss?: number;
  payloadKbps?: number;
};
// Compare the same RTP stream across successive reads. No audio or peer IDs leave the tab.
export function voiceThroughput() {
  const samples = new WeakMap<object, { id: string; bytes: number; time: number }>();
  return (peer: object, stats: RTCStatsReport, outgoing: boolean) => {
    for (const s of stats.values()) {
      if (
        s.type !== (outgoing ? "outbound-rtp" : "inbound-rtp") ||
        (s.kind ?? s.mediaType) !== "audio"
      )
        continue;
      const bytes = outgoing ? s.bytesSent : s.bytesReceived;
      const time = s.timestamp;
      if (!Number.isFinite(time) || !Number.isSafeInteger(bytes) || bytes < 0) continue;
      const prev = samples.get(peer);
      samples.set(peer, { id: s.id, bytes, time });
      if (
        !prev ||
        prev.id !== s.id ||
        time <= prev.time ||
        bytes < prev.bytes ||
        time - prev.time > 120000
      )
        return;
      return Math.round((8 * (bytes - prev.bytes)) / (time - prev.time));
    }
  };
}

export function levelCheck(peak: number, frames: number) {
  if (peak >= -3) return "hot";
  if (peak < -36) return "quiet";
  if (frames < 5) return "brief";
  if (peak < -18) return "low";
  if (peak > -6) return "high";
  return "ready";
}

export function networkWarning(s: VoiceSample) {
  return (
    s.connected > 0 &&
    ((s.loss ?? 0) >= 5 || (s.jitter ?? 0) >= 45 || (s.rtt ?? 0) >= 400)
  );
}

// Peak in dBFS after the vocal chain. Never boost silence or chase one transient.
export function checkedGain(peak: number, audibleFrames: number, gain: number) {
  if (
    !Number.isFinite(peak) ||
    audibleFrames < 5 ||
    peak < -36 ||
    (peak >= -18 && peak <= -6)
  )
    return null;
  const delta = Math.max(-6, Math.min(6, Math.round(-12 - peak)));
  const next = Math.max(-12, Math.min(12, gain + delta));
  return next === gain ? null : next;
}
function milliseconds(seconds?: number) {
  return seconds !== undefined && Number.isFinite(seconds) && seconds >= 0
    ? Math.round(seconds * 1000)
    : undefined;
}
export function summarizeVoice(
  stats: Pick<ReadonlyMap<string, Stat>, "values" | "get">,
  outgoing: boolean,
  connected: number,
): VoiceSample {
  const entries = Array.from(stats.values());
  const selected = entries.find(
    (s) => s.type === "transport" && s.selectedCandidatePairId,
  )?.selectedCandidatePairId;
  const pair = selected
    ? stats.get(selected)
    : entries.find(
        (s) => s.type === "candidate-pair" && s.nominated && s.state === "succeeded",
      );
  const local = stats.get(pair?.localCandidateId ?? "")?.candidateType;
  const remote = stats.get(pair?.remoteCandidateId ?? "")?.candidateType;
  const audio = entries.find(
    (s) =>
      s.type === (outgoing ? "remote-inbound-rtp" : "inbound-rtp") &&
      (s.kind ?? s.mediaType) === "audio",
  );
  const lost = audio?.packetsLost;
  const received = audio?.packetsReceived;
  const fraction = outgoing
    ? audio?.fractionLost
    : lost !== undefined && received !== undefined && lost + received > 0
      ? lost / (lost + received)
      : undefined;
  return {
    connected,
    route:
      local === "relay" || remote === "relay"
        ? "relay"
        : local && remote
          ? "direct"
          : undefined,
    rtt: milliseconds(pair?.currentRoundTripTime ?? audio?.roundTripTime),
    jitter: milliseconds(audio?.jitter),
    loss:
      fraction !== undefined && Number.isFinite(fraction)
        ? Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10
        : undefined,
  };
}

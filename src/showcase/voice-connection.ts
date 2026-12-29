// The signaling API sends one SDP per direction, not trickle ICE. Give a
// working relay preference over waiting for every unreachable transport.
export function waitForIceGathering(
  connection: RTCPeerConnection,
  signal: AbortSignal,
  relayConfigured: boolean,
) {
  if (signal.aborted || connection.iceGatheringState === "complete")
    return Promise.resolve();
  return new Promise<void>((resolve) => {
    const deadline = setTimeout(finish, relayConfigured ? 2500 : 1200);
    let settle: ReturnType<typeof setTimeout> | undefined;
    function finish() {
      clearTimeout(deadline);
      clearTimeout(settle);
      signal.removeEventListener("abort", finish);
      connection.removeEventListener("icegatheringstatechange", changed);
      connection.removeEventListener("icecandidate", candidate);
      resolve();
    }
    function changed() {
      if (connection.iceGatheringState === "complete") finish();
    }
    function candidate(event: RTCPeerConnectionIceEvent) {
      if (!event.candidate) return finish();
      const type = event.candidate.type;
      if (!settle && (type === "relay" || (!relayConfigured && type === "srflx")))
        settle = setTimeout(finish, 140);
    }
    signal.addEventListener("abort", finish, { once: true });
    connection.addEventListener("icegatheringstatechange", changed);
    connection.addEventListener("icecandidate", candidate);
  });
}

// A transient Wi-Fi handoff may heal on the original peer. Explicit offline,
// page exit or user stop still tears down immediately in the caller.
export function watchVoiceConnection(peer: RTCPeerConnection, reconnect: () => void) {
  let grace: ReturnType<typeof setTimeout> | undefined;
  function changed() {
    if (peer.connectionState === "disconnected") {
      grace ??= setTimeout(() => {
        grace = undefined;
        if (peer.connectionState === "disconnected") reconnect();
      }, 1400);
      return;
    }
    clearTimeout(grace);
    grace = undefined;
    if (peer.connectionState === "failed") reconnect();
  }
  peer.addEventListener("connectionstatechange", changed);
  return () => {
    clearTimeout(grace);
    peer.removeEventListener("connectionstatechange", changed);
  };
}

// Overlap native startup with venue loading or artist readiness. The spare
// peer has no tracks, local description or ICE candidate pool.
export function createVoiceStandby(factory: () => RTCPeerConnection) {
  let spare: RTCPeerConnection | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting = false;
  function clear() {
    clearTimeout(timer);
    waiting = false;
    spare?.close();
    spare = undefined;
  }
  return {
    clear,
    prepare(allowed: () => boolean) {
      if (waiting || spare) return;
      waiting = true;
      // Let any immediate change of account, page, or playback cancel this work.
      timer = setTimeout(() => {
        waiting = false;
        if (!allowed()) return;
        try {
          spare = factory();
          timer = setTimeout(clear, 10000);
        } catch {
          clear();
        }
      }, 60);
    },
    take() {
      const prepared = spare;
      spare = undefined;
      clear();
      return prepared ?? factory();
    },
  };
}

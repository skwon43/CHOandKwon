"use client";

import { useEffect, useState, useRef } from "react";
import { createVocalGate, type VoiceSensitivity, vocalTiming } from "./vocal-activity";

type Detection = "quiet" | "voiced" | "unavailable";

export function useVocalActivity(
  stream: MediaStream | null,
  sensitivity: VoiceSensitivity,
) {
  // Keep the running audio graph and its measured noise floor when the listener tunes it.
  const mode = useRef(sensitivity);
  useEffect(() => {
    mode.current = sensitivity;
  }, [sensitivity]);
  const [result, setResult] = useState<{
    stream: MediaStream;
    state: Detection;
  } | null>(null);
  useEffect(() => {
    if (!stream) {
      setResult(null);
      return;
    }
    const track = stream.getAudioTracks()[0];
    if (!track) return;
    const events = new AbortController();
    const { signal } = events;
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    let timer: number | undefined;
    let previous: Detection | undefined;
    const report = (state: Detection) => {
      if (signal.aborted || previous === state) return;
      previous = state;
      setResult({ stream, state });
    };
    const close = () => {
      if (signal.aborted) return;
      events.abort();
      window.clearInterval(timer);
      source?.disconnect();
      analyser?.disconnect();
      void context?.close().catch(() => {});
    };

    try {
      const ctx = new AudioContext();
      context = ctx;
      source = ctx.createMediaStreamSource(stream);
      const high = ctx.createBiquadFilter();
      high.type = "highpass";
      high.frequency.value = 90;
      const low = ctx.createBiquadFilter();
      low.type = "lowpass";
      low.frequency.value = 3400;
      const meter = ctx.createAnalyser();
      analyser = meter;
      meter.fftSize = 2 ** Math.ceil(Math.log2(ctx.sampleRate * 0.04));
      // This branch has no destination. WebRTC playback keeps its original path.
      source.connect(high).connect(low).connect(meter);
      const samples = new Float32Array(meter.fftSize);
      let gate = createVocalGate(ctx.sampleRate);
      const tick = () => {
        if (signal.aborted) return;
        try {
          meter.getFloatTimeDomainData(samples);
          report(gate(samples, performance.now(), mode.current) ? "voiced" : "quiet");
        } catch {
          report("unavailable");
          close();
        }
      };
      const update = () => {
        window.clearInterval(timer);
        if (signal.aborted) return;
        if (track.readyState === "ended" || track.muted) {
          report("quiet");
        } else if (ctx.state !== "running") {
          report("unavailable");
        } else {
          gate = createVocalGate(ctx.sampleRate);
          timer = window.setInterval(tick, vocalTiming.sampleMs);
          tick();
        }
      };
      const unlock = () => {
        if (ctx.state === "suspended")
          void ctx.resume().catch(() => report("unavailable"));
      };
      ctx.addEventListener("statechange", update, { signal });
      for (const event of ["ended", "mute", "unmute"])
        track.addEventListener(event, update, { signal });
      window.addEventListener("click", unlock, { signal, capture: true });
      window.addEventListener("keydown", unlock, { signal, capture: true });
      unlock();
      update();
    } catch {
      report("unavailable");
      close();
    }
    return close;
  }, [stream]);
  return stream && result?.stream === stream ? result.state : "quiet";
}

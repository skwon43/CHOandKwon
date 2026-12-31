"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PresenceIdentity } from "../venue/presence";
import { signalInterval } from "../venue/room-timing";
import { type LiveReaction, type LiveSignal, liveSignalSchema } from "./live-signals";
import {
  createLiveVocalChain,
  defaultVocalSettings,
  type LiveVocalChain,
  type VocalPreset,
  type VocalSettings,
  vocalCaptureConstraints,
  vocalPresets,
} from "./live-vocal-chain";
import { captureMicrophoneError, type MicrophoneError } from "./microphone-error";

import {
  waitForIceGathering,
  watchVoiceConnection,
  watchVoiceTrack,
} from "./voice-connection";
import { readVocalSettings, vocalPreferenceKey } from "./vocal-preferences";
import { summarizeVoice, type VoiceSample, voiceThroughput } from "./voice-diagnostics";
import { livePollTimeout, publishHandshake, VoiceRejected } from "./voice-signaling";
import { createVoiceStandby } from "./voice-standby";

type Bootstrap = {
  identity: PresenceIdentity | null;
  iceServers: string[];
};
type LiveOptions = {
  receiveVoice: boolean;
  allowMicrophone: boolean;
  identityKey: string;
  audible: boolean;
};
type MicrophoneState = "idle" | "requesting" | "live" | "error";
type VoiceState = "waiting" | "connecting" | "live" | "blocked" | "error";
type ReactionCounts = Record<LiveReaction, number>;

const emptyReactions: ReactionCounts = { clap: 0, heart: 0, fire: 0 };

function stopStream(stream: MediaStream | null) {
  for (const track of stream?.getTracks() ?? []) track.stop();
}

export function useLivePerformance(
  performanceId: string | null,
  artistPublicId: string | null,
  { receiveVoice, allowMicrophone, identityKey, audible }: LiveOptions,
) {
  const [bootstrapState, setBootstrapState] = useState<{
    identityKey: string;
    data: Bootstrap;
  } | null>(null);
  const [transportConnected, setTransportConnected] = useState(false);
  const [microphone, setMicrophone] = useState<MicrophoneState>("idle");
  const [microphoneStoppedOnLeave, setMicrophoneStoppedOnLeave] = useState(false);
  const [inputInterrupted, setInputInterrupted] = useState(false);
  const [voiceConnections, setVoiceConnections] = useState(0);
  const [voice, setVoice] = useState<VoiceState>("waiting");
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [selectedMicrophoneId, setSelectedMicrophoneId] = useState("");
  const [vocalSettings, setVocalSettings] =
    useState<VocalSettings>(defaultVocalSettings);
  const [hotInput, setHotInput] = useState(false);
  const [preferenceState, setPreferenceState] = useState<
    "ready" | "saved" | "unavailable" | "cleared"
  >("ready");
  const preferenceKey = useRef<string | null>(null);
  const edited = useRef(false);
  useLayoutEffect(() => {
    preferenceKey.current = null;
    edited.current = false;
    setVocalSettings(defaultVocalSettings);
    setSelectedMicrophoneId("");
    setPreferenceState("ready");
    if (identityKey === "guest") return;
    let active = true;
    void vocalPreferenceKey(identityKey)
      .then((key) => {
        if (!active) return;
        preferenceKey.current = key;
        if (!edited.current)
          setVocalSettings(readVocalSettings(localStorage.getItem(key)));
      })
      .catch(() => {
        if (active) setPreferenceState("unavailable");
      });
    return () => {
      active = false;
    };
  }, [identityKey]);
  function rememberVocal(reset = false) {
    const key = preferenceKey.current;
    if (!key) {
      setPreferenceState("unavailable");
      return;
    }
    try {
      if (reset) {
        localStorage.removeItem(key);
        setVocalSettings(defaultVocalSettings);
      } else localStorage.setItem(key, JSON.stringify(vocalSettings));
      setPreferenceState(reset ? "cleared" : "saved");
    } catch {
      setPreferenceState("unavailable");
    }
  }
  const [receivedReactions, setReceivedReactions] = useState(0);
  const [reactions, setReactions] = useState<ReactionCounts>(emptyReactions);
  const [lastReaction, setLastReaction] = useState<{
    reaction: LiveReaction;
    localPerformance?: string;
    displayName: string;
  } | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const meterRef = useRef<HTMLMeterElement>(null);
  const [rawAudio, setRawAudio] = useState(false);
  const [microphoneError, setMicrophoneError] = useState<MicrophoneError>("device");
  const gatesRef = useRef({
    receiveVoice,
    allowMicrophone,
    identityKey,
    performanceId,
  });
  const startMicrophoneRef = useRef<() => Promise<void>>(async () => undefined);
  const stopMicrophoneRef = useRef<() => boolean>(() => false);
  const updateReceivingRef = useRef<(enabled: boolean) => void>(() => undefined);
  const sendReactionRef = useRef<(reaction: LiveReaction) => void>(() => undefined);
  const vocalSettingsRef = useRef(vocalSettings);
  const selectedMicrophoneRef = useRef(selectedMicrophoneId);
  const updateVocalChainRef = useRef<(settings: VocalSettings) => void>(
    () => undefined,
  );

  const voicePriority = useRef(0);
  const sampleRef = useRef<null | (() => Promise<VoiceSample>)>(null);
  const sampleVoice = useCallback(async () => {
    const sample = sampleRef.current;
    const result = await sample?.();
    return sample === sampleRef.current ? result : undefined;
  }, []);
  const enabled = receiveVoice || allowMicrophone;
  const bootstrap =
    enabled && bootstrapState?.identityKey === identityKey ? bootstrapState.data : null;
  const isPerformer = Boolean(
    performanceId && artistPublicId && bootstrap?.identity?.publicId === artistPublicId,
  );

  useLayoutEffect(() => {
    vocalSettingsRef.current = vocalSettings;
    updateVocalChainRef.current(vocalSettings);
  }, [vocalSettings]);

  useLayoutEffect(() => {
    selectedMicrophoneRef.current = selectedMicrophoneId;
  }, [selectedMicrophoneId]);

  useLayoutEffect(() => {
    const previous = gatesRef.current;
    const accountChanged = previous.identityKey !== identityKey;
    const performanceChanged = previous.performanceId !== performanceId;
    gatesRef.current = { receiveVoice, allowMicrophone, identityKey, performanceId };
    if (allowMicrophone && !previous.allowMicrophone)
      setMicrophoneStoppedOnLeave(false);
    if (
      accountChanged ||
      performanceChanged ||
      (previous.allowMicrophone && !allowMicrophone)
    ) {
      const stoppedCapture = stopMicrophoneRef.current();
      if (!allowMicrophone && stoppedCapture) setMicrophoneStoppedOnLeave(true);
    }
    if (
      accountChanged ||
      performanceChanged ||
      previous.receiveVoice !== receiveVoice
    ) {
      updateReceivingRef.current(
        !accountChanged && !performanceChanged && receiveVoice,
      );
    }
    if (remoteAudioRef.current) remoteAudioRef.current.muted = !audible;
  }, [allowMicrophone, audible, identityKey, performanceId, receiveVoice]);

  useEffect(() => {
    setBootstrapState(null);
    if (!enabled) return;
    const controller = new AbortController();
    let retry: number | undefined;
    async function loadIdentity() {
      try {
        const response = await fetch("/api/venue/identity", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Live room identity request failed");
        const data = (await response.json()) as Bootstrap;
        if (!controller.signal.aborted) setBootstrapState({ identityKey, data });
      } catch {
        if (!controller.signal.aborted) retry = window.setTimeout(loadIdentity, 2_000);
      }
    }
    void loadIdentity();
    return () => {
      controller.abort();
      window.clearTimeout(retry);
    };
  }, [enabled, identityKey]);

  useEffect(() => {
    if (!performanceId || !bootstrap) return;
    const activePerformanceId = performanceId;
    const connectionKey = crypto.randomUUID();
    let connectionId = "";
    const lifetime = new AbortController();
    const peers = new Map<
      string,
      { connection: RTCPeerConnection; startedAt: number }
    >();
    let audiencePeer: RTCPeerConnection | null = null;
    let unwatch: (() => void) | undefined;
    let unwatchTrack: (() => void) | undefined;
    let handshakeTimer: number | undefined;
    let answering: string | null = null;
    let listenerGeneration = 0;
    let artistSender: string | null = null;
    let warmingFor: string | null = null;
    let receivedStream: MediaStream | null = null;
    let localStream: MediaStream | null = null;
    let detachInput: (() => void) | undefined;
    let localSourceStream: MediaStream | null = null;
    let vocalChain: LiveVocalChain | null = null;
    let pendingCapture: MediaStream | null = null;
    let captureGeneration = 0;
    let capturing = false;
    let joinedWire = false;
    let resumeId: string | undefined;
    let readyInFlight = false;
    let cursor = 0;
    let failures = 0;
    let pollTimer: number | undefined;
    let negotiatingUntil = 0;
    let pollRequest: AbortController | null = null;
    let relayConfigured = false;
    const rtcConfiguration: RTCConfiguration = bootstrap.iceServers.length
      ? { iceServers: [{ urls: bootstrap.iceServers }] }
      : {};

    const standby = createVoiceStandby(() => {
      try {
        return new RTCPeerConnection(rtcConfiguration);
      } catch {
        if (relayConfigured && bootstrap.iceServers.length) {
          try {
            return new RTCPeerConnection({
              iceServers: [{ urls: bootstrap.iceServers }],
            });
          } catch {
            // The browser rejected both ICE configurations.
          }
        }
        return new RTCPeerConnection();
      }
    });
    const throughput = voiceThroughput();
    let sampleIndex = 0;
    sampleRef.current = async () => {
      // Rotate through the audience without polling every peer's stats at once.
      let peer = audiencePeer?.connectionState === "connected" ? audiencePeer : null;
      let connected = peer ? 1 : 0;
      for (const { connection } of peers.values())
        if (connection.connectionState === "connected") {
          if (connected === sampleIndex || !peer) peer = connection;
          connected++;
        }
      sampleIndex = connected ? (sampleIndex + 1) % connected : 0;
      const configured: VoiceSample["configured"] = !connectionId
        ? "waiting"
        : relayConfigured
          ? "turn"
          : bootstrap?.iceServers.length
            ? "stun"
            : "direct";
      if (!peer) return { connected, configured };
      try {
        const stats = await peer.getStats();
        return {
          ...summarizeVoice(stats, isPerformer, connected),
          payloadKbps: throughput(peer, stats, isPerformer),
          configured,
        };
      } catch {
        return { connected, configured };
      }
    };
    setTransportConnected(false);
    setMicrophone("idle");
    setVoice("waiting");
    setRemoteStream(null);
    setReceivedReactions(0);
    setReactions(emptyReactions);
    setLastReaction(null);

    function canReceive() {
      return (
        !lifetime.signal.aborted &&
        !isPerformer &&
        gatesRef.current.identityKey === identityKey &&
        gatesRef.current.performanceId === activePerformanceId &&
        gatesRef.current.receiveVoice
      );
    }

    function canCapture() {
      return (
        !lifetime.signal.aborted &&
        isPerformer &&
        gatesRef.current.identityKey === identityKey &&
        gatesRef.current.performanceId === activePerformanceId &&
        gatesRef.current.allowMicrophone
      );
    }

    async function send(message: LiveSignal, leaving = false) {
      if (!connectionId || (lifetime.signal.aborted && !leaving)) return;
      const setup = !leaving && message.type !== "reaction";
      const response = await fetch("/api/showcase/live", {
        method: "POST",
        priority: setup ? "high" : "auto",
        headers: {
          "Content-Type": "application/json",
          "x-kc-voice-key": connectionKey,
        },
        body: JSON.stringify(message),
        signal: leaving
          ? AbortSignal.timeout(5_000)
          : AbortSignal.any([
              lifetime.signal,
              AbortSignal.timeout(setup ? 2000 : 5_000),
            ]),
        ...(leaving ? { keepalive: true } : {}),
      });
      if (response.status >= 400 && response.status < 500)
        throw new VoiceRejected("Live signal rejected");
      if (setup && message.type !== "leave") {
        const receipt = response.status === 201 ? await response.json() : null;
        if (!Number.isSafeInteger(receipt?.sequence) || receipt.sequence <= 0)
          throw new Error("Unconfirmed handshake");
      }
      if (!response.ok) throw new Error("Live signal failed");
    }

    // Speed up the SDP exchange briefly, without increasing idle polling or
    // duplicating a request in flight. Repeated listener heartbeats do not arm it.
    function expectReply() {
      if (lifetime.signal.aborted || !navigator.onLine || document.hidden || failures)
        return;
      const now = performance.now();
      if (now < negotiatingUntil) return;
      negotiatingUntil = now + 1800;
      if (!pollRequest) {
        window.clearTimeout(pollTimer);
        pollTimer = window.setTimeout(poll, signalInterval(false, false, 0, true));
      }
    }

    function prioritizeVoice() {
      const now = performance.now();
      // A wave of listeners must not turn a brief limit into a permanent cap.
      if (!voicePriority.current || now >= voicePriority.current + 3000)
        voicePriority.current = now + 1800;
    }

    function invalidateListener() {
      listenerGeneration++;
      readyInFlight = false;
      voicePriority.current = 0;
      negotiatingUntil = 0;
    }

    function leaveVoice() {
      invalidateListener();
      resumeId = undefined;
      standby.clear();
      if (!joinedWire) return;
      joinedWire = false;
      void send(
        { type: "leave", performanceId: activePerformanceId, senderId: connectionId },
        true,
      ).catch(() => undefined);
    }

    function closeAudiencePeer(nextState: VoiceState = "waiting") {
      window.clearTimeout(handshakeTimer);
      answering = null;
      unwatch?.();
      unwatch = undefined;
      unwatchTrack?.();
      unwatchTrack = undefined;
      const previous = audiencePeer;
      audiencePeer = null;
      artistSender = null;
      previous?.close();
      const audio = remoteAudioRef.current;
      if (audio && receivedStream && audio.srcObject === receivedStream) {
        audio.pause();
        audio.srcObject = null;
      }
      receivedStream = null;
      setRemoteStream(null);
      setVoice(nextState);
    }

    // Connection count only. A connected browser may be paused or muted.
    function updateVoiceConnections() {
      let count = 0;
      for (const { connection } of peers.values()) {
        if (connection.connectionState === "connected") count++;
      }
      setVoiceConnections(count);
    }

    function stopMicrophone() {
      const stoppedCapture = localStream !== null || capturing;
      ++captureGeneration;
      capturing = false;
      const previous = localStream;
      const previousSource = localSourceStream;
      const previousChain = vocalChain;
      const pending = pendingCapture;
      localStream = null;
      localSourceStream = null;
      vocalChain = null;
      pendingCapture = null;
      updateVocalChainRef.current = () => undefined;
      stopStream(previous);
      detachInput?.();
      detachInput = undefined;
      setHotInput(false);
      setInputInterrupted(false);
      stopStream(previousSource);
      stopStream(pending);
      void previousChain?.close().catch(() => undefined);
      for (const { connection } of peers.values()) connection.close();
      peers.clear();
      setVoiceConnections(0);
      setMicrophone("idle");
      if (stoppedCapture) leaveVoice();
      return stoppedCapture;
    }

    async function offerTo(listenerId: string) {
      const stream = localStream;
      if (!canCapture() || !stream) return;
      const existing = peers.get(listenerId);
      if (
        existing &&
        (existing.connection.connectionState === "connected" ||
          Date.now() - existing.startedAt < 6_000)
      )
        return;
      existing?.connection.close();
      prioritizeVoice();
      const connection = standby.take();
      peers.set(listenerId, { connection, startedAt: Date.now() });
      connection.addEventListener("connectionstatechange", () => {
        if (peers.get(listenerId)?.connection !== connection || lifetime.signal.aborted)
          return;
        if (
          connection.connectionState === "failed" ||
          connection.connectionState === "closed"
        ) {
          peers.delete(listenerId);
          connection.close();
        }
        updateVoiceConnections();
      });
      for (const track of stream.getTracks()) {
        const sender = connection.addTrack(track, stream);
        const parameters = sender.getParameters();
        if (!parameters.encodings?.length) parameters.encodings = [{}];
        parameters.encodings[0].maxBitrate = 128_000;
        parameters.encodings[0].priority = "high";
        void sender.setParameters(parameters).catch(() => undefined);
      }
      await connection.setLocalDescription(await connection.createOffer());
      await waitForIceGathering(connection, lifetime.signal, relayConfigured);
      if (
        !connection.localDescription ||
        !canCapture() ||
        localStream !== stream ||
        peers.get(listenerId)?.connection !== connection
      )
        return;
      const offer: LiveSignal = {
        type: "offer",
        performanceId: activePerformanceId,
        senderId: connectionId,
        targetId: listenerId,
        description: { type: "offer", sdp: connection.localDescription.sdp },
      };
      const current = () =>
        canCapture() &&
        navigator.onLine &&
        localStream === stream &&
        peers.get(listenerId)?.connection === connection &&
        !connection.remoteDescription;
      // A timed-out POST can already be committed. Keep the peer for a
      // delayed answer, or the normal stale-peer replacement on a later ready.
      expectReply();
      await publishHandshake(() => send(offer), current, lifetime.signal);
    }

    async function answerOffer(message: Extract<LiveSignal, { type: "offer" }>) {
      if (!canReceive() || message.targetId !== connectionId || receivedStream) return;
      // The first publish may have succeeded even when its receipt was lost.
      if (artistSender === message.senderId && answering === message.description.sdp)
        return;
      closeAudiencePeer("connecting");
      prioritizeVoice();
      const connection = standby.take();
      answering = message.description.sdp;
      audiencePeer = connection;
      artistSender = message.senderId;
      // A track event can precede the first packet. Do not keep a silent
      // connection forever if an answer disappears during signaling.
      const recover = () => {
        if (audiencePeer !== connection || !canReceive()) return;
        invalidateListener();
        closeAudiencePeer("connecting");
        resumeId = crypto.randomUUID();
        listenerReady();
      };
      handshakeTimer = window.setTimeout(recover, 8000);
      unwatch = watchVoiceConnection(connection, recover);
      connection.addEventListener("track", (event) => {
        if (!canReceive() || audiencePeer !== connection) return;
        const stream = event.streams[0] ?? new MediaStream([event.track]);
        event.track.addEventListener("ended", () => {
          if (audiencePeer === connection) closeAudiencePeer();
        });
        const connected = () => {
          if (audiencePeer !== connection) return;
          window.clearTimeout(handshakeTimer);
          resumeId = undefined;
          unwatchTrack?.();
          unwatchTrack = watchVoiceTrack(event.track, recover);
        };
        if (event.track.muted)
          event.track.addEventListener("unmute", connected, { once: true });
        else connected();
        receivedStream = stream;
        setRemoteStream(stream);
      });
      await connection.setRemoteDescription(message.description);
      await connection.setLocalDescription(await connection.createAnswer());
      await waitForIceGathering(connection, lifetime.signal, relayConfigured);
      if (!connection.localDescription || !canReceive() || audiencePeer !== connection)
        return;
      const answer: LiveSignal = {
        type: "answer",
        performanceId: activePerformanceId,
        senderId: connectionId,
        targetId: message.senderId,
        description: { type: "answer", sdp: connection.localDescription.sdp },
      };
      await publishHandshake(
        () => send(answer),
        () =>
          audiencePeer === connection &&
          canReceive() &&
          navigator.onLine &&
          connection.connectionState !== "connected",
        lifetime.signal,
      );
    }

    function listenerReady() {
      if (
        !canReceive() ||
        // A slow first RTCPeerConnection may outlast the ready retry interval.
        // Keep its offer until we receive media or the handshake times out.
        audiencePeer ||
        receivedStream ||
        !navigator.onLine ||
        !connectionId ||
        readyInFlight
      )
        return;
      const generation = listenerGeneration;
      const current = () =>
        generation === listenerGeneration &&
        canReceive() &&
        navigator.onLine &&
        !audiencePeer;
      const resume = resumeId;
      if (!joinedWire || resume) expectReply();
      joinedWire = true;
      readyInFlight = true;
      const ready: LiveSignal = {
        type: "listener-ready",
        performanceId: activePerformanceId,
        senderId: connectionId,
        ...(resume ? { resumeId: resume } : {}),
      };
      void publishHandshake(() => send(ready), current, lifetime.signal)
        .then(() => {
          if (generation === listenerGeneration && resumeId === resume)
            resumeId = undefined;
        })
        .catch(() => undefined)
        .finally(() => {
          if (generation === listenerGeneration) readyInFlight = false;
        });
    }

    async function handle(message: LiveSignal) {
      if (lifetime.signal.aborted || message.performanceId !== activePerformanceId)
        return;
      if (message.type === "listener-ready" && isPerformer) {
        await offerTo(message.senderId);
      } else if (message.type === "performer-ready") {
        // Keep native startup off the entry / play path. Only overlap it
        // with a new broadcast when we were already listening to the music.
        if (artistPublicId && joinedWire && canReceive() && !audiencePeer) {
          warmingFor = message.senderId;
          standby.prepare(
            () => canReceive() && !document.hidden && navigator.onLine && !audiencePeer,
          );
        }
        listenerReady();
      } else if (message.type === "offer") {
        await answerOffer(message);
      } else if (
        message.type === "answer" &&
        canCapture() &&
        message.targetId === connectionId
      ) {
        const connection = peers.get(message.senderId)?.connection;
        if (connection && !connection.remoteDescription) {
          await connection.setRemoteDescription(message.description);
        }
      } else if (message.type === "leave") {
        if (warmingFor === message.senderId) {
          warmingFor = null;
          standby.clear();
        }
        if (artistSender === message.senderId) closeAudiencePeer();
        const connection = peers.get(message.senderId)?.connection;
        if (peers.delete(message.senderId)) {
          connection?.close();
          updateVoiceConnections();
        }
      } else if (message.type === "reaction") {
        if (message.senderId === connectionId) return;
        setReceivedReactions((count) => count + 1);
        setReactions((current) => ({
          ...current,
          [message.reaction]: current[message.reaction] + 1,
        }));
        setLastReaction({
          reaction: message.reaction,
          displayName: message.displayName,
        });
      }
    }

    function consume(value: unknown) {
      const parsed = liveSignalSchema.safeParse(value);
      if (parsed.success) void handle(parsed.data).catch(() => undefined);
    }

    async function poll() {
      window.clearTimeout(pollTimer);
      if (lifetime.signal.aborted || pollRequest || !navigator.onLine) return;
      const request = new AbortController();
      pollRequest = request;
      const handshaking =
        performance.now() < negotiatingUntil || (!!localStream && peers.size === 0);
      const timeout = window.setTimeout(
        () => request.abort(),
        livePollTimeout(!!connectionId, handshaking),
      );
      try {
        const query = new URLSearchParams({
          performanceId: activePerformanceId,
          after: String(cursor),
        });
        if (connectionId) query.set("connectionId", connectionId);
        const response = await fetch(`/api/showcase/live?${query}`, {
          headers: { "x-kc-voice-key": connectionKey },
          priority: handshaking || !connectionId ? "high" : "auto",
          cache: "no-store",
          signal: request.signal,
        });
        if (lifetime.signal.aborted || pollRequest !== request) return;
        if (response.status === 403 || response.status === 404) {
          standby.clear();
          stopMicrophone();
          closeAudiencePeer();
        }
        if (!response.ok) throw new Error("Live room poll failed");
        const body = (await response.json()) as {
          connectionId: string;
          cursor: number;
          messages: unknown[];
          relay?: RTCIceServer;
        };
        if (lifetime.signal.aborted || pollRequest !== request) return;
        failures = 0;
        const firstPoll = !connectionId;
        if (firstPoll && body.relay) {
          relayConfigured = true;
          standby.clear();
          rtcConfiguration.iceServers = [
            ...(rtcConfiguration.iceServers ?? []),
            body.relay,
          ];
        }
        connectionId = body.connectionId;
        cursor = body.cursor;
        setTransportConnected(true);
        for (const value of body.messages) consume(value);
        // A performer-ready in the same batch already announced this listener.
        if (firstPoll && !joinedWire) listenerReady();
      } catch {
        if (!lifetime.signal.aborted && pollRequest === request) {
          failures = Math.min(5, failures + 1);
          setTransportConnected(false);
        }
      } finally {
        window.clearTimeout(timeout);
        if (pollRequest === request) {
          pollRequest = null;
          if (!lifetime.signal.aborted && navigator.onLine)
            pollTimer = window.setTimeout(
              poll,
              signalInterval(
                document.hidden,
                audiencePeer?.connectionState === "connected",
                failures,
                performance.now() < negotiatingUntil,
              ),
            );
        }
      }
    }

    function visible() {
      if (!document.hidden) void poll();
    }
    function online() {
      failures = 0;
      void poll();
      listenerReady();
    }

    function offline() {
      invalidateListener();
      standby.clear();
      setTransportConnected(false);
      window.clearTimeout(pollTimer);
      pollRequest?.abort();
      pollRequest = null;
      if (joinedWire && !isPerformer) resumeId = crypto.randomUUID();
      closeAudiencePeer();
      stopMicrophone();
    }

    function leavePage() {
      leaveVoice();
      offline();
    }

    startMicrophoneRef.current = async () => {
      if (
        !connectionId ||
        !canCapture() ||
        localStream ||
        capturing ||
        !navigator.onLine
      )
        return;
      if (!navigator.mediaDevices?.getUserMedia) {
        setMicrophoneError("unavailable");
        setMicrophone("error");
        return;
      }
      const reservation = ++captureGeneration;
      capturing = true;
      setMicrophoneStoppedOnLeave(false);
      prioritizeVoice();
      setMicrophone("requesting");
      setRawAudio(false);
      let captured: MediaStream | null = null;
      let captureStarted = false;
      let announcing = false;
      const marker = {
        type: "performer-ready",
        performanceId: activePerformanceId,
        senderId: connectionId,
      } as const;
      try {
        captured = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...vocalCaptureConstraints(
              vocalSettingsRef.current,
              selectedMicrophoneRef.current,
            ),
            latency: { ideal: 0.012 },
          } as MediaTrackConstraints,
          video: false,
        });
        if (!canCapture() || captureGeneration !== reservation) return;
        captureStarted = true;
        pendingCapture = captured;
        localSourceStream = captured;
        try {
          const createdChain = await createLiveVocalChain(
            captured,
            vocalSettingsRef.current,
          );
          if (!canCapture() || captureGeneration !== reservation) {
            await createdChain.close();
            return;
          }
          vocalChain = createdChain;
          createdChain.update(vocalSettingsRef.current);
          createdChain.monitor(meterRef, setHotInput);
          updateVocalChainRef.current = createdChain.update;
          localStream = createdChain.stream;
        } catch {
          // Preserve the existing raw microphone path when Web Audio is unavailable.
          setRawAudio(true);
          localStream = captured;
        }
        for (const track of localStream.getAudioTracks()) {
          track.contentHint =
            vocalSettingsRef.current.preset === "speech" ? "speech" : "music";
        }
        pendingCapture = null;
        captured = null;
        joinedWire = true;
        const ownedStream = localStream;
        for (const track of new Set([
          ...ownedStream.getTracks(),
          ...localSourceStream.getTracks(),
        ])) {
          if (track.readyState === "ended") throw new Error("Microphone disconnected");
          track.addEventListener("ended", () => {
            if (localStream === ownedStream) {
              stopMicrophone();
              setMicrophoneError("device");
              setMicrophone("error");
            }
          });
        }
        const input = localSourceStream.getAudioTracks()[0];
        if (!input) throw new Error("Microphone disconnected");
        const interrupted = () => setInputInterrupted(true);
        const resumed = () => setInputInterrupted(false);
        input.addEventListener("mute", interrupted);
        input.addEventListener("unmute", resumed);
        setInputInterrupted(input.muted);
        detachInput = () => {
          input.removeEventListener("mute", interrupted);
          input.removeEventListener("unmute", resumed);
        };
        announcing = true;
        await publishHandshake(
          () => send(marker),
          () =>
            canCapture() &&
            captureGeneration === reservation &&
            localStream === ownedStream &&
            navigator.onLine,
          lifetime.signal,
        );
        if (canCapture() && captureGeneration === reservation) {
          setMicrophone("live");
          if (!peers.size)
            standby.prepare(
              () =>
                canCapture() &&
                localStream === ownedStream &&
                !peers.size &&
                navigator.onLine,
            );
        }
      } catch (error) {
        if (canCapture() && captureGeneration === reservation) {
          stopMicrophone();
          setMicrophoneError(
            announcing
              ? "signal"
              : captureStarted
                ? "device"
                : captureMicrophoneError(error),
          );
          setMicrophone("error");
        }
      } finally {
        if (pendingCapture === captured) pendingCapture = null;
        stopStream(captured);
        if (captureGeneration === reservation) capturing = false;
      }
    };

    stopMicrophoneRef.current = stopMicrophone;
    updateReceivingRef.current = (receiving) => {
      if (receiving) listenerReady();
      else if (!isPerformer) {
        leaveVoice();
        closeAudiencePeer();
      }
    };
    sendReactionRef.current = (reaction) => {
      if (gatesRef.current.identityKey !== identityKey) return;
      const displayName = bootstrap.identity?.displayName ?? "Audience";
      setReactions((current) => ({ ...current, [reaction]: current[reaction] + 1 }));
      setLastReaction({ reaction, displayName, localPerformance: activePerformanceId });
      void send({
        type: "reaction",
        performanceId: activePerformanceId,
        senderId: connectionId,
        reaction,
        displayName,
      }).catch(() => undefined);
    };

    online();
    const listenerTimer = window.setInterval(listenerReady, 3_000);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("pagehide", leavePage);
    window.addEventListener("pageshow", online);

    return () => {
      leaveVoice();
      lifetime.abort();
      window.clearTimeout(pollTimer);
      window.clearInterval(listenerTimer);
      pollRequest?.abort();
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("pagehide", leavePage);
      window.removeEventListener("pageshow", online);
      stopMicrophone();
      closeAudiencePeer();
      sampleRef.current = null;
      startMicrophoneRef.current = async () => undefined;
      stopMicrophoneRef.current = () => false;
      updateReceivingRef.current = () => undefined;
      sendReactionRef.current = () => undefined;
      setTransportConnected(false);
    };
  }, [artistPublicId, bootstrap, identityKey, isPerformer, performanceId]);

  const enableVoice = useCallback(() => {
    const audio = remoteAudioRef.current;
    const stream = audio?.srcObject;
    if (!audio || !stream || !gatesRef.current.receiveVoice) return;
    void audio
      .play()
      .then(() => {
        if (audio.srcObject === stream && gatesRef.current.receiveVoice)
          setVoice("live");
      })
      .catch(() => {
        if (audio.srcObject === stream && gatesRef.current.receiveVoice)
          setVoice("blocked");
      });
  }, []);

  useEffect(() => {
    const audio = remoteAudioRef.current;
    if (!audio || !remoteStream || !gatesRef.current.receiveVoice) return;
    audio.srcObject = remoteStream;
    enableVoice();
    return () => {
      if (audio.srcObject === remoteStream) {
        audio.pause();
        audio.srcObject = null;
      }
    };
  }, [enableVoice, remoteStream]);

  const startMicrophone = useCallback(() => startMicrophoneRef.current(), []);
  const stopMicrophone = useCallback(() => {
    stopMicrophoneRef.current();
  }, []);
  const sendReaction = useCallback((reaction: LiveReaction) => {
    sendReactionRef.current(reaction);
  }, []);
  const applyVocalPreset = useCallback((preset: VocalPreset) => {
    edited.current = true;
    setPreferenceState("ready");
    setVocalSettings({ ...vocalPresets[preset] });
  }, []);
  const updateVocalSettings = useCallback((patch: Partial<VocalSettings>) => {
    edited.current = true;
    setPreferenceState("ready");
    setVocalSettings((current) => ({ ...current, ...patch, preset: "custom" }));
  }, []);

  return {
    rememberVocal,
    preferenceState,
    hotInput: microphone === "live" && hotInput,
    sampleVoice,
    identity: bootstrap?.identity ?? null,
    isPerformer,
    transportConnected: Boolean(transportConnected && bootstrap && performanceId),
    microphone: allowMicrophone ? microphone : ("idle" as const),
    microphoneError,
    voicePriority,
    voiceConnections: isPerformer && microphone === "live" ? voiceConnections : 0,
    inputInterrupted: microphone === "live" && inputInterrupted,
    microphoneStoppedOnLeave,
    meterRef,
    rawAudio,
    selectedMicrophoneId,
    setSelectedMicrophoneId,
    vocalSettings,
    applyVocalPreset,
    updateVocalSettings,
    voice: receiveVoice ? voice : ("waiting" as const),
    voiceStream: receiveVoice && voice === "live" ? remoteStream : null,
    reactions,
    receivedReactions,
    lastReaction,
    remoteAudioRef,
    startMicrophone,
    stopMicrophone,
    enableVoice,
    sendReaction,
  };
}

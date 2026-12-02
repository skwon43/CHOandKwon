"use client";

import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PresenceIdentity } from "../venue/presence";
import { type LiveReaction, type LiveSignal, liveSignalSchema } from "./live-signals";

type Bootstrap = {
  mode: "local" | "realtime";
  identity: PresenceIdentity | null;
  supabaseUrl?: string;
  publishableKey?: string;
  iceServers: string[];
};
type MicrophoneState = "idle" | "requesting" | "live" | "error";
type VoiceState = "waiting" | "connecting" | "live" | "blocked" | "error";
type ReactionCounts = Record<LiveReaction, number>;

const emptyReactions: ReactionCounts = { clap: 0, heart: 0, fire: 0 };

function waitForIceGathering(connection: RTCPeerConnection) {
  if (connection.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timeout = window.setTimeout(finish, 3_000);
    function finish() {
      window.clearTimeout(timeout);
      connection.removeEventListener("icegatheringstatechange", changed);
      resolve();
    }
    function changed() {
      if (connection.iceGatheringState === "complete") finish();
    }
    connection.addEventListener("icegatheringstatechange", changed);
  });
}

export function useLivePerformance(
  performanceId: string | null,
  artistPublicId: string | null,
) {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [transportConnected, setTransportConnected] = useState(false);
  const [microphone, setMicrophone] = useState<MicrophoneState>("idle");
  const [voice, setVoice] = useState<VoiceState>("waiting");
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [reactions, setReactions] = useState<ReactionCounts>(emptyReactions);
  const [lastReaction, setLastReaction] = useState<{
    reaction: LiveReaction;
    displayName: string;
  } | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const startMicrophoneRef = useRef<() => Promise<void>>(async () => undefined);
  const stopMicrophoneRef = useRef<() => void>(() => undefined);
  const sendReactionRef = useRef<(reaction: LiveReaction) => void>(() => undefined);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/venue/identity", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Live performance bootstrap failed");
        return (await response.json()) as Bootstrap;
      })
      .then(setBootstrap)
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setBootstrap({ mode: "local", identity: null, iceServers: [] });
      });
    return () => controller.abort();
  }, []);

  const isPerformer = Boolean(
    performanceId && bootstrap?.identity?.publicId === artistPublicId,
  );

  useEffect(() => {
    if (!performanceId || !bootstrap) return;
    const activePerformanceId = performanceId;
    const connectionId = crypto.randomUUID();
    const peers = new Map<string, RTCPeerConnection>();
    let audiencePeer: RTCPeerConnection | null = null;
    let channel: RealtimeChannel | null = null;
    let stopped = false;
    let cursor = 0;
    let pollTimer: number | null = null;
    let listenerTimer: number | null = null;
    const rtcConfiguration: RTCConfiguration = bootstrap.iceServers.length
      ? { iceServers: [{ urls: bootstrap.iceServers }] }
      : {};

    setTransportConnected(false);
    setMicrophone("idle");
    setVoice("waiting");
    setReactions(emptyReactions);
    setLastReaction(null);
    setRemoteStream(null);
    remoteStreamRef.current = null;

    async function send(message: LiveSignal) {
      if (stopped) return;
      if (bootstrap?.mode === "realtime" && channel) {
        const result = await channel.send({
          type: "broadcast",
          event: "signal",
          payload: message,
        });
        if (result !== "ok") throw new Error("Realtime signal failed");
        return;
      }
      const response = await fetch("/api/showcase/live", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(message),
      });
      if (!response.ok) throw new Error("Local live signal failed");
    }

    function closeAudiencePeer(nextState: VoiceState = "waiting") {
      audiencePeer?.close();
      audiencePeer = null;
      remoteStreamRef.current = null;
      setRemoteStream(null);
      setVoice(nextState);
    }

    function observeConnection(connection: RTCPeerConnection, audience: boolean) {
      connection.addEventListener("connectionstatechange", () => {
        if (connection.connectionState === "failed") {
          if (audience) closeAudiencePeer("error");
          else connection.close();
        }
      });
    }

    async function offerTo(listenerId: string) {
      const stream = localStreamRef.current;
      if (!stream || stopped) return;
      peers.get(listenerId)?.close();
      const connection = new RTCPeerConnection(rtcConfiguration);
      peers.set(listenerId, connection);
      observeConnection(connection, false);
      for (const track of stream.getTracks()) connection.addTrack(track, stream);
      await connection.setLocalDescription(await connection.createOffer());
      await waitForIceGathering(connection);
      if (!connection.localDescription) return;
      await send({
        type: "offer",
        performanceId: activePerformanceId,
        senderId: connectionId,
        targetId: listenerId,
        description: {
          type: "offer",
          sdp: connection.localDescription.sdp,
        },
      });
    }

    async function answerOffer(message: Extract<LiveSignal, { type: "offer" }>) {
      if (isPerformer || message.targetId !== connectionId) return;
      closeAudiencePeer("connecting");
      const connection = new RTCPeerConnection(rtcConfiguration);
      audiencePeer = connection;
      observeConnection(connection, true);
      connection.addEventListener("track", (event) => {
        const stream = event.streams[0] ?? new MediaStream([event.track]);
        event.track.addEventListener("ended", () => closeAudiencePeer("waiting"));
        remoteStreamRef.current = stream;
        setRemoteStream(stream);
        setVoice("live");
      });
      await connection.setRemoteDescription(message.description);
      await connection.setLocalDescription(await connection.createAnswer());
      await waitForIceGathering(connection);
      if (!connection.localDescription) return;
      await send({
        type: "answer",
        performanceId: activePerformanceId,
        senderId: connectionId,
        targetId: message.senderId,
        description: {
          type: "answer",
          sdp: connection.localDescription.sdp,
        },
      });
    }

    async function handle(message: LiveSignal) {
      if (message.performanceId !== activePerformanceId) return;
      if (message.type === "listener-ready" && isPerformer) {
        await offerTo(message.senderId);
      } else if (message.type === "offer") {
        await answerOffer(message);
      } else if (
        message.type === "answer" &&
        isPerformer &&
        message.targetId === connectionId
      ) {
        const connection = peers.get(message.senderId);
        if (connection && !connection.remoteDescription) {
          await connection.setRemoteDescription(message.description);
        }
      } else if (message.type === "leave") {
        const connection = peers.get(message.senderId);
        connection?.close();
        peers.delete(message.senderId);
      } else if (message.type === "reaction") {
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

    async function listenerReady() {
      if (isPerformer || remoteStreamRef.current) return;
      await send({
        type: "listener-ready",
        performanceId: activePerformanceId,
        senderId: connectionId,
      });
    }

    async function startLocalPolling() {
      setTransportConnected(true);
      await listenerReady().catch(() => undefined);
      async function poll() {
        if (stopped) return;
        try {
          const query = new URLSearchParams({
            performanceId: activePerformanceId,
            connectionId,
            after: String(cursor),
          });
          const response = await fetch(`/api/showcase/live?${query}`, {
            cache: "no-store",
          });
          if (!response.ok) throw new Error("Live room poll failed");
          const body = (await response.json()) as {
            cursor: number;
            messages: unknown[];
          };
          cursor = body.cursor;
          for (const value of body.messages) {
            const parsed = liveSignalSchema.safeParse(value);
            if (parsed.success) await handle(parsed.data);
          }
        } catch {
          if (!stopped) setTransportConnected(false);
        } finally {
          if (!stopped) pollTimer = window.setTimeout(poll, 500);
        }
      }
      void poll();
    }

    if (
      bootstrap.mode === "realtime" &&
      bootstrap.supabaseUrl &&
      bootstrap.publishableKey
    ) {
      const supabase = createClient(bootstrap.supabaseUrl, bootstrap.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      channel = supabase.channel(`showcase-live:${activePerformanceId}`, {
        config: { broadcast: { self: false, ack: true } },
      });
      channel
        .on("broadcast", { event: "signal" }, ({ payload }) => {
          const parsed = liveSignalSchema.safeParse(payload);
          if (parsed.success) void handle(parsed.data);
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            setTransportConnected(true);
            void listenerReady();
          } else if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            setTransportConnected(false);
          }
        });
    } else {
      void startLocalPolling();
    }

    listenerTimer = window.setInterval(() => {
      void listenerReady().catch(() => undefined);
    }, 3_000);

    startMicrophoneRef.current = async () => {
      if (!isPerformer || localStreamRef.current) return;
      setMicrophone("requesting");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        if (stopped) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        localStreamRef.current = stream;
        for (const track of stream.getTracks()) {
          track.addEventListener("ended", () => setMicrophone("idle"));
        }
        setMicrophone("live");
        await send({
          type: "performer-ready",
          performanceId: activePerformanceId,
          senderId: connectionId,
        });
      } catch {
        setMicrophone("error");
      }
    };

    stopMicrophoneRef.current = () => {
      for (const track of localStreamRef.current?.getTracks() ?? []) track.stop();
      localStreamRef.current = null;
      for (const connection of peers.values()) connection.close();
      peers.clear();
      setMicrophone("idle");
    };

    sendReactionRef.current = (reaction) => {
      const displayName = bootstrap.identity?.displayName ?? "Audience";
      setReactions((current) => ({
        ...current,
        [reaction]: current[reaction] + 1,
      }));
      setLastReaction({ reaction, displayName });
      void send({
        type: "reaction",
        performanceId: activePerformanceId,
        senderId: connectionId,
        reaction,
        displayName,
      }).catch(() => undefined);
    };

    return () => {
      void send({
        type: "leave",
        performanceId: activePerformanceId,
        senderId: connectionId,
      }).catch(() => undefined);
      stopped = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      if (listenerTimer !== null) window.clearInterval(listenerTimer);
      channel?.unsubscribe();
      stopMicrophoneRef.current();
      closeAudiencePeer("waiting");
      startMicrophoneRef.current = async () => undefined;
      stopMicrophoneRef.current = () => undefined;
      sendReactionRef.current = () => undefined;
      setTransportConnected(false);
    };
  }, [bootstrap, isPerformer, performanceId]);

  useEffect(() => {
    const audio = remoteAudioRef.current;
    if (!audio || !remoteStream) return;
    audio.srcObject = remoteStream;
    void audio.play().catch(() => setVoice("blocked"));
    return () => {
      audio.srcObject = null;
    };
  }, [remoteStream]);

  const enableVoice = useCallback(() => {
    void remoteAudioRef.current
      ?.play()
      .then(() => setVoice("live"))
      .catch(() => setVoice("blocked"));
  }, []);

  return {
    identity: bootstrap?.identity ?? null,
    isPerformer,
    transportConnected,
    microphone,
    voice,
    reactions,
    lastReaction,
    remoteAudioRef,
    startMicrophone: () => startMicrophoneRef.current(),
    stopMicrophone: () => stopMicrophoneRef.current(),
    enableVoice,
    sendReaction: (reaction: LiveReaction) => sendReactionRef.current(reaction),
  };
}

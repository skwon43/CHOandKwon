"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { roomInterval } from "./room-timing";
import type { WorldArtManifestUrl } from "./world-art-release";
import type {
  WorldBootstrap,
  WorldPose,
  WorldSeatCommand,
  WorldSnapshot,
} from "./world-contract";

import { type LiveCommand, type Program, type Style, styleValid } from "./world-show";

const endpoint = "/api/venue/world";
const movingInterval = 135;
// Moving clients still publish at the original cadence.
type Connection = "joining" | "connected" | "reconnecting" | "replaced";

export function useWorldPresence(assetManifest: WorldArtManifestUrl) {
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null);
  const [connection, setConnection] = useState<Connection>("joining");
  const [activeConnectionId, setActiveConnectionId] = useState<string | null>(null);
  const pendingStyle = useRef<Style | null>(null);
  const programRef = useRef<{ performanceId: string; plan: Program } | null>(null);
  const pendingShow = useRef<{ performanceId: string; action: LiveCommand } | null>(
    null,
  );
  const incomingPose = useRef<WorldPose | null>(null);
  const [seatPending, setSeatPending] = useState(false);
  const pendingSeat = useRef<WorldSeatCommand | null>(null);
  const seatEngaged = useRef(false);
  const consent = useRef<boolean | null>(null);
  const gesture = useRef(false);
  const encore = useRef<string | null>(null);
  const cheer = useRef<string | null>(null);
  const schedule = useRef<(delay?: number) => void>(() => {});

  useEffect(() => {
    const connectionId = crypto.randomUUID();
    const abort = new AbortController();
    let timer: number | undefined;
    let scheduledAt = Infinity;
    let refresh: number | undefined;
    let client: SupabaseClient | undefined;
    let joined = false;
    let busy = false;
    let reloadPending = false;
    let lastSent = 0;
    let channelToken = "";
    let seatTransition = false;
    let alone = false;
    let full = false,
      quietRounds = 0;
    let previous: WorldSnapshot | undefined;
    let failures = 0;
    let current: AbortController | undefined;

    function clearSeatRequest() {
      if (!pendingSeat.current) return;
      pendingSeat.current = null;
      setSeatPending(false);
    }

    function reloadForReleaseChange() {
      if (reloadPending) return;
      reloadPending = true;
      window.location.reload();
    }

    async function requestBootstrap() {
      const response = await fetch(endpoint, {
        cache: "no-store",
        signal: abort.signal,
      });
      if (!response.ok) return;
      const bootstrap = (await response.json()) as WorldBootstrap;
      if (bootstrap.assetManifest !== assetManifest) {
        reloadForReleaseChange();
        return;
      }
      const { realtime } = bootstrap;
      if (!realtime || abort.signal.aborted) return;
      channelToken = realtime.token;
      if (client) {
        await client.realtime.setAuth(channelToken);
        return;
      }
      client = createClient(realtime.url, realtime.publishableKey, {
        accessToken: async () => channelToken,
      });
      client
        .channel(realtime.topic, {
          config: { private: true, broadcast: { self: false } },
        })
        .on("broadcast", { event: "changed" }, () => {
          if (!document.hidden && !full) arm(movingInterval);
        })
        .subscribe();
      refresh = window.setInterval(() => {
        void requestBootstrap().catch(() => {});
      }, 600_000);
    }

    function arm(delay = movingInterval) {
      if (abort.signal.aborted || busy || reloadPending || !navigator.onLine) return;
      const now = performance.now();
      const at = Math.max(
        now + delay,
        lastSent + movingInterval,
        failures ? lastSent + roomInterval(false, false, failures) : 0,
      );
      if (at >= scheduledAt) return;
      window.clearTimeout(timer);
      scheduledAt = at;
      timer = window.setTimeout(() => {
        scheduledAt = Infinity;
        void tick();
      }, at - now);
    }

    function leave() {
      if (!joined) return;
      void fetch(endpoint, {
        method: "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          "X-World-Asset-Manifest": assetManifest,
        },
        body: JSON.stringify({ type: "leave", connectionId }),
      }).catch(() => {});
    }

    async function tick() {
      if (busy || abort.signal.aborted || !navigator.onLine) return;
      busy = true;
      const pose = incomingPose.current;
      const style = pendingStyle.current;
      const program = programRef.current;
      const command = pendingShow.current;
      const encoreFor = encore.current;
      const cheerFor = cheer.current;
      const consentChange = consent.current;
      const gestureRequested = gesture.current;
      const seatRequested = pendingSeat.current;
      const message = !joined
        ? { type: "join" as const }
        : seatRequested
          ? seatRequested
          : consentChange !== null
            ? { type: "consent" as const, consent: consentChange }
            : gestureRequested
              ? { type: "gesture" as const }
              : {
                  type: "sync" as const,
                  ...(style ? { style } : {}),
                  ...(command ? { command } : {}),
                  ...(encoreFor ? { encoreFor } : {}),
                  ...(cheerFor ? { cheerFor } : {}),
                  ...(program ? { program } : {}),
                  ...(pose
                    ? {
                        pose: {
                          x: pose.x,
                          y: pose.y,
                          heading: pose.heading,
                          clip: pose.clip,
                          dance: pose.dance ?? null,
                        },
                      }
                    : {}),
                };
      lastSent = performance.now();
      current = new AbortController();
      const request = current;
      const timeout = window.setTimeout(() => request.abort(), 4000);
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          cache: "no-store",
          signal: request.signal,
          headers: {
            "Content-Type": "application/json",
            "X-World-Asset-Manifest": assetManifest,
          },
          body: JSON.stringify({ connectionId, ...message }),
        });
        if (response.status === 409) {
          reloadForReleaseChange();
          return;
        }
        if (!response.ok) throw new Error(`World session ${response.status}`);
        const next = (await response.json()) as WorldSnapshot;
        if (abort.signal.aborted) return;
        if (message.type === "sync" && next.active && style === pendingStyle.current)
          pendingStyle.current = null;
        if (!next.active || message.type === "join") {
          encore.current = null;
          cheer.current = null;
          pendingShow.current = null;
          programRef.current = null;
          pendingStyle.current = null;
          if (next.active && !next.guests.find((g) => g.id === next.selfId)?.style) {
            try {
              const saved = JSON.parse(
                localStorage.getItem(`kc-style:${next.selfId}`) ?? "null",
              );
              if (styleValid(saved))
                pendingStyle.current = {
                  outfit: saved.outfit,
                  tone: saved.tone,
                  hair: saved.hair,
                  shape: saved.shape,
                  cut: saved.cut,
                };
            } catch {
              /* Private storage may be disabled. */
            }
          }
        }
        if (
          next.active &&
          message.type === "sync" &&
          message.style &&
          pendingStyle.current === null
        ) {
          try {
            localStorage.removeItem(`kc-style:${next.selfId}`);
          } catch {
            /* Storage disabled. */
          }
        }
        failures = 0;
        full = !!next.full;
        const last = previous;
        quietRounds =
          next.active &&
          last?.active &&
          !next.crowd &&
          !next.desk &&
          !next.gesture &&
          !pose &&
          next.guests.length === last.guests.length &&
          next.guests.every(
            (guest, i) =>
              guest.id === last.guests[i].id &&
              guest.sequence === last.guests[i].sequence,
          )
            ? Math.min(18, quietRounds + 1)
            : 0;
        previous = next;
        alone = next.active && next.guests.length === 1;
        const stillPresent = next.guests.some(({ id }) => id === next.selfId);
        joined = next.active || stillPresent;
        if (message.type === "consent" && consent.current === consentChange)
          consent.current = null;
        if (message.type === "gesture") gesture.current = false;
        if (message.type === "sync" && incomingPose.current === pose)
          incomingPose.current = null;
        const ownSeat = next.active
          ? next.guests.find(({ id }) => id === next.selfId)?.seat
          : undefined;
        seatEngaged.current = !!ownSeat;
        seatTransition = ownSeat?.phase === "sitting" || ownSeat?.phase === "standing";
        if (message === seatRequested || !next.active) clearSeatRequest();
        if (!next.active || ownSeat) incomingPose.current = null;
        if (ownSeat) gesture.current = false;
        setSnapshot({ ...next, awaitingPose: incomingPose.current !== null });
        setActiveConnectionId(next.active ? connectionId : null);
        setConnection(
          next.active ? "connected" : stillPresent ? "replaced" : "reconnecting",
        );
      } catch {
        failures = Math.min(5, failures + 1);
        if (!abort.signal.aborted) setConnection("reconnecting");
        if (message.type === "gesture") gesture.current = false;
        // A lost response may hide a committed action. Reconcile with the next sync.
        if (!abort.signal.aborted && message === seatRequested) clearSeatRequest();
      } finally {
        if (message.type === "sync" && encore.current === encoreFor)
          encore.current = null;
        if (message.type === "sync" && cheer.current === cheerFor) cheer.current = null;
        if (message.type === "sync" && program === programRef.current)
          programRef.current = null;
        if (message.type === "sync" && command === pendingShow.current)
          pendingShow.current = null;
        window.clearTimeout(timeout);
        current = undefined;
        busy = false;
        const pending =
          encore.current ||
          cheer.current ||
          programRef.current ||
          pendingShow.current ||
          pendingStyle.current ||
          incomingPose.current ||
          pendingSeat.current ||
          seatTransition ||
          gesture.current ||
          consent.current !== null;
        arm(
          full && !failures
            ? document.hidden
              ? 15000
              : 5000
            : pending && !failures
              ? movingInterval
              : roomInterval(document.hidden, alone, failures, quietRounds),
        );
      }
    }

    function online() {
      failures = 0;
      arm(0);
    }
    function visible() {
      if (!document.hidden) arm(0);
    }
    function offline() {
      window.clearTimeout(timer);
      scheduledAt = Infinity;
      current?.abort();
      setConnection("reconnecting");
    }
    document.addEventListener("visibilitychange", visible);
    schedule.current = arm;
    void requestBootstrap().catch(() => {});
    void tick();
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("pagehide", leave);
    return () => {
      leave();
      document.removeEventListener("visibilitychange", visible);
      abort.abort();
      current?.abort();
      window.clearTimeout(timer);
      window.clearInterval(refresh);
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("pagehide", leave);
      void client?.removeAllChannels();
      schedule.current = () => {};
    };
  }, [assetManifest]);

  const publishPose = useCallback((pose: WorldPose) => {
    if (pendingSeat.current || seatEngaged.current) return;
    const alreadyPending = !!incomingPose.current;
    incomingPose.current = pose;
    if (!alreadyPending) schedule.current();
  }, []);
  const publishConsent = useCallback((value: boolean) => {
    consent.current = value;
    schedule.current();
  }, []);
  const publishCheer = useCallback((id: string) => {
    cheer.current = id;
    schedule.current();
  }, []);
  const publishGesture = useCallback(() => {
    if (pendingSeat.current || seatEngaged.current) return;
    gesture.current = true;
    schedule.current();
  }, []);
  const publishSeat = useCallback((command: WorldSeatCommand) => {
    if (pendingSeat.current) return;
    incomingPose.current = null;
    pendingSeat.current = command;
    setSeatPending(true);
    schedule.current();
  }, []);
  return {
    snapshot,
    connection,
    activeConnectionId: connection === "connected" ? activeConnectionId : null,
    changeStyle(style: Style) {
      if (!snapshot?.active || !styleValid(style)) return;
      pendingStyle.current = style;
      try {
        localStorage.setItem(`kc-style:${snapshot.selfId}`, JSON.stringify(style));
      } catch {
        /* Session only. */
      }
      schedule.current(0);
    },
    publishProgram(performanceId: string, plan: Program) {
      if (connection !== "connected" || !snapshot?.active) return;
      programRef.current = { performanceId, plan };
      schedule.current(0);
    },
    directShow(performanceId: string, action: LiveCommand) {
      if (connection !== "connected" || !snapshot?.active) return;
      pendingShow.current = { performanceId, action };
      schedule.current(0);
    },
    publishPose,
    publishConsent,
    publishGesture,
    requestEncore: (id: string) => {
      encore.current = id;
      schedule.current();
    },
    publishCheer,
    publishSeat,
    seatPending,
  };
}

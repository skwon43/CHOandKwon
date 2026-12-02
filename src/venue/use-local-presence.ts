"use client";

import { useEffect, useRef, useState } from "react";
import {
  clampPosition,
  type Position,
  type PresenceMessage,
  type PresenceSnapshot,
} from "./presence";

const endpoint = "/api/venue/presence";
const updateIntervalMs = 400;
const requestTimeoutMs = 1_200;

export function useLocalPresence(enabled: boolean) {
  const lastPosition = useRef<Position | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [snapshot, setSnapshot] = useState<PresenceSnapshot | null>(null);
  const [connection, setConnection] = useState<
    "joining" | "connected" | "reconnecting"
  >("joining");

  useEffect(() => {
    if (!enabled) return;
    lastPosition.current = null;
    setPosition(null);
    setSnapshot(null);
    setConnection("joining");
    const key = crypto.randomUUID();
    let active = true;
    let request: AbortController | null = null;

    function sendLeave() {
      const message: PresenceMessage = { type: "leave", key };
      navigator.sendBeacon(
        endpoint,
        new Blob([JSON.stringify(message)], { type: "application/json" }),
      );
    }

    function reconnect() {
      setConnection("reconnecting");
      setSnapshot(null);
    }

    function goOffline() {
      request?.abort();
      request = null;
      reconnect();
    }

    async function sync() {
      if (!active || request || !navigator.onLine) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), requestTimeoutMs);
      const currentPosition = lastPosition.current;
      const message: PresenceMessage = currentPosition
        ? { type: "sync", key, position: currentPosition }
        : { type: "sync", key };

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(message),
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Presence update failed");
        const next: PresenceSnapshot = await response.json();
        if (!active) {
          sendLeave();
          return;
        }
        if (request !== controller) return;
        if (!lastPosition.current) {
          const guest = next.guests.find((entry) => entry.id === next.selfId);
          if (!guest) throw new Error("Presence response omitted the local guest");
          lastPosition.current = { x: guest.x, z: guest.z };
          setPosition(lastPosition.current);
        }
        setSnapshot(next);
        setConnection("connected");
      } catch {
        if (active && request === controller) reconnect();
      } finally {
        window.clearTimeout(timeout);
        if (request === controller) request = null;
      }
    }

    function leave() {
      active = false;
      sendLeave();
    }

    function returnToPage(event: PageTransitionEvent) {
      if (!event.persisted) return;
      active = true;
      reconnect();
      void sync();
    }

    void sync();
    if (!navigator.onLine) goOffline();
    const timer = window.setInterval(sync, updateIntervalMs);
    window.addEventListener("online", sync);
    window.addEventListener("offline", goOffline);
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", returnToPage);
    document.addEventListener("visibilitychange", sync);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", returnToPage);
      document.removeEventListener("visibilitychange", sync);
      leave();
    };
  }, [enabled]);

  function move(dx: number, dz: number) {
    if (!enabled || !lastPosition.current || connection !== "connected") return;
    const { x, z } = lastPosition.current;
    const next = clampPosition({ x: x + dx, z: z + dz });
    lastPosition.current = next;
    setPosition(next);
  }

  return { connection, snapshot, position, move };
}

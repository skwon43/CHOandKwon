"use client";

import { useEffect, useMemo, useState } from "react";
import type { PresenceIdentity } from "./presence";
import { useLocalPresence } from "./use-local-presence";
import {
  type RealtimePresenceConfiguration,
  useRealtimePresence,
} from "./use-realtime-presence";

type PresenceBootstrap =
  | { mode: "local"; identity: PresenceIdentity | null }
  | {
      mode: "realtime";
      identity: PresenceIdentity | null;
      supabaseUrl: string;
      publishableKey: string;
    };

export function usePresence() {
  const [bootstrap, setBootstrap] = useState<PresenceBootstrap | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/venue/identity", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Presence bootstrap failed");
        return (await response.json()) as PresenceBootstrap;
      })
      .then(setBootstrap)
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setBootstrap({ mode: "local", identity: null });
      });
    return () => controller.abort();
  }, []);

  const realtimeConfiguration: RealtimePresenceConfiguration | null = useMemo(
    () =>
      bootstrap?.mode === "realtime"
        ? {
            url: bootstrap.supabaseUrl,
            publishableKey: bootstrap.publishableKey,
            identity: bootstrap.identity,
          }
        : null,
    [bootstrap],
  );
  const local = useLocalPresence(bootstrap?.mode === "local");
  const realtime = useRealtimePresence(realtimeConfiguration);

  if (bootstrap?.mode === "local") return local;
  if (bootstrap?.mode === "realtime") return realtime;
  return {
    connection: "joining" as const,
    snapshot: null,
    position: null,
    move: (_dx: number, _dz: number) => undefined,
  };
}

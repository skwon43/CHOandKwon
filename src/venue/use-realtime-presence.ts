"use client";

import {
  createClient,
  type RealtimeChannel,
  type SupabaseClient,
} from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  avatarColors,
  clampPosition,
  type Guest,
  type Position,
  type PresenceIdentity,
  type PresenceSnapshot,
} from "./presence";

export type RealtimePresenceConfiguration = {
  url: string;
  publishableKey: string;
  identity: PresenceIdentity | null;
};

type WireGuest = Guest & { connectionKey: string };

function hash(value: string) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

function initialGuest(
  connectionKey: string,
  identity: PresenceIdentity | null,
): WireGuest {
  const id = identity?.publicId ?? `guest-${connectionKey.slice(0, 12)}`;
  const seed = hash(id);
  return {
    connectionKey,
    id,
    displayName: identity?.displayName ?? null,
    authenticated: Boolean(identity),
    colorIndex: seed % avatarColors.length,
    x: ((seed % 11) - 5) * 0.68,
    z: 0.2 + (Math.floor(seed / 11) % 6) * 0.84,
  };
}

function parseWireGuest(value: unknown): WireGuest | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<WireGuest>;
  if (
    typeof candidate.connectionKey !== "string" ||
    typeof candidate.id !== "string" ||
    candidate.id.length > 128 ||
    (candidate.displayName !== null && typeof candidate.displayName !== "string") ||
    (typeof candidate.displayName === "string" && candidate.displayName.length > 80) ||
    typeof candidate.authenticated !== "boolean" ||
    !Number.isInteger(candidate.colorIndex) ||
    (candidate.colorIndex ?? -1) < 0 ||
    (candidate.colorIndex ?? avatarColors.length) >= avatarColors.length ||
    typeof candidate.x !== "number" ||
    typeof candidate.z !== "number" ||
    !Number.isFinite(candidate.x) ||
    !Number.isFinite(candidate.z)
  ) {
    return null;
  }
  return {
    connectionKey: candidate.connectionKey,
    id: candidate.id,
    displayName: candidate.displayName ?? null,
    authenticated: candidate.authenticated,
    colorIndex: candidate.colorIndex as number,
    ...clampPosition({ x: candidate.x, z: candidate.z }),
  };
}

export function useRealtimePresence(
  configuration: RealtimePresenceConfiguration | null,
) {
  const [position, setPosition] = useState<Position | null>(null);
  const [snapshot, setSnapshot] = useState<PresenceSnapshot | null>(null);
  const [connection, setConnection] = useState<
    "joining" | "connected" | "reconnecting"
  >("joining");
  const channelRef = useRef<RealtimeChannel | null>(null);
  const clientRef = useRef<SupabaseClient | null>(null);
  const selfRef = useRef<WireGuest | null>(null);
  const guestsRef = useRef(new Map<string, WireGuest>());
  const presenceTimer = useRef<number | null>(null);

  const publishSnapshot = useCallback(() => {
    const self = selfRef.current;
    if (!self) return;
    const deduplicated = new Map<string, Guest>();
    for (const guest of guestsRef.current.values()) {
      deduplicated.set(guest.id, {
        id: guest.id,
        displayName: guest.displayName,
        authenticated: guest.authenticated,
        colorIndex: guest.colorIndex,
        x: guest.x,
        z: guest.z,
      });
    }
    deduplicated.set(self.id, {
      id: self.id,
      displayName: self.displayName,
      authenticated: self.authenticated,
      colorIndex: self.colorIndex,
      x: self.x,
      z: self.z,
    });
    setSnapshot({ selfId: self.id, guests: Array.from(deduplicated.values()) });
  }, []);

  useEffect(() => {
    if (!configuration) return;
    setConnection("joining");
    setSnapshot(null);
    const connectionKey = crypto.randomUUID();
    const self = initialGuest(connectionKey, configuration.identity);
    selfRef.current = self;
    guestsRef.current = new Map([[connectionKey, self]]);
    setPosition({ x: self.x, z: self.z });
    let active = true;
    const client = createClient(configuration.url, configuration.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    clientRef.current = client;
    const channel = client.channel("venue:lobby", {
      config: {
        presence: { key: connectionKey },
        broadcast: { self: false, ack: false },
      },
    });
    channelRef.current = channel;

    function rebuildFromPresence() {
      const next = new Map<string, WireGuest>();
      const state = channel.presenceState() as Record<string, unknown[]>;
      for (const entries of Object.values(state)) {
        for (const entry of entries) {
          const guest = parseWireGuest(entry);
          if (guest) next.set(guest.connectionKey, guest);
        }
      }
      if (selfRef.current) next.set(connectionKey, selfRef.current);
      guestsRef.current = next;
      publishSnapshot();
    }

    channel
      .on("presence", { event: "sync" }, rebuildFromPresence)
      .on("broadcast", { event: "move" }, ({ payload }) => {
        const guest = parseWireGuest(payload);
        if (!guest || guest.connectionKey === connectionKey) return;
        guestsRef.current.set(guest.connectionKey, guest);
        publishSnapshot();
      })
      .subscribe(async (status) => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          const currentSelf = selfRef.current;
          if (currentSelf) await channel.track(currentSelf);
          setConnection("connected");
          publishSnapshot();
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          setConnection("reconnecting");
        }
      });

    function offline() {
      setConnection("reconnecting");
    }
    window.addEventListener("offline", offline);
    return () => {
      active = false;
      window.removeEventListener("offline", offline);
      if (presenceTimer.current !== null) window.clearTimeout(presenceTimer.current);
      presenceTimer.current = null;
      void channel.untrack();
      void client.removeChannel(channel);
      if (channelRef.current === channel) channelRef.current = null;
      if (clientRef.current === client) clientRef.current = null;
      selfRef.current = null;
      guestsRef.current.clear();
    };
  }, [configuration, publishSnapshot]);

  function move(dx: number, dz: number) {
    const channel = channelRef.current;
    const self = selfRef.current;
    if (!configuration || !channel || !self || connection !== "connected") return;
    const nextPosition = clampPosition({ x: self.x + dx, z: self.z + dz });
    const next = { ...self, ...nextPosition };
    selfRef.current = next;
    guestsRef.current.set(next.connectionKey, next);
    setPosition(nextPosition);
    publishSnapshot();
    void channel.send({ type: "broadcast", event: "move", payload: next });
    if (presenceTimer.current === null) {
      presenceTimer.current = window.setTimeout(() => {
        presenceTimer.current = null;
        const current = selfRef.current;
        if (current) void channel.track(current);
      }, 1_000);
    }
  }

  return { connection, snapshot, position, move };
}

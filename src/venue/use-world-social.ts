"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  WorldSocialMessage,
  WorldSocialMessagePage,
  WorldSocialRelation,
  WorldSocialRelationAction,
  WorldSocialSnapshot,
  WorldSocialSummary,
} from "./world-social-contract";

const resource = "/api/venue/world/social";
const messagesResource = `${resource}/messages`;
const summaryInterval = 15_000;
const messageInterval = 3_000;

type LoadStatus = "loading" | "ready" | "error";

function read(url: string, signal: AbortSignal, etag?: string) {
  return fetch(url, {
    cache: "no-store",
    headers: etag ? { "If-None-Match": etag } : undefined,
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
}

function post(url: string, payload: object, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(10_000);
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify(payload),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
}

type RelationMutation =
  | { action: WorldSocialRelationAction; peerId: string }
  | { action: "share-venue"; enabled: boolean };

export function useWorldSocial(
  selfId: string | undefined,
  seeLists: boolean,
  peerId?: string,
) {
  const [summary, setSummary] = useState<WorldSocialSummary>();
  const [people, setPeople] = useState<WorldSocialSnapshot>();
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [peerRelation, setPeerRelation] = useState<{
    id: string;
    relation?: WorldSocialRelation;
    failed?: boolean;
  }>();
  const [mutationFailed, setMutationFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const wakeSummary = useRef<(() => void) | null>(null);
  const wakeRelationship = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!selfId) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    let polling = false;
    let requested = false;
    let etag: string | undefined;

    function schedule(delay: number) {
      window.clearTimeout(timer);
      if (!signal.aborted) timer = window.setTimeout(() => void poll(), delay);
    }

    async function poll() {
      if (polling || signal.aborted) return;
      polling = true;
      requested = false;
      try {
        const response = await read(
          resource + (seeLists ? "" : "?summary=1"),
          signal,
          etag,
        );
        if (response.status === 304) return;
        if (!response.ok) throw new Error("Social state unavailable");
        const result = (await response.json()) as WorldSocialSnapshot;
        if (signal.aborted) return;
        etag = response.headers.get("ETag") ?? undefined;
        setSummary(result);
        if (seeLists) setPeople(result);
        setStatus("ready");
      } catch {
        if (!signal.aborted) setStatus("error");
      } finally {
        polling = false;
        schedule(
          requested ? 0 : document.hidden ? summaryInterval * 3 : summaryInterval,
        );
      }
    }

    function wake() {
      requested = true;
      if (!polling) schedule(0);
    }

    function onVisible() {
      if (!document.hidden) wake();
    }

    wakeSummary.current = wake;
    void poll();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", onVisible);
      wakeSummary.current = null;
    };
  }, [selfId, seeLists]);

  useEffect(() => {
    if (!selfId || !peerId) return;
    const controller = new AbortController();
    const { signal } = controller;
    const url = `${resource}?peer=${encodeURIComponent(peerId)}`;
    let timer: number | undefined;
    let polling = false;
    let requested = false;

    async function poll() {
      if (polling || signal.aborted) return;
      polling = true;
      requested = false;
      let delay = summaryInterval;
      try {
        const response = await read(url, signal);
        if (!response.ok) throw new Error("Relationship unavailable");
        const { relation } = (await response.json()) as {
          relation: WorldSocialRelation;
        };
        if (!signal.aborted && peerId) setPeerRelation({ id: peerId, relation });
      } catch {
        if (!signal.aborted && peerId) {
          setPeerRelation((current) => ({
            id: peerId,
            relation: current?.id === peerId ? current.relation : undefined,
            failed: true,
          }));
          delay = 2_500;
        }
      } finally {
        polling = false;
        if (!signal.aborted)
          timer = window.setTimeout(() => void poll(), requested ? 0 : delay);
      }
    }

    function wake() {
      requested = true;
      window.clearTimeout(timer);
      if (!polling) void poll();
    }

    wakeRelationship.current = wake;
    void poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      wakeRelationship.current = null;
    };
  }, [selfId, peerId]);

  const refresh = useCallback(() => {
    wakeSummary.current?.();
    wakeRelationship.current?.();
  }, []);

  async function mutate(payload: RelationMutation) {
    if (!selfId || busy.current) return false;
    busy.current = true;
    setPending(true);
    setMutationFailed(false);
    try {
      const response = await post(resource, payload);
      if (!response.ok) throw new Error("Relationship action rejected");
      const result = (await response.json()) as
        | { relation: WorldSocialRelation }
        | { shareVenue: boolean };
      if ("peerId" in payload && "relation" in result) {
        setPeerRelation({ id: payload.peerId, relation: result.relation });
      }
      if ("shareVenue" in result) {
        setPeople(
          (current) => current && { ...current, shareVenue: result.shareVenue },
        );
      }
      return true;
    } catch {
      setMutationFailed(true);
      return false;
    } finally {
      busy.current = false;
      setPending(false);
      refresh();
    }
  }

  return {
    summary,
    people,
    status,
    pending,
    mutationFailed,
    relation: peerRelation?.id === peerId ? peerRelation?.relation : undefined,
    relationFailed: peerRelation?.id === peerId && Boolean(peerRelation?.failed),
    refresh,
    mutate,
  };
}

function mergeMessages(previous: WorldSocialMessage[], next: WorldSocialMessage[]) {
  if (next.length === 0) return previous;
  const unique = new Map(previous.map((message) => [message.id, message]));
  for (const message of next) unique.set(message.id, message);
  return [...unique.values()].sort((left, right) => left.id - right.id);
}

type Conversation = {
  peerId: string;
  messages: WorldSocialMessage[];
  status: LoadStatus;
  hasOlder: boolean;
};

export function useWorldDirectMessages(
  selfId: string | undefined,
  peerId: string | undefined,
  minimized: boolean,
  allowed: boolean,
  refresh: () => void,
) {
  const [thread, setThread] = useState<Conversation>();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const session = useRef<AbortController | null>(null);
  const wakeThread = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!selfId || !peerId || minimized || !allowed) return;
    const controller = new AbortController();
    session.current = controller;
    const { signal } = controller;
    const endpoint = `${messagesResource}?peer=${encodeURIComponent(peerId)}`;
    let timer: number | undefined;
    let polling = false;
    let after: number | null = null;
    let acknowledged = 0;
    let newestIncoming = 0;

    async function poll() {
      if (polling || signal.aborted || !peerId) return;
      if (document.hidden) {
        timer = window.setTimeout(() => void poll(), summaryInterval);
        return;
      }
      polling = true;
      let delay = messageInterval;
      try {
        const firstPage = after === null;
        const url = firstPage ? endpoint : `${endpoint}&after=${after}`;
        const response = await read(url, signal);
        if (!response.ok) {
          if (response.status === 403 || response.status === 404) {
            if (!signal.aborted) {
              setThread({ peerId, messages: [], status: "error", hasOlder: false });
              refresh();
              delay = summaryInterval;
            }
            return;
          }
          throw new Error("Conversation unavailable");
        }
        const page = (await response.json()) as WorldSocialMessagePage;
        if (signal.aborted) return;
        after = page.messages.at(-1)?.id ?? after ?? 0;
        for (const message of page.messages)
          if (message.senderId !== selfId)
            newestIncoming = Math.max(newestIncoming, message.id);
        setThread((previous) => ({
          peerId,
          messages: mergeMessages(
            previous?.peerId === peerId ? previous.messages : [],
            page.messages,
          ),
          status: "ready",
          hasOlder: firstPage
            ? page.hasMore
            : previous?.peerId === peerId && previous.hasOlder,
        }));
        if (!firstPage && page.hasMore && page.messages.length) delay = 0;
        if (newestIncoming > acknowledged && !document.hidden) {
          const result = await post(
            messagesResource,
            { action: "read", peerId, throughId: newestIncoming },
            signal,
          );
          if (result.ok && !signal.aborted) {
            acknowledged = newestIncoming;
            refresh();
          }
        }
      } catch {
        if (!signal.aborted) {
          setThread((current) =>
            current?.peerId === peerId
              ? { ...current, status: "error" }
              : { peerId, messages: [], status: "error", hasOlder: false },
          );
          delay = summaryInterval;
        }
      } finally {
        polling = false;
        if (!signal.aborted) timer = window.setTimeout(() => void poll(), delay);
      }
    }

    function wake() {
      if (polling || document.hidden || signal.aborted) return;
      window.clearTimeout(timer);
      void poll();
    }

    wakeThread.current = wake;
    void poll();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      controller.abort();
      session.current = null;
      wakeThread.current = null;
      window.clearTimeout(timer);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      setLoadingOlder(false);
    };
  }, [selfId, peerId, minimized, allowed, refresh]);

  const visible = allowed && thread?.peerId === peerId ? thread : undefined;

  async function loadOlder() {
    const signal = session.current?.signal;
    const before = visible?.messages[0]?.id;
    if (!peerId || !before || !signal || loadingOlder) return false;
    setLoadingOlder(true);
    try {
      const query = new URLSearchParams({ peer: peerId, before: String(before) });
      const response = await read(`${messagesResource}?${query.toString()}`, signal);
      if (!response.ok || signal.aborted) return false;
      const page = (await response.json()) as WorldSocialMessagePage;
      if (signal.aborted) return false;
      setThread((current) =>
        current?.peerId === peerId
          ? {
              ...current,
              hasOlder: page.hasMore,
              messages: mergeMessages(current.messages, page.messages),
            }
          : current,
      );
      return true;
    } catch {
      return false;
    } finally {
      if (!signal.aborted) setLoadingOlder(false);
    }
  }

  async function send(text: string, clientId: string): Promise<boolean | "cooldown"> {
    const signal = session.current?.signal;
    if (!peerId || !signal || !allowed) return false;
    try {
      const response = await post(
        messagesResource,
        { action: "send", peerId, text, clientId },
        signal,
      );
      if (response.status === 429) return "cooldown";
      if (!response.ok) {
        if (response.status === 403 || response.status === 404) {
          setThread({ peerId, messages: [], status: "error", hasOlder: false });
          refresh();
        }
        return false;
      }
      const { message } = (await response.json()) as { message: WorldSocialMessage };
      if (signal.aborted) return false;
      setThread((current) => ({
        peerId,
        messages: mergeMessages(current?.peerId === peerId ? current.messages : [], [
          message,
        ]),
        status: "ready",
        hasOlder: current?.peerId === peerId ? current.hasOlder : false,
      }));
      return true;
    } catch {
      return false;
    }
  }

  return {
    messages: visible?.messages ?? [],
    status: (peerId && !allowed
      ? "error"
      : (visible?.status ?? "loading")) as LoadStatus,
    hasOlder: visible?.hasOlder ?? false,
    loadingOlder,
    loadOlder,
    send,
    retry: () => wakeThread.current?.(),
  };
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WorldAvatarChatBubble } from "./world-avatar-chat";
import {
  WORLD_CHAT_CONNECTION_HEADER,
  type WorldChatMessage,
  type WorldChatPage,
  worldChatPollDelay,
} from "./world-chat-contract";

const endpoint = "/api/venue/world/chat";
const bubbleLifetime = 5000;

type ChatResponse = { message: WorldChatMessage; serverTime: number };
type ChatDraft = { clientId: string; text: string };
type ChatStatus = "connecting" | "ready" | "reconnecting";
export type ChatSendResult = "sent" | "cooldown" | "failed";

function chatFetch(
  connectionId: string,
  query: string,
  signal: AbortSignal,
  payload?: { clientId: string; text: string },
) {
  const headers = new Headers({ [WORLD_CHAT_CONNECTION_HEADER]: connectionId });
  if (payload) headers.set("Content-Type", "application/json");
  if (query.startsWith("?after=")) headers.set("Prefer", "return=minimal");
  return fetch(endpoint + query, {
    cache: "no-store",
    headers,
    method: payload ? "POST" : "GET",
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
}

export function useWorldChat(
  connectionId: string | null,
  selfId: string | undefined,
  visibilityKey?: string,
) {
  const [appliedVisibility, setAppliedVisibility] = useState(visibilityKey);
  const previousVisibility = useRef(visibilityKey);
  const [messages, setMessages] = useState<WorldChatMessage[]>([]);
  const clockOffset = useRef(0);
  useEffect(() => {
    if (!messages.length) return;
    const expire = () => {
      const cutoff = Date.now() + clockOffset.current - 86400000;
      setMessages((rows) => rows.filter((row) => row.sentAt > cutoff));
    };
    const timer = window.setTimeout(
      expire,
      Math.max(0, messages[0].sentAt + 86400000 - Date.now() - clockOffset.current),
    );
    document.addEventListener("visibilitychange", expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [messages]);
  const [bubbles, setBubbles] = useState<WorldAvatarChatBubble[]>([]);
  const [status, setStatus] = useState<ChatStatus>("connecting");
  const [unread, setUnread] = useState(0);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [receipt, setReceipt] = useState<ChatDraft | null>(null);
  const after = useRef<number | null>(null);
  const newestBubbleBySender = useRef(new Map<string, number>());
  const following = useRef(false);
  const session = useRef<AbortController | null>(null);
  const wakePolling = useRef<(() => void) | null>(null);
  const olderRequest = useRef<AbortSignal | null>(null);
  const outgoing = useRef<AbortController | null>(null);
  const sending = useRef(false);
  const draft = useRef<ChatDraft | null>(null);

  const setFollowing = useCallback((value: boolean) => {
    following.current = value;
    if (value) setUnread(0);
  }, []);

  const addMessages = useCallback((rows: WorldChatMessage[]) => {
    if (rows.length === 0) return;
    const pending = draft.current;
    if (pending && rows.some((row) => row.clientId === pending.clientId)) {
      draft.current = null;
      setReceipt(pending);
    }
    setMessages((current) => {
      const byId = new Map(current.map((message) => [message.id, message]));
      const originalSize = byId.size;
      for (const row of rows) byId.set(row.id, row);
      return byId.size === originalSize
        ? current
        : [...byId.values()].sort((a, b) => a.id - b.id);
    });
  }, []);

  const showBubbles = useCallback((rows: WorldChatMessage[]) => {
    const now = Date.now();
    const next: WorldAvatarChatBubble[] = [];
    for (const row of rows) {
      if ((newestBubbleBySender.current.get(row.senderId) ?? 0) >= row.id) continue;
      newestBubbleBySender.current.delete(row.senderId);
      newestBubbleBySender.current.set(row.senderId, row.id);
      next.push({
        guestId: row.senderId,
        text: row.text,
        expiresAt: now + bubbleLifetime,
      });
    }
    if (!next.length) return;
    // Keep deduplication bounded even during a long show with many speakers.
    const recent = newestBubbleBySender.current;
    while (recent.size > 512) {
      const oldest = recent.keys().next().value;
      if (oldest === undefined) break;
      recent.delete(oldest);
    }
    setBubbles((current) => {
      const bySender = new Map(
        current
          .filter((bubble) => bubble.expiresAt > now)
          .map((bubble) => [bubble.guestId, bubble]),
      );
      for (const bubble of next) bySender.set(bubble.guestId, bubble);
      return [...bySender.values()];
    });
  }, []);

  // Refreshing the block list invalidates reads, not our own in-flight POST.
  useEffect(() => {
    if (!connectionId || !selfId) return;
    const controller = new AbortController();
    outgoing.current = controller;
    return () => {
      controller.abort();
      outgoing.current = null;
    };
  }, [connectionId, selfId]);

  useEffect(() => {
    if (previousVisibility.current !== visibilityKey) {
      previousVisibility.current = visibilityKey;
      after.current = null;
      newestBubbleBySender.current.clear();
      setMessages((rows) => rows.filter((row) => row.senderId === selfId));
      setBubbles([]);
      setUnread(0);
      setHasOlder(false);
      setHistoryFailed(false);
      setAppliedVisibility(visibilityKey);
    }
    if (!connectionId) return;
    const controller = new AbortController();
    const { signal } = controller;
    session.current = controller;
    let timer: number | undefined;
    let polling = false;
    let failures = 0;
    let emptyReads = 0;

    function offline() {
      window.clearTimeout(timer);
      if (!signal.aborted) setStatus("reconnecting");
    }

    function schedule(delay: number) {
      if (!navigator.onLine) return offline();
      window.clearTimeout(timer);
      if (!signal.aborted) timer = window.setTimeout(() => void poll(), delay);
    }

    async function poll() {
      if (polling || signal.aborted || !connectionId) return;
      if (!navigator.onLine) return offline();
      polling = true;
      const cursor = after.current;
      let delay: number | undefined;
      try {
        const response = await chatFetch(
          connectionId,
          cursor === null ? "" : `?after=${cursor}`,
          signal,
        );
        if (!response.ok) throw new Error(`Chat read ${response.status}`);
        const page =
          response.status === 204 ? null : ((await response.json()) as WorldChatPage);
        if (signal.aborted) return;
        emptyReads = cursor !== null && !page?.messages.length ? emptyReads + 1 : 0;
        if (page) {
          clockOffset.current = page.serverTime - Date.now();
          after.current = page.messages.at(-1)?.id ?? cursor ?? 0;
          addMessages(page.messages);
          if (cursor === null) {
            showBubbles(
              page.messages.filter(
                (row) => page.serverTime - row.sentAt < bubbleLifetime,
              ),
            );
            setHasOlder(page.hasMore);
          } else {
            showBubbles(page.messages);
            if (!following.current) {
              const received = page.messages.filter(
                (row) => row.senderId !== selfId,
              ).length;
              if (received) setUnread((count) => count + received);
            }
            if (page.hasMore) delay = 0;
          }
        }
        failures = 0;
        setStatus("ready");
      } catch {
        if (!signal.aborted) {
          setStatus("reconnecting");
          delay = Math.min(400 * 2 ** failures, 8000) + Math.random() * 200;
          failures = Math.min(failures + 1, 5);
        }
      } finally {
        polling = false;
        schedule(delay ?? worldChatPollDelay(emptyReads, document.hidden));
      }
    }

    function wake() {
      if (document.hidden) {
        if (!polling) schedule(worldChatPollDelay(emptyReads, true));
        return;
      }
      emptyReads = 0;
      if (!polling) schedule(0);
    }

    wakePolling.current = wake;
    void poll();
    window.addEventListener("offline", offline);
    window.addEventListener("online", wake);
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      controller.abort();
      session.current = null;
      wakePolling.current = null;
      if (olderRequest.current === signal) {
        olderRequest.current = null;
        setLoadingOlder(false);
      }
      window.clearTimeout(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", wake);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [addMessages, connectionId, selfId, showBubbles, visibilityKey]);

  async function loadOlder() {
    const signal = session.current?.signal;
    const oldest = messages[0]?.id;
    if (!connectionId || !signal || !oldest || !hasOlder || olderRequest.current)
      return false;
    olderRequest.current = signal;
    setHistoryFailed(false);
    setLoadingOlder(true);
    try {
      const response = await chatFetch(connectionId, `?before=${oldest}`, signal);
      if (!response.ok) throw new Error(`Chat history ${response.status}`);
      const page = (await response.json()) as WorldChatPage;
      if (signal.aborted) return false;
      addMessages(page.messages);
      setHasOlder(page.hasMore);
      return page.messages.length > 0;
    } catch {
      if (!signal.aborted) setHistoryFailed(true);
      return false;
    } finally {
      if (olderRequest.current === signal) {
        olderRequest.current = null;
        setLoadingOlder(false);
      }
    }
  }

  async function send(text: string): Promise<ChatSendResult> {
    const signal = outgoing.current?.signal;
    if (!connectionId || !signal || sending.current) return "failed";
    if (draft.current?.text !== text)
      draft.current = { clientId: crypto.randomUUID(), text };
    const payload = draft.current;
    sending.current = true;
    try {
      const response = await chatFetch(connectionId, "", signal, payload);
      if (response.status === 429) return "cooldown";
      if (!response.ok) return draft.current === payload ? "failed" : "sent";
      const result = (await response.json()) as ChatResponse;
      if (signal.aborted) return draft.current === payload ? "failed" : "sent";
      clockOffset.current = result.serverTime - Date.now();
      addMessages([result.message]);
      if (result.serverTime - result.message.sentAt < bubbleLifetime) {
        showBubbles([result.message]);
      }
      return "sent";
    } catch {
      return draft.current === payload ? "failed" : "sent";
    } finally {
      sending.current = false;
      wakePolling.current?.();
    }
  }

  return {
    messages: appliedVisibility === visibilityKey ? messages : [],
    bubbles: appliedVisibility === visibilityKey ? bubbles : [],
    unread: appliedVisibility === visibilityKey ? unread : 0,
    setFollowing,
    status: connectionId || status === "connecting" ? status : "reconnecting",
    canSend: Boolean(connectionId && selfId),
    hasOlder,
    loadingOlder: loadingOlder && Boolean(connectionId),
    historyFailed,
    receipt,
    loadOlder,
    send,
  } as const;
}

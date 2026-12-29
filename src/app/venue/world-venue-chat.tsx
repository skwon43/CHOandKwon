"use client";

import { type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { label } from "../../i18n/launch";
import { defaultLocale } from "../../i18n/messages";
import { worldChatMessages } from "../../i18n/world-chat-messages";
import { worldSocialMessages } from "../../i18n/world-social-messages";
import type { ChatSendResult, useWorldChat } from "../../venue/use-world-chat";
import {
  shouldSubmitWorldChatKey,
  WORLD_CHAT_MAX_LENGTH,
  type WorldChatMessage,
  worldChatTextLength,
} from "../../venue/world-chat-contract";
import styles from "./world-venue-chat.module.css";

const copy = worldChatMessages[defaultLocale];
const reportMessage = worldSocialMessages[defaultLocale].reportMessage;
const number = new Intl.NumberFormat(defaultLocale);
const clock = new Intl.DateTimeFormat(defaultLocale, {
  hour: "numeric",
  minute: "2-digit",
});
const icons = {
  chat: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2z",
  expand: "M14 4h6v6M20 4l-5 5M10 20H4v-6m0 6 5-5",
  collapse: "M20 10h-6V4m0 6 5-5M4 14h6v6m0-6-5 5",
  close: "m6 6 12 12M18 6 6 18",
  send: "m21 3-6.5 18-3.3-8.2L3 9.5 21 3Zm0 0-9.8 9.8",
};

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}

export type ChatView = "hidden" | "compact" | "expanded";
export type WorldGuestTrigger = (
  guestId: string,
  event: MouseEvent<HTMLButtonElement>,
) => void;

function messageOffset(element: HTMLElement, id: number) {
  const row = element.querySelector(`[data-message-id="${id}"]`);
  if (!row) return null;
  return (
    row.getBoundingClientRect().top -
    element.getBoundingClientRect().top +
    element.scrollTop
  );
}

export default function WorldVenueChat({
  id,
  view,
  chat,
  selfId,
  guestCount,
  panelOpen,
  selectableGuests,
  onSelectGuest,
  onReportMessage,
  onOpen,
  onHide,
  onResize,
  onFocusChange,
  onExitInput,
}: {
  id: string;
  view: ChatView;
  chat: ReturnType<typeof useWorldChat>;
  selfId?: string;
  guestCount: number | null;
  panelOpen: boolean;
  selectableGuests: ReadonlySet<string>;
  onSelectGuest: WorldGuestTrigger;
  onReportMessage: (message: WorldChatMessage, trigger: HTMLButtonElement) => void;
  onOpen: () => void;
  onHide: () => void;
  onResize: () => void;
  onFocusChange: (active: boolean) => void;
  onExitInput: () => void;
}) {
  const [text, setText] = useState("");
  const [posting, setPosting] = useState(false);
  const [sendError, setSendError] = useState<Exclude<ChatSendResult, "sent"> | null>(
    null,
  );
  const [focusRequested, setFocusRequested] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);
  const composing = useRef(false);
  const compositionTimer = useRef<number | null>(null);
  const wasOpen = useRef(false);
  const following = useRef(true);
  const sentDraft = useRef<string | null>(null);
  const historyAnchor = useRef<{ firstId: number; offset: number } | null>(null);
  const { messages, setFollowing } = chat;
  const open = view !== "hidden";
  const expanded = view === "expanded";
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const field = input.current;
    const root = panel.current;
    if (!open || !viewport || !field || !root) return;
    let frame = 0;
    function clear() {
      root?.removeAttribute("data-keyboard");
      root?.style.removeProperty("--visible-height");
      root?.style.removeProperty("--covered-bottom");
    }
    const update = () => {
      if (document.activeElement !== field || viewport.scale > 1.05) return clear();
      const bottom = Math.max(
        0,
        window.innerHeight - viewport.height - viewport.offsetTop,
      );
      if (window.innerHeight - viewport.height < 96 && window.innerHeight > 480)
        return clear();
      root.dataset.keyboard = "open";
      root.style.setProperty("--visible-height", `${viewport.height}px`);
      root.style.setProperty("--covered-bottom", `${bottom}px`);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    field.addEventListener("focus", schedule);
    field.addEventListener("blur", schedule);
    update();
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      viewport.removeEventListener("scroll", schedule);
      field.removeEventListener("focus", schedule);
      field.removeEventListener("blur", schedule);
      clear();
    };
  }, [open]);
  const length = worldChatTextLength(text.trim());
  const canSend =
    length > 0 && length <= WORLD_CHAT_MAX_LENGTH && chat.canSend && !posting;

  useLayoutEffect(() => {
    const element = list.current;
    if (view === "hidden" || !element) {
      wasOpen.current = false;
      setFollowing(false);
      onFocusChange(false);
      return;
    }
    const anchor = historyAnchor.current;
    if (anchor && messages[0]?.id !== anchor.firstId) {
      const offset = messageOffset(element, anchor.firstId);
      if (!following.current && offset !== null)
        element.scrollTop += offset - anchor.offset;
      historyAnchor.current = null;
    }
    if (!wasOpen.current || following.current) {
      element.scrollTop = element.scrollHeight;
      following.current = true;
      setFollowing(true);
    }
    wasOpen.current = true;
  }, [view, messages, onFocusChange, setFollowing]);

  useEffect(() => {
    const element = list.current;
    if (!open || !element) return;
    const observer = new ResizeObserver(() => {
      if (following.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);

  useEffect(
    () => () => {
      if (compositionTimer.current !== null) {
        window.clearTimeout(compositionTimer.current);
      }
    },
    [],
  );

  useLayoutEffect(() => {
    if (open && focusRequested) {
      input.current?.focus();
      setFocusRequested(false);
    }
  }, [focusRequested, open]);

  useEffect(() => {
    const submitted = sentDraft.current;
    if (submitted === null || chat.receipt?.text !== submitted.trim()) return;
    setText((current) => (current === submitted ? "" : current));
    setSendError(null);
    sentDraft.current = null;
  }, [chat.receipt]);

  useEffect(() => {
    function startChat(event: KeyboardEvent) {
      if (
        panelOpen ||
        event.key !== "Enter" ||
        event.repeat ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        (event.target instanceof Element &&
          event.target.closest(
            "button, a, input, select, textarea, [contenteditable], [role=button]",
          ))
      )
        return;
      event.preventDefault();
      onOpen();
      setFocusRequested(true);
    }
    window.addEventListener("keydown", startChat);
    return () => window.removeEventListener("keydown", startChat);
  }, [onOpen, panelOpen]);

  async function loadOlder() {
    const element = list.current;
    const firstId = messages[0]?.id;
    if (!element || !firstId || historyAnchor.current) return;
    const offset = messageOffset(element, firstId);
    if (offset === null) return;
    historyAnchor.current = { firstId, offset };
    if (!(await chat.loadOlder())) historyAnchor.current = null;
  }

  async function submit() {
    if (!canSend) return;
    const submitted = text;
    sentDraft.current = submitted;
    setPosting(true);
    setSendError(null);
    const result = await chat.send(submitted.trim());
    setPosting(false);
    if (result === "sent") {
      setText((current) => (current === submitted ? "" : current));
    } else {
      setSendError(result);
    }
  }

  return (
    <aside
      ref={panel}
      id={id}
      aria-labelledby={`${id}-title`}
      className={styles.chat}
      hidden={!open}
      data-testid="world-chat"
      data-chat-view={view}
      data-ready={chat.status === "ready"}
      data-world-user-menu-avoid
    >
      <div className={styles.heading}>
        <span className={styles.mark}>
          <Icon name="chat" />
        </span>
        <div className={styles.title}>
          <h2 id={`${id}-title`}>{copy.title}</h2>
          {guestCount !== null && (
            <p className={styles.online} data-testid="world-chat-online">
              {copy.online.replace("{count}", number.format(guestCount))}
            </p>
          )}
        </div>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={expanded ? copy.collapse : copy.expand}
          aria-expanded={expanded}
          title={expanded ? copy.collapse : copy.expand}
          data-testid="world-chat-size"
          onClick={onResize}
        >
          <Icon name={expanded ? "collapse" : "expand"} />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label={copy.hide}
          title={copy.hide}
          data-testid="world-chat-hide"
          onClick={onHide}
        >
          <Icon name="close" />
        </button>
      </div>

      <div className={styles.history}>
        <div
          className={styles.scroll}
          ref={list}
          role="log"
          aria-label={copy.title}
          aria-live="off"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the message history.
          tabIndex={0}
          data-testid="world-chat-history"
          onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            const atBottom = scrollHeight - scrollTop - clientHeight <= 24;
            following.current = atBottom;
            setFollowing(atBottom);
            if (scrollTop < 32 && !atBottom && chat.hasOlder && !chat.historyFailed) {
              void loadOlder();
            }
          }}
        >
          {chat.hasOlder && (
            <button
              type="button"
              className={styles.earlier}
              disabled={chat.loadingOlder || chat.status !== "ready"}
              aria-busy={chat.loadingOlder}
              onClick={() => void loadOlder()}
            >
              {copy.older}
            </button>
          )}
          {chat.historyFailed && (
            <p className={styles.notice} role="status">
              {copy.historyError}
            </p>
          )}
          {messages.length ? (
            <ol className={styles.messages}>
              {messages.map((message) => {
                const sentAt = new Date(message.sentAt);
                return (
                  <li
                    key={message.id}
                    className={styles.message}
                    data-world-chat-message
                    data-message-id={message.id}
                    data-sender-id={message.senderId}
                    data-own={message.senderId === selfId}
                  >
                    <span className={styles.avatar} aria-hidden="true">
                      {Array.from(message.displayName.trim())[0]?.toLocaleUpperCase(
                        defaultLocale,
                      )}
                    </span>
                    <div className={styles.messageBody}>
                      <div className={styles.messageMeta}>
                        {selectableGuests.has(message.senderId) ? (
                          <button
                            type="button"
                            className={styles.sender}
                            aria-haspopup="dialog"
                            data-testid="world-chat-sender"
                            onClick={(event) => onSelectGuest(message.senderId, event)}
                          >
                            {message.displayName}
                          </button>
                        ) : (
                          <strong>{message.displayName}</strong>
                        )}
                        <time dateTime={sentAt.toISOString()}>
                          {clock.format(sentAt)}
                        </time>
                        {message.senderId !== selfId && (
                          <button
                            type="button"
                            className={styles.reportMessage}
                            aria-label={reportMessage}
                            title={reportMessage}
                            data-testid="world-chat-report"
                            onClick={(event) =>
                              onReportMessage(message, event.currentTarget)
                            }
                          >
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.7"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M5 21V4m0 1c5-4 9 3 14-1v11c-5 4-9-3-14 1" />
                            </svg>
                          </button>
                        )}
                      </div>
                      <p>{message.text}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            chat.status === "ready" && (
              <div className={styles.empty}>
                <span aria-hidden="true">
                  <Icon name="chat" />
                </span>
                <strong>
                  {label(
                    "Who are you here to hear?",
                    "오늘 누구의 무대를 보러 오셨나요?",
                    "今日は誰のステージを見に来ましたか？",
                  )}
                </strong>
                <p>{copy.empty}</p>
              </div>
            )
          )}
        </div>
        {chat.unread > 0 && (
          <button
            type="button"
            className={styles.latest}
            title={copy.latest}
            onClick={() => {
              if (list.current) list.current.scrollTop = list.current.scrollHeight;
              following.current = true;
              setFollowing(true);
            }}
          >
            {copy.unread.replace("{count}", number.format(chat.unread))}
          </button>
        )}
      </div>

      <form
        className={styles.composer}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        onFocus={() => onFocusChange(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) onFocusChange(false);
        }}
        onKeyDown={(event) => {
          if (
            event.key !== "Escape" ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          onExitInput();
        }}
      >
        {chat.status !== "ready" && (
          <p className={styles.notice} role="status">
            {chat.status === "connecting" ? copy.loading : copy.reconnecting}
          </p>
        )}
        {sendError && (
          <p className={styles.notice} role="status">
            {sendError === "cooldown" ? copy.slowDown : copy.sendError}
          </p>
        )}
        <textarea
          ref={input}
          rows={1}
          maxLength={WORLD_CHAT_MAX_LENGTH * 4}
          value={text}
          placeholder={label("Say something…", "메시지 입력…", "メッセージを入力…")}
          aria-label={copy.input}
          aria-invalid={length > WORLD_CHAT_MAX_LENGTH || undefined}
          aria-describedby={length > WORLD_CHAT_MAX_LENGTH ? `${id}-length` : undefined}
          data-testid="world-chat-input"
          onChange={(event) => {
            setText(event.currentTarget.value);
            setSendError(null);
          }}
          onCompositionStart={() => {
            if (compositionTimer.current !== null) {
              window.clearTimeout(compositionTimer.current);
              compositionTimer.current = null;
            }
            composing.current = true;
          }}
          onCompositionEnd={() => {
            compositionTimer.current = window.setTimeout(() => {
              composing.current = false;
              compositionTimer.current = null;
            }, 0);
          }}
          onKeyDown={(event) => {
            if (
              shouldSubmitWorldChatKey({
                key: event.key,
                shiftKey: event.shiftKey,
                repeat: event.repeat,
                isComposing: event.nativeEvent.isComposing || composing.current,
              })
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button
          type="submit"
          className={styles.send}
          aria-label={copy.send}
          title={copy.send}
          aria-busy={posting}
          disabled={!canSend}
          data-testid="world-chat-send"
        >
          <Icon name="send" />
        </button>
        {expanded && length <= WORLD_CHAT_MAX_LENGTH - 25 && (
          <p className={styles.hint}>
            {" "}
            <kbd>Enter</kbd> {copy.send} <kbd>Shift + Enter</kbd>{" "}
            {label("New line", "줄바꿈", "改行")}
          </p>
        )}
        {length > WORLD_CHAT_MAX_LENGTH - 25 && (
          <output id={`${id}-length`} className={styles.limit}>
            {length} / {WORLD_CHAT_MAX_LENGTH}
          </output>
        )}
      </form>
    </aside>
  );
}

"use client";

import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { defaultLocale } from "../../i18n/messages";
import { worldModerationMessages } from "../../i18n/world-moderation-messages";
import { worldSocialMessages } from "../../i18n/world-social-messages";
import {
  type WorldReportInput,
  type WorldReportReason,
  worldReportReasons,
} from "../../venue/world-moderation-contract";
import {
  WORLD_SOCIAL_MESSAGE_MAX_LENGTH,
  type WorldSocialMessage,
  type WorldSocialRelation,
  worldSocialMessageLength,
} from "../../venue/world-social-contract";
import WorldFloatingWindow from "./world-floating-window";
import styles from "./world-social-windows.module.css";

const copy = worldSocialMessages[defaultLocale];
const reasons = worldModerationMessages[defaultLocale].reasons;
const clock = new Intl.DateTimeFormat(defaultLocale, {
  dateStyle: "medium",
  timeStyle: "short",
});

type Status = "loading" | "ready" | "error";
type PeerAction = (peer: SocialPeer) => void;

export type SocialPeer = {
  id: string;
  displayName: string;
  online?: boolean | null;
  venue?: string | null;
  unread?: number;
};

export type SocialRelationship = WorldSocialRelation;

export type SocialProfileActions = {
  relationship?: SocialRelationship;
  pending?: boolean;
  error?: boolean;
  onRequest: () => void;
  onAccept: () => void;
  onDecline?: () => void;
  onCancel?: () => void;
  onMessage: () => void;
  onBlock: () => void;
  onReport: () => void;
};

export type SocialMessage = WorldSocialMessage;

export type SocialConfirmation =
  | { kind: "block"; peer: SocialPeer }
  | {
      kind: "report";
      peer: SocialPeer;
      evidence?: WorldReportInput["evidence"];
    };

type WindowProps = {
  storageKey: string;
  activation?: number;
  onClose: () => void;
};

type FriendsProps = WindowProps & {
  status: Status;
  pending?: boolean;
  error?: boolean;
  friends: readonly SocialPeer[];
  incoming: readonly SocialPeer[];
  outgoing: readonly SocialPeer[];
  blocked: readonly SocialPeer[];
  shareVenue: boolean;
  onRetry?: () => void;
  onShareVenue: (enabled: boolean) => void;
  onAccept: PeerAction;
  onDecline: PeerAction;
  onCancel: PeerAction;
  onRemove: PeerAction;
  onMessage: PeerAction;
  onProfile: PeerAction;
  onUnblock: PeerAction;
};

type MessageProps = WindowProps & {
  threads: readonly SocialPeer[];
  onMinimizedChange?: (minimized: boolean) => void;
  activePeer: SocialPeer | null;
  selfId: string;
  messages: readonly SocialMessage[];
  status: Status;
  loadingOlder?: boolean;
  hasOlder?: boolean;
  canSend: boolean;
  onSelectPeer: PeerAction;
  onLoadOlder: () => Promise<boolean>;
  onSend: (text: string, clientId: string) => Promise<boolean | "cooldown">;
  onReport: (message: SocialMessage) => void;
  onRetry?: () => void;
};

type ConfirmationProps = {
  action: SocialConfirmation;
  pending?: boolean;
  error?: string;
  onClose: () => void;
  onBlock: PeerAction;
  onReport: (input: WorldReportInput) => void;
};

function Action({
  children,
  onClick,
  disabled,
  testId,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className={styles.action}
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function WorldSocialProfileActions({
  actions,
}: {
  actions: SocialProfileActions;
}) {
  const {
    relationship,
    pending,
    error,
    onRequest,
    onAccept,
    onDecline,
    onCancel,
    onMessage,
    onBlock,
    onReport,
  } = actions;
  return (
    <div className={styles.profileActions} data-testid="world-social-profile-actions">
      {!relationship && !error && (
        <p className={styles.hint} role="status">
          {copy.loading}
        </p>
      )}
      {relationship === "none" && (
        <Action
          onClick={onRequest}
          disabled={pending}
          testId="world-social-friend-request"
        >
          {copy.addFriend}
        </Action>
      )}
      {relationship === "incoming" && (
        <>
          <Action onClick={onAccept} disabled={pending}>
            {copy.accept}
          </Action>
          {onDecline && (
            <Action onClick={onDecline} disabled={pending}>
              {copy.decline}
            </Action>
          )}
        </>
      )}
      {relationship === "outgoing" &&
        (onCancel ? (
          <Action onClick={onCancel} disabled={pending}>
            {copy.cancelRequest}
          </Action>
        ) : (
          <span className={styles.hint}>{copy.requestSent}</span>
        ))}
      {relationship === "friends" && (
        <Action
          onClick={onMessage}
          disabled={pending}
          testId="world-social-open-message"
        >
          {copy.message}
        </Action>
      )}
      {relationship === "blocked" && (
        <span className={styles.hint}>{copy.blockedStatus}</span>
      )}
      {relationship && relationship !== "blocked" && relationship !== "unavailable" && (
        <Action onClick={onBlock} disabled={pending} testId="world-social-block">
          {copy.block}
        </Action>
      )}
      <Action onClick={onReport} disabled={pending} testId="world-social-report">
        {copy.report}
      </Action>
      {error && (
        <p role="alert" className={styles.hint}>
          {copy.actionError}
        </p>
      )}
    </div>
  );
}

function LoadState({ status, onRetry }: { status: Status; onRetry?: () => void }) {
  if (status === "ready") return null;
  return (
    <div className={styles.loadState}>
      <p role="status">{status === "loading" ? copy.loading : copy.loadError}</p>
      {status === "error" && onRetry && <Action onClick={onRetry}>{copy.retry}</Action>}
    </div>
  );
}

function PeerList({
  heading,
  people,
  onProfile,
  presence = false,
  children,
}: {
  heading: string;
  people: readonly SocialPeer[];
  onProfile?: PeerAction;
  presence?: boolean;
  children: (peer: SocialPeer) => ReactNode;
}) {
  if (!people.length) return null;
  return (
    <section className={styles.group} aria-label={heading}>
      <h3>{heading}</h3>
      <ul className={styles.peers}>
        {people.map((peer) => (
          <li className={styles.peer} key={peer.id} data-peer-id={peer.id}>
            <div className={styles.peerIdentity}>
              {onProfile ? (
                <button
                  type="button"
                  className={styles.peerName}
                  title={copy.profile}
                  onClick={() => onProfile(peer)}
                >
                  {peer.displayName}
                </button>
              ) : (
                <strong>{peer.displayName}</strong>
              )}
              {presence && peer.online != null && (
                <span className={styles.presence} data-online={peer.online}>
                  {peer.online ? (peer.venue ?? copy.online) : copy.offline}
                </span>
              )}
            </div>
            <div className={styles.rowActions}>{children(peer)}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WorldFriendsWindow({
  storageKey,
  activation,
  onClose,
  status,
  pending,
  error,
  friends,
  incoming,
  outgoing,
  blocked,
  shareVenue,
  onRetry,
  onShareVenue,
  onAccept,
  onDecline,
  onCancel,
  onRemove,
  onMessage,
  onProfile,
  onUnblock,
}: FriendsProps) {
  return (
    <WorldFloatingWindow
      title={copy.friends}
      storageKey={storageKey}
      activation={activation}
      onClose={onClose}
    >
      <div className={styles.panel} data-testid="world-friends-window">
        <LoadState status={status} onRetry={onRetry} />
        {error && (
          <p role="alert" className={styles.hint}>
            {copy.actionError}
          </p>
        )}
        <PeerList heading={copy.requests} people={incoming} onProfile={onProfile}>
          {(peer) => (
            <>
              <Action
                onClick={() => onAccept(peer)}
                disabled={pending}
                testId="world-social-accept"
              >
                {copy.accept}
              </Action>
              <Action onClick={() => onDecline(peer)} disabled={pending}>
                {copy.decline}
              </Action>
            </>
          )}
        </PeerList>
        <PeerList
          heading={copy.friends}
          people={friends}
          onProfile={onProfile}
          presence
        >
          {(peer) => (
            <>
              <Action
                onClick={() => onMessage(peer)}
                disabled={pending}
                testId="world-social-friend-message"
              >
                {copy.message}
              </Action>
              <Action onClick={() => onRemove(peer)} disabled={pending}>
                {copy.removeFriend}
              </Action>
            </>
          )}
        </PeerList>
        {status === "ready" && !friends.length && (
          <p className={styles.hint}>{copy.emptyFriends}</p>
        )}
        <PeerList heading={copy.sent} people={outgoing} onProfile={onProfile}>
          {(peer) => (
            <Action onClick={() => onCancel(peer)} disabled={pending}>
              {copy.cancelRequest}
            </Action>
          )}
        </PeerList>
        <PeerList heading={copy.blocked} people={blocked}>
          {(peer) => (
            <Action
              onClick={() => onUnblock(peer)}
              disabled={pending}
              testId="world-social-unblock"
            >
              {copy.unblock}
            </Action>
          )}
        </PeerList>
        {status === "ready" && (
          <label className={styles.shareVenue}>
            <input
              type="checkbox"
              checked={shareVenue}
              disabled={pending}
              onChange={(event) => onShareVenue(event.currentTarget.checked)}
            />
            {copy.shareVenue}
          </label>
        )}
      </div>
    </WorldFloatingWindow>
  );
}

function ConversationList({
  peers,
  selected,
  onSelect,
}: {
  peers: readonly SocialPeer[];
  selected?: string;
  onSelect: PeerAction;
}) {
  return (
    <ul className={styles.conversations}>
      {peers.map((peer) => (
        <li key={peer.id}>
          <button
            type="button"
            className={styles.conversation}
            aria-current={selected === peer.id ? true : undefined}
            data-peer-id={peer.id}
            onClick={() => onSelect(peer)}
          >
            <span>{peer.displayName}</span>
            {Boolean(peer.unread) && (
              <span className={styles.count}>{peer.unread}</span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Composer({ onSend, canSend }: Pick<MessageProps, "onSend" | "canSend">) {
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<"failed" | "cooldown">();
  const busy = useRef(false);
  const composing = useRef(false);
  const attempt = useRef<{ text: string; clientId: string } | null>(null);
  const trimmed = text.trim();
  const length = worldSocialMessageLength(trimmed);
  const valid = length > 0 && length <= WORLD_SOCIAL_MESSAGE_MAX_LENGTH;
  const canSubmit = canSend && valid && !pending;

  async function submit() {
    if (!canSubmit || busy.current || composing.current) return;
    busy.current = true;
    setPending(true);
    setError(undefined);
    const current =
      attempt.current?.text === trimmed
        ? attempt.current
        : { text: trimmed, clientId: crypto.randomUUID() };
    attempt.current = current;
    try {
      const result = await onSend(current.text, current.clientId);
      if (result === true) {
        setText((draft) => (draft === text ? "" : draft));
        attempt.current = null;
      } else {
        setError(result === "cooldown" ? "cooldown" : "failed");
      }
    } catch {
      setError("failed");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <form
      className={styles.composer}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {!canSend && (
        <p role="status" className={styles.hint}>
          {copy.restricted}
        </p>
      )}
      {error && (
        <p role="status" className={styles.hint}>
          {error === "cooldown" ? copy.cooldown : copy.sendError}
        </p>
      )}
      <div className={styles.composeRow}>
        <textarea
          aria-label={copy.compose}
          placeholder={copy.compose}
          value={text}
          rows={2}
          maxLength={WORLD_SOCIAL_MESSAGE_MAX_LENGTH * 8}
          data-testid="world-direct-message-input"
          aria-invalid={length > WORLD_SOCIAL_MESSAGE_MAX_LENGTH || undefined}
          onChange={(event) => {
            setText(event.currentTarget.value);
            setError(undefined);
          }}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(event) => {
            if (
              event.key !== "Enter" ||
              event.shiftKey ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229 ||
              composing.current
            )
              return;
            event.preventDefault();
            if (!event.repeat) void submit();
          }}
        />
        <button
          type="submit"
          className={styles.primary}
          disabled={!canSubmit}
          aria-busy={pending}
          data-testid="world-direct-message-send"
        >
          {copy.send}
        </button>
      </div>
      {length > WORLD_SOCIAL_MESSAGE_MAX_LENGTH - 100 && (
        <output className={styles.limit}>
          {length} / {WORLD_SOCIAL_MESSAGE_MAX_LENGTH}
        </output>
      )}
    </form>
  );
}

function Conversation({
  activePeer,
  selfId,
  messages,
  status,
  loadingOlder,
  hasOlder,
  canSend,
  onLoadOlder,
  onSend,
  onReport,
  onRetry,
}: Omit<MessageProps, keyof WindowProps | "threads" | "onSelectPeer" | "activePeer"> & {
  activePeer: SocialPeer;
}) {
  const history = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const paging = useRef<{ firstId: number; top: number; height: number } | null>(null);
  const firstId = messages[0]?.id;
  const lastId = messages.at(-1)?.id;

  useLayoutEffect(() => {
    const element = history.current;
    if (!element || lastId === undefined) return;
    if (paging.current && firstId !== paging.current.firstId) {
      const anchor = paging.current;
      paging.current = null;
      element.scrollTop = anchor.top + element.scrollHeight - anchor.height;
    } else if (following.current) {
      element.scrollTop = element.scrollHeight;
    }
  }, [firstId, lastId]);

  async function older() {
    const element = history.current;
    if (!element || firstId === undefined || paging.current || loadingOlder) return;
    following.current = false;
    paging.current = { firstId, top: element.scrollTop, height: element.scrollHeight };
    try {
      if (!(await onLoadOlder())) paging.current = null;
    } catch {
      paging.current = null;
    }
  }

  return (
    <section className={styles.active} aria-label={activePeer.displayName}>
      <div className={styles.activeHeading}>
        <h3>{activePeer.displayName}</h3>
        {activePeer.online != null && (
          <span className={styles.presence} data-online={activePeer.online}>
            {activePeer.online ? (activePeer.venue ?? copy.online) : copy.offline}
          </span>
        )}
      </div>
      {hasOlder && (
        <div className={styles.historyControl}>
          <Action onClick={() => void older()} disabled={loadingOlder}>
            {copy.older}
          </Action>
        </div>
      )}
      <div
        ref={history}
        className={styles.history}
        role="log"
        aria-label={copy.messages}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The bounded message history must be keyboard scrollable.
        tabIndex={0}
        data-testid="world-direct-message-history"
        onScroll={(event) => {
          const { clientHeight, scrollHeight, scrollTop } = event.currentTarget;
          following.current = scrollHeight - scrollTop - clientHeight < 24;
        }}
      >
        <LoadState status={status} onRetry={onRetry} />
        {!messages.length && status === "ready" && (
          <p className={styles.hint}>{copy.noMessages}</p>
        )}
        <ol className={styles.historyList}>
          {messages.map((message) => {
            const time = new Date(message.sentAt);
            const own = message.senderId === selfId;
            return (
              <li
                key={message.id}
                className={styles.message}
                data-own={own}
                data-message-id={message.id}
              >
                <div className={styles.bubble}>
                  <p>{message.text}</p>
                  <div className={styles.messageMeta}>
                    <time dateTime={time.toISOString()}>{clock.format(time)}</time>
                    {!own && (
                      <button
                        type="button"
                        onClick={() => onReport(message)}
                        className={styles.reportMessage}
                      >
                        {copy.reportMessage}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      <Composer onSend={onSend} canSend={canSend} />
    </section>
  );
}

export function WorldMessagesWindow({
  storageKey,
  activation,
  onClose,
  onMinimizedChange,
  threads,
  activePeer,
  onSelectPeer,
  ...conversation
}: MessageProps) {
  return (
    <WorldFloatingWindow
      title={copy.messages}
      storageKey={storageKey}
      activation={activation}
      onClose={onClose}
      onMinimizedChange={onMinimizedChange}
    >
      <div className={styles.panel} data-testid="world-messages-window">
        {activePeer ? (
          <>
            {threads.length > 1 && (
              <details className={styles.conversationSwitch}>
                <summary>{copy.conversation}</summary>
                <ConversationList
                  peers={threads}
                  selected={activePeer.id}
                  onSelect={onSelectPeer}
                />
              </details>
            )}
            <Conversation
              key={activePeer.id}
              activePeer={activePeer}
              {...conversation}
            />
          </>
        ) : (
          <>
            <LoadState status={conversation.status} onRetry={conversation.onRetry} />
            {!threads.length && conversation.status === "ready" && (
              <p className={styles.hint}>{copy.emptyMessages}</p>
            )}
            {threads.length > 0 && (
              <>
                <p className={styles.hint}>{copy.selectConversation}</p>
                <ConversationList peers={threads} onSelect={onSelectPeer} />
              </>
            )}
          </>
        )}
      </div>
    </WorldFloatingWindow>
  );
}

export function WorldSocialConfirmation(props: ConfirmationProps) {
  const { action } = props;
  const messageId = action.kind === "report" ? action.evidence?.id : undefined;
  return (
    <Confirmation key={[action.kind, action.peer.id, messageId].join(":")} {...props} />
  );
}

function Confirmation({
  action,
  pending,
  error,
  onClose,
  onBlock,
  onReport,
}: ConfirmationProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const reasonId = useId();
  const detailsId = useId();
  const [reason, setReason] = useState<WorldReportReason | "">("");
  const [details, setDetails] = useState("");
  const request = useRef<{
    reason: WorldReportReason;
    details: string;
    id: string;
  } | null>(null);
  const isReport = action.kind === "report";
  const title = (isReport ? copy.reportTitle : copy.blockTitle).replace(
    "{name}",
    action.peer.displayName,
  );

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    cancel.current?.focus({ preventScroll: true });
    return () => {
      if (element.open) element.close();
    };
  }, []);

  return (
    <dialog
      className={styles.confirm}
      aria-labelledby={titleId}
      ref={dialog}
      data-testid="world-social-confirmation"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onClose();
      }}
    >
      <form
        aria-busy={pending}
        onSubmit={(event) => {
          event.preventDefault();
          if (pending) return;
          if (action.kind === "block") onBlock(action.peer);
          else if (reason) {
            const text = details.trim();
            if (request.current?.reason !== reason || request.current.details !== text)
              request.current = { reason, details: text, id: crypto.randomUUID() };
            onReport({
              clientId: request.current.id,
              targetId: action.peer.id,
              reason,
              details: text || undefined,
              evidence: action.evidence,
            });
          }
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {isReport ? (
          <>
            <p className={styles.hint}>{copy.reportAdvice}</p>
            <label htmlFor={reasonId}>{copy.reason}</label>
            <select
              id={reasonId}
              disabled={pending}
              required
              value={reason}
              onChange={(event) => {
                const next = worldReportReasons.find(
                  (value) => value === event.currentTarget.value,
                );
                setReason(next ?? "");
              }}
            >
              <option value="" disabled>
                {copy.chooseReason}
              </option>
              {worldReportReasons.map((value) => (
                <option key={value} value={value}>
                  {reasons[value]}
                </option>
              ))}
            </select>
            <label htmlFor={detailsId}>{copy.details}</label>
            <textarea
              id={detailsId}
              disabled={pending}
              rows={3}
              maxLength={1000}
              value={details}
              onChange={(event) => setDetails(event.currentTarget.value)}
            />
            {action.evidence && <p className={styles.hint}>{copy.evidence}</p>}
          </>
        ) : (
          <p className={styles.hint}>{copy.blockBody}</p>
        )}
        {error && (
          <p className={styles.hint} role="alert">
            {error}
          </p>
        )}
        <div className={styles.confirmActions}>
          <button
            className={styles.action}
            type="button"
            ref={cancel}
            disabled={pending}
            onClick={onClose}
          >
            {copy.cancel}
          </button>
          <button
            className={styles.primary}
            type="submit"
            disabled={pending || (isReport && !reason)}
          >
            {isReport ? copy.submitReport : copy.block}
          </button>
        </div>
      </form>
    </dialog>
  );
}

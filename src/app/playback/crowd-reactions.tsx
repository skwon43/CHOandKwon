"use client";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { defaultLocale } from "../../i18n/messages";
import { showcaseMessages } from "../../i18n/showcase-messages";
import type { LiveReaction } from "../../showcase/live-signals";
import styles from "./crowd-reactions.module.css";
import { useShowcasePlayer } from "./showcase-player";

const copy = showcaseMessages[defaultLocale];
const kinds = ["clap", "heart", "fire"] as const;
function Mark({ kind }: { kind: LiveReaction }) {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
    >
      {kind === "heart" ? (
        <path d="M12 21 3 12C-3 5 6-2 12 5.2 18-2 27 5 21 12Z" />
      ) : kind === "fire" ? (
        <path
          fillRule="evenodd"
          d="M12 1c1 6-6 7-5 12-2-1-2-3-2-4-6 10 4 14 7 14 10 0 12-12 4-16 .5 1.5.3 3-.8 4C17 5 14 2 12 1Zm0 12c0 3-3.5 4-3 6 1 3 6 2.5 6-1 0-2-1.1-3-3-5Z"
        />
      ) : (
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m5 15 2-8q1-2 2 0v4l6-7q2-1 1.5 1.5L12 12l6.5-6q2-1 1.5 1.5L15 14l5-4q2-1 1.5 1l-7 9q-4 4-8 0L2 15q-1-2 1-2Z" />
          <path d="M5 2 6 4M1 6l2 1m7-5v1" />
        </g>
      )}
    </svg>
  );
}

export function ReactionKeys({ compact = false }: { compact?: boolean }) {
  const { live } = useShowcasePlayer();
  return (
    <fieldset
      className={styles.keys}
      data-compact={compact}
      aria-label={copy.reactions}
    >
      {kinds.map((kind) => (
        <button
          type="button"
          key={kind}
          data-kind={kind}
          data-testid={`react-${kind}`}
          disabled={!live.transportConnected}
          aria-label={`${copy.reaction[kind]} · ${live.reactions[kind]}`}
          title={copy.reaction[kind]}
          onClick={() => live.sendReaction(kind)}
        >
          <Mark kind={kind} />
          {!compact && <span>{copy.reaction[kind]}</span>}
          <strong key={live.reactions[kind]}>
            {live.reactions[kind] > 999 ? "999+" : live.reactions[kind]}
          </strong>
        </button>
      ))}
    </fieldset>
  );
}

type Pop = { id: number; kind: LiveReaction; name: string };
const rays = Array.from({ length: 7 }, (_, i) => ({
  id: i - 3,
  style: {
    "--x": `${Math.round(Math.sin((i - 3) * 0.43) * (84 + (i % 2) * 26))}px`,
    "--y": `${-Math.round(34 + Math.cos((i - 3) * 0.43) * 74 + (i % 2) * 22)}px`,
    "--turn": `${(i - 3) * 12}deg`,
    "--lag": `${(i % 3) * 43}ms`,
  } as CSSProperties,
}));
export function ReactionBursts({ reduced }: { reduced: boolean }) {
  const { live } = useShowcasePlayer();
  const event = live.lastReaction;
  const previous = useRef(event);
  const serial = useRef(0);
  const [pops, setPops] = useState<Pop[]>([]);
  useEffect(() => {
    if (previous.current === event) return;
    previous.current = event;
    if (!event || document.hidden) {
      setPops([]);
      return;
    }
    const pop = { id: ++serial.current, kind: event.reaction, name: event.displayName };
    setPops((old) => (reduced ? [pop] : [...old.slice(-2), pop]));
  }, [event, reduced]);
  const newest = pops.at(-1)?.id;
  useEffect(() => {
    if (!newest) return;
    const timeout = window.setTimeout(() => setPops([]), 1800);
    return () => clearTimeout(timeout);
  }, [newest]);
  return (
    <div className={styles.bursts} data-reduced={reduced} aria-hidden="true">
      {pops.map((p, i) => (
        <div
          key={p.id}
          className={styles.pop}
          data-kind={p.kind}
          data-testid={`burst-${p.kind}`}
        >
          {!reduced && (
            <div className={styles.spark}>
              <Mark kind={p.kind} />
              {rays.map((ray) => (
                <i key={ray.id} style={ray.style}>
                  <Mark kind={p.kind} />
                </i>
              ))}
            </div>
          )}
          {i === pops.length - 1 && (
            <div className={styles.badge}>
              <Mark kind={p.kind} />
              <b>{p.name}</b> · {copy.reaction[p.kind]}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

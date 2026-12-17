"use client";

import dynamic from "next/dynamic";
import { type KeyboardEvent, useCallback, useState, useSyncExternalStore } from "react";
import { defaultLocale } from "../../i18n/messages";
import { venueMessages } from "../../i18n/venue-messages";
import { avatarColors } from "../../venue/presence";
import { useLocalPresence } from "../../venue/use-local-presence";
import AudioRoom from "../audio-poc/audio-room";
import styles from "./venue.module.css";

const VenueCanvas = dynamic(() => import("./venue-canvas"), { ssr: false });
const copy = venueMessages[defaultLocale];
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

const directions = [
  { label: copy.forward, arrow: "↑", keys: ["arrowup", "w"], dx: 0, dz: -0.5 },
  { label: copy.left, arrow: "←", keys: ["arrowleft", "a"], dx: -0.5, dz: 0 },
  { label: copy.back, arrow: "↓", keys: ["arrowdown", "s"], dx: 0, dz: 0.5 },
  { label: copy.right, arrow: "→", keys: ["arrowright", "d"], dx: 0.5, dz: 0 },
];

function subscribeToMotion(change: () => void) {
  const preference = window.matchMedia(reducedMotionQuery);
  preference.addEventListener("change", change);
  return () => preference.removeEventListener("change", change);
}

export default function VenueExperience() {
  const { snapshot, connection, position, move } = useLocalPresence(true);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia(reducedMotionQuery).matches,
    () => true,
  );
  const [mode, setMode] = useState<"3d" | "lite" | null>(null);
  const [graphicsUnavailable, setGraphicsUnavailable] = useState(false);
  const switchToFallback = useCallback(() => setGraphicsUnavailable(true), []);
  const lite = graphicsUnavailable || (mode ? mode === "lite" : reducedMotion);

  function moveWithKey(event: KeyboardEvent<HTMLFieldSetElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const direction = directions.find(({ keys }) =>
      keys.includes(event.key.toLowerCase()),
    );
    if (!direction) return;
    event.preventDefault();
    move(direction.dx, direction.dz);
  }

  return (
    <div className={styles.layout}>
      <section className={styles.venuePanel} aria-label={copy.view}>
        <div className={styles.panelTop}>
          <h2>{lite ? copy.lightweight : copy.view}</h2>
          {!graphicsUnavailable && (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => setMode(lite ? "3d" : "lite")}
            >
              {lite ? copy.show3d : copy.lite}
            </button>
          )}
        </div>

        <div className={styles.view} data-venue-mode={lite ? "lite" : "3d"}>
          {lite ? (
            <div className={styles.liteView}>
              {graphicsUnavailable && <p role="status">{copy.webglUnavailable}</p>}
            </div>
          ) : (
            <>
              <VenueCanvas
                snapshot={snapshot}
                position={position}
                onUnavailable={switchToFallback}
              />
              <div className={styles.stageTag}>{copy.stage}</div>
              <div className={styles.floorTag}>{copy.audience}</div>
            </>
          )}
        </div>

        {!lite && (
          <fieldset
            className={styles.movement}
            onKeyDown={moveWithKey}
            disabled={connection !== "connected"}
          >
            <legend>{copy.movement}</legend>
            <div className={styles.directions}>
              {directions.map(({ label, arrow, dx, dz }) => (
                <button
                  type="button"
                  key={label}
                  className={styles.direction}
                  aria-label={label}
                  onClick={() => move(dx, dz)}
                >
                  {arrow}
                </button>
              ))}
            </div>
            <p>{copy.movementHint}</p>
          </fieldset>
        )}
      </section>

      <aside className={styles.sidebar} aria-label={copy.guests}>
        <AudioRoom mode="showcase" />
        <section className={styles.guestPanel} aria-labelledby="venue-guests">
          <div className={styles.guestHeading}>
            <h2 id="venue-guests">{copy.guests}</h2>
            {snapshot && <span>{snapshot.guests.length}</span>}
          </div>
          {!snapshot && (
            <p role="status">
              {copy[connection === "joining" ? "joining" : "reconnecting"]}
            </p>
          )}
          {snapshot && (
            <ul className={styles.guests} aria-labelledby="venue-guests">
              {snapshot.guests.map((guest) => {
                const local = guest.id === snapshot.selfId;
                return (
                  <li
                    key={guest.id}
                    data-guest-id={guest.id}
                    data-local={local}
                    data-x={local && position ? position.x : guest.x}
                    data-z={local && position ? position.z : guest.z}
                  >
                    <span
                      className={styles.swatch}
                      style={{ background: avatarColors[guest.colorIndex] }}
                      aria-hidden="true"
                    />
                    <span>
                      {guest.displayName ??
                        `${copy.guest} ${guest.id.slice(0, 6).toUpperCase()}`}
                    </span>
                    {local && <span className={styles.you}>{copy.you}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

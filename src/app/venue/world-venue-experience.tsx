"use client";

import dynamic from "next/dynamic";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import type { StudioQuality } from "../../../docs/world-02-a/studio/quality";
import { defaultLocale } from "../../i18n/messages";
import { venueMessages } from "../../i18n/venue-messages";
import { useWorldPresence } from "../../venue/use-world-presence";
import AudioRoom from "../audio-poc/audio-room";
import styles from "./venue.module.css";
import type { WorldRendererRef } from "./world-venue-canvas";

const Canvas = dynamic(() => import("./world-venue-canvas"), { ssr: false });
const copy = venueMessages[defaultLocale];
const motionQuery = "(prefers-reduced-motion: reduce)";
const moves = [
  [copy.forward, "↑", 0, 0.48],
  [copy.left, "←", -0.48, 0],
  [copy.back, "↓", 0, -0.48],
  [copy.right, "→", 0.48, 0],
] as const;
function subscribeToMotion(notify: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export default function WorldVenueExperience({
  diagnosticsAllowed,
}: {
  diagnosticsAllowed: boolean;
}) {
  const { snapshot, connection, publishPose, publishConsent, publishGesture } =
    useWorldPresence();
  const renderer: WorldRendererRef = useRef(null);
  const reducedMotion = useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia(motionQuery).matches,
    () => true,
  );
  const [preference, setPreference] = useState<"3d" | "lite" | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [ready, setReady] = useState(false);
  const [quality, setQuality] = useState<StudioQuality>("high");
  const lite = unavailable || (preference ? preference === "lite" : reducedMotion);
  const readyForPlay = ready && connection === "connected";
  const onUnavailable = useCallback(() => setUnavailable(true), []);
  const onReady = useCallback(() => setReady(true), []);

  return (
    <div
      className={styles.layout}
      data-world-preview="true"
      data-world-connection={connection}
    >
      <section className={styles.venuePanel} aria-label={copy.view}>
        <div className={styles.panelTop}>
          <h2>{lite ? copy.lightweight : copy.view}</h2>
          {!lite && (
            <label className={styles.qualityControl}>
              {copy.worldQuality}
              <select
                data-testid="world-quality"
                value={quality}
                onChange={(event) =>
                  setQuality(event.currentTarget.value as StudioQuality)
                }
              >
                <option value="high">HIGH</option>
                <option value="balanced">BALANCED</option>
                <option value="low">LOW</option>
              </select>
            </label>
          )}
          {!unavailable && (
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                setReady(false);
                setPreference(lite ? "3d" : "lite");
              }}
            >
              {lite ? copy.show3d : copy.lite}
            </button>
          )}
        </div>
        <div className={styles.view} data-venue-mode={lite ? "lite" : "3d"}>
          {lite ? (
            <div className={styles.liteView}>
              {unavailable && <p role="status">{copy.webglUnavailable}</p>}
            </div>
          ) : (
            <>
              <Canvas
                snapshot={snapshot}
                renderer={renderer}
                quality={quality}
                diagnosticsAllowed={diagnosticsAllowed}
                onUnavailable={onUnavailable}
                onReady={onReady}
                onPose={publishPose}
                onGesture={publishGesture}
              />
              {!ready && (
                <p className={styles.worldLoading} role="status">
                  {copy.worldLoading}
                </p>
              )}
            </>
          )}
        </div>
        {!lite && (
          <fieldset className={styles.movement} disabled={!readyForPlay}>
            <legend>{copy.movement}</legend>
            <div className={styles.directions}>
              {moves.map(([label, icon, dx, dy]) => (
                <button
                  type="button"
                  key={label}
                  className={styles.direction}
                  aria-label={label}
                  onClick={() => renderer.current?.nudge(dx, dy)}
                >
                  {icon}
                </button>
              ))}
            </div>
            <p>{copy.worldControls}</p>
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
          {connection !== "connected" && (
            <p role="status">
              {connection === "replaced" ? copy.worldReplaced : copy[connection]}
            </p>
          )}
          {snapshot && (
            <ul className={styles.guests} aria-labelledby="venue-guests">
              {snapshot.guests.map((guest) => (
                <li
                  key={guest.id}
                  data-guest-id={guest.id}
                  data-local={guest.id === snapshot.selfId}
                  data-x={guest.x}
                  data-y={guest.floor}
                  data-z={-guest.y}
                  data-heading={guest.heading}
                  data-clip={guest.clip}
                  data-role={guest.role}
                >
                  <span>{guest.displayName}</span>
                  {guest.id === snapshot.selfId && (
                    <span className={styles.you}>{copy.you}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {typeof snapshot?.gestureConsent === "boolean" && (
            <label className={styles.gestureConsent}>
              <input
                type="checkbox"
                checked={snapshot.gestureConsent}
                onChange={(event) => publishConsent(event.currentTarget.checked)}
              />
              {copy.worldConsent}
            </label>
          )}
        </section>
      </aside>
    </div>
  );
}

"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { defaultLocale } from "../../i18n/messages";
import { worldUserMenuMessages } from "../../i18n/world-user-menu-messages";
import { worldVenueHudMessages } from "../../i18n/world-venue-hud-messages";
import type { WorldGuest } from "../../venue/world-contract";
import { ServiceArtwork } from "../service-ui";
import styles from "./world-user-menu.module.css";

type Point = { x: number; y: number };
type ProfileFields = {
  artistName: string | null;
  location: string | null;
  bio: string | null;
};
type Details =
  | { status: "loading" | "error" }
  | { status: "ready"; fields: ProfileFields };

const copy = worldUserMenuMessages[defaultLocale];
const roles = worldVenueHudMessages[defaultLocale];
const gap = 12;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

function placeMenu(menu: HTMLElement, anchor: Point): Point {
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft ?? 0) + gap;
  const top = (viewport?.offsetTop ?? 0) + gap;
  const right =
    left + (viewport?.width ?? document.documentElement.clientWidth) - 2 * gap;
  const bottom =
    top + (viewport?.height ?? document.documentElement.clientHeight) - 2 * gap;
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  const obstacles = Array.from(
    menu.parentElement?.querySelectorAll("[data-world-user-menu-avoid]") ?? [],
    (element) => element.getBoundingClientRect(),
  ).filter((rect) => rect.width > 0 && rect.height > 0);
  const keepAnchorClear = new DOMRect(anchor.x - 4, anchor.y - 4, 8, 8);
  obstacles.push(keepAnchorClear);

  const xs = [anchor.x - width - gap, anchor.x + gap, left, right - width];
  const ys = [
    anchor.y - 32,
    anchor.y + gap,
    anchor.y - height - gap,
    top,
    bottom - height,
  ];
  for (const rect of obstacles) {
    xs.push(rect.left - width - gap, rect.right + gap);
    ys.push(rect.top - height - gap, rect.bottom + gap);
  }

  let best = { x: left, y: top };
  let leastOverlap = Infinity;
  let nearest = Infinity;
  for (const candidateX of xs) {
    const x = clamp(candidateX, left, right - width);
    for (const candidateY of ys) {
      const y = clamp(candidateY, top, bottom - height);
      const overlap = obstacles.reduce(
        (area, rect) =>
          area +
          Math.max(0, Math.min(x + width, rect.right) - Math.max(x, rect.left)) *
            Math.max(0, Math.min(y + height, rect.bottom) - Math.max(y, rect.top)),
        0,
      );
      const distance =
        Math.hypot(
          anchor.x - clamp(anchor.x, x, x + width),
          anchor.y - clamp(anchor.y, y, y + height),
        ) +
        Math.hypot(anchor.x - (x + width / 2), anchor.y - (y + height / 2)) / 8;
      if (overlap < leastOverlap || (overlap === leastOverlap && distance < nearest)) {
        best = { x, y };
        leastOverlap = overlap;
        nearest = distance;
      }
    }
  }
  return best;
}

function textField(value: unknown) {
  return typeof value === "string" ? value.trim() || null : null;
}

export default function WorldUserMenu({
  guest,
  anchor,
  onClose,
}: {
  guest: Pick<WorldGuest, "id" | "displayName" | "role">;
  anchor: Point;
  onClose: (restoreFocus: boolean) => void;
}) {
  const menuRef = useRef<HTMLElement>(null);
  const request = useRef<AbortController | null>(null);
  const nameId = useId();
  const detailsId = useId();
  const [details, setDetails] = useState<Details | null>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const update = () => {
      const { x, y } = placeMenu(menu, anchor);
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
    };
    update();
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    document.addEventListener("fullscreenchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      document.removeEventListener("fullscreenchange", update);
    };
  }, [anchor]);

  useLayoutEffect(() => {
    menuRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    function closeOnOutside(event: PointerEvent) {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        onClose(false);
      }
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    }
    document.addEventListener("pointerdown", closeOnOutside, true);
    document.addEventListener("keydown", closeOnEscape, true);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside, true);
      document.removeEventListener("keydown", closeOnEscape, true);
    };
  }, [onClose]);

  useEffect(() => () => request.current?.abort(), []);

  async function toggleProfile() {
    request.current?.abort();
    if (details) {
      setDetails(null);
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setDetails({ status: "loading" });
    try {
      const response = await fetch(`/api/profiles/${encodeURIComponent(guest.id)}`, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Public profile unavailable");
      const data = await response.json();
      if (data?.publicId !== guest.id) throw new Error("Public profile ID mismatch");
      if (controller.signal.aborted) return;
      setDetails({
        status: "ready",
        fields: {
          artistName: textField(data.artistName),
          location: textField(data.location),
          bio: textField(data.bio),
        },
      });
    } catch {
      if (!controller.signal.aborted) setDetails({ status: "error" });
    }
  }

  const fields = details?.status === "ready" ? details.fields : null;
  const hasPublicDetails =
    fields && (fields.artistName || fields.location || fields.bio);

  return (
    <section
      ref={menuRef}
      className={styles.menu}
      aria-labelledby={nameId}
      role="dialog"
      tabIndex={-1}
      data-testid="world-user-menu"
      data-user-id={guest.id}
    >
      <header className={styles.header}>
        <ServiceArtwork
          className={styles.avatar}
          loading="eager"
          name={guest.displayName}
          src={`/api/media/artist-avatar/${encodeURIComponent(guest.id)}`}
        />
        <div className={styles.identity}>
          <div className={styles.nameLine}>
            <h2 id={nameId} title={guest.displayName}>
              {guest.displayName}
            </h2>
            <span className={styles.role}>{roles[guest.role]}</span>
          </div>
          <span className={styles.online}>{copy.online}</span>
        </div>
        <button
          type="button"
          className={styles.close}
          aria-label={copy.close}
          onClick={() => onClose(true)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </header>
      <div className={styles.body} data-expanded={details !== null}>
        <button
          type="button"
          className={styles.action}
          aria-controls={detailsId}
          aria-expanded={details !== null}
          onClick={() => void toggleProfile()}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d={
                details
                  ? "M19 12H5m6-6-6 6 6 6"
                  : "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm3-3.8a4 4 0 0 1 0 7.6"
              }
            />
          </svg>
          {details ? copy.back : copy.profile}
          {!details && (
            <svg className={styles.chevron} viewBox="0 0 24 24" aria-hidden="true">
              <path d="m9 6 6 6-6 6" />
            </svg>
          )}
        </button>
        <div
          id={detailsId}
          className={styles.details}
          hidden={!details}
          aria-live="polite"
        >
          {details?.status === "loading" && <p>{copy.loading}</p>}
          {details?.status === "error" && <p>{copy.error}</p>}
          {fields && !hasPublicDetails && <p>{copy.empty}</p>}
          {fields?.artistName && <p className={styles.artist}>{fields.artistName}</p>}
          {fields?.location && <p>{fields.location}</p>}
          {fields?.bio && <p className={styles.bio}>{fields.bio}</p>}
        </div>
      </div>
    </section>
  );
}

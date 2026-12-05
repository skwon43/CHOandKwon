"use client";

import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { defaultLocale } from "../../i18n/messages";
import { worldUserMenuMessages } from "../../i18n/world-user-menu-messages";
import { worldVenueHudMessages } from "../../i18n/world-venue-hud-messages";
import type { WorldGuest } from "../../venue/world-contract";
import { ServiceArtwork } from "../service-ui";
import {
  type SocialProfileActions,
  WorldSocialProfileActions,
} from "./world-social-windows";
import styles from "./world-user-menu.module.css";

type Point = { x: number; y: number };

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

export default function WorldUserMenu({
  guest,
  online,
  anchor,
  onClose,
  onViewProfile,
  social,
}: {
  guest: Pick<WorldGuest, "id" | "displayName" | "role">;
  online: boolean;
  anchor: Point;
  onClose: (restoreFocus: boolean) => void;
  onViewProfile: () => void;
  social?: SocialProfileActions;
}) {
  const menuRef = useRef<HTMLElement>(null);
  const nameId = useId();

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const update = () => {
      const { x, y } = placeMenu(menu, anchor);
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(menu);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    document.addEventListener("fullscreenchange", update);
    return () => {
      resize.disconnect();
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
          {online && <span className={styles.online}>{copy.online}</span>}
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
      <div className={styles.body}>
        <button
          type="button"
          className={styles.action}
          aria-haspopup="dialog"
          onClick={onViewProfile}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.9M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm3-3.8a4 4 0 0 1 0 7.6" />
          </svg>
          {copy.profile}
          <svg className={styles.chevron} viewBox="0 0 24 24" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
        {social && <WorldSocialProfileActions actions={social} />}
      </div>
    </section>
  );
}

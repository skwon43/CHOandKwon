"use client";

import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { defaultLocale } from "../../i18n/messages";
import { worldFloatingWindowMessages } from "../../i18n/world-floating-window-messages";
import styles from "./world-floating-window.module.css";

type Point = { x: number; y: number };
type Drag = { pointerId: number; offset: Point; moved: boolean };

const copy = worldFloatingWindowMessages[defaultLocale];
const gutter = 12;
const arrows = new Map<string, Point>([
  ["ArrowUp", { x: 0, y: -1 }],
  ["ArrowDown", { x: 0, y: 1 }],
  ["ArrowLeft", { x: -1, y: 0 }],
  ["ArrowRight", { x: 1, y: 0 }],
]);

function readPosition(key: string): Point | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      value &&
      typeof value === "object" &&
      "x" in value &&
      "y" in value &&
      typeof value.x === "number" &&
      typeof value.y === "number" &&
      Number.isFinite(value.x) &&
      Number.isFinite(value.y)
    ) {
      return { x: value.x, y: value.y };
    }
  } catch {
    // The current window still works when browser storage is unavailable.
  }
  return null;
}

function persistPosition(key: string, point: Point | null) {
  try {
    if (point) localStorage.setItem(key, JSON.stringify(point));
    else localStorage.removeItem(key);
  } catch {
    // Keep the in-memory position for this visit.
  }
}

function clampPosition(element: HTMLElement, point: Point): Point {
  const viewport = window.visualViewport;
  const left = (viewport?.offsetLeft ?? 0) + gutter;
  const top = (viewport?.offsetTop ?? 0) + gutter;
  const width = viewport?.width ?? document.documentElement.clientWidth;
  const height = viewport?.height ?? document.documentElement.clientHeight;
  return {
    x: Math.max(
      left,
      Math.min(point.x, left + width - 2 * gutter - element.offsetWidth),
    ),
    y: Math.max(
      top,
      Math.min(point.y, top + height - 2 * gutter - element.offsetHeight),
    ),
  };
}

function applyPosition(element: HTMLElement, point: Point | null) {
  if (!point) {
    element.style.removeProperty("--floating-x");
    element.style.removeProperty("--floating-y");
    element.style.removeProperty("--floating-right");
    return;
  }
  element.style.setProperty("--floating-x", `${point.x}px`);
  element.style.setProperty("--floating-y", `${point.y}px`);
  element.style.setProperty("--floating-right", "auto");
}

function Icon({ kind }: { kind: "minimize" | "expand" | "reset" | "close" }) {
  const paths = {
    minimize: "M6 12h12",
    expand: "M6 6h12v12H6z",
    reset: "M4 11a8 8 0 1 1 1.9 6.1M4 5v6h6",
    close: "m6 6 12 12M18 6 6 18",
  };
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[kind]} />
    </svg>
  );
}

export default function WorldFloatingWindow({
  title,
  storageKey,
  onClose,
  children,
  activation = 0,
  onMinimizedChange,
}: {
  title: string;
  storageKey: string;
  onClose: () => void;
  children: ReactNode;
  activation?: number;
  onMinimizedChange?: (minimized: boolean) => void;
}) {
  const windowRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const position = useRef<Point | null>(null);
  const drag = useRef<Drag | null>(null);
  const previousActivation = useRef<number | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [dragging, setDragging] = useState(false);
  const titleId = useId();
  const contentId = useId();

  useEffect(() => {
    onMinimizedChange?.(minimized);
  }, [minimized, onMinimizedChange]);

  useLayoutEffect(() => {
    const element = windowRef.current;
    if (!element) return;
    position.current = readPosition(storageKey);
    const reflow = () => {
      const saved = position.current;
      applyPosition(element, saved && clampPosition(element, saved));
    };
    reflow();
    const observer = new ResizeObserver(reflow);
    observer.observe(element);
    const viewport = window.visualViewport;
    window.addEventListener("resize", reflow);
    document.addEventListener("fullscreenchange", reflow);
    viewport?.addEventListener("resize", reflow);
    viewport?.addEventListener("scroll", reflow);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", reflow);
      document.removeEventListener("fullscreenchange", reflow);
      viewport?.removeEventListener("resize", reflow);
      viewport?.removeEventListener("scroll", reflow);
    };
  }, [storageKey]);

  useLayoutEffect(() => {
    if (previousActivation.current === activation) return;
    previousActivation.current = activation;
    setMinimized(false);
    if (contentRef.current) contentRef.current.scrollTop = 0;
    windowRef.current?.focus({ preventScroll: true });
  }, [activation]);

  function moveTo(element: HTMLElement, point: Point) {
    const next = clampPosition(element, point);
    position.current = next;
    applyPosition(element, next);
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    const element = windowRef.current;
    if (!element || drag.current || !event.isPrimary || event.button !== 0) return;
    const handle = event.currentTarget;
    const rect = element.getBoundingClientRect();
    event.preventDefault();
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      offset: { x: event.clientX - rect.left, y: event.clientY - rect.top },
      moved: false,
    };
    setDragging(true);
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    const element = windowRef.current;
    if (!element || !current || current.pointerId !== event.pointerId) return;
    current.moved = true;
    moveTo(element, {
      x: event.clientX - current.offset.x,
      y: event.clientY - current.offset.y,
    });
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (current.moved) persistPosition(storageKey, position.current);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function moveByKey(event: KeyboardEvent<HTMLDivElement>) {
    const direction = arrows.get(event.key);
    const element = windowRef.current;
    if (!direction || !element || event.altKey || event.ctrlKey || event.metaKey)
      return;
    event.preventDefault();
    event.stopPropagation();
    const { left, top } = element.getBoundingClientRect();
    const step = event.shiftKey ? 32 : 12;
    moveTo(element, { x: left + direction.x * step, y: top + direction.y * step });
    persistPosition(storageKey, position.current);
  }

  function resetPosition() {
    const element = windowRef.current;
    if (!element) return;
    position.current = null;
    applyPosition(element, null);
    persistPosition(storageKey, null);
  }

  function handleEscape(event: KeyboardEvent<HTMLElement>) {
    if (
      event.key !== "Escape" ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }

  return (
    <section
      ref={windowRef}
      className={styles.window}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      data-testid="world-floating-window"
      data-world-user-menu-avoid
      data-minimized={minimized}
      data-dragging={dragging}
      onKeyDown={handleEscape}
    >
      <header className={styles.header}>
        {/* biome-ignore lint/a11y/useSemanticElements: This title-bar drag handle groups movement controls outside a form. */}
        <div
          role="group"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: Arrow keys move the focused window handle.
          tabIndex={0}
          className={styles.drag}
          aria-label={copy.move}
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
          title={copy.move}
          data-testid="world-window-drag"
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onLostPointerCapture={finishDrag}
          onKeyDown={moveByKey}
        >
          <span className={styles.grip} aria-hidden="true" />
          <h2>{title}</h2>
        </div>
        <span id={titleId} className="sr-only">
          {title}
        </span>
        <h2 className={styles.sheetTitle}>{title}</h2>
        <div className={styles.actions}>
          <button
            type="button"
            aria-label={minimized ? copy.expand : copy.minimize}
            title={minimized ? copy.expand : copy.minimize}
            aria-controls={contentId}
            aria-expanded={!minimized}
            data-testid="world-window-minimize"
            onClick={() => setMinimized((value) => !value)}
          >
            <Icon kind={minimized ? "expand" : "minimize"} />
          </button>
          <button
            type="button"
            className={styles.reset}
            aria-label={copy.reset}
            title={copy.reset}
            data-testid="world-window-reset"
            onClick={resetPosition}
          >
            <Icon kind="reset" />
          </button>
          <button
            type="button"
            aria-label={copy.close}
            title={copy.close}
            data-testid="world-window-close"
            onClick={onClose}
          >
            <Icon kind="close" />
          </button>
        </div>
      </header>
      <section
        ref={contentRef}
        id={contentId}
        aria-labelledby={titleId}
        className={styles.content}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users can scroll this bounded region.
        tabIndex={0}
        hidden={minimized}
      >
        {children}
      </section>
    </section>
  );
}

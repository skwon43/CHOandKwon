export type WorldAvatarChatBubble = {
  guestId: string;
  text: string;
  expiresAt: number;
};

export const WORLD_CHAT_BUBBLE_RANGE_SQUARED = 8 ** 2;
const maxVisible = 5;
const fadeMs = 180;
const maxLength = 60;
const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

export function worldChatBubbleText(text: string) {
  const normalized = text.trim().replace(/\s+/gu, " ");
  const characters = segmenter
    ? Array.from(segmenter.segment(normalized), ({ segment }) => segment)
    : Array.from(normalized);
  return characters.length <= maxLength
    ? normalized
    : `${characters.slice(0, maxLength - 1).join("")}…`;
}

type Projection = {
  message: WorldAvatarChatBubble;
  label: HTMLSpanElement;
  x: number;
  y: number;
  distanceSquared: number;
  self: boolean;
};

type BubbleOverlay = Pick<Projection, "message" | "label"> & {
  element: HTMLSpanElement;
};

function keepBubbleBelowHud(overlay: BubbleOverlay, height: string) {
  const floor = `calc(var(--world-label-safe-top, 0px) + ${height} + 1rem)`;
  overlay.label.style.setProperty("--world-chat-label-floor", floor);
  overlay.element.style.setProperty("--world-chat-label-floor", floor);
}

export function createWorldAvatarChat(layer: HTMLElement, className: string) {
  const messages = new Map<string, WorldAvatarChatBubble>();
  const overlays = new Map<string, BubbleOverlay>();
  const projections: Projection[] = [];
  let now = 0;
  const bubbleSizes = new ResizeObserver((entries) => {
    for (const { target, borderBoxSize, contentRect } of entries) {
      if (!(target instanceof HTMLElement)) continue;
      const overlay = overlays.get(target.dataset.senderId ?? "");
      if (overlay?.element !== target) continue;
      const borderHeight = borderBoxSize?.[0]?.blockSize;
      keepBubbleBelowHud(
        overlay,
        borderHeight === undefined
          ? `${contentRect.height}px + 0.74rem + 2px`
          : `${borderHeight}px`,
      );
    }
  });

  function remove(guestId: string) {
    const overlay = overlays.get(guestId);
    if (!overlay) return;
    bubbleSizes.unobserve(overlay.element);
    overlay.label.style.removeProperty("--world-chat-label-floor");
    overlay.element.remove();
    overlays.delete(guestId);
  }

  return {
    setMessages(next: readonly WorldAvatarChatBubble[]) {
      messages.clear();
      const timestamp = Date.now();
      for (const message of next) {
        const previous = messages.get(message.guestId);
        if (
          message.expiresAt > timestamp &&
          (!previous || previous.expiresAt <= message.expiresAt)
        ) {
          messages.set(message.guestId, message);
        }
      }
      for (const guestId of overlays.keys()) {
        if (!messages.has(guestId)) remove(guestId);
      }
    },
    beginFrame() {
      if (!messages.size) return false;
      projections.length = 0;
      now = Date.now();
      return true;
    },
    messageFor(guestId: string) {
      const message = messages.get(guestId);
      return message && message.expiresAt > now ? message : undefined;
    },
    place(projection: Projection) {
      projections.push(projection);
    },
    endFrame() {
      projections.sort((a, b) => a.distanceSquared - b.distanceSquared);
      projections.length = Math.min(projections.length, maxVisible);
      for (const guestId of overlays.keys()) {
        if (!projections.some(({ message }) => message.guestId === guestId))
          remove(guestId);
      }
      for (const { message, label, x, y, self } of projections) {
        const { guestId, expiresAt, text } = message;
        let overlay = overlays.get(guestId);
        if (
          !overlay ||
          overlay.label !== label ||
          overlay.message.expiresAt !== expiresAt ||
          overlay.message.text !== text
        ) {
          remove(guestId);
          const element = document.createElement("span");
          element.className = className;
          element.dataset.worldChatBubble = "";
          element.dataset.senderId = guestId;
          element.dataset.self = String(self);
          element.setAttribute("aria-hidden", "true");
          element.textContent = worldChatBubbleText(text);
          overlay = { message, label, element };
          keepBubbleBelowHud(overlay, "2rem");
          overlays.set(guestId, overlay);
          layer.append(element);
          bubbleSizes.observe(element, { box: "border-box" });
        }
        overlay.element.style.left = `${x}px`;
        overlay.element.style.setProperty("--world-actor-y", `${y}px`);
        overlay.element.toggleAttribute("data-expiring", now >= expiresAt - fadeMs);
      }
      for (const [guestId, message] of messages) {
        if (message.expiresAt <= now) messages.delete(guestId);
      }
    },
    dispose() {
      bubbleSizes.disconnect();
    },
  };
}

export type WorldAvatarChatBubble = {
  guestId: string;
  text: string;
  expiresAt: number;
};

export const WORLD_CHAT_BUBBLE_RANGE_SQUARED = 8 ** 2;
const maxVisible = 5;
const fadeMs = 220;
const maxLength = 60;
const screenInset = 8;
const labelGap = 8;
const collisionGap = 6;
const maximumLift = 72;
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
  bubbleSize?: Size;
  labelSize?: Size;
  placed: boolean;
};

type Size = { width: number; height: number };
type Bounds = { left: number; top: number; right: number; bottom: number };

export function placeWorldChatBubble(
  { x, y, bubble, label }: { x: number; y: number; bubble: Size; label: Size },
  viewport: Size & { safeTop: number },
  occupied: readonly Bounds[],
) {
  if (Math.max(bubble.width, label.width) > viewport.width - 2 * screenInset)
    return null;

  const stackHeight = bubble.height + labelGap + label.height;
  const lastTop = viewport.height - screenInset - stackHeight;
  if (lastTop < viewport.safeTop) return null;

  // Keep the projected anchor, shifting only the painted boxes at the viewport edge.
  const leftFor = (width: number) =>
    Math.min(
      Math.max(x - width / 2, screenInset),
      viewport.width - screenInset - width,
    );
  const bubbleLeft = leftFor(bubble.width);
  const labelLeft = leftFor(label.width);
  const left = Math.min(bubbleLeft, labelLeft);
  const right = Math.max(bubbleLeft + bubble.width, labelLeft + label.width);
  const idealTop = Math.min(Math.max(y - stackHeight, viewport.safeTop), lastTop);
  const earliestTop = Math.max(viewport.safeTop, idealTop - maximumLift);

  for (let top = idealTop; top >= earliestTop; ) {
    const bottom = top + stackHeight;
    const clash = occupied.find(
      (box) =>
        left < box.right + collisionGap &&
        right > box.left - collisionGap &&
        top < box.bottom + collisionGap &&
        bottom > box.top - collisionGap,
    );
    if (!clash) {
      return {
        box: { left, top, right, bottom },
        bubbleShift: bubbleLeft + bubble.width / 2 - x,
        labelShift: labelLeft + label.width / 2 - x,
      };
    }
    top = clash.top - collisionGap - stackHeight;
  }
  return null;
}

export function createWorldAvatarChat(layer: HTMLElement, className: string) {
  const messages = new Map<string, WorldAvatarChatBubble>();
  const overlays = new Map<string, BubbleOverlay>();
  const observed = new WeakMap<Element, BubbleOverlay>();
  const projections: Projection[] = [];
  const occupied: Bounds[] = [];
  let now = 0;
  let safeTop = 0;
  const hudInset = document.createElement("span");
  hudInset.setAttribute("aria-hidden", "true");
  hudInset.style.cssText =
    "position:absolute;inset:0 auto auto 0;width:0;height:max(0px,calc(var(--world-label-safe-top,0px) - 0.75rem));visibility:hidden";
  layer.append(hudInset);

  const bubbleSizes = new ResizeObserver((entries) => {
    for (const { target, borderBoxSize } of entries) {
      if (target === hudInset) {
        safeTop = borderBoxSize?.[0]?.blockSize ?? hudInset.offsetHeight;
        continue;
      }
      const overlay = observed.get(target);
      if (!overlay || !(target instanceof HTMLElement)) continue;
      const size = {
        width: borderBoxSize?.[0]?.inlineSize ?? target.offsetWidth,
        height: borderBoxSize?.[0]?.blockSize ?? target.offsetHeight,
      };
      if (target === overlay.label) overlay.labelSize = size;
      else overlay.bubbleSize = size;
    }
  });
  bubbleSizes.observe(hudInset);

  function unplace({ label, element }: BubbleOverlay) {
    label.removeAttribute("data-chat-tone");
    label.style.removeProperty("--world-chat-label-y");
    label.style.removeProperty("--world-chat-shift-x");
    element.removeAttribute("data-placed");
  }

  function remove(guestId: string) {
    const overlay = overlays.get(guestId);
    if (!overlay) return;
    bubbleSizes.unobserve(overlay.element);
    bubbleSizes.unobserve(overlay.label);
    observed.delete(overlay.element);
    observed.delete(overlay.label);
    if (overlay.placed) unplace(overlay);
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
    endFrame(width: number, height: number) {
      projections.sort(
        (a, b) =>
          a.distanceSquared - b.distanceSquared ||
          a.message.guestId.localeCompare(b.message.guestId),
      );
      projections.length = Math.min(projections.length, maxVisible);
      for (const guestId of overlays.keys()) {
        if (!projections.some(({ message }) => message.guestId === guestId))
          remove(guestId);
      }
      occupied.length = 0;
      const viewport = { width, height, safeTop };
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
          const body = document.createElement("span");
          body.textContent = worldChatBubbleText(text);
          element.append(body);
          overlay = { message, label, element, placed: false };
          overlays.set(guestId, overlay);
          layer.append(element);
          observed.set(element, overlay);
          observed.set(label, overlay);
          bubbleSizes.observe(element, { box: "border-box" });
          bubbleSizes.observe(label, { box: "border-box" });
        }
        const placement =
          overlay.bubbleSize &&
          overlay.labelSize &&
          overlay.labelSize.height > 0 &&
          placeWorldChatBubble(
            { x, y, bubble: overlay.bubbleSize, label: overlay.labelSize },
            viewport,
            occupied,
          );
        if (!placement) {
          if (overlay.placed) {
            unplace(overlay);
            overlay.placed = false;
          }
          continue;
        }
        occupied.push(placement.box);
        const { element } = overlay;
        element.style.left = `${x}px`;
        element.style.top = `${placement.box.top}px`;
        element.style.setProperty("--world-chat-shift-x", `${placement.bubbleShift}px`);
        label.style.setProperty("--world-chat-label-y", `${placement.box.bottom}px`);
        label.style.setProperty("--world-chat-shift-x", `${placement.labelShift}px`);
        if (!overlay.placed) {
          label.dataset.chatTone = self ? "self" : "peer";
          element.setAttribute("data-placed", "");
          overlay.placed = true;
        }
        element.toggleAttribute("data-expiring", now >= expiresAt - fadeMs);
      }
      for (const [guestId, message] of messages) {
        if (message.expiresAt <= now) messages.delete(guestId);
      }
    },
    dispose() {
      bubbleSizes.disconnect();
      for (const guestId of overlays.keys()) remove(guestId);
      hudInset.remove();
    },
  };
}

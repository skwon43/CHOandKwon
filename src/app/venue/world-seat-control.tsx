import { defaultLocale } from "../../i18n/messages";
import { venueMessages } from "../../i18n/venue-messages";
import type { WorldSeatRejection } from "../../venue/world-contract";
import type { WorldSeatPrompt } from "../../venue/world-seat-render";
import styles from "./world-venue.module.css";

const copy = venueMessages[defaultLocale];

function labelFor(prompt: WorldSeatPrompt) {
  switch (prompt.state) {
    case "available":
      return prompt.seatType === "bar-stool" ? copy.sitOnStool : copy.sitOnSofa;
    case "occupied":
      return copy.seatOccupied;
    case "sit-down":
      return copy.sittingDown;
    case "stand-up":
      return copy.standingUp;
    case "seated":
      return copy.standFromSeat;
  }
}

function feedbackFor(rejection: WorldSeatRejection | undefined) {
  if (!rejection) return null;
  if (rejection === "occupied") return copy.seatOccupied;
  if (rejection === "too-far") return copy.seatTooFar;
  if (rejection === "blocked") return copy.seatBlocked;
  return copy.seatUnavailable;
}

export default function WorldSeatControl({
  prompt,
  rejection,
  pending,
  keyboard,
  onInteract,
}: {
  prompt: WorldSeatPrompt | null;
  rejection?: WorldSeatRejection;
  pending: boolean;
  keyboard: boolean;
  onInteract: () => void;
}) {
  const feedback = feedbackFor(rejection);
  if (!prompt && !feedback) return null;
  const actionable = prompt?.state === "available" || prompt?.state === "seated";
  return (
    <div className={styles.seatControl} data-world-user-menu-avoid>
      {feedback && (
        <span
          className={styles.seatFeedback}
          role="status"
          data-testid="world-seat-feedback"
        >
          {feedback}
        </span>
      )}
      {prompt && (
        <button
          type="button"
          className={styles.seatButton}
          data-testid="world-seat-action"
          data-seat-id={prompt.seatId}
          data-seat-state={prompt.state}
          aria-label={labelFor(prompt)}
          aria-keyshortcuts={keyboard && actionable ? "E" : undefined}
          aria-busy={pending || undefined}
          disabled={!actionable || pending}
          onClick={onInteract}
        >
          {keyboard && actionable && <kbd>E</kbd>}
          {labelFor(prompt)}
        </button>
      )}
    </div>
  );
}

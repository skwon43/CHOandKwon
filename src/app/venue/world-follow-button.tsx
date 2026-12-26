"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { libraryMessages } from "../../i18n/library-messages";
import { defaultLocale } from "../../i18n/messages";
import { worldVenueHudMessages } from "../../i18n/world-venue-hud-messages";
import type { VenueFollows } from "../../venue/world-follow";
import { ServiceButton } from "../service-ui";
import styles from "./world-venue-hud.module.css";

const library = libraryMessages[defaultLocale];
const copy = worldVenueHudMessages[defaultLocale];

export function WorldFollowButton({
  follows,
  viewerId,
  artistId,
  stageArtist,
}: {
  follows: VenueFollows;
  viewerId: string;
  artistId: string;
  stageArtist?: string;
}) {
  const action = useMemo(
    () => follows(viewerId, artistId),
    [follows, viewerId, artistId],
  );
  const state = useSyncExternalStore(
    action.subscribe,
    action.snapshot,
    () => "loading",
  );
  const pending = state === "loading" || state === "saving";
  const selected = state === "following";
  const retry = state === "error";
  const label = retry
    ? copy.retryFollow
    : selected
      ? library.unfollowArtist
      : library.followArtist;

  if (state === "expired") {
    return (
      <Link
        href="/auth?returnTo=%2Fvenue"
        className={stageArtist ? styles.stageFollow : undefined}
        aria-label={library.signInToFollow}
      >
        {stageArtist ? copy.signInFollow : library.signInToFollow}
      </Link>
    );
  }

  if (!stageArtist) {
    return (
      <ServiceButton disabled={pending} onClick={action.change}>
        {pending ? "…" : label}
      </ServiceButton>
    );
  }

  return (
    <button
      className={styles.stageFollow}
      type="button"
      data-testid="world-stage-follow"
      title={label}
      aria-label={`${label} · ${stageArtist}`}
      aria-busy={pending}
      aria-pressed={pending || retry ? undefined : selected}
      disabled={pending}
      onClick={action.change}
    >
      {pending ? "…" : retry ? copy.retry : selected ? copy.following : copy.follow}
    </button>
  );
}

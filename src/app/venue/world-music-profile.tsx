"use client";

import { type Dispatch, useEffect, useId, useState } from "react";
import { libraryMessages } from "../../i18n/library-messages";
import { defaultLocale } from "../../i18n/messages";
import { worldMusicProfileMessages } from "../../i18n/world-music-profile-messages";
import { worldVenueHudMessages } from "../../i18n/world-venue-hud-messages";
import {
  readMusicProfile,
  readMusicProfileArtist,
  readMusicProfileSchedule,
} from "../../venue/public-music-profile";
import type { WorldGuest } from "../../venue/world-contract";
import { LibraryAction } from "../discover/library-action";
import { ServiceArtwork, ServiceLink } from "../service-ui";
import { LocalPerformanceTime } from "../showcases/public-performance-view";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import { stageDuration } from "../showcases/schedule-view";
import styles from "./world-music-profile.module.css";
import {
  type SocialProfileActions,
  WorldSocialProfileActions,
} from "./world-social-windows";

type Props = {
  guest: Pick<WorldGuest, "id" | "displayName"> & Partial<Pick<WorldGuest, "role">>;
  social?: SocialProfileActions;
  presence: "online" | "offline" | "unknown";
};

type Read<T> = { status: "loading" | "error" } | { status: "ready"; value: T };

const copy = worldMusicProfileMessages[defaultLocale];
const libraryCopy = libraryMessages[defaultLocale];
const roles = worldVenueHudMessages[defaultLocale];

async function readArtistFollowing(publicId: string, signal: AbortSignal) {
  const response = await fetch(
    `/api/engagement/follows/${encodeURIComponent(publicId)}`,
    { signal },
  );
  if (!response.ok) throw new Error("Follow state unavailable");
  const { following } = await response.json();
  if (typeof following !== "boolean") throw new Error("Invalid follow state");
  return following;
}

export default function WorldMusicProfile(props: Props) {
  return <MusicProfileContent key={props.guest.id} {...props} />;
}

function MusicProfileContent({ guest, presence, social }: Props) {
  const id = guest.id;
  const [profile, setProfile] = useState<
    Read<Awaited<ReturnType<typeof readMusicProfile>>>
  >({
    status: "loading",
  });
  const [artist, setArtist] = useState<
    Read<Awaited<ReturnType<typeof readMusicProfileArtist>>>
  >({
    status: "loading",
  });
  const [schedule, setSchedule] = useState<
    Read<Awaited<ReturnType<typeof readMusicProfileSchedule>>>
  >({
    status: "loading",
  });
  const [following, setFollowing] = useState<Read<boolean>>({ status: "loading" });
  const heading = useId();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    function settle<T>(request: Promise<T>, write: Dispatch<Read<T>>) {
      void request.then(
        (value) => {
          if (!signal.aborted) write({ status: "ready", value });
        },
        () => {
          if (!signal.aborted) write({ status: "error" });
        },
      );
    }

    settle(readMusicProfile(id, signal), setProfile);
    settle(
      readMusicProfileArtist(id, signal).then((result) => {
        if (result && !signal.aborted) {
          settle(readMusicProfileSchedule(id, signal), setSchedule);
          settle(readArtistFollowing(id, signal), setFollowing);
        }
        return result;
      }),
      setArtist,
    );
    return () => controller.abort();
  }, [id]);

  const publicArtist = artist.status === "ready" ? artist.value : null;
  const bio = profile.status === "ready" ? profile.value.bio : publicArtist?.bio;
  const loading = profile.status === "loading" || artist.status === "loading";
  const profileKind =
    artist.status === "ready"
      ? publicArtist
        ? "artist"
        : "audience"
      : artist.status === "loading"
        ? "loading"
        : "unknown";
  const encodedId = encodeURIComponent(id);

  return (
    <section
      aria-labelledby={heading}
      className={styles.profile}
      data-testid="world-music-profile"
      data-user-id={id}
      data-profile-kind={profileKind}
      data-presence={presence}
    >
      <div className={styles.hero}>
        <ServiceArtwork
          name={guest.displayName}
          kind="banner"
          className={styles.banner}
          src={publicArtist ? `/api/media/artist-banner/${encodedId}` : null}
          loading="eager"
        />
        <div className={styles.identity}>
          <ServiceArtwork
            className={styles.avatar}
            name={guest.displayName}
            src={publicArtist ? `/api/media/artist-avatar/${encodedId}` : null}
            loading="eager"
          />
          <div className={styles.display}>
            <h2 id={heading}>{guest.displayName}</h2>
            {publicArtist?.name && publicArtist.name !== guest.displayName && (
              <p className={styles.artistName}>{publicArtist.name}</p>
            )}
          </div>
        </div>
      </div>

      <div className={styles.summary}>
        <div className={styles.badges}>
          {presence === "online" && guest.role && (
            <span className={styles.role}>{roles[guest.role]}</span>
          )}
          {publicArtist && <span className={styles.artist}>{copy.artist}</span>}
          <span className={styles.presence} aria-live="polite">
            {copy[presence]}
          </span>
        </div>
        {social && <WorldSocialProfileActions actions={social} />}
        {publicArtist && following.status === "ready" && (
          <LibraryAction
            kind="follow"
            publicId={id}
            selected={following.value}
            prominent={false}
            signInHref="/auth?returnTo=%2Fvenue"
            onSelectedChange={(value) => setFollowing({ status: "ready", value })}
          />
        )}
        {publicArtist && following.status === "error" && (
          <p className={styles.notice} role="status">{libraryCopy.loadFailed}</p>
        )}
        {bio ? (
          <p className={styles.bio}>{bio}</p>
        ) : loading ? (
          <p className={styles.notice} role="status">
            {copy.loadingProfile}
          </p>
        ) : (
          <p className={styles.notice}>
            {profile.status === "error" ? copy.unavailableProfile : copy.emptyBio}
          </p>
        )}
        {artist.status === "error" && (
          <p className={styles.notice} role="status">
            {copy.unavailableArtist}
          </p>
        )}
        {publicArtist && (
          <ServiceLink
            className={styles.artistPage}
            href={`/discover/artists/${encodedId}`}
            target="_blank"
            rel="noopener"
          >
            {copy.artistPage}
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M13 5h6v6m0-6-9 9m7-1v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h5" />
            </svg>
          </ServiceLink>
        )}
      </div>

      {publicArtist && (
        <>
          <section className={styles.section} data-testid="world-profile-tracks">
            <h3>{copy.tracks}</h3>
            {publicArtist.tracks.length ? (
              <ul>
                {publicArtist.tracks.map((track) => (
                  <li key={track.id} className={styles.track}>
                    <span>{track.title}</span>
                    {track.durationSeconds !== null && (
                      <span className={styles.trackDuration}>
                        {stageDuration(Math.round(track.durationSeconds))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.notice}>{copy.emptyTracks}</p>
            )}
          </section>
          <section className={styles.section} data-testid="world-profile-upcoming">
            <h3>{copy.upcoming}</h3>
            {schedule.status === "ready" ? (
              schedule.value.length ? (
                <ul>
                  {schedule.value.map((performance) => (
                    <li key={performance.id} className={styles.performance}>
                      <ServiceLink
                        tone="quiet"
                        href={publicPerformanceHref(performance.id)}
                        className={styles.performanceLink}
                        target="_blank"
                        rel="noopener"
                      >
                        {performance.title ?? copy.scheduledPerformance}
                      </ServiceLink>
                      <LocalPerformanceTime value={performance.startsAt} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.notice}>{copy.emptyUpcoming}</p>
              )
            ) : (
              <p className={styles.notice} role="status">
                {schedule.status === "loading"
                  ? copy.loadingUpcoming
                  : copy.unavailableUpcoming}
              </p>
            )}
          </section>
        </>
      )}
    </section>
  );
}

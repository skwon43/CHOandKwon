import Link from "next/link";
import type { ReactNode } from "react";
import { DISCOVERY_QUERY_MAX_LENGTH, type DiscoveryQuery } from "../../discovery/query";
import type { listPublicArtists, listPublicTracks } from "../../discovery/repository";
import { discoveryMessages } from "../../i18n/discovery-messages";
import { libraryMessages } from "../../i18n/library-messages";
import { defaultLocale } from "../../i18n/messages";
import { showcaseMessages } from "../../i18n/showcase-messages";
import { venueMessages } from "../../i18n/venue-messages";
import type { ShowcasePerformanceView } from "../../showcase/types";
import authStyles from "../auth/auth.module.css";
import styles from "./discovery.module.css";
import { EngagementControl, type EngagementView } from "./engagement";

export const copy = discoveryMessages[defaultLocale];

const showcaseCopy = showcaseMessages[defaultLocale];
const libraryCopy = libraryMessages[defaultLocale];
const duration = new Intl.NumberFormat(defaultLocale, {
  style: "unit",
  unit: "second",
  maximumFractionDigits: 2,
});
type PublicTracksPage = Awaited<ReturnType<typeof listPublicTracks>>;
type PublicArtists = Awaited<ReturnType<typeof listPublicArtists>>["items"];

export function artistHref(publicId: string) {
  return `/discover/artists/${encodeURIComponent(publicId)}`;
}

export function discoveryHref(
  path: string,
  query: DiscoveryQuery | null,
  page = query?.page ?? 1,
) {
  const search = new URLSearchParams();
  if (query?.q) search.set("q", query.q);
  if (page > 1) search.set("page", String(page));
  return search.size ? `${path}?${search}` : path;
}

export function DiscoveryPanel({
  id,
  heading,
  children,
}: {
  id: string;
  heading: string;
  children: ReactNode;
}) {
  return (
    <section className={`${authStyles.card} ${styles.panel}`} aria-labelledby={id}>
      <h2 id={id}>{heading}</h2>
      {children}
    </section>
  );
}

export function ResultsError({ invalidSearch = false }: { invalidSearch?: boolean }) {
  return (
    <p className={authStyles.message} data-error="true" role="alert">
      {invalidSearch ? copy.invalidSearch(DISCOVERY_QUERY_MAX_LENGTH) : copy.loadFailed}
    </p>
  );
}

export function SearchForm({
  action,
  label,
  placeholder,
  value,
}: {
  action: string;
  label: string;
  placeholder?: string;
  value: string;
}) {
  return (
    <form action={action} method="get" className={styles.searchFields}>
      <div className={authStyles.field}>
        <label htmlFor="discovery-search">{label}</label>
        <input
          id="discovery-search"
          name="q"
          type="search"
          maxLength={DISCOVERY_QUERY_MAX_LENGTH}
          defaultValue={value}
          placeholder={placeholder}
        />
      </div>
      <button className="account-link" type="submit">
        {copy.search}
      </button>
    </form>
  );
}

export function ResultsPagination({
  page,
  hasNextPage,
  pageHref,
}: {
  page: number;
  hasNextPage: boolean;
  pageHref: (page: number) => string;
}) {
  if (page === 1 && !hasNextPage) return null;

  return (
    <nav className={styles.pagination} aria-label={copy.pagination}>
      {page > 1 && (
        <Link className="account-link" href={pageHref(page - 1)} prefetch={false}>
          {copy.previousPage}
        </Link>
      )}
      <span aria-current="page">{copy.pageNumber(page)}</span>
      {hasNextPage && (
        <Link className="account-link" href={pageHref(page + 1)} prefetch={false}>
          {copy.nextPage}
        </Link>
      )}
    </nav>
  );
}

export function PublishedTracks({
  path,
  query,
  result,
  engagement,
  linkArtists = true,
}: {
  path: string;
  query: DiscoveryQuery | null;
  result: PublicTracksPage | null;
  engagement: EngagementView;
  linkArtists?: boolean;
}) {
  return (
    <DiscoveryPanel id="published-tracks" heading={copy.tracks}>
      {!query ? (
        <ResultsError invalidSearch />
      ) : !result ? (
        <ResultsError />
      ) : (
        <>
          {result.items.length > 0 ? (
            <TrackList
              tracks={result.items}
              linkArtists={linkArtists}
              engagement={engagement}
            />
          ) : (
            <p className={styles.description}>
              {query.page > 1
                ? copy.emptyPage
                : query.q
                  ? copy.noMatchingTracks
                  : copy.emptyTracks}
            </p>
          )}
          <ResultsPagination
            page={result.page}
            hasNextPage={result.hasNextPage}
            pageHref={(page) => discoveryHref(path, query, page)}
          />
        </>
      )}
    </DiscoveryPanel>
  );
}

export function TrackList({
  tracks,
  engagement,
  linkArtists = true,
}: {
  tracks: PublicTracksPage["items"];
  engagement: EngagementView;
  linkArtists?: boolean;
}) {
  return (
    <ul className={styles.entries}>
      {tracks.map((track) => {
        const artistName = track.artistName ?? track.ownerDisplayName;
        return (
          <li key={track.publicId} className={styles.entry}>
            <h3>{track.title}</h3>
            {linkArtists ? (
              <Link href={artistHref(track.ownerPublicId)} prefetch={false}>
                {artistName}
              </Link>
            ) : (
              <p>{artistName}</p>
            )}
            {track.description && (
              <p className={styles.description}>{track.description}</p>
            )}
            <dl className={styles.details}>
              <div>
                <dt>{copy.duration}</dt>
                <dd>{duration.format(track.durationSeconds)}</dd>
              </div>
              <div>
                <dt>{copy.trackId}</dt>
                <dd>{track.publicId}</dd>
              </div>
            </dl>
            <EngagementControl
              kind="save"
              publicId={track.publicId}
              engagement={engagement}
            />
          </li>
        );
      })}
    </ul>
  );
}

export function ArtistList({
  artists,
  engagement,
}: {
  artists: PublicArtists;
  engagement: EngagementView;
}) {
  return (
    <ul className={styles.entries}>
      {artists.map((artist) => (
        <li className={styles.entry} key={artist.publicId}>
          <h3>
            <Link href={artistHref(artist.publicId)} prefetch={false}>
              {artist.artistName ?? artist.displayName}
            </Link>
          </h3>
          {artist.bio && <p className={styles.description}>{artist.bio}</p>}
          <EngagementControl
            kind="follow"
            publicId={artist.publicId}
            engagement={engagement}
          />
        </li>
      ))}
    </ul>
  );
}

function PerformanceEntry({
  performance,
  linkArtist,
  engagement,
}: {
  performance: ShowcasePerformanceView;
  linkArtist: boolean;
  engagement?: EngagementView;
}) {
  return (
    <>
      <h3>{performance.title}</h3>
      {linkArtist ? (
        <Link href={artistHref(performance.artistPublicId)} prefetch={false}>
          {performance.artistName}
        </Link>
      ) : (
        <p>{performance.artistName}</p>
      )}
      {engagement && (
        <EngagementControl
          kind="follow"
          publicId={performance.artistPublicId}
          engagement={engagement}
        />
      )}
    </>
  );
}

export function ShowcasePanels({
  schedule,
  focus,
  engagement,
}: {
  schedule: ShowcasePerformanceView[] | null;
  focus?: { artistPublicId: string } | { followedArtistIds: ReadonlySet<string> };
  engagement?: EngagementView;
}) {
  if (!schedule) {
    return (
      <DiscoveryPanel id="showcase-heading" heading={showcaseCopy.sessionLabel}>
        <p className={authStyles.message} data-error="true" role="alert">
          {copy.scheduleUnavailable}
        </p>
      </DiscoveryPanel>
    );
  }

  const artistPublicId =
    focus && "artistPublicId" in focus ? focus.artistPublicId : null;
  const followed =
    focus && "followedArtistIds" in focus ? focus.followedArtistIds : null;
  function includes(performance: ShowcasePerformanceView) {
    return artistPublicId
      ? performance.artistPublicId === artistPublicId
      : !followed || followed.has(performance.artistPublicId);
  }
  const live = schedule.find((performance) => performance.status === "live");
  const current = live && includes(live) ? live : null;
  const upcoming = schedule.filter((performance) => performance.status === "scheduled");
  const visibleUpcoming = upcoming.filter(includes);
  const nextUpcoming = (followed ? visibleUpcoming : upcoming)[0];

  return (
    <>
      <DiscoveryPanel id="current-performance" heading={copy.currentPerformance}>
        {current ? (
          <div className={styles.entry}>
            <PerformanceEntry
              performance={current}
              linkArtist={!artistPublicId}
              engagement={engagement}
            />
            <p className={styles.description}>{showcaseCopy.status.live}</p>
            <Link className="loop-link mt-3" href="/venue" prefetch={false}>
              {venueMessages[defaultLocale].enter}
            </Link>
          </div>
        ) : (
          <p className={authStyles.hint}>
            {artistPublicId
              ? copy.artistNotLive
              : followed
                ? libraryCopy.noFollowedArtistLive
                : showcaseCopy.noLivePerformance}
          </p>
        )}
      </DiscoveryPanel>
      <DiscoveryPanel id="upcoming-performances" heading={copy.upcomingPerformances}>
        {visibleUpcoming.length ? (
          <ol className={styles.entries}>
            {visibleUpcoming.map((performance) => (
              <li key={performance.id} className={styles.entry}>
                <PerformanceEntry
                  performance={performance}
                  linkArtist={!artistPublicId}
                  engagement={engagement}
                />
                <p className={styles.description}>
                  {performance.id === nextUpcoming?.id && (
                    <>
                      <span>{copy.nextPerformance}</span>
                      {" · "}
                    </>
                  )}
                  <span>{showcaseCopy.status.scheduled}</span>
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className={authStyles.hint}>
            {followed ? libraryCopy.noFollowedArtistScheduled : copy.emptyUpcoming}
          </p>
        )}
      </DiscoveryPanel>
    </>
  );
}

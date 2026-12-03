import Link from "next/link";
import type { ReactNode } from "react";
import { DISCOVERY_QUERY_MAX_LENGTH, type DiscoveryQuery } from "../../discovery/query";
import type { listPublicTracks } from "../../discovery/repository";
import { discoveryMessages } from "../../i18n/discovery-messages";
import { defaultLocale } from "../../i18n/messages";
import { showcaseMessages } from "../../i18n/showcase-messages";
import { venueMessages } from "../../i18n/venue-messages";
import type { ShowcasePerformanceView } from "../../showcase/types";
import authStyles from "../auth/auth.module.css";
import styles from "./discovery.module.css";

export const copy = discoveryMessages[defaultLocale];

const showcaseCopy = showcaseMessages[defaultLocale];
const duration = new Intl.NumberFormat(defaultLocale, {
  style: "unit",
  unit: "second",
  maximumFractionDigits: 2,
});
type PublicTracksPage = Awaited<ReturnType<typeof listPublicTracks>>;

export function artistHref(publicId: string) {
  return `/discover/artists/${encodeURIComponent(publicId)}`;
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
  path,
  query,
  page,
  hasNextPage,
}: {
  path: string;
  query: string;
  page: number;
  hasNextPage: boolean;
}) {
  if (page === 1 && !hasNextPage) return null;

  function pageHref(target: number) {
    const search = new URLSearchParams();
    if (query) search.set("q", query);
    search.set("page", String(target));
    return `${path}?${search}`;
  }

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
  linkArtists = true,
}: {
  path: string;
  query: DiscoveryQuery | null;
  result: PublicTracksPage | null;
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
            <TrackList tracks={result.items} linkArtists={linkArtists} />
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
            path={path}
            query={query.q}
            page={result.page}
            hasNextPage={result.hasNextPage}
          />
        </>
      )}
    </DiscoveryPanel>
  );
}

function TrackList({
  tracks,
  linkArtists = true,
}: {
  tracks: PublicTracksPage["items"];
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
          </li>
        );
      })}
    </ul>
  );
}

function PerformanceEntry({
  performance,
  artistPublicId,
}: {
  performance: ShowcasePerformanceView;
  artistPublicId?: string;
}) {
  return (
    <>
      <h3>{performance.title}</h3>
      {artistPublicId ? (
        <p>{performance.artistName}</p>
      ) : (
        <Link href={artistHref(performance.artistPublicId)} prefetch={false}>
          {performance.artistName}
        </Link>
      )}
    </>
  );
}

export function ShowcasePanels({
  schedule,
  artistPublicId,
}: {
  schedule: ShowcasePerformanceView[] | null;
  artistPublicId?: string;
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

  const live = schedule.find((performance) => performance.status === "live");
  const current =
    !artistPublicId || live?.artistPublicId === artistPublicId ? live : null;
  const upcoming = schedule.filter((performance) => performance.status === "scheduled");
  const visibleUpcoming = artistPublicId
    ? upcoming.filter((performance) => performance.artistPublicId === artistPublicId)
    : upcoming;

  return (
    <>
      <DiscoveryPanel id="current-performance" heading={copy.currentPerformance}>
        {current ? (
          <div className={styles.entry}>
            <PerformanceEntry performance={current} artistPublicId={artistPublicId} />
            <p className={styles.description}>{showcaseCopy.status.live}</p>
            <Link className="loop-link mt-3" href="/venue" prefetch={false}>
              {venueMessages[defaultLocale].enter}
            </Link>
          </div>
        ) : (
          <p className={authStyles.hint}>
            {artistPublicId ? copy.artistNotLive : showcaseCopy.noLivePerformance}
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
                  artistPublicId={artistPublicId}
                />
                <p className={styles.description}>
                  {performance.id === upcoming[0]?.id && (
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
          <p className={authStyles.hint}>{copy.emptyUpcoming}</p>
        )}
      </DiscoveryPanel>
    </>
  );
}

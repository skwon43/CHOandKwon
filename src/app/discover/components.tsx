import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";
import { DISCOVERY_QUERY_MAX_LENGTH, type DiscoveryQuery } from "../../discovery/query";
import type { listPublicArtists, listPublicTracks } from "../../discovery/repository";
import { discoveryMessages } from "../../i18n/discovery-messages";
import { libraryMessages } from "../../i18n/library-messages";
import { defaultLocale } from "../../i18n/messages";
import { publicShowcaseMessages } from "../../i18n/public-showcase-messages";
import { showcaseMessages } from "../../i18n/showcase-messages";
import { venueMessages } from "../../i18n/venue-messages";
import { getPublicArtwork } from "../../media/public-artwork";
import type { listPublicPerformances } from "../../showcase/public-schedule";
import type { ShowcasePerformanceView } from "../../showcase/types";
import {
  PerformanceArtwork,
  ServiceArtwork,
  ServiceButton,
  ServiceCard,
  ServiceLink,
  ServiceNotice,
  ServiceStatus,
} from "../service-ui";
import { RefreshPublicSchedule } from "../showcases/live-schedule-view";
import {
  LocalPerformanceTime,
  PublicPerformanceList,
} from "../showcases/public-performance-view";
import { publicPerformanceHref } from "../showcases/public-schedule-links";
import { nextScheduleTransition } from "../showcases/public-schedule-navigation";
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
  surfaced = false,
  focusableHeading = false,
}: {
  id: string;
  heading: string;
  children: ReactNode;
  surfaced?: boolean;
  focusableHeading?: boolean;
}) {
  const className = surfaced ? styles.panel : `${styles.panel} ${styles.openPanel}`;
  return (
    <ServiceCard className={className} aria-labelledby={id}>
      <h2 id={id} tabIndex={focusableHeading ? -1 : undefined}>
        {heading}
      </h2>
      {children}
    </ServiceCard>
  );
}

export function ResultsError({ invalidSearch = false }: { invalidSearch?: boolean }) {
  return (
    <ServiceNotice tone="error">
      {invalidSearch ? copy.invalidSearch(DISCOVERY_QUERY_MAX_LENGTH) : copy.loadFailed}
    </ServiceNotice>
  );
}

export function DiscoveryNavigation({
  active,
  live = false,
}: {
  active: "music" | "artists";
  live?: boolean;
}) {
  return (
    <nav className={styles.subnav} aria-label={copy.navigation}>
      <ServiceLink
        href="/discover"
        aria-current={active === "music" ? "page" : undefined}
        tone={active === "music" ? "primary" : "secondary"}
      >
        {copy.musicTab}
      </ServiceLink>
      <ServiceLink
        href="/discover/artists"
        aria-current={active === "artists" ? "page" : undefined}
        tone={active === "artists" ? "primary" : "secondary"}
      >
        {copy.browseArtists}
      </ServiceLink>
      {live && (
        <a className="service-button" href="#current-performance" data-tone="quiet">
          <ServiceStatus tone="live">{copy.currentPerformance}</ServiceStatus>
        </a>
      )}
    </nav>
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
    <search>
      <Form action={action} prefetch={false} className={styles.searchFields}>
        <div className="service-field">
          <label htmlFor="discovery-search">{label}</label>
          <input
            key={value}
            id="discovery-search"
            className="service-input"
            name="q"
            type="search"
            maxLength={DISCOVERY_QUERY_MAX_LENGTH}
            defaultValue={value}
            placeholder={placeholder}
          />
        </div>
        <ServiceButton type="submit" tone="primary">
          {copy.search}
        </ServiceButton>
      </Form>
      {value && (
        <div className={styles.searchContext}>
          <p>{copy.searchResults(value)}</p>
          <ServiceLink href={action} tone="quiet">
            {copy.clearSearch}
          </ServiceLink>
        </div>
      )}
    </search>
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
        <ServiceLink href={pageHref(page - 1)}>{copy.previousPage}</ServiceLink>
      )}
      <span aria-current="page">{copy.pageNumber(page)}</span>
      {hasNextPage && (
        <ServiceLink href={pageHref(page + 1)}>{copy.nextPage}</ServiceLink>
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
            <ServiceNotice>
              {query.page > 1
                ? copy.emptyPage
                : query.q
                  ? copy.noMatchingTracks
                  : copy.emptyTracks}
            </ServiceNotice>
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

export async function TrackList({
  tracks,
  engagement,
  linkArtists = true,
}: {
  tracks: PublicTracksPage["items"];
  engagement: EngagementView;
  linkArtists?: boolean;
}) {
  const artwork = await getPublicArtwork({
    tracks: tracks.map((track) => track.publicId),
  });
  return (
    <ul className={`service-list ${styles.trackList}`}>
      {tracks.map((track) => {
        const artistName = track.artistName ?? track.ownerDisplayName;
        return (
          <li key={track.publicId} className={`service-list-item ${styles.trackRow}`}>
            <ServiceArtwork
              name={track.title}
              kind="track"
              className={styles.trackArt}
              src={artwork("track-cover", track.publicId)}
            />
            <div className={styles.trackInfo}>
              <h3 className={styles.itemTitle}>{track.title}</h3>
              {linkArtists ? (
                <Link
                  className={styles.textLink}
                  href={artistHref(track.ownerPublicId)}
                  prefetch={false}
                >
                  {artistName}
                </Link>
              ) : (
                <p className={styles.byline}>{artistName}</p>
              )}
              {track.description && (
                <p className={styles.description}>{track.description}</p>
              )}
              <dl className={styles.trackId}>
                <dt>{copy.trackId}</dt>
                <dd>{track.publicId}</dd>
              </dl>
            </div>
            <dl className={styles.duration}>
              <dt className="sr-only">{copy.duration}</dt>
              <dd>{duration.format(track.durationSeconds)}</dd>
            </dl>
            <EngagementControl
              kind="save"
              publicId={track.publicId}
              engagement={engagement}
              className={styles.rowAction}
            />
          </li>
        );
      })}
    </ul>
  );
}

export async function ArtistList({
  artists,
  engagement,
}: {
  artists: PublicArtists;
  engagement: EngagementView;
}) {
  const artwork = await getPublicArtwork({
    artists: artists.map((artist) => artist.publicId),
  });
  return (
    <ul className={`service-list ${styles.artistList}`}>
      {artists.map((artist) => {
        const name = artist.artistName ?? artist.displayName;
        return (
          <li className={styles.artistCard} key={artist.publicId}>
            <Link
              href={artistHref(artist.publicId)}
              className={styles.artistLink}
              prefetch={false}
            >
              <ServiceArtwork
                name={name}
                className={styles.artistArt}
                src={artwork("artist-avatar", artist.publicId)}
              />
              <h3 className={styles.itemTitle}>{name}</h3>
            </Link>
            {artist.bio && <p className={styles.description}>{artist.bio}</p>}
            <EngagementControl
              kind="follow"
              publicId={artist.publicId}
              engagement={engagement}
              className={styles.artistAction}
            />
          </li>
        );
      })}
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
    <div className={styles.performanceEntry}>
      <PerformanceArtwork performance={performance} className={styles.performanceArt} />
      <div>
        <h3 className={styles.itemTitle}>
          <Link href={publicPerformanceHref(performance.id)} prefetch={false}>
            {performance.title}
          </Link>
        </h3>
        {linkArtist ? (
          <Link
            className={styles.textLink}
            href={artistHref(performance.artistPublicId)}
            prefetch={false}
          >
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
      </div>
    </div>
  );
}

export function ShowcasePanels({
  schedule,
  focus,
  engagement,
  stacked = false,
}: {
  schedule: ShowcasePerformanceView[] | null;
  focus?: { artistPublicId: string } | { followedArtistIds: ReadonlySet<string> };
  engagement?: EngagementView;
  stacked?: boolean;
}) {
  if (!schedule) {
    return (
      <DiscoveryPanel
        id="showcase-heading"
        heading={showcaseCopy.sessionLabel}
        surfaced
      >
        <ServiceNotice tone="error">{copy.scheduleUnavailable}</ServiceNotice>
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
  const visibleUpcoming = upcoming.filter(includes).slice(0, 6);
  const nextUpcoming = (followed ? visibleUpcoming : upcoming)[0];

  return (
    <div className={styles.showcaseGrid} data-stacked={stacked || undefined}>
      <DiscoveryPanel
        id="current-performance"
        heading={copy.currentPerformance}
        surfaced
        focusableHeading
      >
        {current ? (
          <div className="service-list-item">
            <PerformanceEntry
              performance={current}
              linkArtist={!artistPublicId}
              engagement={engagement}
            />
            <p className={styles.description}>
              <ServiceStatus tone="live">{showcaseCopy.status.live}</ServiceStatus>
            </p>
            <ServiceLink className="mt-3" href="/venue" tone="primary">
              {venueMessages[defaultLocale].enter}
            </ServiceLink>
          </div>
        ) : (
          <ServiceNotice>
            {artistPublicId
              ? copy.artistNotLive
              : followed
                ? libraryCopy.noFollowedArtistLive
                : showcaseCopy.noLivePerformance}
          </ServiceNotice>
        )}
      </DiscoveryPanel>
      <DiscoveryPanel
        id="upcoming-performances"
        heading={copy.upcomingPerformances}
        surfaced
      >
        {visibleUpcoming.length ? (
          <ol className="service-list">
            {visibleUpcoming.map((performance) => (
              <li key={performance.id} className="service-list-item">
                <PerformanceEntry
                  performance={performance}
                  linkArtist={!artistPublicId}
                  engagement={engagement}
                />
                <p className={styles.description}>
                  <LocalPerformanceTime value={performance.startsAt} />
                  {" · "}
                  {performance.id === nextUpcoming?.id && (
                    <>
                      <span>{copy.nextPerformance}</span>
                      {" · "}
                    </>
                  )}
                  <ServiceStatus tone="scheduled">
                    {showcaseCopy.status.scheduled}
                  </ServiceStatus>
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <ServiceNotice>
            {followed ? libraryCopy.noFollowedArtistScheduled : copy.emptyUpcoming}
          </ServiceNotice>
        )}
      </DiscoveryPanel>
    </div>
  );
}

export function PublicSchedulePanels({
  result,
  followed = false,
  pageHref,
}: {
  result: Awaited<ReturnType<typeof listPublicPerformances>> | null;
  followed?: boolean;
  pageHref: (page: number) => string;
}) {
  const current = result?.live;
  const upcoming = result?.items.filter(({ status }) => status === "scheduled") ?? [];
  const changes =
    result?.items.filter(({ status }) => status !== "scheduled" && status !== "live") ??
    [];
  return (
    <div className={styles.showcaseGrid} data-stacked={followed || undefined}>
      <DiscoveryPanel
        id="current-performance"
        heading={copy.currentPerformance}
        surfaced
      >
        {result ? (
          current ? (
            <>
              <PublicPerformanceList performances={[current]} showArtists={followed} />
              {current.canEnter && (
                <ServiceLink className="mt-3" href="/venue" tone="primary">
                  {venueMessages[defaultLocale].enter}
                </ServiceLink>
              )}
            </>
          ) : (
            <ServiceNotice>
              {followed ? libraryCopy.noFollowedArtistLive : copy.artistNotLive}
            </ServiceNotice>
          )
        ) : (
          <ServiceNotice tone="error">{copy.scheduleUnavailable}</ServiceNotice>
        )}
      </DiscoveryPanel>
      <DiscoveryPanel
        id="upcoming-performances"
        heading={copy.upcomingPerformances}
        surfaced
      >
        {result ? (
          <>
            {upcoming.length ? (
              <PublicPerformanceList performances={upcoming} showArtists={followed} />
            ) : (
              <ServiceNotice>
                {followed ? libraryCopy.noFollowedArtistScheduled : copy.emptyUpcoming}
              </ServiceNotice>
            )}
            <ResultsPagination
              page={result.page}
              hasNextPage={result.hasNextPage}
              pageHref={pageHref}
            />
          </>
        ) : (
          <ServiceNotice tone="error">{copy.scheduleUnavailable}</ServiceNotice>
        )}
      </DiscoveryPanel>
      {changes.length > 0 && (
        <DiscoveryPanel
          id="performance-schedule-changes"
          heading={publicShowcaseMessages[defaultLocale].changes}
          surfaced
        >
          <PublicPerformanceList performances={changes} showArtists={followed} />
        </DiscoveryPanel>
      )}
      {result && (
        <RefreshPublicSchedule
          serverTimeMs={result.serverTimeMs}
          nextTransitionMs={nextScheduleTransition(result.serverTimeMs, [
            ...(current ? [current.endsAt] : []),
            ...upcoming.map(({ startsAt }) => startsAt),
          ])}
        />
      )}
    </div>
  );
}

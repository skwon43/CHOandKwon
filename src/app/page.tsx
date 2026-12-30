import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { getSession } from "../auth/server";
import { parseDiscoveryQuery } from "../discovery/query";
import { listPublicArtists, listPublicTracks } from "../discovery/repository";
import { audioPocMessages } from "../i18n/audio-poc-messages";
import { discoveryMessages } from "../i18n/discovery-messages";
import { homeMessages } from "../i18n/home-messages";
import { label, listenLabel } from "../i18n/launch";
import { defaultLocale } from "../i18n/messages";
import { publicShowcaseMessages } from "../i18n/public-showcase-messages";
import { showcaseMessages } from "../i18n/showcase-messages";
import { getPublicArtwork, type PublicArtworkLookup } from "../media/public-artwork";
import { getShowcaseSession } from "../showcase/repository";
import type { ShowcasePerformanceView } from "../showcase/types";
import { artistHref } from "./discover/components";
import styles from "./home.module.css";
import {
  PerformanceArtwork,
  ServiceArtwork,
  ServiceCard,
  ServiceLink,
  ServiceNotice,
  ServiceStatus,
} from "./service-ui";
import { LocalPerformanceTime } from "./showcases/public-performance-view";
import { publicPerformanceHref } from "./showcases/public-schedule-links";
import SiteNavigation from "./site-navigation";
import Portal from "./stage-portal";

export const dynamic = "force-dynamic";

const copy = homeMessages[defaultLocale];
const discovery = discoveryMessages[defaultLocale];
const showcase = showcaseMessages[defaultLocale];
const scheduleCopy = publicShowcaseMessages[defaultLocale];
const catalogQuery = { q: "", page: 1 };
const duration = new Intl.NumberFormat(defaultLocale, {
  style: "unit",
  unit: "second",
  maximumFractionDigits: 1,
});

function Hero({ performance }: { performance?: ShowcasePerformanceView }) {
  return (
    <section className={styles.hero} aria-labelledby="welcome-heading">
      <Portal />
      <div className={styles.heroMedia}>
        <Image
          src="/sublevel-01-hero.webp"
          alt=""
          fill
          preload
          sizes="100vw"
          className={styles.heroImage}
        />
      </div>
      <div className={styles.heroContent}>
        <p className={styles.heroVenue}>{copy.transmission}</p>
        <h1
          id="welcome-heading"
          aria-label={`${copy.headlineFirst} ${copy.headlineSecond}`}
        >
          {copy.headlineFirst}
          <br /> <span>{copy.headlineSecond}</span>
        </h1>
        <p className={styles.heroIntro}>{copy.intro}</p>
        <div className={styles.actions}>
          <ServiceLink href="/venue" tone="primary" className={styles.heroAction}>
            {copy.connect}
            <span aria-hidden="true">↗</span>
          </ServiceLink>
          <ServiceLink href="/listen" tone="secondary" className={styles.heroAction}>
            {listenLabel}
          </ServiceLink>
          <ServiceLink
            href="/tracks?guide=first"
            tone="quiet"
            prefetch={false}
            className={styles.heroAction}
          >
            {label("Play my first set", "첫 공연 준비하기", "初ステージを準備")} ↗
          </ServiceLink>
        </div>
        {performance && (
          <div className={styles.heroPerformance}>
            {(performance.coverUrl || performance.artistAvatarUrl) && (
              <PerformanceArtwork
                performance={performance}
                className={styles.heroArt}
              />
            )}
            <div className={styles.heroNow}>
              <ServiceStatus tone="live">{copy.liveNow}</ServiceStatus>
              <p className={styles.heroTrack}>
                <Link href={artistHref(performance.artistPublicId)} prefetch={false}>
                  {performance.artistName}
                </Link>
                <Link href={publicPerformanceHref(performance.id)} prefetch={false}>
                  {performance.title}
                </Link>
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function Lineup({
  schedule,
  live,
}: {
  schedule: ShowcasePerformanceView[] | null;
  live?: ShowcasePerformanceView;
}) {
  const upcoming = schedule
    ?.filter((performance) => performance.status === "scheduled")
    .slice(0, 6);

  return (
    <section className={styles.section} aria-labelledby="home-lineup">
      <header className={styles.sectionHeader}>
        <h2 id="home-lineup">{copy.lineup}</h2>
        <ServiceLink href="/showcases" tone="quiet">
          {scheduleCopy.title}
        </ServiceLink>
      </header>
      {upcoming?.length ? (
        <ol className={styles.lineup}>
          {upcoming.map((performance, index) => (
            <li key={performance.id} className={styles.lineupItem}>
              <PerformanceArtwork
                performance={performance}
                className={styles.artwork}
              />
              <div className={styles.itemText}>
                <ServiceStatus tone="scheduled">
                  {index === 0 ? discovery.nextPerformance : showcase.status.scheduled}
                </ServiceStatus>
                <h3>
                  <Link href={publicPerformanceHref(performance.id)} prefetch={false}>
                    {performance.title}
                  </Link>
                </h3>
                <LocalPerformanceTime value={performance.startsAt} />
                <Link href={artistHref(performance.artistPublicId)} prefetch={false}>
                  {performance.artistName}
                </Link>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <ServiceNotice tone={schedule ? "empty" : "error"}>
          {schedule
            ? live
              ? discovery.emptyUpcoming
              : showcase.noLivePerformance
            : discovery.scheduleUnavailable}
        </ServiceNotice>
      )}
    </section>
  );
}

type TrackPage = Awaited<ReturnType<typeof listPublicTracks>>;
type ArtistPage = Awaited<ReturnType<typeof listPublicArtists>>;

function NewMusic({
  result,
  artwork,
}: {
  result: TrackPage | null;
  artwork: PublicArtworkLookup;
}) {
  return (
    <section className={styles.section} aria-labelledby="home-music">
      <header className={styles.sectionHeader}>
        <h2 id="home-music">{copy.newMusic}</h2>
        <ServiceLink href="/discover" tone="quiet">
          {copy.allMusic}
        </ServiceLink>
      </header>
      {result?.items.length ? (
        <ul className={styles.tracks}>
          {result.items.slice(0, 4).map((track) => {
            const searchQuery = parseDiscoveryQuery({ q: track.title });
            const searchHref = searchQuery?.q
              ? `/discover?${new URLSearchParams({ q: searchQuery.q })}`
              : null;
            return (
              <li key={track.publicId}>
                <ServiceCard as="article" className={styles.trackCard}>
                  <ServiceArtwork
                    name={track.title}
                    kind="track"
                    className={styles.artwork}
                    src={artwork("track-cover", track.publicId)}
                  />
                  <div className={styles.trackBody}>
                    <h3>
                      {searchHref ? (
                        <Link href={searchHref} prefetch={false}>
                          {track.title}
                        </Link>
                      ) : (
                        track.title
                      )}
                    </h3>
                    <Link
                      href={artistHref(track.ownerPublicId)}
                      className={styles.byline}
                      prefetch={false}
                    >
                      {track.artistName ?? track.ownerDisplayName}
                    </Link>
                    {track.description && <p>{track.description}</p>}
                    <span className={styles.duration}>
                      {duration.format(track.durationSeconds)}
                    </span>
                  </div>
                </ServiceCard>
              </li>
            );
          })}
        </ul>
      ) : (
        <ServiceNotice tone={result ? "empty" : "error"}>
          {result ? discovery.emptyTracks : discovery.loadFailed}
        </ServiceNotice>
      )}
    </section>
  );
}

function DiscoverArtists({
  result,
  artwork,
}: {
  result: ArtistPage | null;
  artwork: PublicArtworkLookup;
}) {
  return (
    <section className={styles.section} aria-labelledby="home-artists">
      <header className={styles.sectionHeader}>
        <h2 id="home-artists">{copy.discoverArtists}</h2>
        <ServiceLink href="/discover/artists" tone="quiet">
          {copy.allArtists}
        </ServiceLink>
      </header>
      {result?.items.length ? (
        <ul className={styles.artists}>
          {result.items.slice(0, 6).map((artist) => {
            const name = artist.artistName ?? artist.displayName;
            return (
              <li key={artist.publicId}>
                <Link
                  href={artistHref(artist.publicId)}
                  className={styles.artistCard}
                  prefetch={false}
                >
                  <ServiceArtwork
                    name={name}
                    className={styles.artwork}
                    src={artwork("artist-avatar", artist.publicId)}
                  />
                  <h3>{name}</h3>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <ServiceNotice tone={result ? "empty" : "error"}>
          {result ? discovery.emptyArtists : discovery.loadFailed}
        </ServiceNotice>
      )}
    </section>
  );
}

async function HomeStage() {
  const [showcaseRead] = await Promise.allSettled([getShowcaseSession()]);
  const schedule =
    showcaseRead.status === "fulfilled" ? showcaseRead.value.schedule : null;
  const live = schedule?.find((performance) => performance.status === "live");

  return (
    <>
      <Hero performance={live} />
      <Lineup schedule={schedule} live={live} />
    </>
  );
}

async function HomeCatalog() {
  const requestHeaders = await headers();
  const [trackRead, artistRead, sessionRead] = await Promise.allSettled([
    listPublicTracks(catalogQuery),
    listPublicArtists(catalogQuery),
    getSession(requestHeaders),
  ]);
  const signedIn = sessionRead.status === "fulfilled" && Boolean(sessionRead.value);
  const tracks = trackRead.status === "fulfilled" ? trackRead.value : null;
  const artists = artistRead.status === "fulfilled" ? artistRead.value : null;
  const artwork = await getPublicArtwork({
    tracks: tracks?.items.slice(0, 4).map((track) => track.publicId),
    artists: artists?.items.slice(0, 6).map((artist) => artist.publicId),
  });

  return (
    <>
      <NewMusic result={tracks} artwork={artwork} />
      <DiscoverArtists result={artists} artwork={artwork} />
      {signedIn && (
        <ServiceCard
          as="section"
          className={styles.library}
          aria-labelledby="home-library"
        >
          <h2 id="home-library">{copy.yourLibrary}</h2>
          <div className={styles.actions}>
            <ServiceLink href="/library" tone="secondary" prefetch={false}>
              {copy.openLibrary}
            </ServiceLink>
            <ServiceLink
              href="/library#followed-on-stage"
              tone="quiet"
              prefetch={false}
            >
              {copy.followedOnStage}
            </ServiceLink>
          </div>
        </ServiceCard>
      )}
      <footer className={styles.footer}>
        <Link href="/support" prefetch={false}>
          {label("Community guide", "커뮤니티 이용 안내", "利用ガイド")}
        </Link>
        <p>{copy.freeListening}</p>
        <Link href="/audio-poc" prefetch={false}>
          {audioPocMessages[defaultLocale].openDemo}
        </Link>
      </footer>
    </>
  );
}

export default function Home() {
  return (
    <div className="service-site">
      <SiteNavigation />
      <main id="main-content" tabIndex={-1} className={`content-width ${styles.home}`}>
        <Suspense fallback={<Hero />}>
          <HomeStage />
        </Suspense>
        <Suspense
          fallback={<ServiceNotice tone="loading">{copy.loading}</ServiceNotice>}
        >
          <HomeCatalog />
        </Suspense>
      </main>
    </div>
  );
}

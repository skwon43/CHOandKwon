import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { getSession } from "../../auth/server";
import { parseDiscoveryQuery } from "../../discovery/query";
import { listFollowedArtists, listSavedTracks } from "../../engagement/repository";
import { libraryMessages } from "../../i18n/library-messages";
import { defaultLocale, messages } from "../../i18n/messages";
import { serviceMessages } from "../../i18n/service-messages";
import { parseSchedulePage } from "../../showcase/performance-pages";
import { listPublicPerformances } from "../../showcase/public-schedule";
import {
  ArtistList,
  DiscoveryPanel,
  copy as discoveryCopy,
  ResultsPagination,
  PublicSchedulePanels,
  TrackList,
} from "../discover/components";
import DiscoveryShell from "../discover/discovery-shell";
import { memberEngagement, signInFor } from "../discover/engagement";
import { ServiceLink, ServiceNotice } from "../service-ui";
import { MyNights } from "../showcases/my-nights";
import styles from "./library.module.css";

const copy = libraryMessages[defaultLocale];

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${copy.title} · ${messages[defaultLocale].productName}`,
};

function libraryHref(followsPage = 1, tracksPage = 1, schedulePage = 1) {
  const search = new URLSearchParams();
  if (followsPage > 1) search.set("followsPage", String(followsPage));
  if (tracksPage > 1) search.set("tracksPage", String(tracksPage));
  if (schedulePage > 1) search.set("schedulePage", String(schedulePage));
  return search.size ? `/library?${search}` : "/library";
}

function LibraryError({ message = copy.loadFailed }: { message?: string }) {
  return <ServiceNotice tone="error">{message}</ServiceNotice>;
}

function LibraryHeading() {
  return (
    <header className={styles.intro}>
      <div>
        <h1>{copy.title}</h1>
        <p>{copy.intro}</p>
      </div>
      <ServiceLink href="/discover">{discoveryCopy.discover}</ServiceLink>
    </header>
  );
}

function LibraryResults({
  page,
  result,
  empty,
  pageHref,
  children,
}: {
  page: number | undefined;
  result: { items: readonly unknown[]; page: number; hasNextPage: boolean } | null;
  empty: string;
  pageHref: (page: number) => string;
  children: ReactNode;
}) {
  if (!page) return <LibraryError message={copy.invalidPage} />;
  if (!result) return <LibraryError />;

  return (
    <>
      {result.items.length > 0 ? (
        children
      ) : (
        <ServiceNotice>{page > 1 ? discoveryCopy.emptyPage : empty}</ServiceNotice>
      )}
      <ResultsPagination
        page={result.page}
        hasNextPage={result.hasNextPage}
        pageHref={pageHref}
      />
    </>
  );
}

async function FollowedSchedule({
  result,
  followsPage,
  tracksPage,
}: {
  result: Promise<Awaited<ReturnType<typeof listPublicPerformances>> | null>;
  followsPage?: number;
  tracksPage?: number;
}) {
  const schedule = await result;
  return schedule ? (
    <PublicSchedulePanels
      result={schedule}
      followed
      pageHref={(page) => libraryHref(followsPage, tracksPage, page)}
    />
  ) : (
    <LibraryError />
  );
}

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{
    followsPage?: string | string[];
    tracksPage?: string | string[];
    schedulePage?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const followsPage = parseDiscoveryQuery({ page: params.followsPage })?.page;
  const tracksPage = parseDiscoveryQuery({ page: params.tracksPage })?.page;
  const schedulePage = parseSchedulePage(params.schedulePage);
  const returnTo = libraryHref(followsPage, tracksPage, schedulePage);
  const requestHeaders = await headers();
  const [sessionRead] = await Promise.allSettled([getSession(requestHeaders)]);
  if (sessionRead.status === "rejected") {
    return (
      <DiscoveryShell>
        <LibraryHeading />
        <LibraryError />
      </DiscoveryShell>
    );
  }
  const session = sessionRead.value;
  if (!session) redirect(signInFor(returnTo));

  const userId = session.user.id;
  const schedule = schedulePage
    ? listPublicPerformances({ followingUserId: userId, page: schedulePage }).catch(
        () => null,
      )
    : Promise.resolve(null);
  const [followRead, tracksRead] = await Promise.allSettled([
    followsPage ? listFollowedArtists(userId, followsPage) : null,
    tracksPage ? listSavedTracks(userId, tracksPage) : null,
  ]);
  const follows = followRead.status === "fulfilled" ? followRead.value : null;
  const tracks = tracksRead.status === "fulfilled" ? tracksRead.value : null;
  const engagement = memberEngagement(returnTo, {
    followedArtistIds: new Set(follows?.items.map((artist) => artist.publicId)),
    savedTrackIds: new Set(tracks?.items.map((track) => track.publicId)),
  });

  return (
    <DiscoveryShell>
      <div className={styles.library}>
        <LibraryHeading />
        <MyNights />
        <DiscoveryPanel id="followed-artists" heading={copy.followedArtists}>
          <LibraryResults
            page={followsPage}
            result={follows}
            empty={copy.emptyFollows}
            pageHref={(page) => libraryHref(page, tracksPage, schedulePage)}
          >
            {follows && <ArtistList artists={follows.items} engagement={engagement} />}
          </LibraryResults>
        </DiscoveryPanel>
        <div className={styles.columns}>
          <DiscoveryPanel id="saved-tracks" heading={copy.savedTracks}>
            <LibraryResults
              page={tracksPage}
              result={tracks}
              empty={copy.emptyTracks}
              pageHref={(page) => libraryHref(followsPage, page, schedulePage)}
            >
              {tracks && <TrackList tracks={tracks.items} engagement={engagement} />}
            </LibraryResults>
          </DiscoveryPanel>
          <section aria-labelledby="followed-on-stage" className={styles.stage}>
            <h2 id="followed-on-stage">{copy.followedOnStage}</h2>
            <Suspense
              fallback={
                <ServiceNotice tone="loading">
                  {serviceMessages[defaultLocale].loading}
                </ServiceNotice>
              }
            >
              <FollowedSchedule
                result={schedule}
                followsPage={followsPage}
                tracksPage={tracksPage}
              />
            </Suspense>
          </section>
        </div>
      </div>
    </DiscoveryShell>
  );
}

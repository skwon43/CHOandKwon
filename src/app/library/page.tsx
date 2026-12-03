import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getSession } from "../../auth/server";
import { parseDiscoveryQuery } from "../../discovery/query";
import {
  getEngagementState,
  listFollowedArtists,
  listSavedTracks,
} from "../../engagement/repository";
import { libraryMessages } from "../../i18n/library-messages";
import { defaultLocale, messages } from "../../i18n/messages";
import { getShowcaseSession } from "../../showcase/repository";
import authStyles from "../auth/auth.module.css";
import {
  ArtistList,
  copy as discoveryCopy,
  DiscoveryPanel,
  ResultsPagination,
  ShowcasePanels,
  TrackList,
} from "../discover/components";
import DiscoveryShell from "../discover/discovery-shell";
import styles from "../discover/discovery.module.css";
import { memberEngagement, signInFor } from "../discover/engagement";

const copy = libraryMessages[defaultLocale];

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: `${copy.title} · ${messages[defaultLocale].productName}`,
};

function libraryHref(followsPage = 1, tracksPage = 1) {
  const search = new URLSearchParams();
  if (followsPage > 1) search.set("followsPage", String(followsPage));
  if (tracksPage > 1) search.set("tracksPage", String(tracksPage));
  return search.size ? `/library?${search}` : "/library";
}

async function getFollowedShowcase(userId: string) {
  const { schedule } = await getShowcaseSession();
  const { followedArtistIds } = await getEngagementState(userId, {
    artistPublicIds: schedule.map((performance) => performance.artistPublicId),
  });
  return { schedule, followedArtistIds: new Set(followedArtistIds) };
}

function LibraryError({ message = copy.loadFailed }: { message?: string }) {
  return (
    <p className={authStyles.message} data-error="true" role="alert">
      {message}
    </p>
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
        <p className={styles.description}>
          {page > 1 ? discoveryCopy.emptyPage : empty}
        </p>
      )}
      <ResultsPagination
        page={result.page}
        hasNextPage={result.hasNextPage}
        pageHref={pageHref}
      />
    </>
  );
}

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{
    followsPage?: string | string[];
    tracksPage?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const followsPage = parseDiscoveryQuery({ page: params.followsPage })?.page;
  const tracksPage = parseDiscoveryQuery({ page: params.tracksPage })?.page;
  const returnTo = libraryHref(followsPage, tracksPage);
  const requestHeaders = await headers();
  const [sessionRead] = await Promise.allSettled([getSession(requestHeaders)]);
  if (sessionRead.status === "rejected") {
    return (
      <DiscoveryShell>
        <h1 className={styles.heading}>{copy.title}</h1>
        <LibraryError />
      </DiscoveryShell>
    );
  }
  const session = sessionRead.value;
  if (!session) redirect(signInFor(returnTo));

  const userId = session.user.id;
  const [followRead, tracksRead, showcaseRead] = await Promise.allSettled([
    followsPage ? listFollowedArtists(userId, followsPage) : null,
    tracksPage ? listSavedTracks(userId, tracksPage) : null,
    getFollowedShowcase(userId),
  ]);
  const follows = followRead.status === "fulfilled" ? followRead.value : null;
  const tracks = tracksRead.status === "fulfilled" ? tracksRead.value : null;
  const showcase = showcaseRead.status === "fulfilled" ? showcaseRead.value : null;
  const engagement = memberEngagement(returnTo, {
    followedArtistIds: new Set(follows?.items.map((artist) => artist.publicId)),
    savedTrackIds: new Set(tracks?.items.map((track) => track.publicId)),
  });

  return (
    <DiscoveryShell>
      <h1 className={styles.heading}>{copy.title}</h1>
      <section aria-labelledby="followed-on-stage" className="grid gap-3">
        <h2 id="followed-on-stage" className="text-xl font-bold">
          {copy.followedOnStage}
        </h2>
        {showcase ? (
          <ShowcasePanels
            schedule={showcase.schedule}
            focus={{ followedArtistIds: showcase.followedArtistIds }}
          />
        ) : (
          <LibraryError />
        )}
      </section>
      <DiscoveryPanel id="followed-artists" heading={copy.followedArtists}>
        <LibraryResults
          page={followsPage}
          result={follows}
          empty={copy.emptyFollows}
          pageHref={(page) => libraryHref(page, tracksPage)}
        >
          {follows && <ArtistList artists={follows.items} engagement={engagement} />}
        </LibraryResults>
      </DiscoveryPanel>
      <DiscoveryPanel id="saved-tracks" heading={copy.savedTracks}>
        <LibraryResults
          page={tracksPage}
          result={tracks}
          empty={copy.emptyTracks}
          pageHref={(page) => libraryHref(followsPage, page)}
        >
          {tracks && <TrackList tracks={tracks.items} engagement={engagement} />}
        </LibraryResults>
      </DiscoveryPanel>
    </DiscoveryShell>
  );
}

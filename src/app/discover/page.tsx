import type { Metadata } from "next";
import { parseDiscoveryQuery } from "../../discovery/query";
import { listPublicTracks } from "../../discovery/repository";
import { defaultLocale, messages } from "../../i18n/messages";
import { getShowcaseSession } from "../../showcase/repository";
import {
  copy,
  DiscoveryNavigation,
  discoveryHref,
  PublishedTracks,
  SearchForm,
  ShowcasePanels,
} from "./components";
import styles from "./discovery.module.css";
import { EngagementError, getDiscoveryEngagement } from "./engagement";

export const metadata: Metadata = {
  title: `${copy.discover} · ${messages[defaultLocale].productName}`,
};

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<Parameters<typeof parseDiscoveryQuery>[0]>;
}) {
  const query = parseDiscoveryQuery(await searchParams);
  const [trackRead, showcase] = await Promise.allSettled([
    query && listPublicTracks(query),
    getShowcaseSession(),
  ]);
  const tracks = trackRead.status === "fulfilled" ? trackRead.value : null;
  const schedule = showcase.status === "fulfilled" ? showcase.value.schedule : null;
  const engagement = await getDiscoveryEngagement(discoveryHref("/discover", query), {
    artistPublicIds: schedule?.map((performance) => performance.artistPublicId),
    trackPublicIds: tracks?.items.map((track) => track.publicId),
  });

  return (
    <>
      <div className={styles.searchHeader}>
        <h1 className={styles.heading}>{copy.discover}</h1>
        <SearchForm
          action="/discover"
          label={copy.searchTracks}
          placeholder={copy.searchHint}
          value={query?.q ?? ""}
        />
        <DiscoveryNavigation
          active="music"
          live={schedule?.some((performance) => performance.status === "live")}
        />
      </div>
      <EngagementError engagement={engagement} />
      <PublishedTracks
        path="/discover"
        query={query}
        result={tracks}
        engagement={engagement}
      />
      <ShowcasePanels schedule={schedule} engagement={engagement} />
    </>
  );
}

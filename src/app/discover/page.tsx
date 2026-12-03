import type { Metadata } from "next";
import { parseDiscoveryQuery } from "../../discovery/query";
import { listPublicTracks } from "../../discovery/repository";
import { defaultLocale, messages } from "../../i18n/messages";
import { getShowcaseSession } from "../../showcase/repository";
import { copy, PublishedTracks, SearchForm, ShowcasePanels } from "./components";
import styles from "./discovery.module.css";

export const metadata: Metadata = {
  title: `${copy.discover} · ${messages[defaultLocale].productName}`,
};

export default async function DiscoverPage({
  searchParams,
}: {
  searchParams: Promise<Parameters<typeof parseDiscoveryQuery>[0]>;
}) {
  const query = parseDiscoveryQuery(await searchParams);
  const [tracks, showcase] = await Promise.allSettled([
    query && listPublicTracks(query),
    getShowcaseSession(),
  ]);

  return (
    <>
      <h1 className={styles.heading}>{copy.discover}</h1>
      <SearchForm
        action="/discover"
        label={copy.searchTracks}
        placeholder={copy.searchHint}
        value={query?.q ?? ""}
      />
      <ShowcasePanels
        schedule={showcase.status === "fulfilled" ? showcase.value.schedule : null}
      />
      <PublishedTracks
        path="/discover"
        query={query}
        result={tracks.status === "fulfilled" ? tracks.value : null}
      />
    </>
  );
}

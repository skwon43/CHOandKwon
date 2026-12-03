import type { Metadata } from "next";
import { parseDiscoveryQuery } from "../../../discovery/query";
import { listPublicArtists } from "../../../discovery/repository";
import { defaultLocale, messages } from "../../../i18n/messages";
import { ServiceNotice } from "../../service-ui";
import {
  ArtistList,
  copy,
  DiscoveryNavigation,
  DiscoveryPanel,
  discoveryHref,
  ResultsError,
  ResultsPagination,
  SearchForm,
} from "../components";
import styles from "../discovery.module.css";
import { EngagementError, getDiscoveryEngagement } from "../engagement";

export const metadata: Metadata = {
  title: `${copy.artists} · ${messages[defaultLocale].productName}`,
};

export default async function DiscoverArtistsPage({
  searchParams,
}: {
  searchParams: Promise<Parameters<typeof parseDiscoveryQuery>[0]>;
}) {
  const query = parseDiscoveryQuery(await searchParams);
  const [artistRead] = await Promise.allSettled([query && listPublicArtists(query)]);
  const artists = artistRead.status === "fulfilled" ? artistRead.value : null;
  const path = "/discover/artists";
  const engagement = await getDiscoveryEngagement(discoveryHref(path, query), {
    artistPublicIds: artists?.items.map((artist) => artist.publicId),
  });

  return (
    <>
      <div className={styles.searchHeader}>
        <h1 className={styles.heading}>{copy.browseArtists}</h1>
        <SearchForm
          action={path}
          label={copy.searchArtists}
          placeholder={copy.artistSearchHint}
          value={query?.q ?? ""}
        />
        <DiscoveryNavigation active="artists" />
      </div>
      <EngagementError engagement={engagement} />
      <DiscoveryPanel id="public-artists" heading={copy.artists}>
        {!query ? (
          <ResultsError invalidSearch />
        ) : !artists ? (
          <ResultsError />
        ) : (
          <>
            {artists.items.length > 0 ? (
              <ArtistList artists={artists.items} engagement={engagement} />
            ) : (
              <ServiceNotice>
                {query.page > 1
                  ? copy.emptyPage
                  : query.q
                    ? copy.noMatchingArtists
                    : copy.emptyArtists}
              </ServiceNotice>
            )}
            <ResultsPagination
              page={artists.page}
              hasNextPage={artists.hasNextPage}
              pageHref={(page) => discoveryHref(path, query, page)}
            />
          </>
        )}
      </DiscoveryPanel>
    </>
  );
}

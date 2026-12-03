import type { Metadata } from "next";
import Link from "next/link";
import { parseDiscoveryQuery } from "../../../discovery/query";
import { listPublicArtists } from "../../../discovery/repository";
import { defaultLocale, messages } from "../../../i18n/messages";
import {
  artistHref,
  copy,
  DiscoveryPanel,
  ResultsError,
  ResultsPagination,
  SearchForm,
} from "../components";
import styles from "../discovery.module.css";

export const metadata: Metadata = {
  title: `${copy.artists} · ${messages[defaultLocale].productName}`,
};

export default async function DiscoverArtistsPage({
  searchParams,
}: {
  searchParams: Promise<Parameters<typeof parseDiscoveryQuery>[0]>;
}) {
  const query = parseDiscoveryQuery(await searchParams);
  const [artists] = await Promise.allSettled([query && listPublicArtists(query)]);

  return (
    <>
      <h1 className={styles.heading}>{copy.browseArtists}</h1>
      <SearchForm
        action="/discover/artists"
        label={copy.searchArtists}
        value={query?.q ?? ""}
      />
      <DiscoveryPanel id="public-artists" heading={copy.artists}>
        {!query ? (
          <ResultsError invalidSearch />
        ) : artists.status === "rejected" || !artists.value ? (
          <ResultsError />
        ) : (
          <>
            {artists.value.items.length > 0 ? (
              <ul className={styles.entries}>
                {artists.value.items.map((artist) => (
                  <li className={styles.entry} key={artist.publicId}>
                    <h3>
                      <Link href={artistHref(artist.publicId)} prefetch={false}>
                        {artist.artistName ?? artist.displayName}
                      </Link>
                    </h3>
                    {artist.bio && <p className={styles.description}>{artist.bio}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.description}>
                {query.page > 1
                  ? copy.emptyPage
                  : query.q
                    ? copy.noMatchingArtists
                    : copy.emptyArtists}
              </p>
            )}
            <ResultsPagination
              path="/discover/artists"
              query={query.q}
              page={artists.value.page}
              hasNextPage={artists.value.hasNextPage}
            />
          </>
        )}
      </DiscoveryPanel>
    </>
  );
}

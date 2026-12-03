import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isPublicId, parseDiscoveryQuery } from "../../../../discovery/query";
import {
  getDiscoveryArtist,
  listPublicArtistTracks,
} from "../../../../discovery/repository";
import { defaultLocale, messages } from "../../../../i18n/messages";
import { getShowcaseSession } from "../../../../showcase/repository";
import {
  artistHref,
  copy,
  PublishedTracks,
  ResultsError,
  ShowcasePanels,
} from "../../components";
import styles from "../../discovery.module.css";

export const metadata: Metadata = {
  title: `${copy.artistProfile} · ${messages[defaultLocale].productName}`,
};

export default async function DiscoveryArtistPage({
  params,
  searchParams,
}: {
  params: Promise<{ publicId: string }>;
  searchParams: Promise<Parameters<typeof parseDiscoveryQuery>[0]>;
}) {
  const { publicId } = await params;
  if (!isPublicId(publicId)) notFound();

  const [profile] = await Promise.allSettled([getDiscoveryArtist(publicId)]);
  if (profile.status === "rejected") {
    return (
      <>
        <h1 className={styles.heading}>{copy.artistProfile}</h1>
        <ResultsError />
      </>
    );
  }
  const artist = profile.value;
  if (!artist) notFound();

  const query = parseDiscoveryQuery(await searchParams);
  const [tracks, showcase] = await Promise.allSettled([
    query && listPublicArtistTracks(artist.publicId, query),
    getShowcaseSession(),
  ]);

  return (
    <>
      <div>
        <h1 className={styles.heading}>{artist.artistName ?? artist.displayName}</h1>
        {artist.bio && <p className={styles.description}>{artist.bio}</p>}
      </div>
      <ShowcasePanels
        schedule={showcase.status === "fulfilled" ? showcase.value.schedule : null}
        artistPublicId={artist.publicId}
      />
      <PublishedTracks
        path={artistHref(artist.publicId)}
        query={query}
        result={tracks.status === "fulfilled" ? tracks.value : null}
        linkArtists={false}
      />
    </>
  );
}

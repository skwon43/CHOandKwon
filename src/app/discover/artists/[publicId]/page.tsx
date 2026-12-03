import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isPublicId, parseDiscoveryQuery } from "../../../../discovery/query";
import {
  getDiscoveryArtist,
  listPublicArtistTracks,
} from "../../../../discovery/repository";
import { defaultLocale, messages } from "../../../../i18n/messages";
import { getShowcaseSession } from "../../../../showcase/repository";
import { ServiceLink } from "../../../service-ui";
import {
  artistHref,
  copy,
  discoveryHref,
  PublishedTracks,
  ResultsError,
  ShowcasePanels,
} from "../../components";
import styles from "../../discovery.module.css";
import {
  EngagementControl,
  EngagementError,
  getDiscoveryEngagement,
} from "../../engagement";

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
  const [trackRead, showcase] = await Promise.allSettled([
    query && listPublicArtistTracks(artist.publicId, query),
    getShowcaseSession(),
  ]);
  const tracks = trackRead.status === "fulfilled" ? trackRead.value : null;
  const path = artistHref(artist.publicId);
  const engagement = await getDiscoveryEngagement(discoveryHref(path, query), {
    artistPublicIds: [artist.publicId],
    trackPublicIds: tracks?.items.map((track) => track.publicId),
  });

  return (
    <>
      <div>
        <div className={styles.subnav}>
          <h1 className={styles.heading}>{artist.artistName ?? artist.displayName}</h1>
          <ServiceLink href="/discover/artists">{copy.browseArtists}</ServiceLink>
        </div>
        {artist.bio && <p className={styles.description}>{artist.bio}</p>}
        <EngagementControl
          kind="follow"
          publicId={artist.publicId}
          engagement={engagement}
        />
      </div>
      <EngagementError engagement={engagement} />
      <ShowcasePanels
        schedule={showcase.status === "fulfilled" ? showcase.value.schedule : null}
        focus={{ artistPublicId: artist.publicId }}
      />
      <PublishedTracks
        path={path}
        query={query}
        result={tracks}
        engagement={engagement}
        linkArtists={false}
      />
    </>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isPublicId, parseDiscoveryQuery } from "../../../../discovery/query";
import {
  getDiscoveryArtist,
  listPublicArtistTracks,
} from "../../../../discovery/repository";
import { defaultLocale, messages } from "../../../../i18n/messages";
import { getPublicArtwork } from "../../../../media/public-artwork";
import { getShowcaseSession } from "../../../../showcase/repository";
import { ServiceArtwork, ServiceLink } from "../../../service-ui";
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

  const artworkRead = getPublicArtwork({ artists: [artist.publicId] });
  const query = parseDiscoveryQuery(await searchParams);
  const [trackRead, showcase] = await Promise.allSettled([
    query && listPublicArtistTracks(artist.publicId, query),
    getShowcaseSession(),
  ]);
  const tracks = trackRead.status === "fulfilled" ? trackRead.value : null;
  const schedule = showcase.status === "fulfilled" ? showcase.value.schedule : null;
  const artistLive = schedule?.some(
    (performance) =>
      performance.artistPublicId === artist.publicId && performance.status === "live",
  );
  const name = artist.artistName ?? artist.displayName;
  const path = artistHref(artist.publicId);
  const engagement = await getDiscoveryEngagement(discoveryHref(path, query), {
    artistPublicIds: [artist.publicId],
    trackPublicIds: tracks?.items.map((track) => track.publicId),
  });
  const artwork = await artworkRead;
  const banner = artwork("artist-banner", artist.publicId);

  return (
    <>
      <div className={styles.profileFrame}>
        {banner && (
          <ServiceArtwork
            name={name}
            kind="banner"
            className={styles.profileBanner}
            src={banner}
            loading="eager"
          />
        )}
        <div className={styles.profileHero}>
          <ServiceArtwork
            name={name}
            className={styles.profileArtwork}
            src={artwork("artist-avatar", artist.publicId)}
            loading="eager"
          />
          <div className={styles.profileIdentity}>
            <ServiceLink
              className={styles.profileBack}
              href="/discover/artists"
              tone="quiet"
            >
              {copy.browseArtists}
            </ServiceLink>
            <h1 className={styles.heading}>{name}</h1>
            {artist.bio && <p className={styles.profileBio}>{artist.bio}</p>}
            <div className={styles.profileActions}>
              <EngagementControl
                kind="follow"
                publicId={artist.publicId}
                engagement={engagement}
                className={styles.profileAction}
                prominent
              />
              {artistLive && <ServiceLink href="/venue">{copy.listenLive}</ServiceLink>}
            </div>
          </div>
        </div>
      </div>
      <EngagementError engagement={engagement} />
      <PublishedTracks
        path={path}
        query={query}
        result={tracks}
        engagement={engagement}
        linkArtists={false}
      />
      <ShowcasePanels schedule={schedule} focus={{ artistPublicId: artist.publicId }} />
    </>
  );
}

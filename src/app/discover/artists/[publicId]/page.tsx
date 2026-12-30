import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArtistInvite } from "../artist-invite";
import { isPublicId, parseDiscoveryQuery } from "../../../../discovery/query";
import {
  getDiscoveryArtist,
  listPublicArtistTracks,
} from "../../../../discovery/repository";
import { label } from "../../../../i18n/launch";
import { defaultLocale, messages } from "../../../../i18n/messages";
import { getPublicArtwork } from "../../../../media/public-artwork";
import { parseSchedulePage } from "../../../../showcase/performance-pages";
import { listPublicPerformances } from "../../../../showcase/public-schedule";
import { ServiceArtwork, ServiceLink } from "../../../service-ui";
import {
  artistHref,
  copy,
  discoveryHref,
  PublishedTracks,
  PublicSchedulePanels,
  ResultsError,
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
  searchParams: Promise<
    Parameters<typeof parseDiscoveryQuery>[0] & { schedulePage?: string | string[] }
  >;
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
  const search = await searchParams;
  const query = parseDiscoveryQuery(search);
  const schedulePage = parseSchedulePage(search.schedulePage);
  const [trackRead, showcase] = await Promise.allSettled([
    query && listPublicArtistTracks(artist.publicId, query),
    schedulePage
      ? listPublicPerformances({ artistPublicId: artist.publicId, page: schedulePage })
      : null,
  ]);
  const tracks = trackRead.status === "fulfilled" ? trackRead.value : null;
  const schedule = showcase.status === "fulfilled" ? showcase.value : null;
  const artistLive = schedule?.live?.canEnter;
  const name = artist.artistName ?? artist.displayName;
  const path = artistHref(artist.publicId);
  const baseHref = discoveryHref(path, query);
  const scheduleHref = (page: number) =>
    page <= 1
      ? baseHref
      : `${baseHref}${baseHref.includes("?") ? "&" : "?"}schedulePage=${page}`;
  const engagement = await getDiscoveryEngagement(scheduleHref(schedulePage ?? 1), {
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
            {artist.genre && <span className={styles.genre}>{artist.genre}</span>}
            {artist.featuredTitle && (
              <Link
                prefetch={false}
                data-testid="artist-pick"
                className={styles.pick}
                href={`${path}#published-tracks`}
              >
                <small>{label("ARTIST PICK", "대표곡", "代表曲")}</small>
                <strong>{artist.featuredTitle} ↘</strong>
              </Link>
            )}
            {artist.bio && <p className={styles.profileBio}>{artist.bio}</p>}
            {(artist.instagram || artist.youtube || artist.soundcloud) && (
              <div className={styles.handles}>
                {(
                  [
                    ["Instagram", "https://www.instagram.com/", artist.instagram],
                    ["YouTube", "https://www.youtube.com/@", artist.youtube],
                    ["SoundCloud", "https://soundcloud.com/", artist.soundcloud],
                  ] as const
                ).map(
                  ([site, base, id]) =>
                    id && (
                      <a
                        key={site}
                        href={base + encodeURIComponent(id)}
                        target="_blank"
                        rel="noopener noreferrer nofollow ugc"
                      >
                        {site} ↗
                      </a>
                    ),
                )}
              </div>
            )}
            <div className={styles.profileActions}>
              <EngagementControl
                kind="follow"
                publicId={artist.publicId}
                engagement={engagement}
                className={styles.profileAction}
                prominent
              />
              {artistLive && <ServiceLink href="/venue">{copy.listenLive}</ServiceLink>}
              <ArtistInvite key={artist.publicId} path={path} />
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
      <PublicSchedulePanels result={schedule} pageHref={scheduleHref} />
    </>
  );
}

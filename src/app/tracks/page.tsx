import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSession } from "../../auth/server";
import { label } from "../../i18n/launch";
import { defaultLocale } from "../../i18n/messages";
import { serviceMessages } from "../../i18n/service-messages";
import { trackMessages } from "../../i18n/track-messages";
import { listMyPerformances } from "../../showcase/artist-performances";
import {
  parseSchedulePage,
  type PerformanceKind,
} from "../../showcase/performance-pages";
import { signInFor } from "../discover/engagement";
import { ServiceNotice } from "../service-ui";
import SiteNavigation from "../site-navigation";
import { ArtistWeek } from "./artist-week";
import MyPerformances from "./my-performances";
import styles from "./tracks.module.css";
import TracksManager from "./tracks-manager";

const copy = trackMessages[defaultLocale];

async function StudioPerformances({
  userId,
  page,
  kind,
}: {
  userId: string;
  page?: number;
  kind?: PerformanceKind;
}) {
  const result = page
    ? await listMyPerformances(userId, { page, kind }).catch(() => null)
    : null;
  return <MyPerformances kind={kind} result={result} />;
}

export default async function TracksPage({
  searchParams,
}: {
  searchParams: Promise<{
    guide?: string | string[];
    performancePage?: string | string[];
    performanceKind?: string | string[];
  }>;
}) {
  const search = await searchParams;
  const page = parseSchedulePage(search.performancePage);
  const kind =
    search.performanceKind === "open-stage" ||
    search.performanceKind === "scheduled-showcase"
      ? search.performanceKind
      : undefined;
  const query = new URLSearchParams();
  const firstSet = search.guide === "first";
  if (firstSet) query.set("guide", "first");
  if (kind) query.set("performanceKind", kind);
  if (page && page > 1) query.set("performancePage", String(page));
  const session = await getSession(await headers());
  if (!session) redirect(signInFor(`/tracks${query.size ? `?${query}` : ""}`));
  return (
    <div className="service-site">
      <SiteNavigation />
      <main
        className={`content-width ${styles.studio}`}
        id="main-content"
        tabIndex={-1}
      >
        <header className={styles.intro}>
          <div>
            <h1>{copy.studioTitle}</h1>
            <p>{copy.studioIntro}</p>
            <details
              open={firstSet}
              className={styles.guide}
              id="first-set"
              data-testid="first-set"
            >
              <summary>
                {label(
                  "Your first set in four steps",
                  "첫 공연 준비 4단계",
                  "初ステージまでの4ステップ",
                )}
              </summary>
              <ol>
                <li>
                  <a href="#upload-audio">
                    {label(
                      "Upload an original MP3 or WAV you can share.",
                      "공유할 권리가 있는 MP3 또는 WAV를 올리세요.",
                      "共有できる自作のMP3かWAVをアップロード。",
                    )}
                  </a>
                </li>
                <li>
                  <a href="#studio-tracks">
                    {label(
                      "Preview your track. Open private rehearsal with headphones and check your mic.",
                      "트랙 미리보기에서 비공개 리허설을 열고 헤드폰으로 마이크를 확인하세요.",
                      "楽曲をプレビューし、非公開リハーサルでヘッドホンを使いマイクをチェック。",
                    )}
                  </a>
                </li>
                <li>
                  {label(
                    "When ready, join the public queue. Enter the venue and start the mic only if you want to sing live.",
                    "준비되면 공개 공연 대기열에 등록하세요. 공연장에서 라이브를 원할 때만 마이크를 켜세요.",
                    "準備ができたら公開キューへ。会場で歌うときだけマイクをオンにしてください。",
                  )}
                </li>
                <li>
                  <a href="#my-performances">
                    {label(
                      "After the set, check your results and prepare a thank-you post.",
                      "공연을 마치면 결과를 확인하고 감사 글을 준비하세요.",
                      "終演後に結果を確認し、お礼の投稿を準備。",
                    )}
                  </a>
                </li>
              </ol>
            </details>
          </div>
          <div className={styles.actions}>
            <a className="service-button" data-tone="secondary" href="#studio-tracks">
              {copy.yourTracks}
            </a>
            <a className="service-button" data-tone="primary" href="#upload-audio">
              {copy.uploadTitle}
            </a>
          </div>
        </header>
        <Suspense fallback={null}>
          <ArtistWeek userId={session.user.id} />
        </Suspense>
        <Suspense
          fallback={
            <ServiceNotice tone="loading">
              {serviceMessages[defaultLocale].loading}
            </ServiceNotice>
          }
        >
          <StudioPerformances
            userId={session.user.id}
            page={search.performanceKind === undefined || kind ? page : undefined}
            kind={kind}
          />
        </Suspense>
        <TracksManager />
      </main>
    </div>
  );
}

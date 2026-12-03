import "server-only";

import { headers } from "next/headers";
import Link from "next/link";
import { getSession } from "../../auth/server";
import { getEngagementState } from "../../engagement/repository";
import { libraryMessages } from "../../i18n/library-messages";
import { defaultLocale } from "../../i18n/messages";
import authStyles from "../auth/auth.module.css";
import { LibraryAction, type LibraryActionKind } from "./library-action";

const copy = libraryMessages[defaultLocale];

type LibrarySelection = {
  followedArtistIds: ReadonlySet<string>;
  savedTrackIds: ReadonlySet<string>;
  ownArtistPublicId?: string | null;
};

export type EngagementView =
  | { kind: "guest"; signInHref: string }
  | { kind: "unavailable" }
  | ({ kind: "member"; signInHref: string } & LibrarySelection);

export function signInFor(returnTo: string) {
  return `/auth?${new URLSearchParams({ returnTo })}`;
}

export function memberEngagement(
  returnTo: string,
  selection: LibrarySelection,
): EngagementView {
  return { kind: "member", signInHref: signInFor(returnTo), ...selection };
}

export async function getDiscoveryEngagement(
  returnTo: string,
  targets: Parameters<typeof getEngagementState>[1],
): Promise<EngagementView> {
  try {
    const session = await getSession(await headers());
    if (!session) return { kind: "guest", signInHref: signInFor(returnTo) };
    const state = await getEngagementState(session.user.id, targets);
    return memberEngagement(returnTo, {
      followedArtistIds: new Set(state.followedArtistIds),
      savedTrackIds: new Set(state.savedTrackIds),
      ownArtistPublicId: state.ownArtistPublicId,
    });
  } catch {
    return { kind: "unavailable" };
  }
}

export function EngagementError({ engagement }: { engagement: EngagementView }) {
  if (engagement.kind !== "unavailable") return null;
  return (
    <p className={authStyles.message} data-error="true" role="alert">
      {copy.loadFailed}
    </p>
  );
}

export function EngagementControl({
  kind,
  publicId,
  engagement,
}: {
  kind: LibraryActionKind;
  publicId: string;
  engagement: EngagementView;
}) {
  if (engagement.kind === "unavailable") return null;
  if (engagement.kind === "guest") {
    return (
      <div className="mt-3">
        <Link className="account-link" href={engagement.signInHref} prefetch={false}>
          {kind === "follow" ? copy.signInToFollow : copy.signInToSave}
        </Link>
      </div>
    );
  }
  if (kind === "follow" && engagement.ownArtistPublicId === publicId) return null;
  const selected =
    kind === "follow"
      ? engagement.followedArtistIds.has(publicId)
      : engagement.savedTrackIds.has(publicId);

  return (
    <div className="mt-3">
      <LibraryAction
        kind={kind}
        publicId={publicId}
        selected={selected}
        signInHref={engagement.signInHref}
      />
    </div>
  );
}

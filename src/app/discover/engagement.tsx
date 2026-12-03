import "server-only";

import { headers } from "next/headers";
import { getSession } from "../../auth/server";
import { getEngagementState } from "../../engagement/repository";
import { libraryMessages } from "../../i18n/library-messages";
import { defaultLocale } from "../../i18n/messages";
import { ServiceLink, ServiceNotice } from "../service-ui";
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
  return <ServiceNotice tone="error">{copy.loadFailed}</ServiceNotice>;
}

export function EngagementControl({
  kind,
  publicId,
  engagement,
  className = "mt-3",
  prominent = false,
}: {
  kind: LibraryActionKind;
  publicId: string;
  engagement: EngagementView;
  className?: string;
  prominent?: boolean;
}) {
  if (engagement.kind === "unavailable") return null;
  if (engagement.kind === "guest") {
    return (
      <div className={className}>
        <ServiceLink
          href={engagement.signInHref}
          tone={prominent ? "primary" : "quiet"}
        >
          {kind === "follow" ? copy.signInToFollow : copy.signInToSave}
        </ServiceLink>
      </div>
    );
  }
  if (kind === "follow" && engagement.ownArtistPublicId === publicId) return null;
  const selected =
    kind === "follow"
      ? engagement.followedArtistIds.has(publicId)
      : engagement.savedTrackIds.has(publicId);

  return (
    <div className={className}>
      <LibraryAction
        kind={kind}
        publicId={publicId}
        selected={selected}
        signInHref={engagement.signInHref}
        prominent={prominent}
      />
    </div>
  );
}

import "server-only";

import { createHmac } from "node:crypto";
import type { Kysely } from "kysely";
import type { Database } from "../db/types";
import type { WorldSocialPair } from "../db/world-social-types";
import type { WorldSocialRelation } from "./world-social-contract";

export function worldBlockedPeerIds(db: Kysely<Database>, userId: string) {
  return db
    .selectFrom("world_social_pairs")
    .select("high_user_id as user_id")
    .where("low_user_id", "=", userId)
    .where(({ or, eb }) =>
      or([eb("low_blocked_at", "is not", null), eb("high_blocked_at", "is not", null)]),
    )
    .unionAll(
      db
        .selectFrom("world_social_pairs")
        .select("low_user_id as user_id")
        .where("high_user_id", "=", userId)
        .where(({ or, eb }) =>
          or([
            eb("low_blocked_at", "is not", null),
            eb("high_blocked_at", "is not", null),
          ]),
        ),
    );
}

export function worldSocialVisibilityKey(viewerId: string, hiddenIds: string[]) {
  return createHmac(
    "sha256",
    process.env.BETTER_AUTH_SECRET ?? "world-social-local-visibility",
  )
    .update(JSON.stringify(["world-chat-visibility", viewerId, hiddenIds.toSorted()]))
    .digest("base64url");
}

export function worldSocialRelationFor(
  pair: WorldSocialPair | undefined,
  viewerId: string,
): WorldSocialRelation {
  if (!pair) return "none";
  const low = pair.low_user_id === viewerId;
  if (low ? pair.low_blocked_at : pair.high_blocked_at) return "blocked";
  if (low ? pair.high_blocked_at : pair.low_blocked_at) return "unavailable";
  if (pair.friends_since) return "friends";
  if (!pair.requester_user_id) return "none";
  return pair.requester_user_id === viewerId ? "outgoing" : "incoming";
}

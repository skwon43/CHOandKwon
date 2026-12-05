import "server-only";

import type { Kysely } from "kysely";
import type { Database } from "../db/types";
import { worldPreviewAccounts } from "./world-environment";
import type { WorldSocialViewer } from "./world-social-access";

export function worldSocialPairKey(left: string, right: string) {
  const ordered = Buffer.compare(Buffer.from(left), Buffer.from(right)) < 0;
  return {
    low_user_id: ordered ? left : right,
    high_user_id: ordered ? right : left,
  };
}

export function worldSocialPairQuery(
  db: Kysely<Database>,
  first: string,
  second: string,
) {
  const keys = worldSocialPairKey(first, second);
  return db
    .selectFrom("world_social_pairs")
    .where("low_user_id", "=", keys.low_user_id)
    .where("high_user_id", "=", keys.high_user_id);
}

export async function worldSocialPeer(
  db: Kysely<Database>,
  viewer: WorldSocialViewer,
  peerId: string,
) {
  if (peerId === viewer.identity.publicId) return null;
  if (viewer.mode === "preview" && !worldPreviewAccounts()?.has(peerId)) return null;
  return db
    .selectFrom("profiles")
    .select(["user_id as userId", "public_id as publicId"])
    .where("public_id", "=", peerId)
    .executeTakeFirst();
}

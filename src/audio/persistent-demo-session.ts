import "server-only";

import { database, persistDatabase } from "../db/database";
import { demoTrack } from "./demo-session";
import type { PlaybackSession } from "./timeline";

export async function getPersistentDemoSession(): Promise<PlaybackSession> {
  const inserted = await database
    .insertInto("audio_sessions")
    .values({
      id: "demo-room",
      track_id: demoTrack.id,
      started_at: new Date(),
    })
    .onConflict((conflict) => conflict.column("id").doNothing())
    .returning("id")
    .executeTakeFirst();
  if (inserted) await persistDatabase();
  const session = await database
    .selectFrom("audio_sessions")
    .select(["track_id as trackId", "started_at as startedAt"])
    .where("id", "=", "demo-room")
    .executeTakeFirstOrThrow();
  if (session.trackId !== demoTrack.id) {
    throw new Error("The demo audio session references an unknown track");
  }
  return {
    track: demoTrack,
    startedAtMs: new Date(session.startedAt).getTime(),
    serverTimeMs: Date.now(),
  };
}

import "server-only";
import { sql, type Transaction } from "kysely";
import { database } from "../db/database";
import type { Database } from "../db/types";
export const metricsEnabled = () => process.env.KC_SHOW_METRICS === "1";
const binsEnabled = () => process.env.KC_REACTION_TIMELINE === "1";
export async function recordSet(
  tx: Transaction<Database>,
  id: string,
  delta: {
    peak?: number;
    entries?: number;
    reactions?: number;
    offers?: number;
    answers?: number;
  },
  bin?: number,
) {
  if (!metricsEnabled()) return;
  const countBin =
    binsEnabled() && bin !== undefined && bin >= 0 && bin < 8 && Number.isInteger(bin);
  const bins = countBin
    ? Array.from({ length: 8 }, (_, i) => Number(i === bin))
    : undefined;
  await tx
    .insertInto("showcase_metrics")
    .values({
      performance_id: id,
      peak: 0,
      entries: 0,
      reactions: 0,
      offers: 0,
      answers: 0,
      ...delta,
      ...(bins ? { reaction_bins: bins } : {}),
    })
    .onConflict((c) =>
      c.column("performance_id").doUpdateSet({
        peak: sql<number>`greatest(showcase_metrics.peak, excluded.peak)`,
        entries: sql<number>`showcase_metrics.entries+excluded.entries`,
        reactions: sql<number>`showcase_metrics.reactions+excluded.reactions`,
        offers: sql<number>`showcase_metrics.offers+excluded.offers`,
        answers: sql<number>`showcase_metrics.answers+excluded.answers`,
        ...(bins
          ? {
              reaction_bins: sql<
                number[]
              >`array(select coalesce(showcase_metrics.reaction_bins[i],0) + excluded.reaction_bins[i] from generate_series(1,8) as i order by i)`,
            }
          : {}),
        updated_at: new Date(),
      }),
    )
    .execute();
}
export async function ownerRecap(userId: string, id: string) {
  const owner = await database
    .selectFrom("performances as p")
    .innerJoin("profiles as f", "f.user_id", "p.artist_user_id")
    .leftJoin("artist_profiles as a", "a.user_id", "f.user_id")
    .where("p.public_id", "=", id)
    .where("p.artist_user_id", "=", userId)
    .select(["f.display_name", "f.public_id", "a.artist_name"])
    .executeTakeFirst();
  if (!owner) return null;
  const totals = metricsEnabled()
    ? await database
        .selectFrom("showcase_metrics")
        .where("performance_id", "=", id)
        .select(["peak", "entries", "reactions"])
        .$if(binsEnabled(), (q) => q.select("reaction_bins as bins"))
        .executeTakeFirst()
    : null;
  return {
    artistName: owner.artist_name || owner.display_name,
    artistPublicId: owner.public_id,
    totals: totals ?? null,
  };
}

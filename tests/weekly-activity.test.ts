import { PGlite } from "@electric-sql/pglite";
import { Kysely, PGliteDialect } from "kysely";
import { expect, it } from "vitest";
import { weeklyActivity } from "../src/showcase/weekly-activity";

it("distinguishes retained pairs from fans, caps interrupted shows and counts overlapping sets once", async () => {
  const pglite = new PGlite();
  const db = new Kysely({ dialect: new PGliteDialect({ pglite }) });
  try {
    await pglite.exec(`
 create table artist_follows(follower_user_id text,artist_user_id text,created_at timestamptz);
 create table performances(artist_user_id text,starts_at timestamptz,ends_at timestamptz,interrupted_at timestamptz,status text);
 create table saved_tracks(created_at timestamptz);
 insert into artist_follows values ('one','a',now()-interval '2 minutes'),('one','b',now()-interval '2 minutes'),('two','b',now()-interval '1 minute'),('old','c',now()-interval '8 days');
 insert into performances values
 ('a',now()-interval '4 minutes',now(),null,'completed'),
 ('a',now()-interval '5 minutes',now(),null,'completed'),
 ('b',now()-interval '6 minutes',now(),now()-interval '2 minutes','interrupted'),
 ('b',now()-interval '6 minutes',now(),null,'cancelled');
 insert into saved_tracks values(now());
 `);
    expect((await weeklyActivity.execute(db)).rows[0]).toEqual({
      fans: 3,
      listeners: 2,
      reached: 2,
      during: 1,
      sets: 3,
      artists: 2,
      saves: 1,
    });
    await pglite.exec("delete from artist_follows");
    expect((await weeklyActivity.execute(db)).rows[0]).toMatchObject({
      fans: 0,
      during: 0,
      sets: 3,
    });
  } finally {
    await db.destroy();
  }
}, 20000);

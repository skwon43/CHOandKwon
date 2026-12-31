import { PGlite } from "@electric-sql/pglite";
import { Kysely, PGliteDialect } from "kysely";
import { expect, it } from "vitest";
import { floorCount, openingChecks } from "../src/showcase/room-budget";
import { artistWeek } from "../src/showcase/artist-week";
import {
  percentOf,
  weeklyActivation,
  weeklyActivity,
} from "../src/showcase/weekly-activity";

it("does not infer a conversion rate when the denominator is absent", () => {
  expect(percentOf(0, 0)).toBe("—");
  expect(percentOf(1, 3)).toBe("33.3%");
  expect(percentOf(0, 3)).toBe("0%");
});
it("distinguishes retained pairs from fans, caps interrupted shows and counts overlapping sets once", async () => {
  const pglite = new PGlite();
  const db = new Kysely({ dialect: new PGliteDialect({ pglite }) });
  try {
    await pglite.exec(`
 create table world_preview_rooms(room_key text,state jsonb);
 insert into world_preview_rooms values ('test','{"members":{"x":{"expiresAt":9999999999999,"guest":{"role":"audience"}},"y":{"expiresAt":9999999999999,"guest":{"role":"performer"}},"z":{"expiresAt":1,"guest":{"role":"audience"}}}}');
 create table showcase_content_operators(granted_at timestamptz default now(),expires_at timestamptz);
 insert into showcase_content_operators values(now()+interval '15 minutes',null),(now()-interval '1 day', now()-interval '1 minute');
 create table world_chat_messages(sent_at timestamptz);
 insert into world_chat_messages values(now()-interval '32 hours');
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
    expect((await floorCount("test").execute(db)).rows[0].audience).toBe(1);
    expect((await floorCount("elsewhere").execute(db)).rows[0].audience).toBe(0);
    expect((await openingChecks.execute(db)).rows[0]).toEqual({
      moderation: false,
      coverage: false,
      overdue: false,
    });
    await pglite.exec(
      "insert into showcase_content_operators(expires_at) values(now()+interval '30 minutes')",
    );
    expect((await openingChecks.execute(db)).rows[0]).toEqual({
      moderation: true,
      coverage: false,
      overdue: false,
    });
    await pglite.exec(
      "insert into showcase_content_operators(expires_at) values(null);insert into world_chat_messages values(now()-interval '49 hours')",
    );
    expect((await openingChecks.execute(db)).rows[0]).toEqual({
      moderation: true,
      coverage: true,
      overdue: true,
    });
    expect((await weeklyActivity.execute(db)).rows[0]).toEqual({
      fans: 3,
      priorFans: 1,
      listeners: 2,
      reached: 2,
      during: 1,
      sets: 3,
      artists: 2,
      saves: 1,
    });
    await pglite.exec(`
 create table "user"(id text, "createdAt" timestamptz);
 insert into "user" values ('a',now()-interval '1 day'),('b',now()-interval '30 days'),('one',now()-interval '1 hour'),('two',now()-interval '45 days'),('silent',now()-interval '1 day');
 create table tracks(user_id text,created_at timestamptz);
 insert into tracks values ('a',now()),('a',now()),('b',now()),('silent',now());
 alter table performances add column public_id text;
 update performances set public_id='seen' where artist_user_id='a' and starts_at>now()-interval '270 seconds';
 insert into performances values ('b',now()-interval '10 days',now()-interval '10 days',null,'completed','old'),('b',now()-interval '11 days',now()-interval '11 days',null,'completed','older'),('silent',now()+interval '1 hour',now()+interval '2 hours',null,'scheduled','later');
 create table showcase_metrics(performance_id text,peak int,reactions int);
 insert into showcase_metrics values ('seen',4,12),('old',21,100);
 `);
    expect((await weeklyActivation.execute(db)).rows[0]).toEqual({
      signups: 3,
      uploads: 2,
      debut: 1,
      connected: 1,
      returning: 1,
      previous: 1,
    });
    expect((await artistWeek("a").execute(db)).rows[0]).toEqual({
      sets: 2,
      prior_sets: 0,
      fans: 1,
      prior_fans: 0,
      peak: 4,
      reactions: 12,
      measured: 1,
    });
    expect((await artistWeek("b").execute(db)).rows[0]).toMatchObject({
      sets: 1,
      prior_sets: 2,
      fans: 2,
      peak: null,
      reactions: null,
      measured: 0,
    });
    expect((await artistWeek("silent").execute(db)).rows[0]).toMatchObject({
      sets: 0,
      fans: 0,
      measured: 0,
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

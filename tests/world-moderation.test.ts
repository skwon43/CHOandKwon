import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { sql } from "kysely";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  GET as listReports,
  POST as reviewReport,
} from "../src/app/api/showcase/venue-reports/route";
import { POST as submitReport } from "../src/app/api/venue/world/reports/route";
import { database } from "../src/db/database";
import { WORLD_CHAT_CONNECTION_HEADER } from "../src/venue/world-chat-contract";
import type {
  WorldReportInput,
  WorldReportQueue,
} from "../src/venue/world-moderation-contract";
import { worldRoomKey } from "../src/venue/world-server";
import { worldSocialPairKey } from "../src/venue/world-social-peer";

vi.mock("server-only", () => ({}));
vi.mock("../src/auth/server", () => ({
  getSession: async (headers: Headers) => {
    const id = headers.get("x-test-user");
    return id ? { user: { id } } : null;
  },
}));

vi.mock("../src/db/database", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { Kysely, PGliteDialect } = await import("kysely");
  const pglite = new PGlite();
  await pglite.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
  `);
  for (const file of (await readdir("src/db/migrations")).sort()) {
    if (file.endsWith(".sql")) {
      await pglite.exec(await readFile(`src/db/migrations/${file}`, "utf8"));
    }
  }
  return {
    database: new Kysely({ dialect: new PGliteDialect({ pglite }) }),
    persistDatabase: async () => {},
  };
});

const room = worldRoomKey("local");
const submitPath = "/api/venue/world/reports";
const reviewPath = "/api/showcase/venue-reports";

async function account(name: string) {
  const id = randomUUID();
  const publicId = randomUUID();
  const connectionId = randomUUID();
  const created = new Date();
  await database
    .insertInto("user")
    .values({
      id,
      name,
      email: `${id}@example.test`,
      emailVerified: true,
      image: null,
      createdAt: created,
      updatedAt: created,
    })
    .execute();
  await database
    .insertInto("profiles")
    .values({
      user_id: id,
      public_id: publicId,
      display_name: name,
      location: null,
      time_zone: "UTC",
      preferred_locale: "en",
    })
    .execute();
  return { id, publicId, connectionId, name };
}

type Account = Awaited<ReturnType<typeof account>>;

function request(path: string, viewer?: Account, body?: unknown, extra?: HeadersInit) {
  return new Request(`http://localhost${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      host: "localhost",
      ...(viewer && {
        "x-test-user": viewer.id,
        [WORLD_CHAT_CONNECTION_HEADER]: viewer.connectionId,
      }),
      ...(body !== undefined && { "Content-Type": "application/json" }),
      ...extra,
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

async function lease(viewer: Account, expiresAt = Date.now() + 600_000) {
  const state = JSON.stringify({
    members: { [viewer.publicId]: { connectionId: viewer.connectionId, expiresAt } },
  });
  await database
    .insertInto("world_preview_rooms")
    .values({ room_key: room, state })
    .onConflict((onConflict) => onConflict.column("room_key").doUpdateSet({ state }))
    .execute();
}

function report(
  viewer: Account,
  target: Account,
  extra: Partial<WorldReportInput> = {},
) {
  return submitReport(
    request(submitPath, viewer, {
      targetId: target.publicId,
      reason: "harassment",
      ...extra,
    }),
  );
}

async function globalMessage(sender: Account, roomKey = room) {
  const row = await database
    .insertInto("world_chat_messages")
    .values({
      room_key: roomKey,
      sender_user_id: sender.id,
      sender_public_id: sender.publicId,
      sender_display_name: sender.name,
      client_id: randomUUID(),
      body: "Saved global evidence",
      sent_at: new Date(),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return row.id;
}

async function sentDm(from: Account, to: Account) {
  const pair = worldSocialPairKey(from.id, to.id);
  await database.insertInto("world_social_pairs").values(pair).execute();
  const row = await database
    .insertInto("world_social_messages")
    .values({
      ...pair,
      sender_user_id: from.id,
      client_id: randomUUID(),
      body: "Saved direct evidence",
      sent_at: new Date(),
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return { pair, id: row.id };
}

beforeEach(() => vi.stubEnv("WORLD_LOCAL_PREVIEW", "1"));
afterEach(() => vi.unstubAllEnvs());
afterAll(() => database.destroy());

describe("venue reporting", () => {
  test("protects operator reads, prevents reporter spoofing and atomically audits state changes", async () => {
    const reporter = await account("Reporter");
    const target = await account("Reported person");
    const stage = await account("Stage scheduling operator");
    const officer = await account("Content review operator");
    await database
      .insertInto("showcase_operators")
      .values({ user_id: stage.id })
      .execute();
    await database
      .insertInto("showcase_content_operators")
      .values({ user_id: officer.id })
      .execute();
    const data = { targetId: target.publicId, reason: "impersonation" };
    expect((await submitReport(request(submitPath, undefined, data))).status).toBe(401);
    expect(
      (
        await submitReport(
          request(submitPath, reporter, data, { origin: "https://outside.test" }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await submitReport(
          request(submitPath, reporter, { ...data, reporterId: officer.id }),
        )
      ).status,
    ).toBe(400);
    expect((await report(reporter, reporter)).status).toBe(403);
    expect(
      (await report(reporter, reporter, { targetId: reporter.publicId.toUpperCase() }))
        .status,
    ).toBe(403);
    const response = await report(reporter, target, { details: "Operator-only note" });
    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const receipt = await response.json();
    expect(receipt).toEqual({ id: expect.any(String), status: "received" });

    for (const viewer of [reporter, target, stage]) {
      expect((await listReports(request(reviewPath, viewer))).status).toBe(403);
      expect(
        (
          await reviewReport(
            request(reviewPath, viewer, { reportId: receipt.id, action: "review" }),
          )
        ).status,
      ).toBe(403);
    }
    const listing = await listReports(request(reviewPath, officer));
    expect(listing.status).toBe(200);
    const open = (await listing.json()) as WorldReportQueue;
    expect(open.reports.find(({ id }) => id === receipt.id)).toMatchObject({
      id: receipt.id,
      targetId: target.publicId,
      displayName: target.name,
      details: "Operator-only note",
      status: "received",
      evidence: null,
      events: [{ status: "received", note: null }],
    });
    expect(JSON.stringify(open)).not.toContain(reporter.id);
    const review = (action: "review" | "resolve") =>
      reviewReport(request(reviewPath, officer, { reportId: receipt.id, action }));
    expect((await review("resolve")).status).toBe(409);
    const updates = await Promise.all([review("review"), review("review")]);
    const auditResults = await Promise.all(updates.map((res) => res.json()));
    expect(auditResults).toEqual(
      expect.arrayContaining([
        { status: "reviewing", replayed: false },
        { status: "reviewing", replayed: true },
      ]),
    );
    expect((await review("resolve")).status).toBe(200);
    const resolved = await listReports(
      request(`${reviewPath}?status=resolved`, officer),
    );
    const finished = (await resolved.json()) as WorldReportQueue;
    const timeline = finished.reports.find(({ id }) => id === receipt.id)?.events;
    expect(timeline?.map(({ status }) => status)).toEqual([
      "received",
      "reviewing",
      "resolved",
    ]);
    expect((await report(target, reporter)).status).toBe(201);
    await database
      .deleteFrom("showcase_content_operators")
      .where("user_id", "=", officer.id)
      .execute();
    expect((await listReports(request(reviewPath, officer))).status).toBe(403);
    expect((await review("resolve")).status).toBe(403);
  }, 25_000);

  test("attaches only exact visible global messages from an active same-room lease", async () => {
    const reporter = await account("Active witness");
    const sender = await account("Global sender");
    const other = await account("Other sender");
    await lease(reporter);
    const id = await globalMessage(sender);
    const wrongRoomId = await globalMessage(sender, "inaccessible");
    const wrongSenderId = await globalMessage(other);
    const send = (messageId: number, viewer = reporter) =>
      report(viewer, sender, { evidence: { kind: "world-chat", id: messageId } });
    expect((await send(wrongRoomId)).status).toBe(403);
    expect((await send(wrongSenderId)).status).toBe(403);
    expect((await send(id, { ...reporter, connectionId: randomUUID() })).status).toBe(
      403,
    );
    const submitted = await send(id);
    expect(submitted.status).toBe(201);
    const receipt = await submitted.json();
    const stored = await database
      .selectFrom("world_venue_reports")
      .select(["evidence_id", "evidence_body"])
      .where("id", "=", receipt.id)
      .executeTakeFirst();
    expect(stored).toEqual({ evidence_id: id, evidence_body: "Saved global evidence" });
    const pair = worldSocialPairKey(sender.id, reporter.id);
    await database
      .insertInto("world_social_pairs")
      .values({ ...pair, low_blocked_at: new Date() })
      .execute();
    expect((await send(id)).status).toBe(403);
    await lease(other, Date.now() - 1);
    expect((await send(id, other)).status).toBe(403);
  }, 20_000);

  test("blocks third-party private-message evidence and lets its historical recipient report abuse", async () => {
    const victim = await account("DM receiver");
    const sender = await account("DM sender");
    const spectator = await account("Nonparticipant");
    const { pair, id } = await sentDm(sender, victim);
    const evidence = { kind: "direct-message", id } as const;
    expect((await report(spectator, sender, { evidence })).status).toBe(403);
    expect((await report(sender, victim, { evidence })).status).toBe(403);
    await database
      .updateTable("world_social_pairs")
      .set({ high_blocked_at: new Date() })
      .where("low_user_id", "=", pair.low_user_id)
      .where("high_user_id", "=", pair.high_user_id)
      .execute();
    const response = await report(victim, sender, { evidence });
    expect(response.status).toBe(201);
    const receipt = await response.json();
    const stored = await database
      .selectFrom("world_venue_reports")
      .select(["evidence_kind", "evidence_body"])
      .where("id", "=", receipt.id)
      .executeTakeFirst();
    expect(stored).toEqual({
      evidence_kind: "direct-message",
      evidence_body: "Saved direct evidence",
    });
  }, 20_000);

  test("rate-limits concurrent submissions by authenticated account", async () => {
    const reporter = await account("Rate limited reporter");
    const target = await account("Rate limit target");
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => report(reporter, target)),
    );
    expect(responses.filter(({ status }) => status === 201)).toHaveLength(5);
    const denied = responses.find(({ status }) => status === 429);
    expect(denied?.headers.get("retry-after")).toMatch(/^[1-9][0-9]*$/);
  }, 20_000);

  test("revokes raw report and history access for Supabase browser roles", async () => {
    for (const role of ["anon", "authenticated"]) {
      await sql.raw(`SET ROLE ${role}`).execute(database);
      try {
        await expect(
          sql`SELECT * FROM world_venue_reports`.execute(database),
        ).rejects.toThrow(/permission denied/i);
        await expect(
          sql`SELECT * FROM world_venue_report_events`.execute(database),
        ).rejects.toThrow(/permission denied/i);
      } finally {
        await sql`RESET ROLE`.execute(database);
      }
    }
  });
});

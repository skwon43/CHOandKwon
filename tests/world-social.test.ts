import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { sql } from "kysely";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as messagesRoute from "../src/app/api/venue/world/social/messages/route";
import * as socialRoute from "../src/app/api/venue/world/social/route";
import { database } from "../src/db/database";
import { worldRoomKey } from "../src/venue/world-server";
import type {
  WorldSocialMessage,
  WorldSocialMessagePage,
  WorldSocialSnapshot,
} from "../src/venue/world-social-contract";
import { worldSocialPairKey } from "../src/venue/world-social-peer";

vi.mock("server-only", () => ({}));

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
  for (const file of [
    "0001_phase03_auth.sql",
    "0016_world_preview_rooms.sql",
    "0017_world_chat_messages.sql",
    "0018_world_social.sql",
  ]) {
    await pglite.exec(await readFile(`src/db/migrations/${file}`, "utf8"));
  }
  return {
    database: new Kysely({ dialect: new PGliteDialect({ pglite }) }),
    persistDatabase: async () => {},
  };
});

vi.mock("../src/auth/server", () => ({
  getSession: async (headers: Headers) => {
    const id = headers.get("x-test-user");
    return id ? { user: { id } } : null;
  },
}));

type Account = Awaited<ReturnType<typeof account>>;

async function account(displayName: string) {
  const userId = randomUUID();
  const publicId = randomUUID();
  await database
    .insertInto("user")
    .values({
      id: userId,
      name: displayName,
      email: `${userId}@example.test`,
      emailVerified: true,
      image: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .execute();
  await database
    .insertInto("profiles")
    .values({
      user_id: userId,
      public_id: publicId,
      display_name: displayName,
      location: null,
      time_zone: "UTC",
      preferred_locale: "en",
    })
    .execute();
  return { userId, publicId, displayName };
}

function request(
  viewer: Account | null,
  path = "",
  body?: unknown,
  extraHeaders?: HeadersInit,
) {
  const headers = new Headers(extraHeaders);
  headers.set("host", "localhost");
  if (viewer) headers.set("x-test-user", viewer.userId);
  if (body !== undefined) headers.set("content-type", "application/json");
  return new Request(`http://localhost/api/venue/world/social${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function relationship(viewer: Account, action: string, peer: Account) {
  return socialRoute.POST(request(viewer, "", { action, peerId: peer.publicId }));
}

function conversation(viewer: Account, peer: Account, query = "") {
  return messagesRoute.GET(request(viewer, `/messages?peer=${peer.publicId}${query}`));
}

function send(viewer: Account, peer: Account, text: string, clientId = randomUUID()) {
  return messagesRoute.POST(
    request(viewer, "/messages", {
      action: "send",
      peerId: peer.publicId,
      clientId,
      text,
    }),
  );
}

async function friends(first: Account, second: Account) {
  const sent = await relationship(first, "request", second);
  expect(await sent.json()).toEqual({ relation: "outgoing" });
  const accepted = await relationship(second, "accept", first);
  expect(await accepted.json()).toEqual({ relation: "friends" });
}

beforeEach(() => {
  vi.stubEnv("WORLD_LOCAL_PREVIEW", "1");
  vi.stubEnv("VERCEL", undefined);
  vi.stubEnv("VERCEL_ENV", undefined);
  vi.stubEnv("DATABASE_URL", undefined);
  vi.stubEnv("POSTGRES_URL", undefined);
  vi.stubEnv("SUPABASE_DATABASE_URL", undefined);
  vi.stubEnv("SUPABASE_URL", undefined);
});

afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await database.destroy();
});

describe("venue social relations and private messages", () => {
  test("keeps relations private to authenticated, same-origin callers and server identities", async () => {
    const viewer = await account("Access viewer");
    const peer = await account("Access peer");
    expect((await socialRoute.GET(request(null))).status).toBe(401);
    expect(
      (
        await socialRoute.POST(
          request(
            viewer,
            "",
            {
              action: "request",
              peerId: peer.publicId,
            },
            { origin: "https://foreign.invalid" },
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await socialRoute.POST(
          request(viewer, "", {
            action: "request",
            peerId: peer.publicId,
            userId: peer.userId,
          }),
        )
      ).status,
    ).toBe(400);
    expect((await relationship(viewer, "request", viewer)).status).toBe(409);
    const rows = await sql<{ role: string; granted: boolean }>`
      SELECT rolname AS role,
        (has_table_privilege(rolname, 'world_social_pairs', 'SELECT') OR
        has_table_privilege(rolname, 'world_social_preferences', 'SELECT') OR
        has_table_privilege(rolname, 'world_social_messages', 'SELECT')) AS granted
      FROM pg_roles WHERE rolname IN ('anon', 'authenticated') ORDER BY rolname
    `.execute(database);
    expect(rows.rows).toEqual([
      { role: "anon", granted: false },
      { role: "authenticated", granted: false },
    ]);
  });

  test("accepts cross requests atomically and supports decline, cancel and removal", async () => {
    const first = await account("Cross first");
    const second = await account("Cross second");
    const results = await Promise.all([
      relationship(first, "request", second),
      relationship(first, "request", second),
      relationship(second, "request", first),
    ]);
    expect(results.map(({ status }) => status)).toEqual([200, 200, 200]);
    const getFirst = await socialRoute.GET(request(first, `?peer=${second.publicId}`));
    expect(await getFirst.json()).toEqual({ relation: "friends" });

    expect((await relationship(second, "remove", first)).status).toBe(200);
    expect((await relationship(first, "request", second)).status).toBe(200);
    expect((await relationship(first, "accept", second)).status).toBe(409);
    expect((await relationship(second, "decline", first)).status).toBe(200);
    expect((await relationship(second, "request", first)).status).toBe(200);
    expect((await relationship(second, "cancel", first)).status).toBe(200);
    expect((await relationship(first, "accept", second)).status).toBe(409);
  });

  test("paginates participant-only messages, deduplicates send and updates unread", async () => {
    const first = await account("DM first");
    const second = await account("DM second");
    const stranger = await account("DM third");
    await friends(first, second);
    const clientId = randomUUID();
    const sent = await send(first, second, "안녕하세요 🎧", clientId);
    expect(sent.status).toBe(200);
    const { message } = (await sent.json()) as { message: WorldSocialMessage };
    expect(message).toMatchObject({
      clientId,
      senderId: first.publicId,
      text: "안녕하세요 🎧",
    });
    expect(await (await send(first, second, "안녕하세요 🎧", clientId)).json()).toEqual(
      { message },
    );
    expect((await send(first, second, "substitute", clientId)).status).toBe(409);
    const limited = await send(first, second, "too quickly");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect((await conversation(stranger, first, "&after=0")).status).toBe(403);
    expect((await send(stranger, first, "outside the pair")).status).toBe(403);

    const initial = (await (
      await conversation(second, first)
    ).json()) as WorldSocialMessagePage;
    expect(initial.messages).toHaveLength(1);
    expect(initial.messages[0]).toMatchObject({
      id: message.id,
      senderId: first.publicId,
    });
    expect(initial.messages[0]).not.toHaveProperty("clientId");
    const mark = await messagesRoute.POST(
      request(second, "/messages", {
        action: "read",
        peerId: first.publicId,
        throughId: message.id,
      }),
    );
    expect(mark.status).toBe(204);
    const read = await (await socialRoute.GET(request(second, "?summary=1"))).json();
    expect(read.unreadCount).toBe(0);

    const pair = worldSocialPairKey(first.userId, second.userId);
    await database
      .insertInto("world_social_messages")
      .values(
        Array.from({ length: 33 }, (_, index) => ({
          ...pair,
          sender_user_id: first.userId,
          client_id: randomUUID(),
          body: `fixture ${String(index)}`,
          sent_at: new Date(),
        })),
      )
      .execute();
    const latest = (await (
      await conversation(second, first)
    ).json()) as WorldSocialMessagePage;
    expect(latest.messages).toHaveLength(30);
    expect(latest.hasMore).toBe(true);
    const previous = (await (
      await conversation(second, first, `&before=${latest.messages[0].id}`)
    ).json()) as WorldSocialMessagePage;
    expect(previous.messages).toHaveLength(4);
    expect(previous.messages[0].id).toBe(message.id);
    expect(previous.hasMore).toBe(false);
    const newer = (await (
      await conversation(second, first, `&after=${latest.messages.at(-1)?.id}`)
    ).json()) as WorldSocialMessagePage;
    expect(newer.messages).toEqual([]);
    const unread = await (await socialRoute.GET(request(second, "?summary=1"))).json();
    expect(unread.unreadCount).toBe(33);
  });

  test("blocks both directions and serializes concurrent block and send", async () => {
    const first = await account("Block first");
    const second = await account("Block second");
    await friends(first, second);
    const before = await (await socialRoute.GET(request(second, "?summary=1"))).json();
    const [blocked, racingSend] = await Promise.all([
      relationship(first, "block", second),
      send(second, first, "can only commit before the block"),
    ]);
    expect(blocked.status).toBe(200);
    expect([200, 403]).toContain(racingSend.status);
    expect((await send(first, second, "denied")).status).toBe(403);
    expect((await send(second, first, "denied")).status).toBe(403);
    expect((await relationship(second, "request", first)).status).toBe(403);
    expect((await relationship(first, "request", second)).status).toBe(403);
    expect((await conversation(second, first)).status).toBe(403);
    const after = (await (
      await socialRoute.GET(request(second))
    ).json()) as WorldSocialSnapshot;
    expect(after.visibilityKey).not.toBe(before.visibilityKey);
    expect(after.blocked).toEqual([]);
    expect(after.friends).toEqual([]);

    const undo = await relationship(first, "unblock", second);
    expect(await undo.json()).toEqual({ relation: "none" });
    expect((await conversation(first, second)).status).toBe(403);
  });

  test("shows holder-authorized venue presence only to current friends", async () => {
    const first = await account("Venue first");
    const second = await account("Venue second");
    const stranger = await account("Venue third");
    await friends(first, second);
    const roomKey = worldRoomKey("local");
    await database
      .insertInto("world_preview_rooms")
      .values({
        room_key: roomKey,
        state: JSON.stringify({
          gesture: null,
          members: { [second.publicId]: { expiresAt: Date.now() + 60_000 } },
        }),
      })
      .onConflict((conflict) =>
        conflict.column("room_key").doUpdateSet({
          state: JSON.stringify({
            gesture: null,
            members: { [second.publicId]: { expiresAt: Date.now() + 60_000 } },
          }),
        }),
      )
      .execute();
    const list = async (viewer: Account) =>
      (await (await socialRoute.GET(request(viewer))).json()) as WorldSocialSnapshot;
    const defaultVisibility = await list(first);
    expect(defaultVisibility.friends).toMatchObject([
      { publicId: second.publicId, online: true, venue: null },
    ]);
    expect(
      (
        await socialRoute.POST(
          request(second, "", { action: "share-venue", enabled: true }),
        )
      ).status,
    ).toBe(200);
    expect((await list(first)).friends).toMatchObject([
      { online: true, venue: "SUBLEVEL 01" },
    ]);
    expect((await list(stranger)).friends).toEqual([]);
  });
});

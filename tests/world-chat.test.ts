import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { sql } from "kysely";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { GET as cleanupChat } from "../src/app/api/maintenance/chat/route";
import { GET, POST } from "../src/app/api/venue/world/chat/route";
import { database } from "../src/db/database";
import {
  shouldSubmitWorldChatKey,
  WORLD_CHAT_CONNECTION_HEADER,
  worldChatPollDelay,
} from "../src/venue/world-chat-contract";
import { WORLD_PREVIEW_TOPIC } from "../src/venue/world-contract";
import { emptyWorldRoom, updateWorldRoom } from "../src/venue/world-room";
import { worldRoomKey } from "../src/venue/world-server";

vi.mock("server-only", () => ({}));
vi.mock("../src/showcase/live-room", () => ({
  purgeExpiredLiveSignals: async () => {},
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
  for (const file of [
    "0001_phase03_auth.sql",
    "0016_world_preview_rooms.sql",
    "0017_world_chat_messages.sql",
    "0018_world_social.sql",
    "0025_retention_status.sql",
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

const roomKey = worldRoomKey("local");

async function addMember(displayName: string) {
  const userId = randomUUID();
  const publicId = randomUUID();
  const connectionId = randomUUID();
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
  return { userId, publicId, connectionId, displayName };
}

type Account = Awaited<ReturnType<typeof addMember>>;

async function setRoom(active: Account[], time = Date.now()) {
  let state = emptyWorldRoom();
  for (const identity of active) {
    state = updateWorldRoom({
      state,
      identity,
      role: "audience",
      message: { type: "join", connectionId: identity.connectionId },
      mode: "local",
      now: time,
      eventId: randomUUID(),
    }).state;
  }
  await database
    .insertInto("world_preview_rooms")
    .values({ room_key: roomKey, state: JSON.stringify(state) })
    .onConflict((conflict) =>
      conflict.column("room_key").doUpdateSet({ state: JSON.stringify(state) }),
    )
    .execute();
}

function request(
  account: Account | null,
  query = "",
  body?: unknown,
  headers?: HeadersInit,
) {
  return new Request(`http://localhost/api/venue/world/chat${query}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Host: "localhost",
      ...(account
        ? {
            "X-Test-User": account.userId,
            [WORLD_CHAT_CONNECTION_HEADER]: account.connectionId,
          }
        : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function post(account: Account, text: string, clientId = randomUUID()) {
  return POST(request(account, "", { text, clientId }));
}

async function seedMessages(
  account: Account,
  rows: { room?: string; text: string; time: Date }[],
) {
  return database
    .insertInto("world_chat_messages")
    .values(
      rows.map(({ room, text, time }) => ({
        room_key: room ?? roomKey,
        sender_user_id: account.userId,
        sender_public_id: account.publicId,
        sender_display_name: account.displayName,
        body: text,
        sent_at: time,
        client_id: randomUUID(),
      })),
    )
    .returning("id")
    .execute();
}

beforeEach(async () => {
  for (const key of [
    "VERCEL",
    "VERCEL_ENV",
    "DATABASE_URL",
    "SUPABASE_URL",
    "POSTGRES_URL",
    "SUPABASE_DATABASE_URL",
  ])
    vi.stubEnv(key, undefined);
  vi.stubEnv("WORLD_LOCAL_PREVIEW", "1");
  await database.deleteFrom("world_preview_rooms").execute();
  await database.deleteFrom("user").execute();
});

afterEach(() => vi.unstubAllEnvs());
afterAll(() => database.destroy());

describe("authenticated world chat", () => {
  test("submits completed Enter input but preserves IME and multiline input", () => {
    expect(
      shouldSubmitWorldChatKey({
        key: "Enter",
        shiftKey: false,
        repeat: false,
        isComposing: false,
      }),
    ).toBe(true);
    for (const input of [
      { key: "Enter", shiftKey: true, repeat: false, isComposing: false },
      { key: "Enter", shiftKey: false, repeat: true, isComposing: false },
      { key: "Enter", shiftKey: false, repeat: false, isComposing: true },
      { key: "a", shiftKey: false, repeat: false, isComposing: false },
    ]) {
      expect(shouldSubmitWorldChatKey(input)).toBe(false);
    }
  });

  test("rejects missing, expired, replaced, and cross-origin membership", async () => {
    const account = await addMember("Participant");
    expect((await GET(request(null))).status).toBe(401);
    expect((await post(account, "Not joined")).status).toBe(403);
    await setRoom([account], Date.now() - 6000);
    expect((await GET(request(account))).status).toBe(403);
    await setRoom([account]);
    const stale = { ...account, connectionId: randomUUID() };
    expect((await GET(request(stale))).status).toBe(403);
    expect((await post(stale, "Not current")).status).toBe(403);
    const crossOrigin = { Origin: "https://elsewhere.example.test" };
    expect((await GET(request(account, "", undefined, crossOrigin))).status).toBe(403);
    expect(
      (
        await POST(
          request(account, "", { text: "Denied", clientId: randomUUID() }, crossOrigin),
        )
      ).status,
    ).toBe(403);
    expect((await GET(request(account, "?after=0"))).status).toBe(200);
  });

  test("exchanges plain text between accounts and stamps identity on the server", async () => {
    const alice = await addMember("공연 관객");
    const bob = await addMember("Stage Listener");
    await setRoom([alice, bob]);
    const text = "안녕하세요 🎵\n<img src=x onerror=alert(1)>";
    const clientId = randomUUID();
    const sent = await post(alice, text.replace("\n", "\r\n"), clientId);
    expect(sent.status).toBe(200);
    expect(sent.headers.get("Cache-Control")).toBe("private, no-store");
    const { message, serverTime } = await sent.json();
    expect(message).toEqual({
      id: expect.any(Number),
      senderId: alice.publicId,
      displayName: alice.displayName,
      text,
      sentAt: expect.any(Number),
      clientId,
    });
    expect(serverTime).toBeGreaterThanOrEqual(message.sentAt);
    const received = await GET(request(bob, "?after=0"));
    const peerPage = await received.json();
    expect(peerPage).toMatchObject({ messages: [{ text }], hasMore: false });
    expect(peerPage.messages[0]).not.toHaveProperty("clientId");
    const ownPage = await (await GET(request(alice, "?after=0"))).json();
    expect(ownPage.messages).toEqual([message]);
    const response = await post(bob, "This is a reply");
    expect(response.status).toBe(200);
    const next = await GET(request(alice, `?after=${message.id}`));
    expect(await next.json()).toMatchObject({
      messages: [
        {
          senderId: bob.publicId,
          displayName: bob.displayName,
          text: "This is a reply",
        },
      ],
    });
  });

  test("negotiates empty incremental responses while retaining JSON for history and new rows", async () => {
    const account = await addMember("Listener");
    await setRoom([account]);
    const minimal = { Prefer: "return=minimal" };

    const initial = await GET(request(account, "", undefined, minimal));
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({ messages: [] });

    const classic = await GET(request(account, "?after=0"));
    expect(classic.status).toBe(200);
    expect(await classic.json()).toMatchObject({ messages: [] });

    const empty = await GET(request(account, "?after=0", undefined, minimal));
    expect(empty.status).toBe(204);
    expect(await empty.text()).toBe("");
    expect(empty.headers.get("Preference-Applied")).toBe("return=minimal");
    expect(empty.headers.get("Cache-Control")).toBe("private, no-store");
    expect(empty.headers.get("Server-Timing")).toMatch(/auth;dur=[\d.]+/);
    expect(empty.headers.get("Server-Timing")).toMatch(/query;dur=[\d.]+/);

    const sent = await post(account, "New message");
    expect(sent.status).toBe(200);
    expect(sent.headers.get("Server-Timing")).toMatch(/transaction;dur=[\d.]+/);
    expect(sent.headers.get("Server-Timing")).toMatch(/snapshot;dur=[\d.]+/);
    const updated = await GET(request(account, "?after=0", undefined, minimal));
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ messages: [{ text: "New message" }] });

    await setRoom([]);
    const inactive = await GET(request(account, "?after=0", undefined, minimal));
    expect(inactive.status).toBe(403);
    expect(inactive.headers.has("Server-Timing")).toBe(false);
  });

  test("rejects spoofed fields and invalid payloads while accepting 200 non-BMP characters", async () => {
    const account = await addMember("Listener");
    await setRoom([account]);
    for (const body of [
      { text: "\n\t", clientId: randomUUID() },
      { text: "🎵".repeat(201), clientId: randomUUID() },
      { text: "\u0000", clientId: randomUUID() },
      { text: "\uD800", clientId: randomUUID() },
      { text: "Spoof", clientId: randomUUID(), displayName: "Imposter" },
      { text: "Wrong room", clientId: randomUUID(), roomKey: WORLD_PREVIEW_TOPIC },
    ])
      expect((await POST(request(account, "", body))).status).toBe(400);
    expect((await post(account, "x".repeat(5000))).status).toBe(413);
    expect((await post(account, "🎵".repeat(200))).status).toBe(200);
  });

  test("acknowledges an idempotent retry and rejects overlapping sends past the rate limit", async () => {
    const account = await addMember("Listener");
    await setRoom([account]);
    const clientId = randomUUID();
    const responses = await Promise.all([
      post(account, "Original", clientId),
      post(account, "Original", clientId),
      post(account, "Original", clientId),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    const receipts = await Promise.all(responses.map((response) => response.json()));
    expect(new Set(receipts.map(({ message }) => message.id)).size).toBe(1);
    expect((await post(account, "Different payload", clientId)).status).toBe(409);
    const limited = await post(account, "A new message too soon");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    const all = await GET(request(account, "?after=0"));
    expect((await all.json()).messages).toHaveLength(1);
  });

  test("enforces a longer rolling send limit independently of the immediate cooldown", async () => {
    const account = await addMember("Listener");
    await setRoom([account]);
    const now = Date.now();
    await seedMessages(
      account,
      Array.from({ length: 5 }, (_, i) => ({
        text: `Recent ${i}`,
        time: new Date(now - (i + 2) * 1000),
      })),
    );
    const limited = await post(account, "Too many messages");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(1);
  });

  test("expires public chat on initial, history and reconnect reads", async () => {
    const account = await addMember("Listener");
    await setRoom([account]);
    const [, fresh] = await seedMessages(account, [
      { text: "Expired", time: new Date(Date.now() - 86401000) },
      { text: "Fresh", time: new Date() },
    ]);
    for (const query of ["", "?after=0", `?before=${fresh.id + 1}`]) {
      const page = await (await GET(request(account, query))).json();
      expect(page.messages).toMatchObject([{ text: "Fresh" }]);
      expect(page.hasMore).toBe(false);
    }
  });

  test("protects cleanup and deletes only expired public messages", async () => {
    vi.stubEnv("CRON_SECRET", "local-cleanup-test-secret");
    try {
      const account = await addMember("Listener");
      await seedMessages(account, [
        { text: "Expired", time: new Date(Date.now() - 86401000) },
        { text: "Fresh", time: new Date() },
      ]);
      expect(
        (await cleanupChat(new Request("http://localhost/api/maintenance/chat")))
          .status,
      ).toBe(401);
      const response = await cleanupChat(
        new Request("http://localhost/api/maintenance/chat", {
          headers: { authorization: "Bearer local-cleanup-test-secret" },
        }),
      );
      expect(await response.json()).toEqual({ removed: 1, batchLimitReached: false });
      const remaining = await database
        .selectFrom("world_chat_messages")
        .select("body")
        .execute();
      expect(remaining).toEqual([{ body: "Fresh" }]);
      for (let round = 0; round < 2; round++) {
        const job = await cleanupChat(
          new Request("http://localhost/api/maintenance/chat", {
            headers: {
              authorization: "Bearer local-cleanup-test-secret",
              "user-agent": "vercel-cron/1.0",
            },
          }),
        );
        expect(job.status).toBe(200);
      }
      const status = await database
        .selectFrom("venue_retention_status")
        .select(["trigger_kind", "removed", "batch_limit_reached"])
        .orderBy("trigger_kind")
        .execute();
      expect(status).toEqual([
        { trigger_kind: "manual", removed: 1, batch_limit_reached: false },
        { trigger_kind: "scheduled", removed: 0, batch_limit_reached: false },
      ]);
      const access = await sql<{
        blocked: boolean;
      }>`select relrowsecurity AND NOT has_table_privilege('anon',oid,'SELECT') AND NOT has_table_privilege('authenticated',oid,'UPDATE') as blocked from pg_class where oid='venue_retention_status'::regclass`.execute(
        database,
      );
      expect(access.rows[0]?.blocked).toBe(true);
      vi.stubEnv("CRON_SECRET", "");
      expect(
        (
          await cleanupChat(
            new Request("http://localhost/api/maintenance/chat", {
              headers: { authorization: "Bearer " },
            }),
          )
        ).status,
      ).toBe(401);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test("paginates before and after across reconnects and isolates other rooms", async () => {
    const account = await addMember("Listener");
    await setRoom([account]);
    const time = new Date(Date.now() - 60_000);
    const inserted = await seedMessages(
      account,
      Array.from({ length: 64 }, (_, i) => ({
        text: `Message ${i}`,
        time,
      })),
    );
    await seedMessages(account, [
      { room: WORLD_PREVIEW_TOPIC, text: "Different room", time },
    ]);
    const latest = await (await GET(request(account))).json();
    expect(latest.hasMore).toBe(true);
    expect(latest.messages.map(({ id }: { id: number }) => id)).toEqual(
      inserted.slice(34).map(({ id }) => id),
    );
    const older = await (
      await GET(request(account, `?before=${inserted[34].id}`))
    ).json();
    expect(older.hasMore).toBe(true);
    expect(older.messages.map(({ id }: { id: number }) => id)).toEqual(
      inserted.slice(4, 34).map(({ id }) => id),
    );
    const rejoined = { ...account, connectionId: randomUUID() };
    await setRoom([rejoined]);
    const missing = await (
      await GET(request(rejoined, `?after=${inserted[32].id}`))
    ).json();
    expect(missing.hasMore).toBe(true);
    expect(missing.messages.map(({ id }: { id: number }) => id)).toEqual(
      inserted.slice(33, 63).map(({ id }) => id),
    );
    const tail = await (
      await GET(request(rejoined, `?after=${inserted[62].id}`))
    ).json();
    expect(tail.hasMore).toBe(false);
    expect(tail.messages.map(({ id }: { id: number }) => id)).toEqual([
      inserted[63].id,
    ]);
    for (const query of [
      "?after=1&before=2",
      "?after=1&after=2",
      "?after=-1",
      "?before=0",
    ]) {
      expect((await GET(request(rejoined, query))).status).toBe(400);
    }
  });

  test("denies direct Supabase client role access and enables row-level security", async () => {
    const result = await sql<{
      anon: boolean;
      authenticated: boolean;
      sequence: boolean;
      rls: boolean;
    }>`
      SELECT has_table_privilege('anon', 'world_chat_messages', 'SELECT') AS anon,
        has_table_privilege('authenticated', 'world_chat_messages', 'INSERT') AS authenticated,
        has_sequence_privilege('authenticated', 'world_chat_messages_id_seq', 'USAGE') AS sequence,
        relrowsecurity AS rls
      FROM pg_class WHERE oid = 'world_chat_messages'::regclass
    `.execute(database);
    expect(result.rows).toEqual([
      { anon: false, authenticated: false, sequence: false, rls: true },
    ]);
  });
});

test("slows idle and background chat polling without changing active cadence", () => {
  expect(
    [0, 3, 4, 12].map((emptyReads) => worldChatPollDelay(emptyReads, false)),
  ).toEqual([900, 900, 1800, 1800]);
  expect(worldChatPollDelay(0, true)).toBe(3600);
});

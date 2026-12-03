import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { database } from "../src/db/database";
import {
  executeShowcaseScheduleCommand,
  listManagedShowcaseEditions,
  listPublicShowcaseEditions,
} from "../src/showcase/editions";
import {
  getPerformanceHistory,
  getShowcaseSession,
  queueTrackForShowcase,
} from "../src/showcase/repository";
import type { ShowcaseScheduleCommand } from "../src/showcase/schedule-input";

vi.mock("server-only", () => ({}));

vi.mock("../src/db/database", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { Kysely, PGliteDialect } = await import("kysely");
  const pglite = new PGlite();
  const directory = "src/db/migrations";
  for (const file of (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    await pglite.exec(await readFile(`${directory}/${file}`, "utf8"));
  }
  return {
    database: new Kysely({ dialect: new PGliteDialect({ pglite }) }),
    persistDatabase: async () => {},
  };
});

const now = Date.parse("2031-06-01T12:00:00.000Z");
const at = (seconds: number) => new Date(now + seconds * 1_000).toISOString();
const moveClock = (seconds: number) => vi.setSystemTime(new Date(at(seconds)));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  moveClock(0);
  await database.deleteFrom("showcase_operation_audit").execute();
  await database.deleteFrom("performance_slots").execute();
  await database.deleteFrom("showcase_editions").execute();
  await database.deleteFrom("showcase_operators").execute();
  await database.deleteFrom("performances").execute();
});
afterEach(() => vi.useRealTimers());
afterAll(() => database.destroy());

async function account(operator = false) {
  const id = randomUUID();
  await database
    .insertInto("user")
    .values({
      id,
      name: "Fixture account",
      email: `${id}@example.test`,
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .execute();
  await database
    .insertInto("profiles")
    .values({
      user_id: id,
      public_id: randomUUID(),
      display_name: "Fixture profile",
      time_zone: "UTC",
      preferred_locale: "en",
    })
    .execute();
  if (operator)
    await database.insertInto("showcase_operators").values({ user_id: id }).execute();
  return { id };
}

async function track(userId: string, seconds: number) {
  const publicId = randomUUID();
  await database
    .insertInto("tracks")
    .values({
      id: randomUUID(),
      public_id: publicId,
      user_id: userId,
      title: `Fixture ${seconds}`,
      original_filename: "fixture.wav",
      storage_key: `${publicId}.wav`,
      mime_type: "audio/wav",
      file_size: 1024,
      duration_seconds: seconds,
      content_type: "human",
      rights_confirmed: true,
      active: true,
    })
    .execute();
  return publicId;
}

function editionCommand(
  start: number,
  end: number,
  title = "Scheduled fixture",
): Extract<ShowcaseScheduleCommand, { action: "create-edition" }> {
  return {
    action: "create-edition",
    requestId: randomUUID(),
    title,
    timeZone: "America/New_York",
    startsAt: at(start),
    endsAt: at(end),
  };
}

type AddSlotCommand = Extract<ShowcaseScheduleCommand, { action: "add-slot" }>;
function slotCommand(
  editionId: string,
  start: number,
  end?: number,
  options?: Pick<AddSlotCommand, "bookable" | "turnoverSeconds">,
): AddSlotCommand {
  return {
    action: "add-slot",
    requestId: randomUUID(),
    editionId,
    startsAt: at(start),
    ...(end === undefined ? {} : { endsAt: at(end) }),
    ...options,
  };
}

function statusCommand(
  editionId: string,
  action: "publish-edition" | "withdraw-edition" = "publish-edition",
): ShowcaseScheduleCommand {
  return { action, requestId: randomUUID(), editionId };
}

async function applied(operatorId: string, command: ShowcaseScheduleCommand) {
  const result = await executeShowcaseScheduleCommand(operatorId, command);
  if (result.status !== "ok") throw new Error(`Fixture command failed: ${result.code}`);
  return result.id;
}

test("requires a current stored role and records create, publish, withdrawal and replay once", async () => {
  const operator = await account(true);
  const member = await account();
  const create = editionCommand(60, 900);
  expect(await executeShowcaseScheduleCommand(member.id, create)).toEqual({
    status: "forbidden",
    code: "forbidden",
  });
  expect(await listManagedShowcaseEditions(member.id)).toBeNull();
  expect(
    await executeShowcaseScheduleCommand(operator.id, editionCommand(900, 60)),
  ).toMatchObject({ code: "invalid-time" });
  const editionId = await applied(operator.id, create);
  expect(await executeShowcaseScheduleCommand(operator.id, create)).toEqual({
    status: "ok",
    id: editionId,
    replayed: true,
  });
  expect(
    await executeShowcaseScheduleCommand(operator.id, {
      ...create,
      title: "Different",
    }),
  ).toMatchObject({ code: "idempotency-conflict" });
  expect(await listPublicShowcaseEditions()).toEqual([]);
  expect(
    await executeShowcaseScheduleCommand(operator.id, statusCommand(editionId)),
  ).toMatchObject({ code: "edition-empty" });
  await applied(operator.id, slotCommand(editionId, 100, 700));
  await applied(operator.id, statusCommand(editionId));
  expect(await listPublicShowcaseEditions()).toMatchObject([{ id: editionId }]);
  const withdraw = statusCommand(editionId, "withdraw-edition");
  await applied(operator.id, withdraw);
  expect(await listPublicShowcaseEditions()).toEqual([]);
  expect(await executeShowcaseScheduleCommand(operator.id, withdraw)).toEqual({
    status: "ok",
    id: editionId,
    replayed: true,
  });
  expect(
    await database
      .selectFrom("showcase_operation_audit")
      .select("action")
      .orderBy("created_at")
      .execute(),
  ).toHaveLength(4);
  await database
    .deleteFrom("showcase_operators")
    .where("user_id", "=", operator.id)
    .execute();
  expect(await executeShowcaseScheduleCommand(operator.id, withdraw)).toMatchObject({
    status: "forbidden",
  });
  expect(await listManagedShowcaseEditions(operator.id)).toBeNull();
});

test("keeps the draft private and exposes only valid public slots and usable seconds", async () => {
  const operator = await account(true);
  const editionId = await applied(operator.id, editionCommand(120, 1920));
  const first = await applied(operator.id, slotCommand(editionId, 120));
  const second = await applied(
    operator.id,
    slotCommand(editionId, 720, 1320, { turnoverSeconds: 90 }),
  );
  expect(
    await executeShowcaseScheduleCommand(
      operator.id,
      slotCommand(editionId, 719.999, 1000),
    ),
  ).toMatchObject({ code: "slot-overlap" });
  expect(
    await executeShowcaseScheduleCommand(operator.id, slotCommand(editionId, 110, 300)),
  ).toMatchObject({ code: "outside-edition" });
  expect(
    await executeShowcaseScheduleCommand(
      operator.id,
      slotCommand(editionId, 1500, 1501, { turnoverSeconds: 1 }),
    ),
  ).toMatchObject({ code: "invalid-turnover" });
  expect(await listPublicShowcaseEditions()).toEqual([]);
  expect(await listManagedShowcaseEditions(operator.id)).toMatchObject([
    { id: editionId, status: "draft", publishedAt: null },
  ]);
  await applied(operator.id, statusCommand(editionId));
  expect(await listPublicShowcaseEditions()).toEqual([
    {
      id: editionId,
      title: "Scheduled fixture",
      description: null,
      timeZone: "America/New_York",
      startsAt: at(120),
      endsAt: at(1920),
      publishedAt: at(0),
      slots: [
        {
          id: first,
          startsAt: at(120),
          endsAt: at(720),
          stageSeconds: 600,
          turnoverSeconds: 0,
          bookable: true,
          occupied: false,
          reservationAvailability: "closed",
          reservationClosesAt: at(-180),
        },
        {
          id: second,
          startsAt: at(720),
          endsAt: at(1320),
          stageSeconds: 510,
          turnoverSeconds: 90,
          bookable: true,
          occupied: false,
          reservationAvailability: "open",
          reservationClosesAt: at(420),
        },
      ],
    },
  ]);
  expect(
    await executeShowcaseScheduleCommand(
      operator.id,
      slotCommand(editionId, 1500, 1600),
    ),
  ).toMatchObject({ code: "edition-not-draft" });
  moveClock(120);
  expect(
    await executeShowcaseScheduleCommand(
      operator.id,
      statusCommand(editionId, "withdraw-edition"),
    ),
  ).toMatchObject({ code: "edition-started" });
});

test("serializes overlapping slot additions and concurrent overlapping publications", async () => {
  const operator = await account(true);
  const a = await applied(operator.id, editionCommand(120, 1200, "One"));
  const b = await applied(operator.id, editionCommand(180, 1300, "Two"));
  const duplicateSlots = await Promise.all([
    executeShowcaseScheduleCommand(operator.id, slotCommand(a, 180, 300)),
    executeShowcaseScheduleCommand(operator.id, slotCommand(a, 200, 400)),
  ]);
  expect(duplicateSlots).toMatchObject([{ status: "ok" }, { code: "slot-overlap" }]);
  await applied(operator.id, slotCommand(b, 900, 1200));
  const publications = await Promise.all([
    executeShowcaseScheduleCommand(operator.id, statusCommand(a)),
    executeShowcaseScheduleCommand(operator.id, statusCommand(b)),
  ]);
  expect(publications).toMatchObject([{ status: "ok" }, { code: "edition-overlap" }]);
  const adjacent = await applied(operator.id, editionCommand(1200, 1900));
  await applied(operator.id, slotCommand(adjacent, 1250));
  await applied(operator.id, statusCommand(adjacent));
  expect((await listPublicShowcaseEditions()).map(({ id }) => id)).toEqual([
    a,
    adjacent,
  ]);
});

test.each(["queue-first", "publish-first"] as const)(
  "serializes a publication racing an Open Stage request (%s)",
  async (order) => {
    const operator = await account(true);
    const artist = await account();
    const trackId = await track(artist.id, 120);
    const editionId = await applied(operator.id, editionCommand(60, 900));
    await applied(operator.id, slotCommand(editionId, 90, 600));
    const queue = () => queueTrackForShowcase(artist, trackId);
    const publish = () =>
      executeShowcaseScheduleCommand(operator.id, statusCommand(editionId));

    if (order === "queue-first") {
      expect(await Promise.all([queue(), publish()])).toMatchObject([
        { status: "queued" },
        { code: "performance-overlap" },
      ]);
      expect(await listPublicShowcaseEditions()).toEqual([]);
    } else {
      expect(await Promise.all([publish(), queue()])).toMatchObject([
        { status: "ok" },
        { status: "protected-slot", protectedUntil: at(600) },
      ]);
      expect((await getShowcaseSession()).track).toBeNull();
    }
  },
);

test("allows audio ending at a slot start, protects vacant slots and resumes at the exact end", async () => {
  const operator = await account(true);
  const first = await account();
  const second = await account();
  const firstTrack = await track(first.id, 120);
  const secondTrack = await track(second.id, 30);
  const editionId = await applied(operator.id, editionCommand(60, 600));
  await applied(
    operator.id,
    slotCommand(editionId, 120, 240, { bookable: false, turnoverSeconds: 30 }),
  );
  await applied(operator.id, statusCommand(editionId));

  expect(await queueTrackForShowcase(first, firstTrack)).toMatchObject({
    status: "queued",
  });
  expect(await queueTrackForShowcase(second, secondTrack)).toEqual({
    status: "protected-slot",
    protectedUntil: at(240),
  });
  const [played] = (await getShowcaseSession()).schedule;
  expect(played?.endsAt).toBe(at(120));
  moveClock(230);
  expect((await getShowcaseSession()).track).toBeNull();
  expect(await queueTrackForShowcase(second, secondTrack)).toMatchObject({
    status: "protected-slot",
  });
  moveClock(240);
  expect(await queueTrackForShowcase(second, secondTrack)).toMatchObject({
    status: "queued",
  });
  expect((await getShowcaseSession()).schedule[0]?.startsAt).toBe(at(240));
  expect(played && (await getPerformanceHistory(played.id))).toMatchObject({
    status: "completed",
    participationEvidence: "unknown",
  });
});

test("replays a successful Open Stage request after its performance ends", async () => {
  const user = await account();
  const firstTrack = await track(user.id, 60);
  const secondTrack = await track(user.id, 60);
  const requestId = randomUUID();
  const accepted = await queueTrackForShowcase(user, firstTrack, requestId);
  expect(accepted).toMatchObject({ status: "queued" });
  moveClock(60);
  expect(await queueTrackForShowcase(user, firstTrack, requestId)).toEqual(accepted);
  expect(await queueTrackForShowcase(user, secondTrack, requestId)).toEqual({
    status: "idempotency-conflict",
  });
  expect(await database.selectFrom("performances").select("id").execute()).toHaveLength(
    1,
  );
  expect(await queueTrackForShowcase(user, firstTrack, randomUUID())).not.toEqual(
    accepted,
  );
  expect(await database.selectFrom("performances").select("id").execute()).toHaveLength(
    2,
  );
});

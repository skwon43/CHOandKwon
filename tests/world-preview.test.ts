import { describe, expect, it } from "vitest";
import {
  WORLD_ART_03_MANIFEST,
  WORLD_BASE_MANIFEST,
  worldArtManifestForMode,
  worldClientManifestMatches,
} from "../src/venue/world-art-release";
import { assertWorldPreviewStorage, worldMode } from "../src/venue/world-environment";
import {
  emptyWorldRoom,
  updateWorldRoom,
  type WorldMessage,
  worldMessage,
} from "../src/venue/world-room";

const actor = {
  publicId: "11111111-1111-4111-8111-111111111111",
  displayName: "Artist",
};
const partner = {
  publicId: "22222222-2222-4222-8222-222222222222",
  displayName: "Listener",
};
const a = "11111111-1111-4111-8111-111111111112";
const b = "11111111-1111-4111-8111-111111111113";
const c = "11111111-1111-4111-8111-111111111114";

describe("isolated world deployment", () => {
  const testRef = "testprojectabc123456";
  const liveRef = "liveprojectabc123456";
  const preview = {
    VERCEL: "1",
    VERCEL_ENV: "preview",
    VERCEL_GIT_COMMIT_REF: "world-multiplayer-preview",
    WORLD_PREVIEW_ENABLED: "1",
    WORLD_PREVIEW_SUPABASE_REF: testRef,
    WORLD_PRODUCTION_SUPABASE_REF: liveRef,
    WORLD_PREVIEW_PARTICIPANTS: `${actor.publicId},${partner.publicId}`,
    WORLD_PREVIEW_REALTIME_JWT_SECRET: "fixture-not-a-key-".repeat(3),
    SUPABASE_PUBLISHABLE_KEY: "fixture",
    SUPABASE_SECRET_KEY: "fixture",
    SUPABASE_URL: `https://${testRef}.supabase.co`,
    DATABASE_URL: `postgresql://postgres@db.${testRef}.supabase.co/postgres`,
  };

  it("enables only a local test or an isolated named preview", () => {
    expect(worldMode({ WORLD_LOCAL_PREVIEW: "1" })).toBe("local");
    expect(worldMode(preview)).toBe("preview");
    expect(
      worldMode({ ...preview, VERCEL_ENV: "production", WORLD_LOCAL_PREVIEW: "1" }),
    ).toBeNull();
    expect(
      worldMode({
        VERCEL: "1",
        VERCEL_ENV: "production",
        WORLD_ART_03_PRODUCTION_ENABLED: "1",
      }),
    ).toBeNull();
    expect(worldMode({ ...preview, VERCEL_GIT_COMMIT_REF: "release-02" })).toBeNull();
    expect(worldMode({ ...preview, WORLD_PREVIEW_PARTICIPANTS: "" })).toBeNull();
    expect(
      worldMode({
        ...preview,
        VERCEL_ENV: "production",
        WORLD_PRODUCTION_SUPABASE_REF: testRef,
      }),
    ).toBe("production");
  });

  it("fails closed when a staging app points at the production project", () => {
    const wrong = {
      ...preview,
      POSTGRES_URL: `postgres://postgres@db.${liveRef}.supabase.co/postgres`,
    };
    expect(worldMode(wrong)).toBeNull();
    expect(() => assertWorldPreviewStorage(wrong)).toThrow();
    expect(() =>
      assertWorldPreviewStorage({
        WORLD_LOCAL_PREVIEW: "1",
        DATABASE_URL: wrong.POSTGRES_URL,
      }),
    ).toThrow();
  });
});

describe("authoritative venue room", () => {
  function fixture(env: Readonly<Record<string, string | undefined>> = {}) {
    const state = emptyWorldRoom();
    return (identity: typeof actor, message: WorldMessage, now: number) =>
      updateWorldRoom({
        state,
        identity,
        message,
        role: "audience",
        mode: "local",
        now,
        env,
        eventId: "effect",
      });
  }

  it("bounds each audience contribution and restricts gesture and drop control to the performer", () => {
    const state = emptyWorldRoom();
    const send = (artist: boolean, message: WorldMessage, now: number) =>
      updateWorldRoom({
        state,
        identity: artist ? actor : partner,
        role: artist ? "performer" : "audience",
        message,
        now,
        mode: "local",
        performanceId: "song",
        showStart: 0,
        showEnd: 30000,
        eventId: "effect",
      });
    const art = { type: "sync" as const, connectionId: a };
    const fan = { type: "sync" as const, connectionId: b };
    const command = { performanceId: "song", action: "Hype" as const };
    send(true, { ...art, type: "join" }, 1000);
    send(false, { ...fan, type: "join" }, 1010);
    expect(send(false, { ...fan, command }, 1020).rejected).toBe("not-performing");
    expect(
      send(true, { ...art, command, cheerFor: "song" }, 1030).snapshot.crowd?.energy,
    ).toBe(0);
    expect(
      send(false, { ...fan, cheerFor: "old" }, 1040).snapshot.desk?.gesture?.kind,
    ).toBe("Hype");
    expect(
      send(true, { ...art, command: { ...command, action: "PassMic" } }, 1100).snapshot
        .desk?.gesture?.kind,
    ).toBe("Hype");
    expect(send(false, { ...fan, cheerFor: "song" }, 1200).snapshot.crowd?.energy).toBe(
      100,
    );
    send(false, { ...fan, cheerFor: "song" }, 3400);
    expect(send(true, art, 5100).snapshot.crowd?.energy).toBe(90);
    const plan = { bpm: 120, offset: 0, drops: [8, 9], cues: [] };
    const program = { performanceId: "song", plan };
    expect(send(true, { ...art, program }, 5150).rejected).toBe("invalid-program");
    plan.drops = [30];
    expect(send(true, { ...art, program }, 5160).rejected).toBe("invalid-program");
    plan.drops = [8, 15];
    expect(send(true, { ...art, program }, 5170).snapshot.desk?.program?.drops).toEqual(
      [8, 15],
    );
    expect(send(true, art, 8600).snapshot.crowd?.energy).toBe(0);
  });

  it("sends stationary dance changes to peers and validates the move", () => {
    const room = fixture();
    const guest = room(actor, { type: "join", connectionId: a }, 1000).snapshot
      .guests[0];
    room(partner, { type: "join", connectionId: b }, 1001);
    const pose = {
      x: guest.x,
      y: guest.y,
      heading: guest.heading,
      clip: "Idle" as const,
    };
    const msg = { type: "sync" as const, connectionId: a };
    for (const dance of [-1, 10, 2.8, "1"])
      expect(worldMessage.safeParse({ ...msg, pose: { ...pose, dance } }).success).toBe(
        false,
      );
    for (const [step, dance] of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].entries()) {
      room(actor, { ...msg, pose: { ...pose, dance } }, 1100 + step * 200);
      const peers = room(partner, { type: "sync", connectionId: b }, 1200 + step * 200)
        .snapshot.guests;
      expect(peers.find((g) => g.id === actor.publicId)?.dance).toBe(dance);
    }
    const active = () =>
      room(partner, { type: "sync", connectionId: b }, 3450).snapshot.guests.find(
        (g) => g.id === actor.publicId,
      );
    room(actor, { ...msg, pose }, 3120);
    expect(active()?.dance).toBe(0);
    room(actor, { ...msg, pose: { ...pose, dance: null } }, 3510);
    const guestAfter = room(
      partner,
      { type: "sync", connectionId: b },
      3620,
    ).snapshot.guests.find((g) => g.id === actor.publicId);
    expect(guestAfter).toBeDefined();
    expect(guestAfter?.dance).toBeUndefined();
  });
  it("keeps one avatar and protects the latest connection against stale tabs and leave", () => {
    const room = fixture();
    const first = room(actor, { type: "join", connectionId: a }, 1000).snapshot;
    const second = room(partner, { type: "join", connectionId: c }, 1010).snapshot;
    expect(second.guests).toHaveLength(2);
    expect(second.guests[1].x).not.toBe(first.guests[0].x);
    expect(room(actor, { type: "join", connectionId: b }, 1020).snapshot.active).toBe(
      true,
    );
    const fromOld = room(actor, { type: "leave", connectionId: a }, 1030).snapshot;
    expect(fromOld.active).toBe(false);
    expect(fromOld.guests.filter(({ id }) => id === actor.publicId)).toHaveLength(1);
    expect(
      room(partner, { type: "sync", connectionId: c }, 6250).snapshot.guests,
    ).toHaveLength(0);
    const rejoined = room(partner, { type: "join", connectionId: c }, 6260).snapshot;
    expect(rejoined.selfId).toBe(partner.publicId);
    expect(rejoined.guests[0].sequence).toBeGreaterThan(second.guests[1].sequence);
  });

  it("advances constrained server pose and accepts only the allowed motion fields", () => {
    const room = fixture();
    const [spawn] = room(actor, { type: "join", connectionId: a }, 1000).snapshot
      .guests;
    const pose = { x: 0, y: 30, heading: 0.7, clip: "Walk" as const };
    expect(
      worldMessage.safeParse({
        type: "sync",
        connectionId: a,
        pose: { ...pose, role: "performer" },
      }).success,
    ).toBe(false);
    const [first] = room(actor, { type: "sync", connectionId: a, pose }, 1100).snapshot
      .guests;
    const [spam] = room(actor, { type: "sync", connectionId: a, pose }, 1101).snapshot
      .guests;
    expect(first.role).toBe("audience");
    expect(first.y).toBeGreaterThan(spawn.y);
    expect(first.y - spawn.y).toBeLessThanOrEqual(0.41);
    expect(first.clip).toBe("Walk");
    expect(first.heading).toBe(0.7);
    expect(spam.y).toBe(first.y);
    expect(
      room(actor, { type: "sync", connectionId: a }, 1500).snapshot.guests[0].clip,
    ).toBe("Idle");
  });

  it.each([
    ["local", {}, WORLD_ART_03_MANIFEST, 9.12],
    ["preview", {}, WORLD_BASE_MANIFEST, 9.42],
    ["preview", { previewEnabled: true }, WORLD_ART_03_MANIFEST, 9.12],
    ["production", {}, WORLD_BASE_MANIFEST, 9.42],
    ["production", { productionEnabled: true }, WORLD_ART_03_MANIFEST, 9.12],
  ] as const)(
    "selects a matching stage collision plan for %s",
    (mode, flags, manifest, y) => {
      expect(worldArtManifestForMode(mode, flags)).toBe(manifest);
      const state = emptyWorldRoom();
      const update = (message: WorldMessage, now: number) =>
        updateWorldRoom({
          state,
          identity: actor,
          message,
          role: "performer",
          mode,
          now,
          env: {
            WORLD_ART_03_PREVIEW_ENABLED:
              "previewEnabled" in flags && flags.previewEnabled ? "1" : undefined,
            WORLD_ART_03_PRODUCTION_ENABLED:
              "productionEnabled" in flags && flags.productionEnabled ? "1" : undefined,
          },
          eventId: "effect",
        });
      update({ type: "join", connectionId: a }, 1000);
      const member = state.members[actor.publicId];
      const stageApproach = { x: 0, y: 9.12, floor: 0.75 };
      Object.assign(member.guest, stageApproach);
      member.pose = { ...stageApproach, surface: "Stage" };

      const result = update(
        {
          type: "sync",
          connectionId: a,
          pose: { x: 0, y: 9.42, heading: 0, clip: "Walk" },
        },
        1100,
      );
      expect(result.snapshot.guests[0].y).toBeCloseTo(y);
    },
  );

  it("treats a missing production client manifest as the baseline release", () => {
    expect(worldClientManifestMatches(WORLD_BASE_MANIFEST, null)).toBe(true);
    expect(worldClientManifestMatches(WORLD_ART_03_MANIFEST, null)).toBe(false);
    expect(
      worldClientManifestMatches(WORLD_ART_03_MANIFEST, WORLD_ART_03_MANIFEST),
    ).toBe(true);
    expect(worldClientManifestMatches(WORLD_BASE_MANIFEST, WORLD_ART_03_MANIFEST)).toBe(
      false,
    );
  });

  it("clears incompatible active seats and reconnects on an ART-03 rollback", () => {
    const state = emptyWorldRoom();
    const update = (message: WorldMessage, now: number, art03Enabled: boolean) =>
      updateWorldRoom({
        state,
        identity: actor,
        message,
        role: "audience",
        mode: "production",
        now,
        env: {
          WORLD_ART_03_PRODUCTION_ENABLED: art03Enabled ? "1" : undefined,
        },
        eventId: "release-transition",
      });

    update({ type: "join", connectionId: a }, 1000, true);
    const seated = state.members[actor.publicId];
    seated.guest.seat = {
      seatId: "ART-03-seat",
      phase: "seated",
      startedAt: 1000,
    };
    state.gesture = {
      id: "gesture",
      actorId: actor.publicId,
      targetId: partner.publicId,
      startedAt: 1000,
    };

    const rollback = update({ type: "sync", connectionId: a }, 1100, false);
    expect(rollback.snapshot.active).toBe(false);
    expect(rollback.snapshot.guests).toEqual([]);
    expect(rollback.snapshot.seatsEnabled).toBeUndefined();
    expect(state.members).toEqual({});
    expect(state.gesture).toBeNull();
    expect(state.assetManifest).toBe(WORLD_BASE_MANIFEST);

    const rejoined = update({ type: "join", connectionId: b }, 1200, false);
    expect(rejoined.snapshot.active).toBe(true);
    expect(rejoined.snapshot.guests[0].seat).toBeUndefined();
  });

  it("reconnects active baseline clients before moving them onto ART-03", () => {
    const state = emptyWorldRoom();
    const update = (message: WorldMessage, now: number, art03Enabled: boolean) =>
      updateWorldRoom({
        state,
        identity: actor,
        message,
        role: "audience",
        mode: "production",
        now,
        env: {
          WORLD_ART_03_PRODUCTION_ENABLED: art03Enabled ? "1" : undefined,
        },
        eventId: "release-transition",
      });

    update({ type: "join", connectionId: a }, 1000, false);
    expect(state.assetManifest).toBe(WORLD_BASE_MANIFEST);

    const transition = update({ type: "sync", connectionId: a }, 1100, true);
    expect(transition.snapshot.active).toBe(false);
    expect(transition.snapshot.guests).toEqual([]);
    expect(state.members).toEqual({});
    expect(state.assetManifest).toBe(WORLD_ART_03_MANIFEST);

    const rejoined = update({ type: "join", connectionId: b }, 1200, true);
    expect(rejoined.snapshot.active).toBe(true);
    expect(rejoined.snapshot.seatsEnabled).toBe(true);
    expect(rejoined.snapshot.guests[0].seat).toBeUndefined();
  });

  it("shares the optional effect after partner consent and enforces cooldown", () => {
    const room = fixture({
      WORLD_EASTER_ENABLED: "true",
      WORLD_EASTER_ALLOW_LOCAL: "true",
      WORLD_EASTER_DEVELOPER_ID: actor.publicId,
      WORLD_EASTER_PARTNER_ID: partner.publicId,
    });
    room(actor, { type: "join", connectionId: a }, 1000);
    room(partner, { type: "join", connectionId: b }, 1000);
    expect(
      room(actor, { type: "gesture", connectionId: a }, 1020).snapshot.gesture,
    ).toBeNull();
    room(partner, { type: "consent", consent: true, connectionId: b }, 1100);
    const { gesture } = room(
      actor,
      { type: "gesture", connectionId: a },
      1200,
    ).snapshot;
    expect(gesture?.targetId).toBe(partner.publicId);
    expect(
      room(partner, { type: "sync", connectionId: b }, 1250).snapshot.gesture,
    ).toEqual(gesture);
    expect(room(actor, { type: "gesture", connectionId: a }, 1300).rejected).toBe(
      "cooldown",
    );
  });
});

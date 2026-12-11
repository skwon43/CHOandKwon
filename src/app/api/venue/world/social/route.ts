import { createHash } from "node:crypto";
import { z } from "zod";
import {
  authorizeWorldSocial,
  readWorldSocialJson,
  worldSocialError,
  worldSocialHeaders,
} from "../../../../../venue/world-social-access";
import { WORLD_SOCIAL_RELATION_ACTIONS } from "../../../../../venue/world-social-contract";
import {
  changeWorldSocialRelation,
  readWorldSocialRelation,
  readWorldSocialSummary,
  setWorldSocialVenueSharing,
} from "../../../../../venue/world-social-friends";

const peerIdSchema = z.uuid().transform((id) => id.toLowerCase());
const changeInput = z.union([
  z.strictObject({
    action: z.enum(WORLD_SOCIAL_RELATION_ACTIONS),
    peerId: peerIdSchema,
  }),
  z.strictObject({ action: z.literal("share-venue"), enabled: z.boolean() }),
]);

export async function GET(request: Request) {
  try {
    const viewer = await authorizeWorldSocial(request);
    if (viewer.error) return worldSocialError(viewer.error, "Social unavailable");
    const query = new URL(request.url).searchParams;
    const peers = query.getAll("peer");
    const summaries = query.getAll("summary");
    if (
      (peers.length > 0 && summaries.length > 0) ||
      peers.length > 1 ||
      summaries.length > 1 ||
      (summaries.length > 0 && summaries[0] !== "1")
    ) {
      return worldSocialError(400, "Invalid social query");
    }
    if (peers.length) {
      const peer = peerIdSchema.safeParse(peers[0]);
      if (!peer.success) return worldSocialError(400, "Invalid participant");
      const relation = await readWorldSocialRelation(viewer, peer.data);
      return Response.json({ relation }, { headers: worldSocialHeaders });
    }
    const state = summaries.length
      ? await readWorldSocialSummary(viewer)
      : await readWorldSocialSummary(viewer, true);
    const body = JSON.stringify(state);
    const tag = `"${createHash("sha256").update(body).digest("base64url")}"`;
    const headers = { ...worldSocialHeaders, ETag: tag };
    if (request.headers.get("if-none-match") === tag) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(body, {
      headers: { ...headers, "Content-Type": "application/json" },
    });
  } catch {
    return worldSocialError(503, "Social unavailable");
  }
}

export async function POST(request: Request) {
  try {
    const viewer = await authorizeWorldSocial(request);
    if (viewer.error) return worldSocialError(viewer.error, "Social unavailable");
    const body = await readWorldSocialJson(request, changeInput, 1024);
    if (body.error) return worldSocialError(body.error, "Invalid social action");
    if (body.data.action === "share-venue") {
      await setWorldSocialVenueSharing(viewer.userId, body.data.enabled);
      return Response.json(
        { shareVenue: body.data.enabled },
        { headers: worldSocialHeaders },
      );
    }
    const result = await changeWorldSocialRelation(
      viewer,
      body.data.peerId,
      body.data.action,
    );
    if ("error" in result)
      return worldSocialError(result.error, "Relationship unavailable");
    return Response.json(
      { relation: result.relation },
      { headers: worldSocialHeaders },
    );
  } catch {
    return worldSocialError(503, "Social unavailable");
  }
}

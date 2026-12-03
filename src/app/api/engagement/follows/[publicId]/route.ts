import {
  type EngagementItemContext,
  engagementItem,
  engagementResponse,
} from "../../../../../engagement/http";
import {
  followArtist,
  getEngagementState,
  unfollowArtist,
} from "../../../../../engagement/repository";

export function GET(request: Request, context: EngagementItemContext) {
  return engagementItem(request, context, async (userId, publicId) => {
    const { followedArtistIds } = await getEngagementState(userId, {
      artistPublicIds: [publicId],
    });
    return engagementResponse({ following: followedArtistIds.length > 0 });
  });
}

export function PUT(request: Request, context: EngagementItemContext) {
  return engagementItem(request, context, async (userId, publicId) => {
    const result = await followArtist(userId, publicId);
    if (result === "not-found") return engagementResponse({ error: "Not found" }, 404);
    if (result === "self") {
      return engagementResponse(
        { error: "Cannot follow your own artist profile", code: "SELF_FOLLOW" },
        400,
      );
    }
    return engagementResponse({ following: true });
  });
}

export function DELETE(request: Request, context: EngagementItemContext) {
  return engagementItem(request, context, async (userId, publicId) => {
    await unfollowArtist(userId, publicId);
    return engagementResponse({ following: false });
  });
}

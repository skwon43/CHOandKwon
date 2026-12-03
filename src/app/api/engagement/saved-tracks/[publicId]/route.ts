import {
  type EngagementItemContext,
  engagementItem,
  engagementResponse,
} from "../../../../../engagement/http";
import {
  getEngagementState,
  saveTrack,
  unsaveTrack,
} from "../../../../../engagement/repository";

export function GET(request: Request, context: EngagementItemContext) {
  return engagementItem(request, context, async (userId, publicId) => {
    const { savedTrackIds } = await getEngagementState(userId, {
      trackPublicIds: [publicId],
    });
    return engagementResponse({ saved: savedTrackIds.length > 0 });
  });
}

export function PUT(request: Request, context: EngagementItemContext) {
  return engagementItem(request, context, async (userId, publicId) => {
    if (!(await saveTrack(userId, publicId))) {
      return engagementResponse({ error: "Not found" }, 404);
    }
    return engagementResponse({ saved: true });
  });
}

export function DELETE(request: Request, context: EngagementItemContext) {
  return engagementItem(request, context, async (userId, publicId) => {
    await unsaveTrack(userId, publicId);
    return engagementResponse({ saved: false });
  });
}

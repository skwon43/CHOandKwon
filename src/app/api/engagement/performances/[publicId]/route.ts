import {
  type EngagementItemContext,
  engagementItem,
  engagementResponse,
} from "../../../../../engagement/http";
import { setFollowerCount } from "../../../../../engagement/repository";

export function GET(request: Request, context: EngagementItemContext) {
  return engagementItem(request, context, async (userId, publicId) => {
    const newFollowers = await setFollowerCount(userId, publicId);
    return newFollowers === null
      ? engagementResponse({ error: "Not found" }, 404)
      : engagementResponse({ newFollowers });
  });
}

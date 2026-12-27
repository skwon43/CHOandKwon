import {
  type EngagementItemContext,
  engagementItem,
  engagementResponse,
} from "../../../../../engagement/http";
import { setFollowerCount } from "../../../../../engagement/repository";
import { ownerRecap } from "../../../../../showcase/set-metrics";

export function GET(request: Request, context: EngagementItemContext) {
  return engagementItem(request, context, async (userId, publicId) => {
    const newFollowers = await setFollowerCount(userId, publicId);
    if (
      newFollowers !== null &&
      new URL(request.url).searchParams.get("recap") === "1"
    ) {
      const result = await ownerRecap(userId, publicId);
      if (result) return engagementResponse({ ...result, newFollowers });
    }
    return newFollowers === null
      ? engagementResponse({ error: "Not found" }, 404)
      : engagementResponse({ newFollowers });
  });
}

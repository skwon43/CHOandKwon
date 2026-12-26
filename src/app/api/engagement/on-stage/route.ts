import { engagementResponse, withEngagementUser } from "../../../../engagement/http";
import { followedLiveSet } from "../../../../showcase/public-schedule";

export function GET(request: Request) {
  return withEngagementUser(request, async (userId) =>
    engagementResponse({ live: await followedLiveSet(userId) }),
  );
}

import { readEngagementPage } from "../../../../engagement/http";
import { listFollowedArtists } from "../../../../engagement/repository";

export function GET(request: Request) {
  return readEngagementPage(request, listFollowedArtists);
}

import { readEngagementPage } from "../../../../engagement/http";
import { listSavedTracks } from "../../../../engagement/repository";

export function GET(request: Request) {
  return readEngagementPage(request, listSavedTracks);
}

import { readDiscovery } from "../../../../discovery/http";
import { listPublicTracks } from "../../../../discovery/repository";

export function GET(request: Request) {
  return readDiscovery(request, listPublicTracks);
}

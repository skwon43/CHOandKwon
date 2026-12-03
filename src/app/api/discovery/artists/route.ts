import { readDiscovery } from "../../../../discovery/http";
import { listPublicArtists } from "../../../../discovery/repository";

export function GET(request: Request) {
  return readDiscovery(request, listPublicArtists);
}

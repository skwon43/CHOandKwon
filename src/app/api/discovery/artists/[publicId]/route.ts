import { discoveryResponse, readDiscovery } from "../../../../../discovery/http";
import { isPublicId } from "../../../../../discovery/query";
import {
  getDiscoveryArtist,
  listPublicArtistTracks,
} from "../../../../../discovery/repository";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  const { publicId } = await params;
  if (!isPublicId(publicId)) return discoveryResponse({ error: "Not found" }, 404);

  return readDiscovery(request, async (query) => {
    const artist = await getDiscoveryArtist(publicId);
    if (!artist) return undefined;
    return { artist, tracks: await listPublicArtistTracks(publicId, query) };
  });
}

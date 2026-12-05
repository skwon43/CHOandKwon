import { getPublicProfile } from "../../../../profile/repository";

const publicIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ publicId: string }> },
) {
  const { publicId } = await params;
  if (!publicIdPattern.test(publicId)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const profile = await getPublicProfile(publicId);
  if (!profile) return Response.json({ error: "Not found" }, { status: 404 });
  if (new URL(request.url).searchParams.get("view") === "venue") {
    const { publicId, displayName, artistName, bio } = profile;
    return Response.json(
      { publicId, displayName, artistName, bio },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(profile, { headers: { "Cache-Control": "no-store" } });
}

import { handle, jsonBody, reply, requireUser } from "@/server/http";
import { removeUnusedPhotos, validPhotoId } from "@/server/photo-store";

export async function POST(request: Request) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    const { released } = await jsonBody(request);
    const ids = Array.isArray(released)
      ? released.filter(validPhotoId).slice(0, 200)
      : [];
    return reply({ removed: await removeUnusedPhotos(ownerId, ids) });
  });
}

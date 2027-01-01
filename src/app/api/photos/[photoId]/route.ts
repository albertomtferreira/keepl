import { handle, HttpError, reply, requireUser } from "@/server/http";
import {
  readLimited,
  readPhoto,
  storePhoto,
  validPhotoId,
} from "@/server/photo-store";

type Props = { params: Promise<{ photoId: string }> };

export async function GET(request: Request, props: Props) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    const { bytes, contentType } = await readPhoto(
      ownerId,
      (await props.params).photoId,
    );
    if (!contentType) throw new HttpError(404, "photo-not-found");
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}

/** Restores a copy from a Keepl export into the signed-in account. */
export async function PUT(request: Request, props: Props) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    const { photoId } = await props.params;
    if (!validPhotoId(photoId)) throw new HttpError(400, "invalid-request");
    await storePhoto(ownerId, photoId, await readLimited(request.body));
    return reply({ photoId });
  });
}

import {
  googleFetch,
  isAllowedGooglePhotosMediaUrl,
} from "@/server/google-photos";
import { handle, HttpError, jsonBody, reply, requireUser } from "@/server/http";
import { readLimited, storePhoto, validPhotoId } from "@/server/photo-store";

export const maxDuration = 60;

/** Copies one picked photo. Videos are saved as their still preview image. */
export async function POST(request: Request) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    const { mediaUrl, photoId } = await jsonBody(request);
    if (!isAllowedGooglePhotosMediaUrl(mediaUrl) || !validPhotoId(photoId))
      throw new HttpError(400, "invalid-request");
    const response = await googleFetch(ownerId, `${mediaUrl}=w2048-h2048`);
    if (!response.ok) throw new HttpError(502, "photos-request-failed");
    await storePhoto(ownerId, photoId, await readLimited(response.body));
    return reply({ photoId });
  });
}

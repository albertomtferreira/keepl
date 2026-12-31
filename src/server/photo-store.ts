import { Timestamp } from "firebase-admin/firestore";

import { adminDb, photoBucket } from "./admin";
import { HttpError } from "./http";

export const maxPhotoBytes = 10 * 1024 * 1024;
const maxPhotosPerOwner = 5000;
const abandonedAfter = 24 * 60 * 60 * 1000;
const photoId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function validPhotoId(value: unknown): value is string {
  return typeof value === "string" && photoId.test(value);
}

// The owner is part of every path, so an ID alone never reaches another account.
const folder = (ownerId: string) => `users/${ownerId}/photos/`;
const photoFile = (ownerId: string, id: string) => {
  if (!validPhotoId(id)) throw new HttpError(400, "invalid-request");
  return photoBucket().file(folder(ownerId) + id);
};

/** Identifies the image from its bytes; a claimed type is not trusted. */
export function imageType(bytes: Buffer) {
  const text = (start: number, end: number) =>
    bytes.subarray(start, end).toString("latin1");
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return "image/jpeg";
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (/^GIF8[79]a$/.test(text(0, 6))) return "image/gif";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  limit = maxPhotoBytes,
) {
  if (!body) throw new HttpError(400, "invalid-request");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > limit) throw new HttpError(413, "photo-too-large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Creates a copy. Repeating the same ID keeps the first one, so retries are safe. */
export async function storePhoto(ownerId: string, id: string, bytes: Buffer) {
  const contentType = imageType(bytes);
  if (!contentType) throw new HttpError(415, "unsupported-photo");
  const file = photoFile(ownerId, id);
  const [existing] = await photoBucket().getFiles({
    prefix: folder(ownerId),
    maxResults: maxPhotosPerOwner,
  });
  if (existing.some((entry) => entry.name === file.name)) return;
  if (existing.length >= maxPhotosPerOwner)
    throw new HttpError(409, "photo-limit");
  await file.save(bytes, {
    resumable: false,
    contentType,
    metadata: { cacheControl: "private, no-store" },
  });
}

export async function readPhoto(ownerId: string, id: string) {
  try {
    const [bytes] = await photoFile(ownerId, id).download();
    return { bytes, contentType: imageType(bytes) };
  } catch (error) {
    if ((error as { code?: number }).code === 404)
      throw new HttpError(404, "photo-not-found");
    throw error;
  }
}

/**
 * Deletes copies that no saved record uses. Listed IDs go immediately; others
 * only after a day, because someone may still be filling in a memory.
 */
export async function removeUnusedPhotos(
  ownerId: string,
  released: string[] = [],
  now = Date.now(),
) {
  const [files] = await photoBucket().getFiles({ prefix: folder(ownerId) });
  if (!files.length) return 0;
  const cutoff = now - abandonedAfter;
  const candidates = files.filter((file) => {
    const id = file.name.slice(folder(ownerId).length);
    const created = Date.parse(String(file.metadata.timeCreated));
    return released.includes(id) || created < cutoff;
  });
  if (!candidates.length) return 0;
  const owned = (name: string) =>
    adminDb().collection(name).where("ownerId", "==", ownerId);
  const [memories, people] = await Promise.all([
    owned("memories").select("photos").get(),
    owned("people").select("photo").get(),
  ]);
  const used = new Set<unknown>();
  for (const memory of memories.docs)
    for (const photo of (memory.get("photos") as
      { storedPhotoId?: string }[] | undefined) ?? [])
      used.add(photo?.storedPhotoId);
  for (const person of people.docs) used.add(person.get("photo.storedPhotoId"));
  const unused = candidates.filter(
    (file) => !used.has(file.name.slice(folder(ownerId).length)),
  );
  for (const file of unused) await file.delete({ ignoreNotFound: true });
  return unused.length;
}

/** Daily tidy-up for copies left by deleted memories or abandoned forms. */
export async function sweepPhotos(now = Date.now()) {
  const state = adminDb().collection("maintenance").doc("photoSweep");
  const last = (await state.get()).get("lastRunAt") as Timestamp | undefined;
  if (last && last.toMillis() > now - abandonedAfter) return 0;
  const owners = new Set<string>();
  const [files] = await photoBucket().getFiles({ prefix: "users/" });
  for (const file of files) {
    const owner = /^users\/([^/]+)\/photos\//.exec(file.name)?.[1];
    if (owner) owners.add(owner);
  }
  let removed = 0;
  for (const owner of owners)
    removed += await removeUnusedPhotos(owner, [], now);
  await state.set({ lastRunAt: Timestamp.fromMillis(now) });
  return removed;
}

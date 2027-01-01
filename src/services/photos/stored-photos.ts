"use client";

import { apiFetch, apiJson } from "@/services/api/client";
import type { PhotoReference } from "@/types";

export async function fetchStoredPhoto(photoId: string) {
  return (await apiFetch(`/api/photos/${photoId}`)).blob();
}

export async function restoreStoredPhoto(photoId: string, bytes: Blob) {
  await apiFetch(`/api/photos/${photoId}`, { method: "PUT", body: bytes });
}

export function storedPhotoIds(photos: PhotoReference[] = []) {
  return photos.flatMap((photo) => photo.storedPhotoId ?? []);
}

/** Best effort: the daily tidy-up removes anything this misses. */
export function releaseStoredPhotos(photoIds: string[]) {
  if (photoIds.length)
    void apiJson("/api/photos/cleanup", "POST", { released: photoIds }).catch(
      () => undefined,
    );
}

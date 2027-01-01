"use client";

import { Timestamp } from "firebase/firestore";

import { ApiError, apiJson } from "@/services/api/client";
import type { PhotoReference } from "@/types";

export type GooglePhotosState =
  "loading" | "connected" | "permission-required" | "not-configured" | "error";

const pickerApi = "/api/google/photos/picker";

// The connection itself lives on the server. This only mirrors its status.
let accountId: string | null = null;
let state: GooglePhotosState = "loading";
let request = 0;
const listeners = new Set<() => void>();

export function subscribeGooglePhotos(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getGooglePhotosState = () => state;

function setState(next: GooglePhotosState) {
  if (state === next) return;
  state = next;
  listeners.forEach((listener) => listener());
}

export function setGooglePhotosAccount(ownerId: string | null) {
  if (ownerId === accountId) return;
  accountId = ownerId;
  request += 1;
  setState("loading");
}

export async function refreshGooglePhotosState() {
  const current = ++request;
  try {
    const result = await apiJson<{ state: GooglePhotosState }>(
      "/api/google/photos/connection",
    );
    if (current === request) setState(result.state);
  } catch {
    // Keep a known answer: being offline does not disconnect Google Photos.
    if (current === request && state === "loading") setState("error");
  }
  return state;
}

/** Leaves Keepl for Google's permission page and returns to Settings. */
export async function connectGooglePhotos() {
  const { url } = await startConsent(false);
  window.location.assign(url);
}

/** Keeps the current page open, so an unfinished memory is not lost. */
export async function connectGooglePhotosInPopup() {
  const popup = openPopup();
  try {
    const { url } = await startConsent(true);
    popup.location.replace(url);
    const deadline = Date.now() + 10 * 60_000;
    while (Date.now() < deadline) {
      await wait(1500);
      const closed = popup.closed;
      if ((await refreshGooglePhotosState()) === "connected") return;
      if (closed) break;
    }
    throw new Error("permission-required");
  } finally {
    popup.close();
  }
}

export async function disconnectGooglePhotos() {
  await apiJson("/api/google/photos/connection", "DELETE");
  request += 1;
  setState("permission-required");
}

function startConsent(popup: boolean) {
  return apiJson<{ url: string }>("/api/google/photos/connection", "POST", {
    popup,
  });
}

function openPopup() {
  const popup = window.open(
    "about:blank",
    "_blank",
    "popup,width=960,height=720",
  );
  if (!popup) throw new Error("popup-blocked");
  return popup;
}

type PickingSession = {
  id: string;
  pickerUri: string;
  mediaItemsSet?: boolean;
  pollingConfig?: { pollInterval?: string; timeoutIn?: string };
};

export type PickedMediaItem = {
  id: string;
  createTime?: string;
  type?: "TYPE_UNSPECIFIED" | "PHOTO" | "VIDEO";
  mediaFile?: { baseUrl?: string; mimeType?: string; filename?: string };
};

export type PickResult = { photos: PhotoReference[]; failed: number };

/** Lets the owner pick photos, then saves a private copy of each one. */
export async function pickGooglePhotos(
  onProgress: (done: number, total: number) => void = () => {},
): Promise<PickResult> {
  const popup = openPopup();
  let session: PickingSession | undefined;
  try {
    session = await apiJson<PickingSession>(`${pickerApi}/sessions`, "POST");
    const uri = new URL(session.pickerUri);
    if (
      uri.origin !== "https://photos.google.com" ||
      uri.username ||
      uri.password
    )
      throw new Error("invalid-picker");
    popup.opener = null;
    popup.location.replace(`${session.pickerUri}/autoclose`);
    await waitForPickedMedia(session, popup);
    popup.close();
    return await savePickedMedia(await listPickedMedia(session.id), onProgress);
  } catch (error) {
    if (error instanceof ApiError && error.code === "permission-required")
      setState("permission-required");
    throw error;
  } finally {
    popup.close();
    if (session)
      await apiJson(`${pickerApi}/sessions/${session.id}`, "DELETE").catch(
        () => undefined,
      );
  }
}

async function waitForPickedMedia(session: PickingSession, popup: Window) {
  const startedAt = Date.now();
  let current = session;
  while (!current.mediaItemsSet) {
    const { pollInterval, timeoutIn } = current.pollingConfig ?? {};
    if (Date.now() - startedAt > durationToMilliseconds(timeoutIn, 180_000))
      throw new Error("picker-timeout");
    const closed = popup.closed;
    if (!closed) await wait(durationToMilliseconds(pollInterval, 3000));
    current = await apiJson<PickingSession>(
      `${pickerApi}/sessions/${session.id}`,
    );
    if (closed && !current.mediaItemsSet) throw new Error("picker-cancelled");
  }
}

async function listPickedMedia(sessionId: string) {
  const items: PickedMediaItem[] = [];
  let pageToken: string | undefined;
  do {
    const query = new URLSearchParams({ sessionId });
    if (pageToken) query.set("pageToken", pageToken);
    const page = await apiJson<{
      mediaItems?: PickedMediaItem[];
      nextPageToken?: string;
    }>(`${pickerApi}/media-items?${query}`);
    items.push(...(page.mediaItems ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return items;
}

async function savePickedMedia(
  items: PickedMediaItem[],
  onProgress: (done: number, total: number) => void,
): Promise<PickResult> {
  const saved: (PhotoReference | null)[] = items.map(() => null);
  let next = 0;
  let done = 0;
  onProgress(0, items.length);
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      try {
        const photoId = crypto.randomUUID();
        await apiJson("/api/google/photos/import", "POST", {
          mediaUrl: item.mediaFile?.baseUrl,
          photoId,
        });
        saved[index] = toStoredPhotoReference(item, photoId);
      } catch {
        // One failed photo must not lose the others; the caller reports it.
      }
      onProgress(++done, items.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const photos = saved.filter((photo) => photo !== null);
  return { photos, failed: items.length - photos.length };
}

/** Google's own links expire within the hour, so they are not kept. */
export function toStoredPhotoReference(
  media: PickedMediaItem,
  storedPhotoId: string,
): PhotoReference {
  return compactPhotoReference({
    source: "google-photos",
    externalId: media.id,
    storedPhotoId,
    description: media.mediaFile?.filename,
    attribution: media.mediaFile?.mimeType ?? media.type,
    capturedAt: media.createTime
      ? Timestamp.fromDate(new Date(media.createTime))
      : undefined,
  });
}

export function createManualGooglePhotoReference(input: {
  externalId: string;
  url?: string;
  thumbnailUrl?: string;
  description?: string;
}): PhotoReference {
  return compactPhotoReference({
    source: "google-photos",
    externalId: input.externalId.trim(),
    url: input.url?.trim(),
    thumbnailUrl: input.thumbnailUrl?.trim() || input.url?.trim(),
    description: input.description?.trim(),
    providerStatus: "available",
  });
}

export function mergePhotoReferences(
  current: PhotoReference[],
  incoming: PhotoReference[],
) {
  const seen = new Set<string>();

  return [
    ...current.filter(
      (photo) =>
        !incoming.some(
          (next) =>
            next.source === photo.source &&
            next.externalId &&
            next.externalId === photo.externalId,
        ),
    ),
    ...incoming,
  ].filter((photo) => {
    const key = `${photo.source}:${photo.externalId ?? photo.storedPhotoId ?? photo.url ?? photo.thumbnailUrl ?? photo.description ?? ""}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function compactPhotoReference(reference: PhotoReference): PhotoReference {
  return Object.fromEntries(
    Object.entries(reference).filter(
      ([, value]) => value !== undefined && value !== "",
    ),
  ) as PhotoReference;
}

function durationToMilliseconds(value: string | undefined, fallback: number) {
  if (!value) {
    return fallback;
  }

  const seconds = Number(value.replace(/s$/, ""));
  return Number.isFinite(seconds) ? Math.max(seconds * 1000, 1000) : fallback;
}

function wait(milliseconds: number) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

"use client";

import {
  Image as PhotoIcon,
  Link as LinkIcon,
  Plus,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { MemoryPhoto } from "./memory-photo";
import { useI18n } from "@/lib/i18n/i18n-context";
import {
  connectGooglePhotosInPopup,
  createManualGooglePhotoReference,
  mergePhotoReferences,
  pickGooglePhotos,
} from "@/services/google/photos";
import { useGooglePhotosState } from "@/services/google/photos/use-google-photos";
import type { PhotoReference } from "@/types";

const inputClassName =
  "h-10 w-full rounded-lg border bg-card px-3 text-sm outline-none transition focus:border-primary focus:ring-3 focus:ring-ring/30";

export function PhotoReferencePicker({
  photos,
  onChange,
}: {
  photos: PhotoReference[];
  onChange: React.Dispatch<React.SetStateAction<PhotoReference[]>>;
}) {
  const { t } = useI18n();
  const photosState = useGooglePhotosState();
  const connected = photosState === "connected";
  const [externalId, setExternalId] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState<"connecting" | "picking" | null>(null);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function connectPhotos() {
    setBusy("connecting");
    setError(null);
    try {
      await connectGooglePhotosInPopup();
    } catch {
      setError(t("memoryForm", "photosConnectError"));
    } finally {
      setBusy(null);
    }
  }

  async function openPicker() {
    setBusy("picking");
    setError(null);
    try {
      const { photos: picked, failed } = await pickGooglePhotos((done, total) =>
        setProgress({ done, total }),
      );
      onChange((current) => mergePhotoReferences(current, picked));
      if (failed)
        setError(t("memoryForm", "photosSomeFailed", { count: failed }));
    } catch {
      setError(t("memoryForm", "photosPickFailed"));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  function addManualReference() {
    if (!externalId.trim()) {
      setError(t("memoryForm", "photosExternalIdRequired"));
      return;
    }

    const reference = createManualGooglePhotoReference({
      externalId,
      url,
      thumbnailUrl: url,
      description,
    });

    onChange(mergePhotoReferences(photos, [reference]));
    setExternalId("");
    setUrl("");
    setDescription("");
    setError(null);
  }

  function removePhoto(index: number) {
    onChange(photos.filter((_, photoIndex) => photoIndex !== index));
  }

  return (
    <section className="space-y-4 rounded-lg border border-dashed bg-card p-4">
      <div className="flex items-start gap-3">
        <PhotoIcon
          className="mt-0.5 size-4 text-muted-foreground"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium">{t("memoryForm", "photos")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {connected
              ? null
              : `${t("memoryForm", "photosPermissionRequired")}. `}
            {t("memoryForm", "photosHint")}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          onClick={connected ? openPicker : connectPhotos}
          disabled={
            busy !== null ||
            photosState === "loading" ||
            photosState === "not-configured"
          }
        >
          <PhotoIcon className="size-4" aria-hidden="true" />
          <span aria-live="polite">
            {progress
              ? t("memoryForm", "photosSaving", {
                  current: Math.min(progress.done + 1, progress.total),
                  total: progress.total,
                })
              : busy === "picking"
                ? t("memoryForm", "photosPicking")
                : busy === "connecting"
                  ? t("settings", "connecting")
                  : connected
                    ? t("memoryForm", "openPhotosPicker")
                    : t("settings", "connectPhotos")}
          </span>
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input
          value={externalId}
          onChange={(event) => setExternalId(event.target.value)}
          className={inputClassName}
          aria-label={t("memoryForm", "photosExternalId")}
          placeholder={t("memoryForm", "photosExternalId")}
        />
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          className={inputClassName}
          aria-label={t("memoryForm", "photosUrl")}
          placeholder={t("memoryForm", "photosUrl")}
        />
        <Button type="button" variant="secondary" onClick={addManualReference}>
          <Plus className="size-4" aria-hidden="true" />
          {t("memoryForm", "addPhotoReference")}
        </Button>
      </div>
      <input
        value={description}
        onChange={(event) => setDescription(event.target.value)}
        className={inputClassName}
        aria-label={t("memoryForm", "photosDescription")}
        placeholder={t("memoryForm", "photosDescription")}
      />

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {photos.length ? (
        <div className="grid gap-2">
          {photos.map((photo, index) => (
            <div
              key={`${photo.source}-${photo.externalId ?? index}`}
              className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm"
            >
              {photo.storedPhotoId ? (
                <span className="w-16 shrink-0 overflow-hidden rounded">
                  <MemoryPhoto
                    photo={photo}
                    alt={photo.description || t("memoryForm", "photoReference")}
                    className="aspect-square w-full object-cover"
                  />
                </span>
              ) : null}
              <span className="min-w-0 flex-1 truncate">
                {photo.description ||
                  photo.externalId ||
                  t("memoryForm", "photoReference")}
                {photo.url ? (
                  <LinkIcon
                    className="ml-2 inline size-3 text-muted-foreground"
                    aria-hidden="true"
                  />
                ) : null}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("memoryForm", "removePhotoReference")}
                onClick={() => removePhoto(index)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

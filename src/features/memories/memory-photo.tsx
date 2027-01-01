"use client";

import { Image as PhotoIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { useI18n } from "@/lib/i18n/i18n-context";
import { fetchStoredPhoto } from "@/services/photos/stored-photos";
import type { PhotoReference } from "@/types";

export function MemoryPhoto({
  alt,
  className = "aspect-video w-full object-cover",
  photo,
}: {
  alt: string;
  className?: string;
  photo: PhotoReference;
}) {
  const { t } = useI18n();
  const photoId = photo.storedPhotoId;
  const [loaded, setLoaded] = useState<{ id: string; url: string | null }>();

  useEffect(() => {
    if (!photoId) return;
    let active = true;
    let url: string | null = null;
    fetchStoredPhoto(photoId)
      .then((blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob);
        setLoaded({ id: photoId, url });
      })
      .catch(() => {
        if (active) setLoaded({ id: photoId, url: null });
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [photoId]);

  const current = loaded?.id === photoId ? loaded : undefined;
  if (current?.url)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={current.url} alt={alt} className={className} />;

  return (
    <div className="flex aspect-video size-full flex-col overflow-hidden items-center justify-center bg-muted p-3 text-center text-muted-foreground">
      <PhotoIcon className="size-6" aria-hidden="true" />
      <span className="p-2 text-xs">
        {t(
          "memoryForm",
          !photoId
            ? "photoNeedsRepick"
            : current
              ? "photoLoadError"
              : "photoLoading",
        )}
      </span>
    </div>
  );
}

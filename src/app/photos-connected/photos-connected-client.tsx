"use client";

import { useEffect } from "react";

import { useI18n } from "@/lib/i18n/i18n-context";

export function PhotosConnectedClient({ connected }: { connected: boolean }) {
  const { t } = useI18n();
  useEffect(() => {
    if (connected) window.close();
  }, [connected]);
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <p
        role={connected ? "status" : "alert"}
        className="max-w-sm rounded-lg border bg-card p-6 text-center"
      >
        {t("photosConnected", connected ? "success" : "failed")}
      </p>
    </main>
  );
}

"use client";

import { CheckCheck, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { LoadState } from "@/components/ui/load-state";
import { useI18n } from "@/lib/i18n/i18n-context";
import { NotificationItem } from "./notification-item";
import {
  markAllRead,
  removeNotification,
  useNotifications,
} from "./use-notifications";

export function NotificationsClient() {
  const { t } = useI18n();
  const { items, status } = useNotifications();
  const [failed, setFailed] = useState(false);
  const run = (work: Promise<void>) =>
    void work.then(
      () => setFailed(false),
      () => setFailed(true),
    );

  if (status === "loading") return <LoadState loading />;
  if (status === "error")
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 text-sm">
        {t("notifications", "loadError")}
      </p>
    );
  if (!items.length)
    return (
      <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
        {t("notifications", "empty")}
      </p>
    );
  return (
    <div className="space-y-3">
      {items.some((item) => !item.read) ? (
        <Button variant="outline" onClick={() => run(markAllRead(items))}>
          <CheckCheck className="size-4" aria-hidden="true" />
          {t("notifications", "markAllRead")}
        </Button>
      ) : null}
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t("lifecycle", "loadError")}
        </p>
      ) : null}
      <ul className="divide-y rounded-lg border bg-card">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-1 p-1">
            <NotificationItem item={item} />
            <Button
              variant="ghost"
              size="icon"
              aria-label={`${t("notifications", "remove")}: ${item.title}`}
              onClick={() => run(removeNotification(item.id))}
            >
              <X className="size-4" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

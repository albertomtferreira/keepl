"use client";

import Link from "next/link";

import { formatDate } from "@/lib/i18n/format";
import { useI18n } from "@/lib/i18n/i18n-context";
import { cn } from "@/lib/utils";
import { markRead, type Notification } from "./use-notifications";

export function NotificationItem({
  item,
  onOpen,
}: {
  item: Notification;
  onOpen?: () => void;
}) {
  const { locale, t } = useI18n();
  return (
    <Link
      href={item.url}
      onClick={() => {
        if (!item.read) void markRead(item.id).catch(() => undefined);
        onOpen?.();
      }}
      className="flex min-w-0 flex-1 items-start gap-3 rounded-lg p-3 hover:bg-muted"
    >
      <span
        className={cn(
          "mt-1.5 size-2 shrink-0 rounded-full",
          item.read ? "bg-transparent" : "bg-primary",
        )}
      />
      <span className="min-w-0">
        <span className="block break-words text-sm font-medium">
          {item.title}
          {item.read ? null : (
            <span className="sr-only"> ({t("notifications", "unread")})</span>
          )}
        </span>
        {item.body ? (
          <span className="block break-words text-sm text-muted-foreground">
            {item.body}
          </span>
        ) : null}
        {item.createdAt ? (
          <span className="block text-xs text-muted-foreground">
            {formatDate(item.createdAt.toDate(), locale, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

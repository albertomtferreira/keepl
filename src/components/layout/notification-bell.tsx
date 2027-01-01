"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { Popover } from "radix-ui";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { NotificationItem } from "@/features/notifications/notification-item";
import { useNotifications } from "@/features/notifications/use-notifications";
import { useI18n } from "@/lib/i18n/i18n-context";

export function NotificationBell() {
  const { t } = useI18n();
  const { items, status } = useNotifications();
  const [open, setOpen] = useState(false);
  const unread = items.filter((item) => !item.read).length;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          className="relative"
          aria-label={
            unread
              ? t("notifications", "unreadCount", { count: unread })
              : t("nav", "notifications")
          }
        >
          <Bell className="size-4.5" aria-hidden="true" />
          {unread ? (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.65rem] font-bold text-primary-foreground">
              {unread}
            </span>
          ) : null}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label={t("nav", "notifications")}
          className="z-50 w-80 max-w-[calc(100vw-1.5rem)] rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg outline-none"
        >
          {items.length ? (
            <div className="max-h-96 overflow-y-auto">
              {items.slice(0, 5).map((item) => (
                <NotificationItem
                  key={item.id}
                  item={item}
                  onOpen={() => setOpen(false)}
                />
              ))}
            </div>
          ) : (
            <p className="p-4 text-sm text-muted-foreground">
              {t("notifications", status === "error" ? "loadError" : "empty")}
            </p>
          )}
          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="block border-t p-3 text-center text-sm font-medium text-primary hover:underline"
          >
            {t("notifications", "viewAll")}
          </Link>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

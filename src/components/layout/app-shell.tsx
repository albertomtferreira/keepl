"use client";

import { Plus, Search, Settings } from "lucide-react";
import Link from "next/link";

import { AccountMenu } from "@/components/layout/account-menu";
import { DesktopNav, MobileNav } from "@/components/layout/app-nav";
import { NotificationBell } from "@/components/layout/notification-bell";
import { Button } from "@/components/ui/button";
import { AccountSync } from "@/features/notifications/account-sync";
import {
  NotificationsContext,
  useNotificationsFeed,
} from "@/features/notifications/use-notifications";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/i18n-context";

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const notifications = useNotificationsFeed();

  return (
    <NotificationsContext value={notifications}>
      <div
        key={user?.uid}
        className="flex min-h-dvh flex-col bg-background text-foreground"
      >
        <AccountSync />
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:border focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-md focus:outline-none focus:ring-3 focus:ring-ring/50"
        >
          {t("app", "skipToContent")}
        </a>
        <header className="sticky top-0 z-40 border-b bg-background/85 pt-[env(safe-area-inset-top)] backdrop-blur-lg">
          <div className="mx-auto flex h-16 w-full max-w-7xl items-center gap-3 px-4 md:px-6">
            <Link
              href="/home"
              className="flex shrink-0 items-center gap-2 font-heading text-lg font-bold tracking-tight"
            >
              <span
                className="grid size-8 place-items-center rounded-lg bg-primary text-base text-primary-foreground"
                aria-hidden="true"
              >
                K
              </span>
              Keepl
            </Link>
            <DesktopNav />
            <div className="ml-auto flex items-center gap-1">
              <Button asChild className="mr-1 hidden lg:inline-flex">
                <Link href="/people/new">
                  <Plus className="size-4" aria-hidden="true" />
                  {t("nav", "add")}
                </Link>
              </Button>
              <Button asChild variant="ghost" size="icon-lg">
                <Link href="/search" aria-label={t("nav", "search")}>
                  <Search className="size-4.5" aria-hidden="true" />
                </Link>
              </Button>
              <NotificationBell />
              <Button asChild variant="ghost" size="icon-lg" className="mr-1">
                <Link href="/settings" aria-label={t("app", "settings")}>
                  <Settings className="size-4.5" aria-hidden="true" />
                </Link>
              </Button>
              <AccountMenu />
            </div>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-6 outline-none md:px-6 md:pb-12 md:pt-8"
        >
          {children}
        </main>
        <MobileNav />
      </div>
    </NotificationsContext>
  );
}

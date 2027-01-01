"use client";

import { CalendarDays, Home, Library, Network, UsersRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useI18n } from "@/lib/i18n/i18n-context";
import { cn } from "@/lib/utils";

const primaryNav = [
  { href: "/home", labelKey: "home", icon: Home },
  { href: "/people", labelKey: "people", icon: UsersRound },
  { href: "/memories", labelKey: "memories", icon: Library },
  { href: "/graph", labelKey: "graph", icon: Network },
  { href: "/upcoming", labelKey: "upcoming", icon: CalendarDays },
] as const;

function isNavActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DesktopNav() {
  const pathname = usePathname();
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("nav", "primaryNavigation")}
      className="hidden items-center gap-0.5 md:flex"
    >
      {primaryNav.map((item) => {
        const active = isNavActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-medium transition-colors",
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <item.icon className="hidden size-4 lg:block" aria-hidden="true" />
            {t("nav", item.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("nav", "mobileNavigation")}
      className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t bg-card/95 px-1 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 backdrop-blur md:hidden"
    >
      {primaryNav.map((item) => {
        const active = isNavActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-12 flex-col items-center justify-center gap-1 rounded-lg text-[0.7rem] font-medium",
              active
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            <item.icon className="size-5" aria-hidden="true" />
            {t("nav", item.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}

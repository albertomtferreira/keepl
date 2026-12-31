"use client";

import { Check, LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";

import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/i18n-context";
import type { Theme } from "@/lib/theme/theme";
import { useTheme } from "@/lib/theme/use-theme";

const itemClassName =
  "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-muted";
const themes = [
  ["system", "themeSystem"],
  ["light", "themeLight"],
  ["dark", "themeDark"],
] as const;

export function AccountMenu() {
  const { signOutUser, user } = useAuth();
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();
  const name = user?.displayName || user?.email || "Keepl";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={t("app", "account")}
        className="flex size-9 items-center justify-center overflow-hidden rounded-full border bg-accent text-sm font-bold text-accent-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {user?.photoURL ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={user.photoURL}
            alt=""
            className="size-full object-cover"
            referrerPolicy="no-referrer"
          />
        ) : (
          name[0].toUpperCase()
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-64 rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          <div className="border-b px-3 py-2">
            <p className="truncate text-sm font-semibold">{name}</p>
            <p className="truncate text-xs text-muted-foreground">
              {user?.email}
            </p>
          </div>
          <DropdownMenu.Label className="px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">
            {t("app", "theme")}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup
            value={theme}
            onValueChange={(value) => setTheme(value as Theme)}
          >
            {themes.map(([value, label]) => (
              <DropdownMenu.RadioItem
                key={value}
                value={value}
                className={itemClassName}
              >
                <span className="flex size-4 items-center">
                  <DropdownMenu.ItemIndicator>
                    <Check className="size-4" aria-hidden="true" />
                  </DropdownMenu.ItemIndicator>
                </span>
                {t("app", label)}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item asChild className={itemClassName}>
            <Link href="/settings">
              <Settings className="size-4" aria-hidden="true" />
              {t("app", "settings")}
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={itemClassName}
            onSelect={() => void signOutUser()}
          >
            <LogOut className="size-4" aria-hidden="true" />
            {t("app", "signOut")}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

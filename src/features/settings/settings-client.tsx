"use client";

import {
  Bell,
  CalendarDays,
  Camera,
  CheckCircle2,
  ContactRound,
  Database,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import {
  contactsSnapshot,
  subscribeContacts,
  getContactsAccess,
} from "@/services/google/contacts/access";

import { Button } from "@/components/ui/button";
import { LifecycleReview } from "@/features/lifecycle/lifecycle-review";
import { ReminderSettingsPanel } from "@/features/important-dates/reminder-settings-panel";
import { LanguageSettings } from "@/features/localization/language-settings";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/i18n-context";
import {
  googleIntegrationStateLabels,
  type GoogleIntegrationStatus,
} from "@/services/google/integration-status";
import { getGoogleContactsIntegrationStatus } from "@/services/google/contacts";
import {
  connectGooglePhotos,
  disconnectGooglePhotos,
} from "@/services/google/photos";
import { useGooglePhotosState } from "@/services/google/photos/use-google-photos";
import { PushSettings } from "@/features/notifications/push-settings";

type SettingsSection = {
  title: string;
  icon: LucideIcon;
  status: GoogleIntegrationStatus;
  action?: "data" | "photos" | "contacts" | "privacy";
};

const neutralStatus: GoogleIntegrationStatus = {
  state: "not-connected",
  label: "",
  detail: "",
};

const permissionStatus = (
  label: string,
  detail: string,
): GoogleIntegrationStatus => ({
  state: "permission-required",
  label,
  detail,
});

const stateStyles = {
  connected: "border-success/30 bg-success/10 text-success",
  "not-connected": "border-border bg-secondary text-secondary-foreground",
  "permission-required": "border-warning/30 bg-warning/10 text-warning",
};

export function SettingsClient() {
  const { user } = useAuth();
  const { t } = useI18n();
  useSyncExternalStore(subscribeContacts, contactsSnapshot, () => 0);
  let contactsConnected = false;
  try {
    if (user) contactsConnected = !!getContactsAccess(user.uid);
  } catch {
    /* No session credential. */
  }
  const photosState = useGooglePhotosState();
  const [photosBusy, setPhotosBusy] = useState(false);
  const [photosError, setPhotosError] = useState<
    "photosConnectError" | "photosDisconnectError" | null
  >(() =>
    // Google sends people back here when they decline or something goes wrong.
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("photos") === "failed"
      ? "photosConnectError"
      : null,
  );
  const provider = user?.providerData.find(
    (profile) => profile.providerId === "google.com",
  );
  const googleStatus: GoogleIntegrationStatus = provider
    ? {
        state: "connected",
        label: t("settings", "googleConnected"),
        detail: t("settings", "googleConnectedDetail"),
      }
    : {
        state: "not-connected",
        label: t("settings", "googleUnavailable"),
        detail: t("settings", "googleUnavailableDetail"),
      };
  const localizedNeutralStatus = {
    ...neutralStatus,
    label: t("common", "notConnected"),
    detail: t("settings", "neutralDetail"),
  };
  const localizedPhotosStatus: GoogleIntegrationStatus = {
    state:
      photosState === "connected"
        ? "connected"
        : photosState === "permission-required"
          ? "permission-required"
          : "not-connected",
    label: t(
      "settings",
      photosState === "connected"
        ? "photosConnected"
        : photosState === "loading"
          ? "photosChecking"
          : photosState === "not-configured"
            ? "photosNotConfigured"
            : photosState === "error"
              ? "photosStatusError"
              : "photosPermission",
    ),
    detail: t(
      "settings",
      photosState === "connected"
        ? "photosConnectedDetail"
        : "photosPermissionDetail",
    ),
  };

  const sections: SettingsSection[] = [
    {
      title: t("settings", "google"),
      icon: CheckCircle2,
      status: googleStatus,
    },
    {
      title: t("settings", "contacts"),
      icon: ContactRound,
      action: "contacts",
      status: contactsConnected
        ? {
            state: "connected",
            label: t("contactsSync", "connected"),
            detail: t("contactsSync", "intro"),
          }
        : localizePermissionStatus(
            getGoogleContactsIntegrationStatus(),
            t("settings", "contactsPermission"),
            t("settings", "contactsPermissionDetail"),
          ),
    },
    {
      title: t("settings", "photos"),
      icon: Camera,
      status: localizedPhotosStatus,
      action: "photos",
    },
    {
      title: t("settings", "calendar"),
      icon: CalendarDays,
      status: permissionStatus(
        t("settings", "calendarPermission"),
        t("settings", "calendarPermissionDetail"),
      ),
    },
    {
      title: t("settings", "notifications"),
      icon: Bell,
      status: {
        state: "connected",
        label: t("dateReminders", "enabled"),
        detail: t("dateReminders", "settingsDetail"),
      },
    },
    {
      title: t("settings", "privacy"),
      icon: LockKeyhole,
      status: localizedNeutralStatus,
      action: "privacy",
    },
    {
      title: t("settings", "data"),
      icon: Database,
      status: localizedNeutralStatus,
      action: "data",
    },
  ];

  async function changePhotos(connect: boolean) {
    setPhotosBusy(true);
    setPhotosError(null);
    try {
      await (connect ? connectGooglePhotos() : disconnectGooglePhotos());
    } catch {
      setPhotosError(connect ? "photosConnectError" : "photosDisconnectError");
    } finally {
      setPhotosBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-lg border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-4">
          {user?.photoURL ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={user.photoURL}
              alt=""
              className="size-12 rounded-full border object-cover"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex size-12 items-center justify-center rounded-full border bg-secondary">
              <UserRound
                className="size-5 text-muted-foreground"
                aria-hidden="true"
              />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="font-semibold">{t("settings", "account")}</h2>
            <p className="mt-1 truncate text-sm">
              {user?.displayName || t("common", "signedIn")}
            </p>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {user?.email}
            </p>
          </div>
        </div>
      </section>

      <PushSettings />
      <ReminderSettingsPanel />
      <LanguageSettings />
      <LifecycleReview key={user?.uid} />

      <div className="grid gap-3 sm:grid-cols-2">
        {sections.map((section) => (
          <IntegrationCard
            key={section.title}
            section={section}
            photosBusy={photosBusy}
            photosError={photosError ? t("settings", photosError) : null}
            photosUnavailable={
              photosState === "loading" || photosState === "not-configured"
            }
            onConnectPhotos={() => changePhotos(true)}
            onDisconnectPhotos={() => changePhotos(false)}
          />
        ))}
      </div>

      <section className="rounded-lg border bg-card p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <ShieldCheck
            className="mt-0.5 size-5 text-muted-foreground"
            aria-hidden="true"
          />
          <div>
            <h2 className="font-semibold">
              {t("settings", "progressivePermissions")}
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {t("settings", "progressivePermissionsDetail")}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function localizePermissionStatus(
  status: GoogleIntegrationStatus,
  label: string,
  detail: string,
): GoogleIntegrationStatus {
  if (status.state !== "permission-required") {
    return status;
  }

  return {
    ...status,
    label,
    detail,
  };
}

function IntegrationCard({
  onConnectPhotos,
  onDisconnectPhotos,
  photosBusy,
  photosError,
  photosUnavailable,
  section,
}: {
  section: SettingsSection;
  photosBusy: boolean;
  photosUnavailable: boolean;
  photosError: string | null;
  onConnectPhotos: () => void;
  onDisconnectPhotos: () => void;
}) {
  const { t } = useI18n();
  const stateLabels = {
    connected: t("common", "connected"),
    "not-connected": t("common", "notConnected"),
    "permission-required": t("common", "permissionRequired"),
  };

  return (
    <section className="rounded-lg border bg-card p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-secondary">
            <section.icon
              className="size-5 text-muted-foreground"
              aria-hidden="true"
            />
          </div>
          <div className="min-w-0">
            <h2 className="font-semibold">{section.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {section.status.label}
            </p>
          </div>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium ${stateStyles[section.status.state]}`}
        >
          {stateLabels[section.status.state] ??
            googleIntegrationStateLabels[section.status.state]}
        </span>
      </div>
      <p className="mt-4 text-sm leading-6 text-muted-foreground">
        {section.status.detail}
      </p>
      {section.action === "data" ? (
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link href="/export">{t("settings", "openDataTools")}</Link>
        </Button>
      ) : null}
      {section.action === "privacy" ? (
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link href="/privacy">{t("settings", "openPrivacyPolicy")}</Link>
        </Button>
      ) : null}
      {section.action === "contacts" ? (
        <Button asChild variant="outline" size="sm" className="mt-4">
          <Link href="/contacts">{t("contactsSync", "manage")}</Link>
        </Button>
      ) : null}
      {section.action === "photos" ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <p className="basis-full text-sm text-muted-foreground">
            {t("settings", "photosLocalDisconnect")}
          </p>
          {section.status.state === "connected" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onDisconnectPhotos}
              disabled={photosBusy}
            >
              {t("settings", "disconnectPhotos")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onConnectPhotos}
              disabled={photosBusy || photosUnavailable}
            >
              {photosBusy
                ? t("settings", "connecting")
                : t("settings", "connectPhotos")}
            </Button>
          )}
          {photosError ? (
            <p role="alert" className="basis-full text-sm text-destructive">
              {photosError}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

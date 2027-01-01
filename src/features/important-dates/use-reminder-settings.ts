"use client";

import { useSyncExternalStore } from "react";
import { useAuth } from "@/lib/auth/auth-context";
import { userProfilesRepository } from "@/repositories/users";
import {
  defaultReminderSettings,
  reminderSettingsSchema,
  type ReminderSettings,
} from "./reminder-settings";

// The account holds the settings so the server can send alerts. This device
// keeps a copy so reminders inside the app show immediately and offline.
const eventName = "keepl-reminder-settings";
const storageKey = (ownerId?: string) =>
  `keepl:reminders:v1:${ownerId ?? "anonymous"}`;
let revision = 0;

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(eventName, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(eventName, callback);
  };
}

function readDevice(ownerId?: string) {
  try {
    return localStorage.getItem(storageKey(ownerId));
  } catch {
    return null;
  }
}

function writeDevice(ownerId: string | undefined, value: ReminderSettings) {
  localStorage.setItem(
    storageKey(ownerId),
    JSON.stringify(reminderSettingsSchema.parse(value)),
  );
  window.dispatchEvent(new Event(eventName));
}

function parse(raw: string | null) {
  try {
    return reminderSettingsSchema.parse(JSON.parse(raw ?? "null"));
  } catch {
    return null;
  }
}

/** Brings this device and the account into line after signing in. */
export async function syncReminderSettings(ownerId: string) {
  const started = revision;
  const profile = await userProfilesRepository.get(ownerId);
  if (!profile) return;
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const saved = reminderSettingsSchema.safeParse(profile.reminderSettings);
  const device = parse(readDevice(ownerId));
  // A change made while this was loading is newer than what was loaded.
  if (saved.success && started === revision) writeDevice(ownerId, saved.data);
  const upload = !saved.success && device && started === revision;
  if (upload || (timeZone && profile.timezone !== timeZone))
    await userProfilesRepository.updateReminders(ownerId, {
      ...(upload ? { reminderSettings: device } : {}),
      ...(timeZone ? { timezone: timeZone } : {}),
    });
}

export function useReminderSettings() {
  const { user } = useAuth();
  const raw = useSyncExternalStore(
    subscribe,
    () => readDevice(user?.uid),
    () => null,
  );
  const settings = parse(raw) ?? defaultReminderSettings;

  async function save(value: ReminderSettings) {
    revision += 1;
    writeDevice(user?.uid, value);
    if (user)
      await userProfilesRepository.updateReminders(user.uid, {
        reminderSettings: value,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
  }
  return { settings, save };
}

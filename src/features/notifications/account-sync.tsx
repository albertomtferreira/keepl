"use client";

import { useEffect } from "react";

import { syncReminderSettings } from "@/features/important-dates/use-reminder-settings";
import { useAuth } from "@/lib/auth/auth-context";
import { ensureUserProfile } from "@/lib/auth/user-profile";
import { renewDevicePush } from "@/services/push/client";

/** Keeps the server's copy of reminder times and this device's alerts current. */
export function AccountSync() {
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    const { uid } = user;
    void ensureUserProfile(user)
      .then(() => syncReminderSettings(uid))
      .catch(() => undefined);
    void renewDevicePush(uid).catch(() => undefined);
  }, [user]);
  return null;
}

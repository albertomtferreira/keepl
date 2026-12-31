import type { UserOwnedEntity } from "@/types/common";

export type UserProfile = UserOwnedEntity & {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  providerId: string;
  timezone?: string;
  /** Parsed with reminderSettingsSchema before use. Not part of exports. */
  reminderSettings?: unknown;
  locale?: string;
  onboardingCompletedAt?: Date;
};

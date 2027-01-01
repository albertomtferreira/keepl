import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  updateDoc,
  type Firestore,
  type WithFieldValue,
} from "firebase/firestore";

import { db as defaultDb } from "@/lib/firebase/client";
import {
  createFirestoreConverter,
  type FirestoreEntityData,
} from "@/repositories/firestore-converter";
import type { ReminderSettings } from "@/features/important-dates/reminder-settings";
import type { UserProfile } from "@/types";

export type UpsertUserProfileInput = Omit<
  UserProfile,
  "id" | "createdAt" | "updatedAt" | "ownerId"
>;

const userProfileConverter = createFirestoreConverter<UserProfile>();

export class UserProfilesRepository {
  constructor(private readonly firestore: Firestore = defaultDb) {}

  async get(userId: string) {
    const snapshot = await getDoc(this.ref(userId));
    const profile = snapshot.exists() ? snapshot.data() : null;

    if (!profile || profile.ownerId !== userId) {
      return null;
    }

    return profile;
  }

  async upsert(userId: string, data: UpsertUserProfileInput) {
    const ref = this.ref(userId);
    await runTransaction(this.firestore, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (snapshot.exists()) {
        transaction.update(ref, {
          ...data,
          ownerId: userId,
          updatedAt: serverTimestamp(),
        });
      } else {
        transaction.set(ref, {
          ...data,
          ownerId: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        } as WithFieldValue<FirestoreEntityData<UserProfile>>);
      }
    });
  }

  async updateLocale(userId: string, locale: string) {
    // updateDoc requires an existing profile; deployed rules enforce both the
    // document UID and immutable ownership without an extra listener round trip.
    await updateDoc(this.ref(userId), {
      locale,
      ownerId: userId,
      updatedAt: serverTimestamp(),
    });
  }

  async updateReminders(
    userId: string,
    data: { reminderSettings?: ReminderSettings; timezone?: string },
  ) {
    await updateDoc(this.ref(userId), {
      ...data,
      ownerId: userId,
      updatedAt: serverTimestamp(),
    });
  }

  private ref(userId: string) {
    return doc(this.firestore, "users", userId).withConverter(
      userProfileConverter,
    );
  }
}

export const userProfilesRepository = new UserProfilesRepository();

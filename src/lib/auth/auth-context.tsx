"use client";

import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ensureUserProfile } from "@/lib/auth/user-profile";
import { auth, googleProvider } from "@/lib/firebase/client";
import {
  clearContactsAccess,
  setContactsOwner,
} from "@/services/google/contacts/access";

import { setGooglePhotosAccount } from "@/services/google/photos";
import { unregisterDeviceBeforeSignOut } from "@/services/push/client";

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const syncedUidRef = useRef<string | null>(null);
  const inFlightSyncRef = useRef<Map<string, Promise<void>>>(new Map());

  const syncUserProfile = useCallback((currentUser: User) => {
    if (syncedUidRef.current === currentUser.uid) {
      return Promise.resolve();
    }
    const existing = inFlightSyncRef.current.get(currentUser.uid);
    if (existing) {
      return existing;
    }
    const promise = ensureUserProfile(currentUser)
      .then(() => {
        syncedUidRef.current = currentUser.uid;
      })
      .finally(() => {
        inFlightSyncRef.current.delete(currentUser.uid);
      });
    inFlightSyncRef.current.set(currentUser.uid, promise);
    return promise;
  }, []);

  useEffect(() => {
    return onAuthStateChanged(auth, (currentUser) => {
      setGooglePhotosAccount(currentUser?.uid ?? null);
      setContactsOwner(currentUser?.uid ?? null);
      if (!currentUser || syncedUidRef.current !== currentUser.uid) {
        syncedUidRef.current = null;
      }
      setUser(currentUser);
      setLoading(false);

      if (currentUser) {
        void syncUserProfile(currentUser).catch(() => undefined);
      }
    });
  }, [syncUserProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      signInWithGoogle: async () => {
        const result = await signInWithPopup(auth, googleProvider);
        await syncUserProfile(result.user);
      },
      signOutUser: async () => {
        syncedUidRef.current = null;
        inFlightSyncRef.current.clear();
        // Alerts for this account must not keep arriving on a shared device.
        await unregisterDeviceBeforeSignOut();
        clearContactsAccess();
        await signOut(auth);
      },
    }),
    [loading, syncUserProfile, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
}

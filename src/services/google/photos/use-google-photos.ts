"use client";

import { useEffect, useSyncExternalStore } from "react";

import { useAuth } from "@/lib/auth/auth-context";
import {
  getGooglePhotosState,
  refreshGooglePhotosState,
  subscribeGooglePhotos,
  type GooglePhotosState,
} from "./index";

export function useGooglePhotosState() {
  const { user } = useAuth();
  const state = useSyncExternalStore<GooglePhotosState>(
    subscribeGooglePhotos,
    getGooglePhotosState,
    () => "loading",
  );
  useEffect(() => {
    if (user) void refreshGooglePhotosState();
  }, [user]);
  return state;
}

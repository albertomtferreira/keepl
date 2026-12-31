"use client";

import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import { createContext, useContext, useEffect, useState } from "react";

import { useAuth } from "@/lib/auth/auth-context";
import { db } from "@/lib/firebase/client";

export type Notification = {
  id: string;
  title: string;
  body: string;
  url: string;
  read: boolean;
  createdAt: Timestamp | null;
};

type NotificationsState = {
  items: Notification[];
  status: "loading" | "ready" | "error";
};

export const NotificationsContext = createContext<NotificationsState>({
  items: [],
  status: "loading",
});
export const useNotifications = () => useContext(NotificationsContext);

export function useNotificationsFeed(): NotificationsState {
  const { user } = useAuth();
  const uid = user?.uid;
  const [feed, setFeed] = useState<NotificationsState & { uid?: string }>({
    items: [],
    status: "loading",
  });
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      query(
        collection(db, "notifications"),
        where("ownerId", "==", uid),
        orderBy("createdAt", "desc"),
        limit(50),
      ),
      (snapshot) =>
        setFeed({
          uid,
          status: "ready",
          items: snapshot.docs.map(
            (entry) => ({ ...entry.data(), id: entry.id }) as Notification,
          ),
        }),
      () => setFeed({ uid, items: [], status: "error" }),
    );
  }, [uid]);
  return feed.uid === uid ? feed : { items: [], status: "loading" };
}

export function markRead(id: string) {
  return updateDoc(doc(db, "notifications", id), { read: true });
}

export async function markAllRead(items: Notification[]) {
  const batch = writeBatch(db);
  items
    .filter((item) => !item.read)
    .forEach((item) =>
      batch.update(doc(db, "notifications", item.id), { read: true }),
    );
  await batch.commit();
}

export function removeNotification(id: string) {
  return deleteDoc(doc(db, "notifications", id));
}

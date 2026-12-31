import { createHash } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { sendNotification } from "web-push";

import { adminDb } from "./admin";
import { HttpError } from "./http";

const allowedHosts = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];
const maxDevices = 20;

export type PushKeys = { p256dh: string; auth: string };
export type PushMessage = { title: string; body: string; url: string };
export type PushSender = (
  subscription: { endpoint: string; keys: PushKeys },
  payload: string,
) => Promise<unknown>;

/** The server posts to this address, so only real push services are accepted. */
export function isAllowedPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      allowedHosts.some((host) => host.test(url.hostname))
    );
  } catch {
    return false;
  }
}

export function pushPublicKey() {
  return process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? process.env.VAPID_PUBLIC_KEY
    : null;
}

function subscriptionId(endpoint: string) {
  return createHash("sha256").update(endpoint).digest("hex");
}

export async function saveSubscription(
  ownerId: string,
  input: Record<string, unknown>,
) {
  const keys = input.keys as Partial<PushKeys> | undefined;
  const validKey = (key: unknown, max: number) =>
    typeof key === "string" &&
    key.length <= max &&
    /^[A-Za-z0-9_-]+=*$/.test(key);
  if (
    !isAllowedPushEndpoint(input.endpoint) ||
    !validKey(keys?.p256dh, 200) ||
    !validKey(keys?.auth, 100)
  )
    throw new HttpError(400, "invalid-subscription");
  // Keyed by device, so signing in as someone else moves the device to them.
  const db = adminDb();
  const id = subscriptionId(input.endpoint);
  const devices = db
    .collection("pushSubscriptions")
    .where("ownerId", "==", ownerId);
  // The first device starts the clock, so old reminders are never replayed.
  if ((await devices.limit(1).get()).empty)
    await db
      .collection("reminderRuns")
      .doc(ownerId)
      .set({ lastRunAt: FieldValue.serverTimestamp() });
  await db
    .collection("pushSubscriptions")
    .doc(id)
    .set({
      ownerId,
      endpoint: input.endpoint,
      keys: { p256dh: keys!.p256dh, auth: keys!.auth },
      updatedAt: FieldValue.serverTimestamp(),
    });
  const owned = await devices.get();
  if (owned.size > maxDevices) {
    const stale = owned.docs
      .filter((entry) => entry.id !== id)
      .sort(
        (a, b) =>
          (a.get("updatedAt")?.toMillis() ?? 0) -
          (b.get("updatedAt")?.toMillis() ?? 0),
      )
      .slice(0, owned.size - maxDevices);
    await Promise.all(stale.map((entry) => entry.ref.delete()));
  }
}

export async function removeSubscription(ownerId: string, endpoint: unknown) {
  if (!isAllowedPushEndpoint(endpoint))
    throw new HttpError(400, "invalid-subscription");
  const ref = adminDb()
    .collection("pushSubscriptions")
    .doc(subscriptionId(endpoint));
  await adminDb().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (snapshot.get("ownerId") === ownerId) transaction.delete(ref);
  });
}

export const pushOptions = () => ({
  TTL: 12 * 60 * 60,
  urgency: "high" as const,
  timeout: 10_000,
  vapidDetails: {
    subject: process.env.VAPID_SUBJECT || "https://keepl.app",
    publicKey: process.env.VAPID_PUBLIC_KEY!,
    privateKey: process.env.VAPID_PRIVATE_KEY!,
  },
});

const sendWebPush: PushSender = (subscription, payload) =>
  sendNotification(subscription, payload, pushOptions());

export async function pushToOwner(
  ownerId: string,
  message: PushMessage & { tag: string },
  send: PushSender = sendWebPush,
) {
  const devices = await adminDb()
    .collection("pushSubscriptions")
    .where("ownerId", "==", ownerId)
    .get();
  const payload = JSON.stringify(message);
  let sent = 0;
  await Promise.all(
    devices.docs.map(async (device) => {
      const { endpoint, keys } = device.data() as {
        endpoint: string;
        keys: PushKeys;
      };
      if (!isAllowedPushEndpoint(endpoint)) return;
      try {
        await send({ endpoint, keys }, payload);
        sent += 1;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // The push service says this device is gone for good.
        if (status === 404 || status === 410) await device.ref.delete();
        else console.error("push-failed", status ?? "network");
      }
    }),
  );
  return { devices: devices.size, sent };
}

/**
 * Records a notification once, then pushes it. The caller's ID is the
 * deduplication key, so overlapping or repeated runs cannot alert twice.
 */
export async function notifyOnce(
  ownerId: string,
  id: string,
  message: PushMessage,
  at: Date,
  send?: PushSender,
) {
  try {
    await adminDb()
      .collection("notifications")
      .doc(id)
      .create({
        ownerId,
        title: message.title.slice(0, 200),
        body: message.body.slice(0, 500),
        url: message.url,
        read: false,
        createdAt: Timestamp.fromDate(at),
      });
  } catch (error) {
    if ((error as { code?: number }).code === 6) return { devices: 0, sent: 0 };
    throw error;
  }
  return pushToOwner(ownerId, { ...message, tag: id }, send);
}

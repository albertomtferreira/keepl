"use client";

import { ApiError, apiJson } from "@/services/api/client";

export type DevicePushState =
  "on" | "off" | "blocked" | "install-first" | "unsupported";

const preferenceKey = (ownerId: string) => `keepl:push:v1:${ownerId}`;

function wantsPush(ownerId: string) {
  try {
    return localStorage.getItem(preferenceKey(ownerId)) === "on";
  } catch {
    return false;
  }
}

function rememberPush(ownerId: string, on: boolean) {
  try {
    if (on) localStorage.setItem(preferenceKey(ownerId), "on");
    else localStorage.removeItem(preferenceKey(ownerId));
  } catch {
    // Without storage the subscription still works until the browser drops it.
  }
}

function isSupported() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

function isAppleMobile() {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

export async function getDevicePushState(
  ownerId: string,
): Promise<DevicePushState> {
  // iPhone and iPad only offer push to apps added to the Home Screen.
  if (!isSupported()) return isAppleMobile() ? "install-first" : "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return wantsPush(ownerId) && (await currentSubscription()) ? "on" : "off";
}

function decodeKey(value: string) {
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function sameKey(subscription: PushSubscription, key: Uint8Array) {
  const used = subscription.options.applicationServerKey;
  if (!used) return true;
  const bytes = new Uint8Array(used);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

async function register() {
  const { publicKey } = await apiJson<{ publicKey: string | null }>(
    "/api/push/config",
  );
  if (!publicKey) throw new ApiError("not-configured", 503);
  const key = decodeKey(publicKey);
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  const { pushManager } = await navigator.serviceWorker.ready;
  let subscription = await pushManager.getSubscription();
  if (subscription && !sameKey(subscription, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  await apiJson("/api/push/subscriptions", "POST", subscription.toJSON());
}

export async function enableDevicePush(ownerId: string) {
  if ((await Notification.requestPermission()) !== "granted")
    throw new Error("permission-denied");
  await register();
  rememberPush(ownerId, true);
}

export async function disableDevicePush(ownerId: string) {
  const subscription = await currentSubscription();
  rememberPush(ownerId, false);
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  await apiJson("/api/push/subscriptions", "DELETE", { endpoint });
}

/** Browsers can silently replace a subscription, so renew it on each visit. */
export async function renewDevicePush(ownerId: string) {
  if (
    isSupported() &&
    wantsPush(ownerId) &&
    Notification.permission === "granted"
  )
    await register();
}

export function sendTestPush(locale: string) {
  return apiJson<{ devices: number; sent: number }>("/api/push/test", "POST", {
    locale,
  });
}

/** Never blocks signing out for long, including when offline. */
export async function unregisterDeviceBeforeSignOut() {
  if (typeof window === "undefined" || !isSupported()) return;
  const work = (async () => {
    const subscription = await currentSubscription();
    if (!subscription) return;
    const { endpoint } = subscription;
    // Stopping delivery on the device itself works even without a connection.
    await subscription.unsubscribe();
    await apiJson("/api/push/subscriptions", "DELETE", { endpoint });
  })().catch(() => undefined);
  await Promise.race([
    work,
    new Promise((resolve) => window.setTimeout(resolve, 3000)),
  ]);
}

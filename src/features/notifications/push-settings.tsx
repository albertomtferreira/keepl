"use client";

import { BellRing } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/i18n-context";
import { ApiError } from "@/services/api/client";
import {
  disableDevicePush,
  enableDevicePush,
  getDevicePushState,
  sendTestPush,
  type DevicePushState,
} from "@/services/push/client";

type Message = "testSent" | "testFailed" | "notConfigured" | "error";

export function PushSettings() {
  const { user } = useAuth();
  const { locale, t } = useI18n();
  const uid = user?.uid;
  const [state, setState] = useState<DevicePushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    const refresh = () =>
      void getDevicePushState(uid).then(
        (next) => active && setState(next),
        () => active && setState("off"),
      );
    refresh();
    // Someone may return from their phone settings after allowing alerts.
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [uid]);

  async function run(work: (ownerId: string) => Promise<Message | null>) {
    if (!uid) return;
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await work(uid));
    } catch (error) {
      setMessage(
        error instanceof ApiError && error.code === "not-configured"
          ? "notConfigured"
          : error instanceof Error && error.message === "permission-denied"
            ? null
            : "error",
      );
    } finally {
      setState(await getDevicePushState(uid).catch(() => "off" as const));
      setBusy(false);
    }
  }

  const statusKey =
    state === "blocked" || state === "unsupported"
      ? state
      : state === "install-first"
        ? "installFirst"
        : state;
  return (
    <section
      id="alerts"
      className="rounded-lg border bg-card p-5 shadow-sm"
      aria-labelledby="alerts-title"
    >
      <div className="flex items-start gap-3">
        <BellRing className="mt-0.5 size-5 text-primary" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-3">
          <h2 id="alerts-title" className="font-semibold">
            {t("notifications", "title")}
          </h2>
          <p className="text-sm leading-6 text-muted-foreground">
            {t("notifications", "detail")}
          </p>
          {statusKey ? (
            <p aria-live="polite" className="text-sm font-medium">
              {t("notifications", statusKey)}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {state === "off" ? (
              <Button
                disabled={busy}
                onClick={() =>
                  run(async (ownerId) => {
                    await enableDevicePush(ownerId);
                    return null;
                  })
                }
              >
                {t("notifications", "turnOn")}
              </Button>
            ) : null}
            {state === "on" ? (
              <>
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(async () =>
                      (await sendTestPush(locale)).sent
                        ? "testSent"
                        : "testFailed",
                    )
                  }
                >
                  {t("notifications", "sendTest")}
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    run(async (ownerId) => {
                      await disableDevicePush(ownerId);
                      return null;
                    })
                  }
                >
                  {t("notifications", "turnOff")}
                </Button>
              </>
            ) : null}
          </div>
          {message ? (
            <p
              role={message === "testSent" ? "status" : "alert"}
              className={
                message === "testSent"
                  ? "text-sm text-success"
                  : "text-sm text-destructive"
              }
            >
              {t("notifications", message)}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}

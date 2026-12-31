import { cookies } from "next/headers";

import {
  beginConsent,
  callbackPath,
  disconnect,
  isConnected,
  isPhotosConfigured,
  stateCookie,
} from "@/server/google-photos";
import { appOrigin, handle, jsonBody, reply, requireUser } from "@/server/http";

export async function GET(request: Request) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    if (!isPhotosConfigured()) return reply({ state: "not-configured" });
    return reply({
      state: (await isConnected(ownerId)) ? "connected" : "permission-required",
    });
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const ownerId = await requireUser(request);
    const { popup } = await jsonBody(request);
    const origin = appOrigin(request);
    const consent = beginConsent(ownerId, origin, popup === true);
    (await cookies()).set(stateCookie, consent.cookie, {
      httpOnly: true,
      secure: origin.startsWith("https:"),
      sameSite: "lax",
      path: callbackPath,
      maxAge: 600,
    });
    return reply({ url: consent.url });
  });
}

export async function DELETE(request: Request) {
  return handle(async () => {
    await disconnect(await requireUser(request));
    return reply({ ok: true });
  });
}

import { cookies } from "next/headers";

import {
  callbackPath,
  finishConsent,
  readConsentState,
  stateCookie,
} from "@/server/google-photos";
import { appOrigin } from "@/server/http";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const origin = appOrigin(request);
  const store = await cookies();
  const saved = readConsentState(
    store.get(stateCookie)?.value,
    params.get("state"),
  );
  store.delete({ name: stateCookie, path: callbackPath });
  let outcome = "failed";
  const code = params.get("code");
  if (saved && code) {
    try {
      await finishConsent(saved.ownerId, code, origin);
      outcome = "connected";
    } catch (error) {
      console.error(
        "photos-connect-failed",
        error instanceof Error ? error.message : "unknown",
      );
    }
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${origin}${saved?.popup ? "/photos-connected" : "/settings"}?photos=${outcome}`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

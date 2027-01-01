import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";

import { adminDb } from "./admin";
import { HttpError, reply } from "./http";

export const googlePhotosPickerScope =
  "https://www.googleapis.com/auth/photospicker.mediaitems.readonly";
const pickerApi = "https://photospicker.googleapis.com/v1";
const timeout = 30_000;

export const callbackPath = "/api/google/photos/callback";
export const stateCookie = "keepl_photos_oauth";

function config() {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const secret = process.env.TOKEN_ENCRYPTION_KEY;
  if (!clientId || !clientSecret || !secret || secret.length < 32)
    throw new HttpError(503, "not-configured");
  return {
    clientId,
    clientSecret,
    key: createHash("sha256").update(secret).digest(),
  };
}

export function isPhotosConfigured() {
  try {
    return Boolean(config());
  } catch {
    return false;
  }
}

/** Authenticated encryption; `context` stops a value being reused elsewhere. */
export function seal(value: string, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", config().key, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function unseal(value: string, context: string) {
  const data = Buffer.from(value, "base64url");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    config().key,
    data.subarray(0, 12),
    { authTagLength: 16 },
  );
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(data.subarray(12, 28));
  return (
    decipher.update(data.subarray(28), undefined, "utf8") +
    decipher.final("utf8")
  );
}

const connectionRef = (ownerId: string) =>
  adminDb().collection("googlePhotosConnections").doc(ownerId);

/**
 * The sealed cookie ties Google's answer to the browser and Keepl account that
 * asked, so nobody can attach their photos access to someone else's account.
 */
export function beginConsent(ownerId: string, origin: string, popup: boolean) {
  const { clientId } = config();
  const state = randomBytes(24).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: origin + callbackPath,
    response_type: "code",
    scope: googlePhotosPickerScope,
    access_type: "offline",
    prompt: "consent",
    state,
  }).toString();
  return {
    url: url.toString(),
    cookie: seal(
      JSON.stringify({ ownerId, state, popup, expires: Date.now() + 600_000 }),
      "oauth-state",
    ),
  };
}

export function readConsentState(
  cookie: string | undefined,
  state: string | null,
) {
  try {
    const saved = JSON.parse(unseal(cookie ?? "", "oauth-state")) as {
      ownerId: string;
      state: string;
      popup: boolean;
      expires: number;
    };
    return state && saved.state === state && saved.expires > Date.now()
      ? saved
      : null;
  } catch {
    return null;
  }
}

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
};

async function requestToken(fields: Record<string, string>) {
  const { clientId, clientSecret } = config();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.timeout(timeout),
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      ...fields,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as TokenResponse;
  return { ok: response.ok, body };
}

const expiry = (body: TokenResponse) =>
  Date.now() + Math.max((body.expires_in ?? 3600) - 120, 60) * 1000;

export async function finishConsent(
  ownerId: string,
  code: string,
  origin: string,
) {
  const { ok, body } = await requestToken({
    grant_type: "authorization_code",
    code,
    redirect_uri: origin + callbackPath,
  });
  if (
    !ok ||
    !body.access_token ||
    !body.refresh_token ||
    !body.scope?.split(" ").includes(googlePhotosPickerScope)
  )
    throw new HttpError(403, "permission-required");
  await connectionRef(ownerId).set({
    ownerId,
    refreshToken: seal(body.refresh_token, `refresh:${ownerId}`),
    accessToken: seal(body.access_token, `access:${ownerId}`),
    accessExpiresAt: expiry(body),
    connectedAt: FieldValue.serverTimestamp(),
  });
}

export async function isConnected(ownerId: string) {
  return (await connectionRef(ownerId).get()).exists;
}

export async function disconnect(ownerId: string) {
  await connectionRef(ownerId).delete();
}

export async function accessToken(ownerId: string, refresh = false) {
  config();
  const snapshot = await connectionRef(ownerId).get();
  const saved = snapshot.data();
  if (!saved) throw new HttpError(403, "permission-required");
  if (!refresh && saved.accessExpiresAt > Date.now())
    return unseal(saved.accessToken, `access:${ownerId}`);
  const { ok, body } = await requestToken({
    grant_type: "refresh_token",
    refresh_token: unseal(saved.refreshToken, `refresh:${ownerId}`),
  });
  if (ok && body.access_token) {
    await snapshot.ref.update({
      accessToken: seal(body.access_token, `access:${ownerId}`),
      accessExpiresAt: expiry(body),
      ...(body.refresh_token
        ? { refreshToken: seal(body.refresh_token, `refresh:${ownerId}`) }
        : {}),
    });
    return body.access_token;
  }
  // Only Google saying the grant is gone ends the connection. An outage does not.
  if (body.error === "invalid_grant") {
    await snapshot.ref
      .delete({ lastUpdateTime: snapshot.updateTime })
      .catch(() => undefined);
    throw new HttpError(403, "permission-required");
  }
  throw new HttpError(502, "photos-request-failed");
}

/** Calls Google as the owner, refreshing once if Google rejects the token. */
export async function googleFetch(
  ownerId: string,
  url: string | URL,
  init: RequestInit = {},
) {
  const call = async (token: string) =>
    fetch(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
  const response = await call(await accessToken(ownerId));
  return response.status === 401
    ? call(await accessToken(ownerId, true))
    : response;
}

export async function pickerRequest(
  ownerId: string,
  path: string,
  init: RequestInit = {},
) {
  const response = await googleFetch(ownerId, `${pickerApi}/${path}`, {
    ...init,
    headers: { "Content-Type": "application/json" },
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403)
      throw new HttpError(403, "permission-required");
    throw new HttpError(
      response.status === 404 ? 404 : 502,
      "photos-request-failed",
    );
  }
  return reply(response.status === 204 ? {} : await response.json());
}

export function validSessionId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,512}$/.test(value);
}

export function isAllowedGooglePhotosMediaUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 8192) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      /^lh[0-9]+\.googleusercontent\.com$/.test(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

import { timingSafeEqual, createHash } from "node:crypto";

import { adminAuth } from "./admin";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const noStore = { "Cache-Control": "no-store" };

export function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: noStore });
}

/** Runs a handler and turns failures into codes without leaking details. */
export async function handle(work: () => Promise<Response>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HttpError)
      return reply({ error: error.code }, error.status);
    console.error(
      "request-failed",
      error instanceof Error ? error.message : "unknown",
    );
    return reply({ error: "server-error" }, 500);
  }
}

/** Returns the signed-in owner. IDs in request bodies are never trusted. */
export async function requireUser(request: Request) {
  const token = /^Bearer (\S+)$/.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  if (!token) throw new HttpError(401, "sign-in-required");
  try {
    return (await adminAuth().verifyIdToken(token)).uid;
  } catch {
    throw new HttpError(401, "sign-in-required");
  }
}

export function requireCronSecret(request: Request) {
  const expected = process.env.CRON_SECRET;
  if (!expected) throw new HttpError(503, "not-configured");
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (
    !timingSafeEqual(
      digest(request.headers.get("authorization") ?? ""),
      digest(`Bearer ${expected}`),
    )
  )
    throw new HttpError(401, "unauthorized");
}

export async function jsonBody(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new HttpError(400, "invalid-request");
  return body as Record<string, unknown>;
}

/** Public address. Containers cannot infer it reliably from the request. */
export function appOrigin(request: Request) {
  return new URL(process.env.APP_ORIGIN || request.url).origin;
}

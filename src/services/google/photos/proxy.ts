// These routes are stateless Google capability proxies: the bearer grants only
// Google Photos access. They never read Keepl data or persist credentials.
export function proxyError(status: number) {
  return Response.json(
    {
      error:
        status === 401 || status === 403
          ? "permission-required"
          : status === 404 || status === 410
            ? "media-unavailable"
            : "photos-request-failed",
    },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export function bearer(request: Request) {
  if (new URL(request.url).searchParams.has("accessToken")) return null;
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return null;
  return (
    /^Bearer ([A-Za-z0-9._~+\/-]+=*)$/.exec(
      request.headers.get("authorization") ?? "",
    )?.[1] ?? null
  );
}

export function validSessionId(value: string) {
  return /^[A-Za-z0-9_-]{1,512}$/.test(value);
}

const UPSTREAM_TIMEOUT_MS = 30_000;
const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const ALLOWED_MEDIA_HOSTS = [
  /^lh[0-9]+\.googleusercontent\.com$/,
  /^video-downloads\.googleusercontent\.com$/,
];

export function isAllowedGooglePhotosMediaUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 8192) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      ALLOWED_MEDIA_HOSTS.some((pattern) => pattern.test(url.hostname)) &&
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

function limitStreamSize(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
) {
  if (!body) return null;
  let total = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > maxBytes) {
          controller.error(new Error("media-too-large"));
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
}

export async function proxyPhotos(
  request: Request,
  url: string | URL,
  init: RequestInit = {},
  media = false,
) {
  const token = bearer(request);
  if (!token) return proxyError(401);
  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
    };
    if (!media) {
      headers["Content-Type"] = "application/json";
    }
    const response = await fetch(url, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers,
    });
    if (!response.ok)
      return proxyError(
        [400, 401, 403, 404, 410, 429].includes(response.status)
          ? response.status
          : 502,
      );
    if (media) {
      const type = response.headers.get("content-type") ?? "";
      if (!/^(image|video)\//.test(type)) return proxyError(502);
      const declaredLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(declaredLength) && declaredLength > MAX_MEDIA_BYTES) {
        return proxyError(413);
      }
      return new Response(limitStreamSize(response.body, MAX_MEDIA_BYTES), {
        headers: {
          "Cache-Control": "no-store",
          "Content-Type": type,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (response.status === 204)
      return new Response(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      });
    return Response.json(await response.json(), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return proxyError(502);
  }
}

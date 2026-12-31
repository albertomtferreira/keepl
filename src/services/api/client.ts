"use client";

import { auth } from "@/lib/firebase/client";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
  ) {
    super(code);
  }
}

/** Calls Keepl's own server as the signed-in account. */
export async function apiFetch(path: string, init: RequestInit = {}) {
  const user = auth.currentUser;
  if (!user) throw new ApiError("sign-in-required", 401);
  const token = await user.getIdToken();
  const response = await fetch(path, {
    ...init,
    cache: "no-store",
    headers: { ...init.headers, Authorization: `Bearer ${token}` },
  });
  if (auth.currentUser?.uid !== user.uid)
    throw new ApiError("sign-in-required", 401);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      error?: string;
    };
    throw new ApiError(body.error ?? "server-error", response.status);
  }
  return response;
}

export async function apiJson<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await apiFetch(path, {
    method,
    ...(body === undefined
      ? {}
      : {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
  return (await response.json()) as T;
}

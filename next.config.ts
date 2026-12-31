import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  fallbacks: {
    document: "/offline",
  },
  workboxOptions: {
    runtimeCaching: [
      // Only immutable, same-origin assets may enter a runtime cache. Documents,
      // RSC payloads, provider media and Firebase responses remain network-only.
      {
        urlPattern: ({ url, sameOrigin }) =>
          sameOrigin && url.pathname.startsWith("/_next/static/"),
        handler: "CacheFirst",
        options: {
          cacheName: "keepl-static-v1",
          expiration: { maxEntries: 128, maxAgeSeconds: 2592000 },
        },
      },
      { urlPattern: /.*/, handler: "NetworkOnly", options: {} },
    ],
  },
  cacheStartUrl: false,
  dynamicStartUrl: false,
  register: true,
});

const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const isEmulatorOrDev =
  process.env.NODE_ENV === "development" ||
  process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === "true";

// The service worker re-fetches page requests, so scripts and images it handles
// must also be allowed by connect-src, not only script-src and img-src.
const cspDirectives = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""} https://apis.google.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com",
  "font-src 'self' data:",
  `connect-src 'self' https://apis.google.com https://*.googleusercontent.com https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://oauth2.googleapis.com${isEmulatorOrDev ? " http://127.0.0.1:8080 http://127.0.0.1:9099 ws://127.0.0.1:* http://localhost:8080 http://localhost:9099" : ""}`,
  `frame-src 'self' https://*.firebaseapp.com https://accounts.google.com${isEmulatorOrDev ? " http://127.0.0.1:9099 http://localhost:9099" : ""}`,
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: cspDirectives },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
  ...(isEmulatorOrDev
    ? []
    : [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ]),
];

const nextConfig: NextConfig = {
  distDir:
    process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === "true"
      ? ".next-test"
      : ".next",
  // Set only by the Cloud Run image; Vercel uses its own output.
  ...(process.env.NEXT_OUTPUT === "standalone"
    ? { output: "standalone" as const }
    : {}),
  reactCompiler: true,
  ...(allowedDevOrigins.length ? { allowedDevOrigins } : {}),
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/manifest.json",
        destination: "/manifest.webmanifest",
        permanent: true,
      },
    ];
  },
};

export default withPWA(nextConfig);

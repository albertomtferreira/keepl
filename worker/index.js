// Retire caches created by earlier broad next-pwa policies on worker upgrade.
const retiredCaches = new Set([
  "start-url",
  "google-fonts-webfonts",
  "google-fonts-stylesheets",
  "static-font-assets",
  "static-image-assets",
  "next-static-js-assets",
  "next-image",
  "static-audio-assets",
  "static-video-assets",
  "static-js-assets",
  "static-style-assets",
  "next-data",
  "static-data-assets",
  "apis",
  "pages-rsc-prefetch",
  "pages-rsc",
  "pages",
  "cross-origin",
]);
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => retiredCaches.has(name))
            .map((name) => caches.delete(name)),
        ),
      ),
  );
});

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Browsers require a visible notification for every push, even a bad one.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "Keepl", {
      body: message.body || "",
      icon: "/icon-192.png",
      // Android draws only the shape of this one, so it must be transparent.
      badge: "/badge-96.png",
      tag: message.tag || "keepl",
      data: { url: message.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let target = new URL("/notifications", self.location.origin);
  try {
    const url = new URL(
      event.notification.data?.url ?? "/notifications",
      self.location.origin,
    );
    if (url.origin === self.location.origin) target = url;
  } catch {
    // Keep the inbox as the destination.
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const open = windows.find(
        (client) => new URL(client.url).origin === self.location.origin,
      );
      if (open) {
        try {
          await open.focus();
          if (await open.navigate(target.href)) return;
        } catch {
          // Pages this worker does not control cannot be moved; open a new one.
        }
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});

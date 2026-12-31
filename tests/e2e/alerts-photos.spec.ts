import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { addPerson, signIn } from "./helpers";

const documents =
  "http://127.0.0.1:8080/v1/projects/demo-keepl/databases/(default)/documents";
const owner = { Authorization: "Bearer owner" };

test("inbox, bell and dark theme", async ({ page }) => {
  const name = `alerts-${Date.now()}`;
  await page.goto("/login");
  await signIn(page, name);
  const accounts = await (
    await page.request.post(
      "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-keepl/accounts:query",
      { headers: owner, data: {} },
    )
  ).json();
  const uid = accounts.userInfo.find(
    (user: { email?: string }) => user.email === `${name}@example.test`,
  ).localId;
  const created = await page.request.post(
    `${documents}/notifications?documentId=${name}`,
    {
      headers: owner,
      data: {
        fields: {
          ownerId: { stringValue: uid },
          title: { stringValue: "Ana · Birthday" },
          body: { stringValue: "Today" },
          url: { stringValue: "/upcoming" },
          read: { booleanValue: false },
          createdAt: { timestampValue: new Date().toISOString() },
        },
      },
    },
  );
  expect(created.ok()).toBe(true);
  await page
    .getByRole("button", { name: "Notifications, 1 unread", exact: true })
    .click();
  await page.getByRole("link", { name: /Ana · Birthday/ }).click();
  await expect(page).toHaveURL(/\/upcoming$/);
  await expect(
    page.getByRole("button", { name: "Notifications", exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Account menu", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Dark", exact: true }).click();
  for (const route of ["/home", "/people/new", "/settings", "/notifications"]) {
    await page.goto(route);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("h1").first()).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.map(({ id, nodes }) => [
        id,
        nodes[0].html,
        nodes[0].any[0]?.message,
      ]),
      route,
    ).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      `${route} scrolls sideways`,
    ).toBe(true);
  }
  await page
    .getByRole("button", { name: "Delete notification: Ana · Birthday" })
    .click();
  await expect(page.getByText("No notifications yet.")).toBeVisible();
});

test("the service worker shows a pushed reminder", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "Only Chromium can simulate a push.");
  await context.grantPermissions(["notifications"], {
    origin: "http://127.0.0.1:3100",
  });
  const client = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) =>
    client.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
      const active = versions.find((item) => item.status === "activated");
      if (active) resolve(active.registrationId);
    }),
  );
  await client.send("BackgroundService.startObserving", {
    service: "pushMessaging",
  });
  await client.send("BackgroundService.setRecording", {
    service: "pushMessaging",
    shouldRecord: true,
  });
  await client.send("ServiceWorker.enable");
  await page.goto("/login");
  const registrationId = await registration;
  const shown = async (data: string, tag: string) => {
    // Chrome forgets a notification that is listed while it is being shown, so
    // wait until the worker has finished instead of polling.
    const completed = new Promise<void>((resolve) =>
      client.on(
        "BackgroundService.backgroundServiceEventReceived",
        ({ backgroundServiceEvent: { eventName } }) => {
          if (eventName === "Push event completed") resolve();
        },
      ),
    );
    await client.send("ServiceWorker.deliverPushMessage", {
      origin: "http://127.0.0.1:3100",
      registrationId,
      data,
    });
    await completed;
    return page.evaluate(async (wanted) => {
      const ready = await navigator.serviceWorker.ready;
      const notifications = await ready.getNotifications({ tag: wanted });
      return notifications.map(({ title }) => title);
    }, tag);
  };
  expect(
    await shown(
      JSON.stringify({ title: "Ana", body: "Today", url: "/", tag: "one" }),
      "one",
    ),
  ).toEqual(["Ana"]);
  expect(await shown("not json", "keepl")).toEqual(["Keepl"]);
});

test.describe("photos", () => {
  test.use({ serviceWorkers: "block" });
  test("picked photos are copied, shown, exported and restored", async ({
    page,
    context,
  }) => {
    const image = readFileSync("public/icon-192.png");
    await context.route("https://photos.google.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "picker" }),
    );
    const api = "**/api/google/photos";
    await context.route(`${api}/connection`, (route) =>
      route.fulfill({ json: { state: "connected" } }),
    );
    await context.route(`${api}/picker/sessions`, (route) =>
      route.fulfill({
        json: { id: "s1", pickerUri: "https://photos.google.com/picker/s1" },
      }),
    );
    await context.route(`${api}/picker/sessions/s1`, (route) =>
      route.fulfill({
        json: { id: "s1", pickerUri: "", mediaItemsSet: true },
      }),
    );
    await context.route(`${api}/picker/media-items**`, (route) =>
      route.fulfill({
        json: {
          mediaItems: ["good", "broken"].map((id) => ({
            id,
            mediaFile: {
              baseUrl: `https://lh3.googleusercontent.com/${id}`,
              filename: `${id}.png`,
            },
          })),
        },
      }),
    );
    // Only Google's side is simulated: the copy goes through Keepl's real API.
    await context.route(`${api}/import`, async (route) => {
      const { mediaUrl, photoId } = route.request().postDataJSON();
      if (mediaUrl.endsWith("broken"))
        return route.fulfill({ status: 502, json: { error: "x" } });
      const saved = await fetch(`http://127.0.0.1:3100/api/photos/${photoId}`, {
        method: "PUT",
        headers: {
          Authorization: route.request().headers().authorization,
        },
        body: image,
      });
      return route.fulfill({ status: saved.status, json: { photoId } });
    });

    await page.goto("/login");
    await signIn(page, `photos-${Date.now()}`);
    await addPerson(page, "Ana");
    await page.goto("/memories/new");
    await page.getByLabel("Title", { exact: true }).fill("Trip");
    await page.getByLabel("Ana", { exact: true }).check();
    await page.getByLabel("Start date", { exact: true }).fill("2026-08-09");
    await page.getByRole("button", { name: "Open picker" }).click();
    await expect(
      page.getByText("Photos not saved: 1. Pick them again to retry."),
    ).toBeVisible();
    await expect(page.getByRole("img", { name: "good.png" })).toBeVisible();
    await page.getByRole("button", { name: /save memory/i }).click();
    await expect(page).toHaveURL(/\/memories\/[0-9a-f-]{36}$/);
    const loaded = () =>
      page
        .getByRole("img", { name: "good.png" })
        .first()
        .evaluate((node: HTMLImageElement) => node.naturalWidth);
    await expect.poll(loaded).toBe(192);
    // The copy must still be there after a reload, which used to lose access.
    await page.reload();
    await expect.poll(loaded).toBe(192);

    await page.goto("/export");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download JSON" }).click();
    const file = readFileSync(await (await download).path(), "utf8");
    const files = Object.values(JSON.parse(file).photoFiles);
    expect(files).toEqual([image.toString("base64")]);

    await page.goto("/login");
    await context.clearCookies();
    await page.evaluate(() =>
      indexedDB.deleteDatabase("firebaseLocalStorageDb"),
    );
    await page.goto("/login");
    await signIn(page, `restore-${Date.now()}`);
    await page.goto("/export");
    await page.locator('input[type="file"]').setInputFiles({
      name: "keepl.json",
      mimeType: "application/json",
      buffer: Buffer.from(file),
    });
    await page.getByRole("button", { name: "Import selected" }).click();
    await expect(page.getByText("Selected records imported.")).toBeVisible();
    await page.goto("/memories");
    await page.getByRole("link", { name: /Trip/ }).first().click();
    await expect.poll(loaded).toBe(192);
  });
});

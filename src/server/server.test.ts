import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { beforeEach, describe, it } from "node:test";
import {
  generateRequestDetails,
  generateVAPIDKeys,
  sendNotification,
} from "web-push";

import {
  defaultReminderSettings,
  type ReminderSettings,
} from "@/features/important-dates/reminder-settings";
import type { UpcomingItem } from "@/features/important-dates/upcoming-items";
import type { Person } from "@/types";
import {
  beginConsent,
  isAllowedGooglePhotosMediaUrl,
  readConsentState,
  seal,
  unseal,
} from "./google-photos";
import { appOrigin, requireCronSecret } from "./http";
import { imageType, readLimited, validPhotoId } from "./photo-store";
import { isAllowedPushEndpoint, pushOptions } from "./push";
import { dueBetween, wallClock } from "./reminders";

beforeEach(() => {
  process.env.GOOGLE_OAUTH_CLIENT_ID = "client";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret";
  process.env.TOKEN_ENCRYPTION_KEY = "k".repeat(32);
  process.env.CRON_SECRET = "cron";
});

describe("stored Google credentials", () => {
  it("are unreadable for another account or after tampering", () => {
    const sealed = seal("token", "refresh:alice");
    assert.ok(!sealed.includes("token"));
    assert.equal(unseal(sealed, "refresh:alice"), "token");
    assert.throws(() => unseal(sealed, "refresh:bob"));
    const bytes = Buffer.from(sealed, "base64url");
    bytes[bytes.length - 1] ^= 1;
    assert.throws(() => unseal(bytes.toString("base64url"), "refresh:alice"));
  });

  it("accepts Google's answer only with the matching browser cookie", () => {
    const { url, cookie } = beginConsent("alice", "https://keepl.test", true);
    const params = new URL(url).searchParams;
    assert.equal(params.get("access_type"), "offline");
    assert.equal(
      params.get("redirect_uri"),
      "https://keepl.test/api/google/photos/callback",
    );
    const saved = readConsentState(cookie, params.get("state"));
    assert.equal(saved?.ownerId, "alice");
    assert.equal(saved?.popup, true);
    assert.equal(readConsentState(cookie, "other"), null);
    assert.equal(readConsentState(cookie, null), null);
    assert.equal(readConsentState(undefined, params.get("state")), null);
  });
});

describe("addresses the server will call", () => {
  it("allows only Google Photos media", () => {
    assert.ok(
      isAllowedGooglePhotosMediaUrl("https://lh3.googleusercontent.com/a/b"),
    );
    for (const url of [
      "http://lh3.googleusercontent.com/a",
      "https://lh3.googleusercontent.com.evil.test/a",
      "https://user@lh3.googleusercontent.com/a",
      "https://lh3.googleusercontent.com:8443/a",
      "https://lh3.googleusercontent.com/a?next=x",
      "https://169.254.169.254/",
      42,
    ])
      assert.ok(!isAllowedGooglePhotosMediaUrl(url), String(url));
  });

  it("allows only real push services", () => {
    for (const url of [
      "https://fcm.googleapis.com/fcm/send/x",
      "https://web.push.apple.com/x",
      "https://updates.push.services.mozilla.com/wpush/v2/x",
    ])
      assert.ok(isAllowedPushEndpoint(url), url);
    for (const url of [
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com.evil.test/x",
      "https://metadata.google.internal/x",
      "https://localhost/x",
    ])
      assert.ok(!isAllowedPushEndpoint(url), url);
  });
});

it("builds an encrypted, signed push request with the real library", () => {
  // A wrong import would only fail in production, where errors are per device.
  assert.equal(typeof sendNotification, "function");
  const keys = generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  const device = createECDH("prime256v1");
  const request = generateRequestDetails(
    {
      endpoint: "https://web.push.apple.com/x",
      keys: {
        p256dh: device.generateKeys("base64url"),
        auth: randomBytes(16).toString("base64url"),
      },
    },
    "private text",
    pushOptions(),
  );
  assert.equal(request.method, "POST");
  assert.match(String(request.headers?.Authorization), /^vapid t=/);
  assert.ok(!request.body?.includes("private text"));
});

describe("request checks", () => {
  it("runs reminders only with the scheduler's secret", () => {
    const request = (authorization?: string) =>
      new Request("https://keepl.test", {
        headers: authorization ? { authorization } : {},
      });
    assert.doesNotThrow(() => requireCronSecret(request("Bearer cron")));
    assert.throws(() => requireCronSecret(request("Bearer wrong")));
    assert.throws(() => requireCronSecret(request()));
    delete process.env.CRON_SECRET;
    assert.throws(() => requireCronSecret(request("Bearer undefined")));
  });

  it("uses the configured public address behind a proxy", () => {
    process.env.APP_ORIGIN = "https://keepl.test";
    assert.equal(
      appOrigin(new Request("http://0.0.0.0:8080/x")),
      "https://keepl.test",
    );
    delete process.env.APP_ORIGIN;
  });
});

describe("photo files", () => {
  it("recognises images by content and rejects anything else", () => {
    assert.equal(imageType(Buffer.from([0xff, 0xd8, 0xff, 0])), "image/jpeg");
    assert.equal(
      imageType(Buffer.from("\x89PNG\r\n\x1a\n", "latin1")),
      "image/png",
    );
    assert.equal(imageType(Buffer.from("<svg onload=alert(1)>")), null);
    assert.equal(imageType(Buffer.alloc(0)), null);
  });

  it("stops reading oversized files", async () => {
    const stream = (size: number) => new Blob([new Uint8Array(size)]).stream();
    assert.equal((await readLimited(stream(10), 10)).length, 10);
    await assert.rejects(readLimited(stream(11), 10), /photo-too-large/);
  });

  it("rejects IDs that could escape the owner's folder", () => {
    assert.ok(validPhotoId("11111111-1111-4111-8111-111111111111"));
    assert.ok(!validPhotoId("../bob/photos/1"));
  });
});

describe("reminder timing", () => {
  const item = (daysUntil: number): UpcomingItem => ({
    id: "birthday",
    title: "Birthday",
    kind: "birthday",
    dateLabel: "1 Jan",
    person: { id: "p", displayName: "Ana" } as Person,
    daysUntil,
    group: "today",
  });
  const settings: ReminderSettings = defaultReminderSettings;
  const due = (from: Date, to: Date) =>
    dueBetween(() => [item(0)], settings, from, to);

  it("reads the owner's clock, including summer time", () => {
    const local = wallClock(new Date("2026-07-01T07:00:00Z"), "Europe/Lisbon");
    assert.equal(local.getHours(), 8);
    const winter = wallClock(new Date("2026-12-01T08:00:00Z"), "Europe/Lisbon");
    assert.equal(winter.getHours(), 8);
    assert.equal(
      wallClock(new Date("2026-07-01T07:00:00Z"), "Not/AZone").getHours(),
      7,
    );
  });

  it("fires once: after the previous run, up to and including now", () => {
    const at = (hour: number, minute: number) =>
      new Date(2026, 5, 1, hour, minute);
    assert.equal(due(at(7, 45), at(8, 0)).length, 1);
    assert.equal(due(at(8, 0), at(8, 15)).length, 0);
    assert.equal(due(at(7, 30), at(7, 45)).length, 0);
  });

  it("catches a reminder missed across midnight", () => {
    const found = due(new Date(2026, 5, 1, 7), new Date(2026, 5, 2, 1));
    assert.equal(found.length, 1);
    assert.equal(found[0].day.getDate(), 1);
  });

  it("ignores disabled rules and other days", () => {
    const from = new Date(2026, 5, 1, 7);
    const to = new Date(2026, 5, 1, 9);
    assert.equal(dueBetween(() => [item(7)], settings, from, to).length, 0);
  });
});

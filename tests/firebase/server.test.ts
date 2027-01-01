import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";
import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import { getBytes, ref, uploadBytes } from "firebase/storage";
import { Timestamp } from "firebase-admin/firestore";

import { defaultReminderSettings } from "../../src/features/important-dates/reminder-settings";
import { adminDb } from "../../src/server/admin";
import {
  accessToken,
  finishConsent,
  googlePhotosPickerScope,
  isConnected,
} from "../../src/server/google-photos";
import {
  readPhoto,
  removeUnusedPhotos,
  storePhoto,
} from "../../src/server/photo-store";
import {
  removeSubscription,
  saveSubscription,
  type PushSender,
} from "../../src/server/push";
import { runReminders } from "../../src/server/reminders";

let env: RulesTestEnvironment;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-keepl",
    firestore: {
      host: "127.0.0.1",
      port: 8080,
      rules: readFileSync("firestore.rules", "utf8"),
    },
    storage: {
      host: "127.0.0.1",
      port: 9199,
      rules: readFileSync("storage.rules", "utf8"),
    },
  });
  process.env.GOOGLE_OAUTH_CLIENT_ID = "client";
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = "secret";
  process.env.TOKEN_ENCRYPTION_KEY = "k".repeat(32);
});
beforeEach(() => env.clearFirestore());
after(() => env.cleanup());

const device = (name: string) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: { p256dh: "abc", auth: "def" },
});

async function seedBirthday(ownerId: string) {
  await adminDb().collection("users").doc(ownerId).set({
    ownerId,
    timezone: "Europe/Lisbon",
    locale: "pt",
    reminderSettings: defaultReminderSettings,
  });
  await adminDb()
    .collection("people")
    .doc(`${ownerId}-ana`)
    .set({
      ownerId,
      displayName: "Ana",
      birthday: { precision: "month-day", month: 7, day: 1 },
    });
}

it("sends a due birthday once, in the owner's time and language", async () => {
  await seedBirthday("alice");
  await saveSubscription("alice", device("phone"));
  const run = (iso: string, send: PushSender) =>
    runReminders(new Date(iso), send);
  const setLast = (iso: string) =>
    adminDb()
      .collection("reminderRuns")
      .doc("alice")
      .set({ lastRunAt: Timestamp.fromDate(new Date(iso)) });
  const payloads: string[] = [];
  const send: PushSender = async (_, payload) => payloads.push(payload);

  await setLast("2027-07-01T06:30:00Z");
  await run("2027-07-01T06:45:00Z", send);
  assert.equal(payloads.length, 0, "07:45 in Lisbon is too early");
  await run("2027-07-01T07:00:00Z", send);
  assert.equal(payloads.length, 1);
  const message = JSON.parse(payloads[0]);
  assert.match(message.title, /^Ana · /);
  assert.match(message.body, /^Hoje/);
  assert.equal(message.url, "/people/alice-ana");

  // A repeated or overlapping run must not alert twice.
  await setLast("2027-07-01T06:45:00Z");
  await run("2027-07-01T07:00:00Z", send);
  assert.equal(payloads.length, 1);
  assert.equal((await adminDb().collection("notifications").get()).size, 1);
});

it("sends a New Year's Day birthday through a night of regular runs", async () => {
  const [, second] = defaultReminderSettings.birthday;
  await adminDb()
    .collection("users")
    .doc("alice")
    .set({
      ownerId: "alice",
      timezone: "Europe/London",
      reminderSettings: {
        ...defaultReminderSettings,
        birthday: [{ enabled: true, daysBefore: 0, time: "07:45" }, second],
      },
    });
  await adminDb()
    .collection("people")
    .doc("test")
    .set({
      ownerId: "alice",
      displayName: "Test",
      birthday: { precision: "month-day", month: 1, day: 1 },
    });
  await saveSubscription("alice", device("phone"));
  const start = Date.parse("2026-12-31T23:00:00Z");
  await adminDb()
    .collection("reminderRuns")
    .doc("alice")
    .set({ lastRunAt: Timestamp.fromMillis(start) });
  const sentAt: string[] = [];
  for (let run = 1; run <= 40; run += 1) {
    const now = new Date(start + run * 15 * 60_000);
    await runReminders(now, async () => sentAt.push(now.toISOString()));
  }
  assert.deepEqual(sentAt, ["2027-01-01T07:45:00.000Z"]);
});

it("moves a device between accounts and drops dead devices", async () => {
  await seedBirthday("alice");
  await saveSubscription("alice", device("shared"));
  await saveSubscription("bob", device("shared"));
  await removeSubscription("alice", device("shared").endpoint);
  const devices = await adminDb().collection("pushSubscriptions").get();
  assert.deepEqual(
    devices.docs.map((entry) => entry.get("ownerId")),
    ["bob"],
    "alice cannot remove bob's device",
  );

  await saveSubscription("alice", device("dead"));
  await adminDb()
    .collection("reminderRuns")
    .doc("alice")
    .set({ lastRunAt: Timestamp.fromDate(new Date("2027-07-01T06:45:00Z")) });
  await runReminders(new Date("2027-07-01T07:00:00Z"), async () => {
    throw Object.assign(new Error("gone"), { statusCode: 410 });
  });
  const left = await adminDb().collection("pushSubscriptions").get();
  assert.deepEqual(
    left.docs.map((entry) => entry.get("ownerId")),
    ["bob"],
  );
});

it("keeps notifications owner-only and server collections closed", async () => {
  const admin = adminDb();
  const note = {
    ownerId: "alice",
    title: "Hi",
    body: "",
    url: "/",
    read: false,
  };
  await admin.collection("notifications").doc("n").set(note);
  for (const name of [
    "pushSubscriptions",
    "googlePhotosConnections",
    "reminderRuns",
  ])
    await admin.collection(name).doc("alice").set({ ownerId: "alice" });
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();

  await assertSucceeds(
    getDocs(
      query(
        collection(alice, "notifications"),
        where("ownerId", "==", "alice"),
      ),
    ),
  );
  await assertFails(getDoc(doc(bob, "notifications/n")));
  await assertFails(updateDoc(doc(bob, "notifications/n"), { read: true }));
  await assertFails(deleteDoc(doc(bob, "notifications/n")));
  await assertFails(updateDoc(doc(alice, "notifications/n"), { title: "x" }));
  await assertFails(setDoc(doc(alice, "notifications/new"), note));
  await assertSucceeds(
    updateDoc(doc(alice, "notifications/n"), { read: true }),
  );
  await assertSucceeds(deleteDoc(doc(alice, "notifications/n")));
  for (const name of [
    "pushSubscriptions",
    "googlePhotosConnections",
    "reminderRuns",
  ]) {
    await assertFails(getDoc(doc(alice, `${name}/alice`)));
    await assertFails(
      setDoc(doc(alice, `${name}/alice`), { ownerId: "alice" }),
    );
  }
});

it("accepts valid reminder settings on the profile only", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const now = new Date();
  const profile = {
    ownerId: "alice",
    email: "alice@example.test",
    displayName: "Alice",
    photoURL: "",
    createdAt: now,
    updatedAt: now,
  };
  const target = doc(alice, "users/alice");
  await assertSucceeds(
    setDoc(target, { ...profile, reminderSettings: defaultReminderSettings }),
  );
  for (const reminderSettings of [
    "x",
    {},
    { ...defaultReminderSettings, extra: [] },
    { ...defaultReminderSettings, birthday: [] },
    {
      ...defaultReminderSettings,
      birthday: [
        { enabled: true, daysBefore: 2, time: "08:00" },
        { enabled: true, daysBefore: 1, time: "99:00" },
      ],
    },
  ])
    await assertFails(updateDoc(target, { reminderSettings }));
});

it("keeps photo copies private and removes only unused ones", async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const [kept, released, recent] = [1, 2, 3].map(() => crypto.randomUUID());
  const owner = `alice-${Date.now()}`;
  for (const id of [kept, released, recent]) await storePhoto(owner, id, jpeg);
  await storePhoto(owner, kept, Buffer.concat([jpeg, jpeg]));
  const saved = await readPhoto(owner, kept);
  assert.deepEqual(saved.bytes, jpeg, "a retry keeps the first copy");
  assert.equal(saved.contentType, "image/jpeg");
  await assert.rejects(readPhoto("bob", kept), /photo-not-found/);
  await assert.rejects(
    storePhoto(owner, crypto.randomUUID(), Buffer.from("<html>")),
    /unsupported-photo/,
  );

  const storage = env.authenticatedContext(owner).storage();
  const path = ref(storage as never, `users/${owner}/photos/${kept}`);
  await assertFails(getBytes(path));
  await assertFails(uploadBytes(path, jpeg));

  await adminDb()
    .collection("memories")
    .add({ ownerId: owner, photos: [{ storedPhotoId: kept }] });
  assert.equal(await removeUnusedPhotos(owner, [kept, released]), 1);
  await assert.rejects(readPhoto(owner, released), /photo-not-found/);
  const tomorrow = Date.now() + 25 * 60 * 60 * 1000;
  assert.equal(await removeUnusedPhotos(owner, [], tomorrow), 1);
  await assert.rejects(readPhoto(owner, recent), /photo-not-found/);
  await readPhoto(owner, kept);
});

it("stays connected by refreshing and disconnects only when Google says so", async (t) => {
  let answer: { status: number; body: object } = {
    status: 200,
    body: {
      access_token: "access-1",
      refresh_token: "refresh-1",
      expires_in: 3600,
      scope: googlePhotosPickerScope,
    },
  };
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(answer.body, { status: answer.status }),
  );
  await finishConsent("alice", "code", "https://keepl.test");
  const stored = JSON.stringify(
    (
      await adminDb().collection("googlePhotosConnections").doc("alice").get()
    ).data(),
  );
  assert.ok(!stored.includes("access-1") && !stored.includes("refresh-1"));
  assert.equal(await accessToken("alice"), "access-1");
  answer = {
    status: 200,
    body: { access_token: "access-2", expires_in: 3600 },
  };
  assert.equal(await accessToken("alice", true), "access-2");
  answer = { status: 503, body: {} };
  await assert.rejects(accessToken("alice", true), /photos-request-failed/);
  assert.equal(await isConnected("alice"), true);
  answer = { status: 400, body: { error: "invalid_grant" } };
  await assert.rejects(accessToken("alice", true), /permission-required/);
  assert.equal(await isConnected("alice"), false);
});

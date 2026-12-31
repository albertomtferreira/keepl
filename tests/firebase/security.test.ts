import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  orderBy,
  limit,
  setDoc,
  updateDoc,
  where,
  Timestamp,
  writeBatch,
  runTransaction,
} from "firebase/firestore";
import {
  OwnedFirestoreRepository,
  LOCAL_INDEX_LIMIT,
} from "../../src/repositories/base-repository";
import type { Person } from "../../src/types";
import { fieldLimits } from "../../src/lib/field-limits";

import { commitImportChunk } from "../../src/services/import/import-data";
import { searchLocalRecords } from "../../src/lib/search/local-search";
import { commitContactReview } from "../../src/services/google/contacts/write";
import { contactFields } from "../../src/services/google/contacts/model";

let env: RulesTestEnvironment;
const collections = [
  "people",
  "groups",
  "relationships",
  "importantDates",
  "personNotes",
  "memories",
  "interactions",
  "reminders",
];
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-keepl",
    firestore: {
      host: "127.0.0.1",
      port: 8080,
      rules: readFileSync("firestore.rules", "utf8"),
    },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
});
after(async () => {
  await env.cleanup();
});

it("Contacts transactions are retry-safe, preserve unselected fields and reject stale previews", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const access = {
    ownerId: "alice",
    accountId: "google",
    accessToken: "unused",
    expiresAt: Date.now() + 10000,
  };
  const contact = {
    resourceName: "people/c1",
    values: {
      displayName: "Google name",
      firstName: "Google",
      emails: [{ value: "a@example.com" }],
    },
  };
  const create = { contact, target: null, fields: [...contactFields] };
  const id = await commitContactReview(
    access,
    create,
    alice as never,
    () => {},
  );
  await commitContactReview(access, create, alice as never, () => {});
  assert.equal(
    (
      await getDocs(
        query(collection(alice, "people"), where("ownerId", "==", "alice")),
      )
    ).size,
    1,
  );
  const ref = doc(alice, "people", id);
  await updateDoc(ref, {
    displayName: "Local name",
    nickname: "Private nickname",
  });
  const target = { id, ...(await getDoc(ref)).data() } as Person;
  await commitContactReview(
    access,
    {
      contact: {
        ...contact,
        values: { displayName: "New Google name", firstName: "Updated" },
      },
      target,
      fields: ["firstName"],
    },
    alice as never,
    () => {},
  );
  const saved = (await getDoc(ref)).data()!;
  assert.equal(saved.displayName, "Local name");
  assert.equal(saved.firstName, "Updated");
  assert.equal(saved.nickname, "Private nickname");
  await assert.rejects(
    commitContactReview(
      access,
      { contact, target, fields: ["displayName"] },
      alice as never,
      () => {},
    ),
  );
  const bob = env.authenticatedContext("bob").firestore();
  await assert.rejects(
    commitContactReview(
      { ...access, ownerId: "bob" },
      {
        contact,
        target: { ...target, ownerId: "bob" },
        fields: ["displayName"],
      },
      bob as never,
      () => {},
    ),
  );
  await assertFails(getDoc(doc(bob, "googleContactLinks", id)));
  await assertFails(
    setDoc(doc(bob, "googleContactLinks", "forged"), {
      ownerId: "bob",
      personId: id,
    }),
  );
  await assertFails(
    setDoc(doc(alice, "googleContactLinks", "secret"), {
      ownerId: "alice",
      personId: id,
      accessToken: "secret",
    }),
  );
});

it("Contacts uniqueness claims prevent competing links and recover after person deletion", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const access = {
    ownerId: "alice",
    accountId: "google",
    accessToken: "unused",
    expiresAt: Date.now() + 10000,
  };
  const contact = {
    resourceName: "people/c2",
    values: { displayName: "Google name" },
  };
  const now = Timestamp.now();
  for (const id of ["manual1", "manual2"])
    await setDoc(doc(alice, "people", id), {
      ownerId: "alice",
      displayName: "Manual",
      source: "manual",
      createdAt: now,
      updatedAt: now,
    });
  const targets = await Promise.all(
    ["manual1", "manual2"].map(
      async (id) =>
        ({ id, ...(await getDoc(doc(alice, "people", id))).data() }) as Person,
    ),
  );
  const results = await Promise.allSettled(
    targets.map((target) =>
      commitContactReview(
        access,
        { contact, target, fields: [] },
        alice as never,
        () => {},
      ),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const winner = results.find(
    (r) => r.status === "fulfilled",
  ) as PromiseFulfilledResult<string>;
  await deleteDoc(doc(alice, "people", winner.value));
  const id = await commitContactReview(
    access,
    { contact, target: null, fields: ["displayName"] },
    alice as never,
    () => {},
  );
  assert.equal(
    (await getDoc(doc(alice, "people", id))).data()?.displayName,
    "Google name",
  );
});

function validDoc(name: string, ownerId: string) {
  const stamp = Timestamp.fromMillis(1234);
  const base = { ownerId, createdAt: stamp, updatedAt: stamp };
  switch (name) {
    case "people":
      return { ...base, displayName: "Alice", source: "manual" };
    case "groups":
      return { ...base, name: "Family" };
    case "relationships":
      return {
        ...base,
        fromPersonId: "p1",
        toPersonId: "p2",
        label: "Friend",
      };
    case "importantDates":
      return {
        ...base,
        personId: "p1",
        title: "Birthday",
        date: { month: 5, day: 10, precision: "month-day" },
        kind: "birthday",
        repeatsAnnually: true,
      };
    case "personNotes":
      return { ...base, personId: "p1", body: "Note text", pinned: false };
    case "memories":
      return { ...base, title: "Trip", peopleIds: ["p1"], startDate: stamp };
    case "interactions":
      return {
        ...base,
        personId: "p1",
        kind: "call",
        occurredAt: stamp,
      };
    case "reminders":
      return {
        ...base,
        title: "Call Alice",
        remindAt: stamp,
        status: "scheduled",
      };
    default:
      return base;
  }
}

function validUpdate(name: string) {
  switch (name) {
    case "people":
      return { displayName: "Alice Updated" };
    case "groups":
      return { name: "Close Family" };
    case "relationships":
      return { label: "Best Friend" };
    case "personNotes":
      return { body: "Updated note" };
    case "interactions":
      return { summary: "Updated summary" };
    default:
      return { title: "changed" };
  }
}

describe("deployed rule source against Firestore", () => {
  for (const name of collections)
    it(`${name}: isolates owners and rejects reassignment`, async () => {
      const alice = env.authenticatedContext("alice").firestore();
      const bob = env.authenticatedContext("bob").firestore();
      const guest = env.unauthenticatedContext().firestore();
      await assertSucceeds(
        setDoc(doc(alice, name, "a"), validDoc(name, "alice")),
      );
      for (const db of [bob, guest]) {
        await assertFails(getDoc(doc(db, name, "a")));
        await assertFails(updateDoc(doc(db, name, "a"), { ownerId: "bob" }));
        await assertFails(deleteDoc(doc(db, name, "a")));
        await assertFails(
          setDoc(doc(db, name, "forged"), validDoc(name, "alice")),
        );
      }
      await assertFails(updateDoc(doc(alice, name, "a"), { ownerId: "bob" }));
      await assertFails(
        updateDoc(doc(alice, name, "a"), {
          createdAt: Timestamp.fromMillis(9999),
        }),
      );
      await assertFails(
        updateDoc(doc(alice, name, "a"), { unknownAdminFlag: true }),
      );
      await assertFails(getDocs(collection(alice, name)));
      await assertFails(
        getDocs(query(collection(bob, name), where("ownerId", "==", "alice"))),
      );
      assert.equal(
        (
          await assertSucceeds(
            getDocs(
              query(collection(alice, name), where("ownerId", "==", "alice")),
            ),
          )
        ).size,
        1,
      );
      await assertSucceeds(updateDoc(doc(alice, name, "a"), validUpdate(name)));
      await assertSucceeds(deleteDoc(doc(alice, name, "a")));
    });
  it("protects profiles, enforces schema/size bounds, and denies unknown collections", async () => {
    const alice = env.authenticatedContext("alice").firestore();
    const bob = env.authenticatedContext("bob").firestore();
    const stamp = Timestamp.fromMillis(1234);
    await assertSucceeds(
      setDoc(doc(alice, "users", "alice"), {
        ownerId: "alice",
        uid: "alice",
        displayName: "Alice",
        locale: "en",
        createdAt: stamp,
        updatedAt: stamp,
      }),
    );
    await assertFails(getDoc(doc(bob, "users", "alice")));
    await assertFails(
      updateDoc(doc(alice, "users", "alice"), { ownerId: "bob" }),
    );
    await assertFails(
      updateDoc(doc(alice, "users", "alice"), {
        createdAt: Timestamp.fromMillis(9999),
      }),
    );
    await assertFails(
      updateDoc(doc(alice, "users", "alice"), { locale: "invalid" }),
    );
    await assertFails(
      setDoc(doc(alice, "people", "oversized"), {
        ...validDoc("people", "alice"),
        displayName: "x".repeat(201),
      }),
    );
    await assertFails(
      setDoc(doc(alice, "people", "bad-source"), {
        ...validDoc("people", "alice"),
        source: "evil",
      }),
    );
    await assertFails(
      setDoc(doc(alice, "relationships", "self"), {
        ...validDoc("relationships", "alice"),
        fromPersonId: "same",
        toPersonId: "same",
      }),
    );
    await assertFails(
      setDoc(doc(alice, "unknown", "a"), {
        ownerId: "alice",
        createdAt: stamp,
        updatedAt: stamp,
      }),
    );
  });
});

it("rules enforce exactly the limits that forms and import validate", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const lists = [
    "phoneNumbers",
    "emails",
    "socialProfiles",
    "groupIds",
    "peopleIds",
    "tags",
    "photos",
  ];
  for (const [name, fields] of Object.entries(fieldLimits)) {
    for (const [field, max] of Object.entries(fields)) {
      // Accented text also proves both sides count characters rather than bytes.
      const value = (size: number) =>
        lists.includes(field) ? Array(size).fill("é") : "é".repeat(size);
      const ref = doc(alice, name, `limit-${field}`);
      const base = validDoc(name, "alice");
      await assertSucceeds(setDoc(ref, { ...base, [field]: value(max) }));
      await assertFails(updateDoc(ref, { [field]: value(max + 1) }));
    }
  }
});

it("records saved before size limits can still be deleted and detached, but not otherwise changed", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const bob = env.authenticatedContext("bob").firestore();
  const oversized = {
    people: { firstName: "x".repeat(121), groupIds: ["g1", "g2"] },
    groups: { description: "x".repeat(1001) },
    importantDates: { notes: "x".repeat(2001) },
    memories: { location: "x".repeat(301), peopleIds: ["p1", "p2"] },
  };
  await env.withSecurityRulesDisabled(async (context) => {
    for (const [name, extra] of Object.entries(oversized))
      await setDoc(doc(context.firestore(), name, "old"), {
        ...validDoc(name, "alice"),
        ...extra,
      });
  });
  for (const [name, key] of [
    ["people", "groupIds"],
    ["memories", "peopleIds"],
  ]) {
    const ref = doc(alice, name, "old");
    const updatedAt = Timestamp.now();
    await assertFails(updateDoc(ref, { [key]: ["other"], updatedAt }));
    await assertFails(updateDoc(ref, { [key]: [], unknown: true }));
    await assertFails(updateDoc(doc(bob, name, "old"), { [key]: [] }));
    await assertSucceeds(
      updateDoc(ref, { [key]: [key === "groupIds" ? "g1" : "p1"], updatedAt }),
    );
  }
  for (const name of Object.keys(oversized)) {
    const ref = doc(alice, name, "old");
    await assertFails(updateDoc(ref, { ...validUpdate(name) }));
    await assertFails(
      updateDoc(ref, { ...validUpdate(name), deletionPending: true }),
    );
    await assertFails(
      updateDoc(doc(bob, name, "old"), { deletionPending: true }),
    );
    await assertSucceeds(updateDoc(ref, { deletionPending: true }));
    await assertSucceeds(deleteDoc(ref));
  }
});

it("real repository transactions create, retry, validate references and enforce ownership", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  const repo = new OwnedFirestoreRepository<Person>("people", alice as never);
  const input = {
    displayName: "Alice",
    firstName: "Alice",
    groupIds: [],
    source: "manual" as const,
  };
  await repo.create("alice", input, "a");
  await repo.create("alice", input, "a");
  assert.equal((await repo.list("alice")).length, 1);
  await assert.rejects(
    repo.create("alice", { ...input, displayName: "Changed" }, "a"),
  );
  await assert.rejects(repo.update("alice", "a", { groupIds: ["missing"] }));
  await setDoc(doc(alice, "groups", "g"), validDoc("groups", "alice"));
  await repo.update("alice", "a", { groupIds: ["g"] });
  const bobRepo = new OwnedFirestoreRepository<Person>(
    "people",
    env.authenticatedContext("bob").firestore() as never,
  );
  await assert.rejects(bobRepo.update("bob", "a", { displayName: "stolen" }));
  await updateDoc(doc(alice, "people", "a"), {
    deletionPending: true,
  });
  await assert.rejects(repo.update("alice", "a", { displayName: "late" }));
});

it("cursor pages preserve ties, owner scope, filters and complete bounded indexes", async () => {
  const alice = env.authenticatedContext("alice").firestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (let offset = 0; offset < LOCAL_INDEX_LIMIT + 1; offset += 400) {
      const batch = writeBatch(ctx.firestore());
      for (
        let i = offset;
        i < Math.min(offset + 400, LOCAL_INDEX_LIMIT + 1);
        i++
      )
        batch.set(doc(ctx.firestore(), "people", String(i).padStart(5, "0")), {
          ownerId: "alice",
          displayName: "Same",
          source: "manual",
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
      await batch.commit();
    }
    await setDoc(doc(ctx.firestore(), "people", "foreign"), {
      ownerId: "bob",
      displayName: "Same",
    });
  });
  const repo = new OwnedFirestoreRepository<Person>("people", alice as never);
  const first = await repo.listPage("alice", {
    limit: 50,
    orderBy: { field: "displayName" },
  });
  const second = await repo.listPage(
    "alice",
    { limit: 50, orderBy: { field: "displayName" } },
    first.cursor,
  );
  assert.equal(
    new Set([...first.records, ...second.records].map((p) => p.id)).size,
    100,
  );
  assert.equal((await repo.list("alice", { limit: 125 })).length, 125);
  await assert.rejects(repo.list("alice"), /local-index-capacity-exceeded/);
  assert.equal(
    (await repo.list("alice", { scanAll: true })).length,
    LOCAL_INDEX_LIMIT + 1,
  );
  await deleteDoc(doc(alice, "people", "02000"));
  const complete = await repo.list("alice");
  assert.equal(complete.length, LOCAL_INDEX_LIMIT);
  await updateDoc(doc(alice, "people", "01999"), {
    displayName: "BeyondFirstPage",
  });
  const results = searchLocalRecords(
    {
      people: await repo.list("alice"),
      notes: [],
      memories: [],
      importantDates: [],
      interactions: [],
      groups: [],
    },
    "BeyondFirstPage",
  );
  assert.equal(results[0]?.id, "01999");
  await assert.rejects(
    repo.listPage("alice", { limit: 101 }),
    /invalid-page-size/,
  );
});

it("real import transactions preserve timestamps and references, retry safely and abort on changed destinations", async () => {
  const db = env.authenticatedContext("alice").firestore();
  const run: Parameters<typeof commitImportChunk>[1] = (body) =>
    runTransaction(db as never, async (transaction) => {
      // Rebind references to the authenticated rules test client, preserving production transaction logic.
      await body({
        get: (ref) =>
          transaction.get(doc(db as never, ref.path) as never) as never,
        set: (ref, data) =>
          transaction.set(
            doc(db as never, ref.path) as never,
            data as never,
          ) as never,
      });
    });
  const stamp = { __type: "timestamp", milliseconds: 1234 };
  const records = [
    {
      collection: "groups" as const,
      record: {
        id: "g",
        ownerId: "alice",
        name: "Group",
        createdAt: stamp,
        updatedAt: stamp,
      },
    },
    {
      collection: "people" as const,
      record: {
        id: "p",
        ownerId: "alice",
        displayName: "Person",
        firstName: "Person",
        source: "manual",
        groupIds: ["g"],
        createdAt: stamp,
        updatedAt: stamp,
      },
    },
  ];
  await commitImportChunk(records, run);
  await commitImportChunk(records, run);
  const person = (await getDoc(doc(db, "people", "p"))).data()!;
  assert.deepEqual(person.groupIds, ["g"]);
  assert.equal(person.createdAt.toMillis(), 1234);
  await updateDoc(doc(db, "groups", "g"), { name: "Edited" });
  await assert.rejects(
    commitImportChunk(
      [
        ...records,
        { collection: "groups", record: { ...records[0].record, id: "new" } },
      ],
      run,
    ),
  );
  assert.equal((await getDoc(doc(db, "groups", "new"))).exists(), false);
  await assert.rejects(
    commitImportChunk(
      [
        {
          collection: "groups",
          record: { ...records[0].record, id: "forged", ownerId: "bob" },
        },
      ],
      run,
    ),
  );
});

it("intended profile, recent, membership and scheduled-reminder queries are owner scoped", async () => {
  const db = env.authenticatedContext("alice").firestore();
  const shapes = [
    ["interactions", "personId", "p"],
    ["importantDates", "personId", "p"],
    ["personNotes", "personId", "p"],
    ["relationships", "fromPersonId", "p"],
    ["relationships", "toPersonId", "p"],
    ["reminders", "importantDateId", "d"],
    ["memories", "peopleIds", ["p"]],
  ] as const;
  for (const [name, field, value] of shapes) {
    const base = validDoc(name, "alice");
    await setDoc(doc(db, name, field), {
      ...base,
      ...(name === "relationships" && field === "fromPersonId"
        ? { fromPersonId: "p", toPersonId: "q" }
        : name === "relationships" && field === "toPersonId"
          ? { fromPersonId: "q", toPersonId: "p" }
          : { [field]: value }),
    });
    const result = await getDocs(
      query(
        collection(db, name),
        where("ownerId", "==", "alice"),
        where(
          field,
          field === "peopleIds" ? "array-contains" : "==",
          field === "peopleIds" ? "p" : value,
        ),
      ),
    );
    assert.equal(result.size, 1);
  }
  for (const [name, field] of [
    ["memories", "startDate"],
    ["interactions", "occurredAt"],
  ]) {
    assert.equal(
      (
        await getDocs(
          query(
            collection(db, name),
            where("ownerId", "==", "alice"),
            orderBy(field, "desc"),
            limit(3),
          ),
        )
      ).size,
      1,
    );
  }
  assert.equal(
    (
      await getDocs(
        query(
          collection(db, "reminders"),
          where("ownerId", "==", "alice"),
          where("status", "==", "scheduled"),
          orderBy("remindAt"),
        ),
      )
    ).size,
    1,
  );
  await assertFails(
    getDoc(doc(env.unauthenticatedContext().firestore(), "people", "missing")),
  );
});

it("profile upsert preserves createdAt and locale writes preserve identity and reject missing/foreign profiles", async () => {
  const { UserProfilesRepository } =
    await import("../../src/repositories/users");
  const aliceDb = env.authenticatedContext("alice").firestore();
  const alice = new UserProfilesRepository(aliceDb as never);
  await alice.upsert("alice", {
    uid: "alice",
    displayName: "Authored name",
    email: "alice@example.test",
    photoURL: "",
    providerId: "google.com",
  });
  const firstProfile = (await getDoc(doc(aliceDb, "users", "alice"))).data()!;
  await alice.upsert("alice", {
    uid: "alice",
    displayName: "Authored name",
    email: "alice@example.test",
    photoURL: "",
    providerId: "google.com",
  });
  const secondProfile = (await getDoc(doc(aliceDb, "users", "alice"))).data()!;
  assert.equal(
    secondProfile.createdAt.toMillis(),
    firstProfile.createdAt.toMillis(),
  );
  for (const locale of ["pt", "fr", "es", "en"]) {
    await alice.updateLocale("alice", locale);
    const profile = (await getDoc(doc(aliceDb, "users", "alice"))).data()!;
    assert.equal(profile.locale, locale);
    assert.equal(profile.ownerId, "alice");
    assert.equal(profile.displayName, "Authored name");
  }
  const bob = new UserProfilesRepository(
    env.authenticatedContext("bob").firestore() as never,
  );
  await assert.rejects(bob.updateLocale("alice", "es"));
  await assert.rejects(bob.updateLocale("bob", "pt"));
});

it("repository updates can clear optional fields using deleteField()", async () => {
  const aliceDb = env.authenticatedContext("alice").firestore();
  const people = new OwnedFirestoreRepository<Person>(
    "people",
    aliceDb as never,
  );
  const id = await people.create("alice", {
    displayName: "Maria Silva (Mari)",
    firstName: "Maria",
    lastName: "Silva",
    nickname: "Mari",
    birthday: { year: 1990, month: 5, day: 10, precision: "full" },
    source: "manual",
  });
  await people.update("alice", id, {
    displayName: "Maria",
    lastName: deleteField(),
    nickname: deleteField(),
    birthday: deleteField(),
  });
  const updated = await people.getById("alice", id);
  assert.equal(updated?.displayName, "Maria");
  assert.equal(updated?.lastName, undefined);
  assert.equal(updated?.nickname, undefined);
  assert.equal(updated?.birthday, undefined);
});

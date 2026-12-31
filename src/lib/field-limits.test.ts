import assert from "node:assert/strict";
import test from "node:test";

import { createDateSchema } from "@/features/important-dates/validation";
import { createMemorySchema } from "@/features/memories/validation";
import { createNoteSchema } from "@/features/notes/validation";
import { createPersonSchema } from "@/features/people/person-validation";
import { createRelationshipSchema } from "@/features/relationships/validation";
import { portableExportSchema } from "@/services/import/import-schema";
import { mapGoogleContact } from "@/services/google/contacts/model";

const x = (length: number) => "x".repeat(length);

test("forms accept values at the stored limit and explain values above it", () => {
  const cases = [
    [createPersonSchema(), { firstName: "A" }, "lastName", 120],
    [
      createNoteSchema({ validationBody: "required" }),
      { body: "b", pinned: false },
      "body",
      20000,
    ],
    [
      createMemorySchema(),
      { title: "t", startDate: "2026-01-01" },
      "location",
      300,
    ],
    [
      createRelationshipSchema({
        validationPerson: "required",
        validationLabel: "required",
      }),
      { otherPersonId: "p", label: "l" },
      "notes",
      2000,
    ],
    [
      createDateSchema({
        validationTitle: "required",
        validationDate: "required",
      }),
      {
        title: "t",
        date: "2026-01-01",
        includeYear: true,
        kind: "custom",
        repeatsAnnually: true,
        reminderPreset: "none",
      },
      "title",
      200,
    ],
  ] as const;
  for (const [schema, base, field, max] of cases) {
    assert.ok(schema.safeParse({ ...base, [field]: x(max) }).success, field);
    const result = schema.safeParse({ ...base, [field]: x(max + 1) });
    assert.equal(
      result.error?.issues[0].message,
      `Use ${max} characters or fewer`,
    );
  }
});

test("a combined name over the limit and too many tags are rejected in the form", () => {
  const person = createPersonSchema().safeParse({
    firstName: x(100),
    lastName: x(100),
  });
  assert.deepEqual(person.error?.issues[0].path, ["firstName"]);
  const tags = (count: number) =>
    createMemorySchema().safeParse({
      title: "t",
      startDate: "2026-01-01",
      tags: Array.from({ length: count }, (_, i) => `tag${i}`).join(","),
    }).success;
  assert.equal(tags(50), true);
  assert.equal(tags(51), false);
});

test("import pinpoints the oversized field, while the export schema still accepts it", async () => {
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = "test-api-key";
  process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = "test.firebaseapp.com";
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "test-project";
  process.env.NEXT_PUBLIC_FIREBASE_APP_ID = "1:123:web:abc";
  const { ImportLimitError, parseKeeplImportJson } =
    await import("@/services/import/import-data");
  const stamp = { __type: "timestamp", milliseconds: 0 };
  const person = {
    id: "p",
    displayName: "A",
    source: "manual",
    createdAt: stamp,
    updatedAt: stamp,
  };
  const file = (people: unknown[]) => ({
    schema: "keepl.export",
    version: 1,
    exportedAt: "2026-01-01T00:00:00.000Z",
    collections: {
      people,
      groups: [],
      relationships: [],
      importantDates: [],
      personNotes: [],
      memories: [],
      interactions: [],
      reminders: [],
    },
  });
  const parse = (people: unknown[]) =>
    parseKeeplImportJson(JSON.stringify(file(people)));
  parse([{ ...person, firstName: x(120) }]);

  const oversized = { ...person, id: "q", firstName: x(121) };
  assert.ok(portableExportSchema.safeParse(file([oversized])).success);
  assert.throws(() => parse([person, oversized]), {
    constructor: ImportLimitError,
    collection: "people",
    record: 2,
    field: "firstName",
    max: 120,
  });
  assert.throws(
    () =>
      parse([
        { ...person, photo: { source: "external-url", description: x(1001) } },
      ]),
    { field: "photo.description", max: 1000 },
  );
});

test("oversized Google contact values are bounded so they can be saved", () => {
  const contact = mapGoogleContact({
    resourceName: "people/c1",
    names: [{ displayName: x(300), givenName: x(130), familyName: "B" }],
    emailAddresses: Array.from({ length: 25 }, (_, i) => ({
      value: `${i}@example.com`,
    })),
  });
  assert.equal(contact?.values.displayName.length, 200);
  assert.equal(contact?.values.firstName?.length, 120);
  assert.equal(contact?.values.emails?.length, 20);
});

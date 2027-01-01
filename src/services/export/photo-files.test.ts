import assert from "node:assert/strict";
import { it } from "node:test";

import "@/test/firebase-env";
import type { KeeplExportData } from "@/types";
import { importKeeplData, parseKeeplImportJson } from "../import/import-data";
import { addPhotoFiles, getExportCollections } from "./export-data";

const used = "11111111-1111-4111-8111-111111111111";
const lost = "22222222-2222-4222-8222-222222222222";
const time = { __type: "timestamp" as const, milliseconds: 0 };

function sample(): KeeplExportData {
  const collections = Object.fromEntries(
    getExportCollections().map((name) => [name, []]),
  ) as unknown as KeeplExportData["collections"];
  collections.memories = [used, lost].map((storedPhotoId, index) => ({
    id: `m${index}`,
    ownerId: "alice",
    title: "Trip",
    startDate: time,
    peopleIds: [],
    tags: [],
    photos: [{ source: "google-photos", storedPhotoId }],
    createdAt: time,
    updatedAt: time,
  })) as never;
  return {
    schema: "keepl.export",
    version: 1,
    exportedAt: "2026-12-31T00:00:00.000Z",
    collections,
  };
}

it("round-trips photo files and restores only selected records' photos", async () => {
  // Larger than the encoder's chunk, and as big as a stored photo may be.
  const bytes = new Uint8Array(10 * 1024 * 1024).map((_, i) => i % 251);
  const { data, missing } = await addPhotoFiles(sample(), async (id) => {
    if (id === lost) throw new Error("gone");
    return new Blob([bytes]);
  });
  assert.equal(missing, 1);
  assert.deepEqual(Object.keys(data.photoFiles!), [used]);

  const parsed = parseKeeplImportJson(JSON.stringify(data));
  const events: string[] = [];
  await importKeeplData(
    "bob",
    parsed,
    { memories: ["m0"] } as never,
    undefined,
    async (chunk) => {
      assert.equal(chunk[0].record.ownerId, "bob");
      events.push("records");
    },
    async (id, blob) => {
      assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), bytes);
      events.push(id);
    },
  );
  assert.deepEqual(events, [used, "records"]);

  await importKeeplData(
    "bob",
    parsed,
    { memories: ["m1"] } as never,
    undefined,
    async () => {},
    async () => assert.fail("unselected photo restored"),
  );
});

it("rejects malformed photo files and still accepts older exports", () => {
  assert.ok(parseKeeplImportJson(JSON.stringify(sample())));
  for (const photoFiles of [{ "../x": "AAAA" }, { [used]: "not base64!" }])
    assert.throws(() =>
      parseKeeplImportJson(JSON.stringify({ ...sample(), photoFiles })),
    );
});

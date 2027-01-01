import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "@/test/firebase-env";
import {
  createManualGooglePhotoReference,
  mergePhotoReferences,
  toStoredPhotoReference,
} from "@/services/google/photos";

const copyId = "11111111-1111-4111-8111-111111111111";

describe("Google Photos references", () => {
  it("creates compact manual references without uploading photo data", () => {
    assert.deepEqual(
      createManualGooglePhotoReference({
        externalId: " media-1 ",
        url: " https://photos.example/item ",
        description: " Dinner photo ",
      }),
      {
        source: "google-photos",
        externalId: "media-1",
        url: "https://photos.example/item",
        thumbnailUrl: "https://photos.example/item",
        description: "Dinner photo",
        providerStatus: "available",
      },
    );
  });

  it("keeps the private copy and never Google's expiring link", () => {
    const reference = toStoredPhotoReference(
      {
        id: "picked-1",
        createTime: "2026-08-09T12:00:00Z",
        type: "PHOTO",
        mediaFile: {
          baseUrl: "https://lh3.googleusercontent.com/base",
          filename: "memory.jpg",
          mimeType: "image/jpeg",
        },
      },
      copyId,
    );
    assert.equal(reference.storedPhotoId, copyId);
    assert.equal(reference.externalId, "picked-1");
    assert.equal(reference.description, "memory.jpg");
    assert.equal(reference.attribution, "image/jpeg");
    assert.equal(reference.capturedAt?.toMillis(), 1786276800000);
    assert.ok(!("url" in reference) && !("thumbnailUrl" in reference));
  });

  it("replaces an old link when the same photo is picked again", () => {
    const merged = mergePhotoReferences(
      [
        { source: "google-photos", externalId: "media-1", url: "https://old" },
        { source: "google-photos", externalId: "media-2" },
      ],
      [
        {
          source: "google-photos",
          externalId: "media-1",
          storedPhotoId: copyId,
        },
      ],
    );
    assert.equal(merged.length, 2);
    assert.equal(
      merged.find((photo) => photo.externalId === "media-1")?.storedPhotoId,
      copyId,
    );
  });
});

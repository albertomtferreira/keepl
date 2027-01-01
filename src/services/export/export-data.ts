import {
  groupsRepository,
  importantDatesRepository,
  interactionsRepository,
  memoriesRepository,
  peopleRepository,
  personNotesRepository,
  relationshipsRepository,
  remindersRepository,
} from "@/repositories";
import { fetchStoredPhoto } from "@/services/photos/stored-photos";
import { portableSchemas } from "@/services/import/import-schema";
import {
  keeplExportSchemaVersion,
  type KeeplExportCollection,
  type KeeplExportData,
} from "@/types";

const exportCollections = [
  "people",
  "groups",
  "relationships",
  "importantDates",
  "personNotes",
  "memories",
  "interactions",
  "reminders",
] as const satisfies readonly KeeplExportCollection[];

export async function exportKeeplData(
  ownerId: string,
): Promise<KeeplExportData> {
  const [
    people,
    groups,
    relationships,
    importantDates,
    personNotes,
    memories,
    interactions,
    reminders,
  ] = await Promise.all([
    peopleRepository.list(ownerId, { scanAll: true }),
    groupsRepository.list(ownerId, { scanAll: true }),
    relationshipsRepository.list(ownerId, { scanAll: true }),
    importantDatesRepository.list(ownerId, { scanAll: true }),
    personNotesRepository.list(ownerId, { scanAll: true }),
    memoriesRepository.list(ownerId, { scanAll: true }),
    interactionsRepository.list(ownerId, { scanAll: true }),
    remindersRepository.list(ownerId, { scanAll: true }),
  ]);

  return {
    schema: "keepl.export",
    version: keeplExportSchemaVersion,
    exportedAt: new Date().toISOString(),
    collections: {
      people: people.map((record) =>
        // Includes safe googleContact references, never credentials or derived link claims.
        portableSchemas.people.strip().parse(toExportRecord(record)),
      ),
      groups: groups.map((record) =>
        portableSchemas.groups.strip().parse(toExportRecord(record)),
      ),
      relationships: relationships.map((record) =>
        portableSchemas.relationships.strip().parse(toExportRecord(record)),
      ),
      importantDates: importantDates.map((record) =>
        portableSchemas.importantDates.strip().parse(toExportRecord(record)),
      ),
      personNotes: personNotes.map((record) =>
        portableSchemas.personNotes.strip().parse(toExportRecord(record)),
      ),
      memories: memories.map((record) =>
        portableSchemas.memories.strip().parse(toExportRecord(record)),
      ),
      interactions: interactions.map((record) =>
        portableSchemas.interactions.strip().parse(toExportRecord(record)),
      ),
      reminders: reminders.map((record) =>
        portableSchemas.reminders.strip().parse(toExportRecord(record)),
      ),
    },
  };
}

/** Adds saved photo copies. Reports how many could not be read. */
export async function addPhotoFiles(
  data: KeeplExportData,
  fetchPhoto: (photoId: string) => Promise<Blob> = fetchStoredPhoto,
): Promise<{ data: KeeplExportData; missing: number }> {
  const photoFiles: Record<string, string> = {};
  let missing = 0;
  for (const photoId of collectStoredPhotoIds(data.collections)) {
    try {
      const bytes = new Uint8Array(
        await (await fetchPhoto(photoId)).arrayBuffer(),
      );
      let text = "";
      for (let start = 0; start < bytes.length; start += 0x8000)
        text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
      photoFiles[photoId] = btoa(text);
    } catch {
      missing += 1;
    }
  }
  return { data: { ...data, photoFiles }, missing };
}

export function collectStoredPhotoIds(
  collections: Partial<KeeplExportData["collections"]>,
) {
  type Photo = { storedPhotoId?: string } | undefined;
  const photos = [
    ...(collections.memories ?? []).flatMap(
      (record) => (record.photos as Photo[] | undefined) ?? [],
    ),
    ...(collections.people ?? []).map((record) => record.photo as Photo),
  ];
  return new Set(photos.flatMap((photo) => photo?.storedPhotoId ?? []));
}

export function serializeKeeplExport(data: KeeplExportData) {
  return JSON.stringify(data, null, 2);
}

export function getExportCollections() {
  return exportCollections;
}

function toExportRecord<T extends { id: string; ownerId: string }>(record: T) {
  const { ownerId, ...portableRecord } = record;
  void ownerId;
  return serializeValue(portableRecord) as {
    id: string;
    [key: string]: unknown;
  };
}

function serializeValue(value: unknown): unknown {
  if (isTimestampLike(value)) {
    return { __type: "timestamp", milliseconds: value.toMillis() };
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map(serializeValue);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, serializeValue(entry)]),
    );
  }

  return value;
}

function isTimestampLike(value: unknown): value is { toMillis: () => number } {
  return Boolean(
    value &&
    typeof value === "object" &&
    "toMillis" in value &&
    typeof value.toMillis === "function",
  );
}

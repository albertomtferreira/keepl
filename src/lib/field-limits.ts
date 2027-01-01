/**
 * Size limits enforced by firestore.rules. Forms and import validate against the
 * same values so oversized data gets a clear message instead of a denied write.
 * tests/firebase/security.test.ts checks these against the actual rules.
 */
export const fieldLimits = {
  people: {
    displayName: 200,
    firstName: 120,
    lastName: 120,
    nickname: 120,
    sourceId: 256,
    phoneNumbers: 20,
    emails: 20,
    socialProfiles: 30,
    groupIds: 100,
  },
  groups: { name: 120, description: 1000, color: 40 },
  relationships: { label: 120, inverseLabel: 120, notes: 2000 },
  importantDates: { title: 200, notes: 2000 },
  personNotes: { title: 200, body: 20000 },
  memories: {
    title: 200,
    location: 300,
    description: 20000,
    peopleIds: 200,
    tags: 50,
    photos: 100,
  },
  interactions: { summary: 500, notes: 10000 },
  reminders: { title: 200, notes: 2000 },
} as const;

export const photoLimits = {
  externalId: 512,
  storedPhotoId: 36,
  url: 8192,
  thumbnailUrl: 8192,
  description: 1000,
  attribution: 200,
} as const;

export type LimitMessage = (max: number) => string;

export const defaultTooLong: LimitMessage = (max) =>
  `Use ${max} characters or fewer`;
export const defaultTooMany: LimitMessage = (max) => `Use ${max} or fewer`;

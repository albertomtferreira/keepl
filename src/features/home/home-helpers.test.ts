import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Timestamp } from "firebase/firestore";

import { selectStaleInteractions } from "@/features/home/home-helpers";
import type { Interaction, Person } from "@/types";

const stamp = Timestamp.fromMillis(0);
const dayMs = 86_400_000;

function makePerson(id: string, overrides: Partial<Person> = {}): Person {
  return {
    id,
    ownerId: "owner-1",
    displayName: id,
    source: "manual",
    createdAt: stamp,
    updatedAt: stamp,
    ...overrides,
  };
}

function makeInteraction(
  id: string,
  personId: string,
  daysAgo: number,
  nowMs: number,
): Interaction {
  return {
    id,
    ownerId: "owner-1",
    personId,
    kind: "call",
    occurredAt: Timestamp.fromMillis(nowMs - daysAgo * dayMs),
    createdAt: stamp,
    updatedAt: stamp,
  };
}

describe("selectStaleInteractions", () => {
  it("picks one oldest-lapsed interaction per active person whose latest contact is older than cutoff", () => {
    const nowMs = Date.UTC(2026, 9, 31, 12);
    const cutoffMs = nowMs - 30 * dayMs;
    const people = [
      makePerson("recent-and-old"),
      makePerson("stale-a"),
      makePerson("stale-b"),
      makePerson("archived", { archivedAt: new Date(nowMs) }),
    ];
    const interactions = [
      // Person has both an old and a recent interaction -> must NOT appear as stale.
      makeInteraction("i1", "recent-and-old", 60, nowMs),
      makeInteraction("i2", "recent-and-old", 2, nowMs),
      // Person has two stale interactions -> only the newest one (40 days ago) represents last contact.
      makeInteraction("i3", "stale-a", 90, nowMs),
      makeInteraction("i4", "stale-a", 40, nowMs),
      // Older last contact than stale-a -> should sort first.
      makeInteraction("i5", "stale-b", 75, nowMs),
      // Archived person -> excluded.
      makeInteraction("i6", "archived", 120, nowMs),
    ];

    const result = selectStaleInteractions(interactions, people, cutoffMs, 3);
    assert.deepEqual(
      result.map((item) => [item.personId, item.id]),
      [
        ["stale-b", "i5"],
        ["stale-a", "i4"],
      ],
    );
  });
});

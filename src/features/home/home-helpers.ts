import type { Interaction, Person } from "@/types";

/**
 * Selects up to `limit` active people whose most recent interaction occurred
 * before `cutoffMs`, ordered by oldest last interaction first.
 */
export function selectStaleInteractions(
  interactions: Interaction[],
  people: Person[],
  cutoffMs: number,
  limit = 3,
): Interaction[] {
  const activePeopleIds = new Set(
    people
      .filter((person) => !person.archivedAt && !person.deletionPending)
      .map((person) => person.id),
  );

  const latestByPerson = new Map<string, Interaction>();
  for (const interaction of interactions) {
    if (!activePeopleIds.has(interaction.personId)) {
      continue;
    }
    const current = latestByPerson.get(interaction.personId);
    if (
      !current ||
      interaction.occurredAt.toMillis() > current.occurredAt.toMillis()
    ) {
      latestByPerson.set(interaction.personId, interaction);
    }
  }

  return [...latestByPerson.values()]
    .filter((interaction) => interaction.occurredAt.toMillis() < cutoffMs)
    .sort(
      (first, second) =>
        first.occurredAt.toMillis() - second.occurredAt.toMillis() ||
        first.id.localeCompare(second.id),
    )
    .slice(0, limit);
}

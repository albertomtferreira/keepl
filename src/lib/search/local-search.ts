import { createTranslator, type Translator } from "@/lib/i18n/translate";
import { differenceInCalendarDays } from "date-fns";

import { getNextAnnualOccurrence } from "@/lib/dates/flexible-date";
import type {
  Group,
  ImportantDate,
  Interaction,
  Memory,
  Person,
  PersonNote,
  SearchResult,
  SearchScope,
} from "@/types";

export type LocalSearchInput = {
  people: Person[];
  notes: PersonNote[];
  memories: Memory[];
  importantDates: ImportantDate[];
  interactions: Interaction[];
  groups: Group[];
};

type NormalizedField = {
  name: string;
  value: string;
  weight: number;
};

type IndexedCandidate = {
  id: string;
  type: SearchResult["type"];
  title: string;
  subtitle?: string;
  href: string;
  boost: number;
  haystack: NormalizedField[];
};

export type LocalSearchIndex = {
  byType: Record<SearchResult["type"], IndexedCandidate[]>;
};

type RawSearchField = {
  name: string;
  value?: string;
  weight: number;
};

const scopeToResultTypes: Record<SearchScope, SearchResult["type"][]> = {
  all: ["person", "note", "memory", "date", "interaction", "group"],
  people: ["person"],
  notes: ["note"],
  memories: ["memory"],
  dates: ["date"],
  interactions: ["interaction"],
  groups: ["group"],
};

export function buildLocalSearchIndex(
  input: LocalSearchInput,
  t: Translator = createTranslator("en"),
): LocalSearchIndex {
  const now = new Date();
  const peopleById = new Map(input.people.map((person) => [person.id, person]));
  const groupNamesById = new Map(
    input.groups.map((group) => [group.id, group.name]),
  );
  const membersByGroupId = new Map<string, string[]>();

  for (const person of input.people) {
    for (const groupId of person.groupIds ?? []) {
      const members = membersByGroupId.get(groupId);
      if (members) {
        members.push(person.displayName);
      } else {
        membersByGroupId.set(groupId, [person.displayName]);
      }
    }
  }

  return {
    byType: {
      person: input.people
        .filter((person) => !person.archivedAt)
        .map((person) => personCandidate(person, groupNamesById, t)),
      note: input.notes.map((note) => noteCandidate(note, peopleById, t)),
      memory: input.memories.map((memory) =>
        memoryCandidate(memory, peopleById, now),
      ),
      date: input.importantDates.map((date) =>
        dateCandidate(date, peopleById, t, now),
      ),
      interaction: input.interactions.map((interaction) =>
        interactionCandidate(interaction, peopleById, t),
      ),
      group: input.groups.map((group) =>
        groupCandidate(group, membersByGroupId, t),
      ),
    },
  };
}

export function queryLocalSearchIndex(
  index: LocalSearchIndex,
  query: string,
  scope: SearchScope = "all",
): SearchResult[] {
  const terms = tokenize(query);

  if (!terms.length) {
    return [];
  }

  const results: SearchResult[] = [];

  for (const type of scopeToResultTypes[scope]) {
    for (const candidate of index.byType[type]) {
      const result = scoreCandidate(candidate, terms);
      if (result) {
        results.push(result);
      }
    }
  }

  return results.sort(
    (first, second) =>
      second.score - first.score || first.title.localeCompare(second.title),
  );
}

export function searchLocalRecords(
  input: LocalSearchInput,
  query: string,
  scope: SearchScope = "all",
  t: Translator = createTranslator("en"),
): SearchResult[] {
  if (!tokenize(query).length) {
    return [];
  }

  return queryLocalSearchIndex(buildLocalSearchIndex(input, t), query, scope);
}

function buildHaystack(fields: RawSearchField[]): NormalizedField[] {
  const haystack: NormalizedField[] = [];
  const seen = new Set<string>();

  for (const field of fields) {
    const value = normalize(field.value);
    if (!value) {
      continue;
    }

    const dedupeKey = `${field.name}:${value}`;
    if (seen.has(dedupeKey)) {
      continue;
    }
    seen.add(dedupeKey);
    haystack.push({ name: field.name, value, weight: field.weight });
  }

  return haystack;
}

function personCandidate(
  person: Person,
  groupNamesById: Map<string, string>,
  t: Translator,
): IndexedCandidate {
  return {
    id: person.id,
    type: "person",
    title: person.displayName,
    subtitle: [
      person.nickname
        ? t("searchResults", "nickname", { name: person.nickname })
        : undefined,
      ...(person.groupIds ?? []).map((id) => groupNamesById.get(id)),
      person.emails?.[0]?.value,
      person.phoneNumbers?.[0]?.value,
    ]
      .filter(Boolean)
      .join(" · "),
    href: `/people/${person.id}`,
    boost: 25,
    haystack: buildHaystack([
      { name: "name", value: person.displayName, weight: 32 },
      { name: "first name", value: person.firstName, weight: 24 },
      { name: "last name", value: person.lastName, weight: 24 },
      { name: "nickname", value: person.nickname, weight: 26 },
      {
        name: "email",
        value: person.emails?.map((email) => email.value).join(" "),
        weight: 16,
      },
      {
        name: "phone",
        value: person.phoneNumbers?.map((phone) => phone.value).join(" "),
        weight: 16,
      },
      {
        name: "group",
        value: (person.groupIds ?? [])
          .map((id) => groupNamesById.get(id))
          .join(" "),
        weight: 12,
      },
      {
        name: "social",
        value: person.socialProfiles
          ?.map(
            (profile) =>
              `${profile.platform} ${profile.handle ?? ""} ${profile.url ?? ""}`,
          )
          .join(" "),
        weight: 8,
      },
    ]),
  };
}

function noteCandidate(
  note: PersonNote,
  peopleById: Map<string, Person>,
  t: Translator,
): IndexedCandidate {
  const person = peopleById.get(note.personId);

  return {
    id: note.id,
    type: "note",
    title:
      note.title ||
      note.body.slice(0, 64) ||
      t("searchResults", "untitledNote"),
    subtitle: person
      ? t("searchResults", "noteAbout", { name: person.displayName })
      : t("searchResults", "note"),
    href: `/people/${note.personId}`,
    boost: note.pinned ? 18 : 4,
    haystack: buildHaystack([
      { name: "title", value: note.title, weight: 22 },
      { name: "body", value: note.body, weight: 14 },
      { name: "person", value: person?.displayName, weight: 12 },
    ]),
  };
}

function memoryCandidate(
  memory: Memory,
  peopleById: Map<string, Person>,
  now: Date,
): IndexedCandidate {
  const people = memory.peopleIds
    .map((id) => peopleById.get(id)?.displayName)
    .filter(Boolean);
  const ageDays = Math.max(
    0,
    differenceInCalendarDays(now, memory.startDate.toDate()),
  );
  const recentBoost = Math.max(0, 18 - Math.floor(ageDays / 14));

  return {
    id: memory.id,
    type: "memory",
    title: memory.title,
    subtitle: [people.join(", "), memory.location].filter(Boolean).join(" · "),
    href: `/memories/${memory.id}`,
    boost: recentBoost,
    haystack: buildHaystack([
      { name: "title", value: memory.title, weight: 24 },
      { name: "description", value: memory.description, weight: 12 },
      { name: "location", value: memory.location, weight: 10 },
      { name: "tag", value: memory.tags?.join(" "), weight: 10 },
      { name: "person", value: people.join(" "), weight: 12 },
    ]),
  };
}

function dateCandidate(
  date: ImportantDate,
  peopleById: Map<string, Person>,
  t: Translator,
  now: Date,
): IndexedCandidate {
  const person = peopleById.get(date.personId);
  const nextOccurrence = date.repeatsAnnually
    ? getNextAnnualOccurrence(date.date, now)
    : null;
  const daysUntil = nextOccurrence
    ? differenceInCalendarDays(nextOccurrence, now)
    : null;
  const upcomingBoost =
    daysUntil !== null && daysUntil >= 0 && daysUntil <= 30
      ? 16 - Math.floor(daysUntil / 2)
      : 0;

  return {
    id: date.id,
    type: "date",
    title: date.title,
    subtitle: person
      ? t("searchResults", "dateFor", { name: person.displayName })
      : t("searchResults", "importantDate"),
    href: `/people/${date.personId}`,
    boost: upcomingBoost,
    haystack: buildHaystack([
      { name: "title", value: date.title, weight: 22 },
      { name: "kind", value: date.kind, weight: 12 },
      { name: "kind", value: t("importantDates", date.kind), weight: 12 },
      { name: "notes", value: date.notes, weight: 10 },
      { name: "person", value: person?.displayName, weight: 12 },
    ]),
  };
}

function interactionCandidate(
  interaction: Interaction,
  peopleById: Map<string, Person>,
  t: Translator,
): IndexedCandidate {
  const person = peopleById.get(interaction.personId);
  const localizedKind = t("interactions", interaction.kind);

  return {
    id: interaction.id,
    type: "interaction",
    title: interaction.summary || localizedKind,
    subtitle: person
      ? t("searchResults", "interactionWith", { name: person.displayName })
      : t("searchResults", "interaction"),
    href: `/people/${interaction.personId}`,
    boost: 2,
    haystack: buildHaystack([
      { name: "summary", value: interaction.summary, weight: 18 },
      { name: "notes", value: interaction.notes, weight: 12 },
      { name: "kind", value: interaction.kind, weight: 10 },
      { name: "kind", value: localizedKind, weight: 10 },
      { name: "person", value: person?.displayName, weight: 12 },
    ]),
  };
}

function groupCandidate(
  group: Group,
  membersByGroupId: Map<string, string[]>,
  t: Translator,
): IndexedCandidate {
  const memberNames = (membersByGroupId.get(group.id) ?? []).join(" ");

  return {
    id: group.id,
    type: "group",
    title: group.name,
    subtitle: group.description || t("searchResults", "group"),
    href: `/people?group=${group.id}`,
    boost: 8,
    haystack: buildHaystack([
      { name: "name", value: group.name, weight: 24 },
      { name: "description", value: group.description, weight: 10 },
      { name: "member", value: memberNames, weight: 10 },
    ]),
  };
}

function scoreCandidate(
  candidate: IndexedCandidate,
  terms: string[],
): SearchResult | null {
  const matchedFields = new Set<string>();
  let score = 0;

  for (const term of terms) {
    let termMatched = false;

    for (const field of candidate.haystack) {
      const fieldScore = scoreField(field.value, term, field.weight);

      if (fieldScore > 0) {
        termMatched = true;
        score += fieldScore;
        matchedFields.add(field.name);
      }
    }

    if (!termMatched) {
      return null;
    }
  }

  return {
    id: candidate.id,
    type: candidate.type,
    title: candidate.title,
    subtitle: candidate.subtitle,
    href: candidate.href,
    score: score + candidate.boost,
    matchedFields: [...matchedFields],
  };
}

function scoreField(value: string, term: string, weight: number) {
  if (value === term) {
    return weight * 3;
  }

  if (value.startsWith(term)) {
    return weight * 2;
  }

  return value.includes(term) ? weight : 0;
}

function tokenize(query: string) {
  return normalize(query).split(/\s+/).filter(Boolean);
}

function normalize(value?: string) {
  return (value ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

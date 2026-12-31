import { z } from "zod";
import { fieldLimits } from "@/lib/field-limits";
import { normalizeSearchText } from "@/lib/text/normalize";
import type { Person } from "@/types/person";

export const contactFields = [
  "displayName",
  "firstName",
  "lastName",
  "emails",
  "phoneNumbers",
  "birthday",
] as const;
export type ContactField = (typeof contactFields)[number];
export type ContactValues = Pick<Person, ContactField>;
export type GoogleContact = { resourceName: string; values: ContactValues };

const entry = z.object({
  value: z.string().max(1000).optional(),
  type: z.string().optional(),
  metadata: z.object({ primary: z.boolean().optional() }).optional(),
});
const googlePerson = z.object({
  resourceName: z.string().regex(/^people\/[a-zA-Z0-9_-]+$/),
  metadata: z.object({ deleted: z.boolean().optional() }).optional(),
  names: z
    .array(
      z.object({
        displayName: z.string().optional(),
        givenName: z.string().optional(),
        familyName: z.string().optional(),
      }),
    )
    .optional(),
  emailAddresses: z.array(entry).optional(),
  phoneNumbers: z.array(entry).optional(),
  birthdays: z
    .array(
      z.object({
        date: z
          .object({
            year: z.number().int().optional(),
            month: z.number().int().optional(),
            day: z.number().int().optional(),
          })
          .optional(),
      }),
    )
    .optional(),
});

function parseGoogleBirthday(date?: {
  year?: number;
  month?: number;
  day?: number;
}): Person["birthday"] | undefined {
  if (!date || date.month === undefined || date.day === undefined) {
    return undefined;
  }
  const year = date.year && date.year > 0 ? date.year : undefined;
  if (
    (year !== undefined && (year < 1 || year > 9999)) ||
    date.month < 1 ||
    date.month > 12 ||
    date.day < 1 ||
    date.day > new Date(Date.UTC(year ?? 2000, date.month, 0)).getUTCDate()
  ) {
    return undefined;
  }
  return year
    ? { year, month: date.month, day: date.day, precision: "full" as const }
    : { month: date.month, day: date.day, precision: "month-day" as const };
}

export function mapGoogleContact(input: unknown): GoogleContact | null {
  const p = googlePerson.parse(input);
  if (p.metadata?.deleted) return null;
  const name = p.names?.[0];
  const points = (items: z.infer<typeof entry>[] = []) =>
    items
      .filter((e): e is typeof e & { value: string } =>
        Boolean(e.value?.trim()),
      )
      .map((e) => ({
        value: e.value,
        ...(e.type ? { label: e.type } : {}),
        ...(e.metadata?.primary ? { primary: true } : {}),
      }));
  // Google allows longer values than Keepl stores; keep what fits so the import succeeds.
  const limits = fieldLimits.people;
  const emails = points(p.emailAddresses).slice(0, limits.emails);
  const phoneNumbers = points(p.phoneNumbers).slice(0, limits.phoneNumbers);
  const displayName =
    name?.displayName?.trim() || emails[0]?.value || phoneNumbers[0]?.value;
  if (!displayName) return null;
  const birthday = p.birthdays
    ?.map((entry) => parseGoogleBirthday(entry.date))
    .find((parsed): parsed is NonNullable<Person["birthday"]> =>
      Boolean(parsed),
    );
  return {
    resourceName: p.resourceName,
    values: {
      displayName: displayName.slice(0, limits.displayName),
      firstName: (name?.givenName ?? "").slice(0, limits.firstName),
      lastName: (name?.familyName ?? "").slice(0, limits.lastName),
      emails,
      phoneNumbers,
      ...(birthday ? { birthday } : {}),
    },
  };
}

export function comparable(value: unknown): string {
  if (value === undefined || value === "") return "";
  if (Array.isArray(value))
    return JSON.stringify(value.map((v) => JSON.parse(comparable(v) || '""')));
  if (value && typeof value === "object")
    return JSON.stringify(
      Object.fromEntries(
        Object.entries(value)
          .filter(([, v]) => v !== undefined)
          .sort(([a], [b]) => a.localeCompare(b)),
      ),
    );
  return JSON.stringify(value);
}
export function changedFields(person: Person, contact: GoogleContact) {
  return contactFields.filter(
    (field) => comparable(person[field]) !== comparable(contact.values[field]),
  );
}
export function matchingPeople(contact: GoogleContact, people: Person[]) {
  const email = (v: string) => v.trim().toLowerCase();
  const phone = (v: string) => v.replace(/[^0-9]/g, "");
  return people.filter(
    (p) =>
      p.displayName.trim().toLowerCase() ===
        contact.values.displayName.trim().toLowerCase() ||
      p.emails?.some((e) =>
        contact.values.emails?.some((c) => email(c.value) === email(e.value)),
      ) ||
      p.phoneNumbers?.some(
        (e) =>
          phone(e.value).length >= 7 &&
          contact.values.phoneNumbers?.some(
            (c) => phone(c.value) === phone(e.value),
          ),
      ),
  );
}
export function filterGoogleContacts(contacts: GoogleContact[], query: string) {
  const needle = normalizeSearchText(query);
  if (!needle) return contacts;
  return contacts.filter((contact) => {
    const fields = [
      contact.values.displayName,
      contact.values.firstName,
      contact.values.lastName,
      ...(contact.values.emails ?? []).map((entry) => entry.value),
      ...(contact.values.phoneNumbers ?? []).map((entry) => entry.value),
    ];
    return fields.some((field) => normalizeSearchText(field).includes(needle));
  });
}

export async function contactImportId(
  ownerId: string,
  accountId: string,
  resourceName: string,
) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify([ownerId, accountId, resourceName]),
    ),
  );
  return (
    "gc-" +
    Array.from(new Uint8Array(bytes), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("")
  );
}

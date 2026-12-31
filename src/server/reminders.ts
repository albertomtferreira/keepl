import { createHash } from "node:crypto";
import { addDays, startOfDay } from "date-fns";
import { Timestamp } from "firebase-admin/firestore";

import {
  defaultReminderSettings,
  reminderSettingsSchema,
  type ReminderSettings,
} from "@/features/important-dates/reminder-settings";
import {
  buildUpcomingItems,
  type UpcomingItem,
} from "@/features/important-dates/upcoming-items";
import { formatRelativeDateLabel } from "@/lib/dates/flexible-date";
import { normalizeLocale } from "@/lib/i18n/config";
import type { ImportantDate, Person } from "@/types";
import { adminDb } from "./admin";
import { notifyOnce, type PushSender } from "./push";

const minute = 60_000;
const lookBack = 24 * 60 * minute;

/** The owner's wall clock, held in a Date whose local fields match it. */
export function wallClock(instant: Date, timeZone: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    }).formatToParts(instant);
  } catch {
    return wallClock(instant, "UTC");
  }
  const get = (type: string) =>
    Number(parts.find((part) => part.type === type)!.value);
  return new Date(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
  );
}

export type DueReminder = { item: UpcomingItem; rule: number; day: Date };

function daysBetween(from: Date, to: Date) {
  const days: Date[] = [];
  for (let day = startOfDay(from); day <= to; day = addDays(day, 1))
    days.push(day);
  return days;
}

function isTimeWithin(day: Date, time: string, from: Date, to: Date) {
  const [hours, minutes] = time.split(":").map(Number);
  const at = new Date(day);
  at.setHours(hours, minutes);
  return at > from && at <= to;
}

function hasDueRule(settings: ReminderSettings, from: Date, to: Date) {
  return daysBetween(from, to).some((day) =>
    Object.values(settings).some((rules) =>
      rules.some(
        (rule) => rule.enabled && isTimeWithin(day, rule.time, from, to),
      ),
    ),
  );
}

/** Rules whose scheduled time falls after `from` and no later than `to`. */
export function dueBetween(
  itemsOn: (day: Date) => UpcomingItem[],
  settings: ReminderSettings,
  from: Date,
  to: Date,
): DueReminder[] {
  return daysBetween(from, to).flatMap((day) =>
    itemsOn(day).flatMap((item) =>
      settings[item.kind ?? "custom"].flatMap((rule, index) =>
        item.person &&
        rule.enabled &&
        rule.daysBefore === item.daysUntil &&
        isTimeWithin(day, rule.time, from, to)
          ? [{ item, rule: index, day }]
          : [],
      ),
    ),
  );
}

async function runForOwner(ownerId: string, now: Date, send?: PushSender) {
  const db = adminDb();
  const stateRef = db.collection("reminderRuns").doc(ownerId);
  const [profile, state] = await Promise.all([
    db.collection("users").doc(ownerId).get(),
    stateRef.get(),
  ]);
  const lastRun = (state.get("lastRunAt") as Timestamp | undefined)?.toDate();
  // A first run starts just before now, so enabling alerts never sends old ones.
  const from = new Date(
    Math.max(
      lastRun?.getTime() ?? now.getTime() - minute,
      now.getTime() - lookBack,
    ),
  );
  const parsed = reminderSettingsSchema.safeParse(
    profile.get("reminderSettings"),
  );
  const settings = parsed.success ? parsed.data : defaultReminderSettings;
  const locale = normalizeLocale(profile.get("locale"));
  const timeZone = (profile.get("timezone") as string | undefined) ?? "UTC";
  const localNow = wallClock(now, timeZone);

  const localFrom = wallClock(from, timeZone);

  let sent = 0;
  // Only read the owner's records when some rule is due in this window.
  if (hasDueRule(settings, localFrom, localNow)) {
    const owned = (name: string) =>
      db.collection(name).where("ownerId", "==", ownerId).get();
    const [dates, people] = await Promise.all([
      owned("importantDates"),
      owned("people"),
    ]);
    const records = {
      dates: dates.docs.map(
        (entry) => ({ ...entry.data(), id: entry.id }) as ImportantDate,
      ),
      people: people.docs.map(
        (entry) => ({ ...entry.data(), id: entry.id }) as Person,
      ),
    };
    const due = dueBetween(
      (day) => buildUpcomingItems(records.dates, records.people, day, locale),
      settings,
      localFrom,
      localNow,
    );
    for (const { item, rule, day } of due) {
      const late = startOfDay(localNow).getTime() !== day.getTime();
      const daysLeft = item.daysUntil - (late ? 1 : 0);
      const occurrence = addDays(day, item.daysUntil);
      const id = createHash("sha256")
        .update(
          [
            ownerId,
            item.id,
            rule,
            `${occurrence.getFullYear()}-${occurrence.getMonth() + 1}-${occurrence.getDate()}`,
          ].join("|"),
        )
        .digest("hex");
      const result = await notifyOnce(
        ownerId,
        id,
        {
          title: `${item.person!.displayName} · ${item.title}`,
          body:
            daysLeft < 0
              ? item.dateLabel
              : `${formatRelativeDateLabel(daysLeft, locale)} · ${item.dateLabel}`,
          url: `/people/${item.person!.id}`,
        },
        now,
        send,
      );
      sent += result.sent;
    }
  }

  const saved = await db
    .collection("reminders")
    .where("ownerId", "==", ownerId)
    .where("status", "in", ["scheduled", "snoozed"])
    .where("remindAt", ">", Timestamp.fromDate(from))
    .where("remindAt", "<=", Timestamp.fromDate(now))
    .get();
  for (const entry of saved.docs) {
    const reminder = entry.data();
    if (reminder.deletionPending) continue;
    const id = createHash("sha256")
      .update([ownerId, entry.id, reminder.remindAt.toMillis()].join("|"))
      .digest("hex");
    const result = await notifyOnce(
      ownerId,
      id,
      {
        title: reminder.title,
        body: "",
        url: reminder.personId ? `/people/${reminder.personId}` : "/upcoming",
      },
      now,
      send,
    );
    sent += result.sent;
  }

  // Only a completed run moves the marker, so a failure is retried next time.
  await stateRef.set({ lastRunAt: Timestamp.fromDate(now) });
  return sent;
}

export async function runReminders(now = new Date(), send?: PushSender) {
  const db = adminDb();
  const devices = await db
    .collection("pushSubscriptions")
    .select("ownerId")
    .get();
  const owners = [
    ...new Set(devices.docs.map((entry) => entry.get("ownerId") as string)),
  ];
  const totals = { owners: owners.length, sent: 0, failed: 0 };
  for (const ownerId of owners) {
    try {
      totals.sent += await runForOwner(ownerId, now, send);
    } catch (error) {
      // One owner's failure must not stop everyone after them.
      totals.failed += 1;
      console.error(
        "reminder-run-failed",
        error instanceof Error ? error.message : "unknown",
      );
    }
  }
  const expired = await db
    .collection("notifications")
    .where(
      "createdAt",
      "<",
      Timestamp.fromMillis(now.getTime() - 60 * 24 * 60 * minute),
    )
    .limit(400)
    .get();
  if (!expired.empty) {
    const batch = db.batch();
    expired.docs.forEach((entry) => batch.delete(entry.ref));
    await batch.commit();
  }
  return totals;
}

"use client";

import { differenceInCalendarDays, startOfDay } from "date-fns";
import { Bell, CalendarDays, Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { LoadState } from "@/components/ui/load-state";
import { ReadFailure, settleReads } from "@/lib/async/settle";
import { MutationError, useMutation } from "@/lib/async/use-mutation";
import { useAuth } from "@/lib/auth/auth-context";
import { useI18n } from "@/lib/i18n/i18n-context";
import { buildUpcomingItems } from "@/features/important-dates/upcoming-items";
import { DateReminders } from "./date-reminders";
import { useLocalDay } from "@/lib/dates/use-local-day";
import {
  formatRelativeDateLabel,
  type UpcomingDateGroup,
} from "@/lib/dates/flexible-date";
import { importantDatesRepository } from "@/repositories/important-dates";
import { peopleRepository } from "@/repositories/people";
import { remindersRepository } from "@/repositories/reminders";
import type { ImportantDate, Person, Reminder } from "@/types";

const groups: {
  id: UpcomingDateGroup;
  labelKey: "today" | "thisWeek" | "thisMonth" | "later";
}[] = [
  { id: "today", labelKey: "today" },
  { id: "this-week", labelKey: "thisWeek" },
  { id: "this-month", labelKey: "thisMonth" },
  { id: "later", labelKey: "later" },
];

export function UpcomingClient() {
  const { user } = useAuth();
  const mutation = useMutation();
  const [attempt, setAttempt] = useState(0);
  const [loadFailure, setLoadFailure] = useState<boolean | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const { locale, t } = useI18n();
  const [importantDates, setImportantDates] = useState<ImportantDate[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const today = useLocalDay();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      return;
    }
    const ownerId = user.uid;
    const requestKey = user?.uid;
    let cancelled = false;

    async function loadUpcoming() {
      setLoading(true);
      setLoadFailure(null);
      try {
        const [datesResult, peopleResult, remindersResult] = await settleReads([
          importantDatesRepository.listForOwner(ownerId),
          peopleRepository.listActive(ownerId),
          remindersRepository.listScheduled(ownerId),
        ]);
        if (cancelled) return;
        setImportantDates(datesResult);
        setPeople(peopleResult);
        setReminders(remindersResult);
      } catch (error) {
        if (!cancelled)
          setLoadFailure(error instanceof ReadFailure && error.partial);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLoadedKey(requestKey ?? "");
        }
      }
    }

    void loadUpcoming();
    return () => {
      cancelled = true;
    };
  }, [user, attempt]);

  const upcoming = useMemo(
    () => buildUpcomingItems(importantDates, people, today, locale),
    [importantDates, people, today, locale],
  );

  async function dismissReminder(reminder: Reminder) {
    await mutation.run(async () => {
      if (!user) {
        return;
      }

      await remindersRepository.update(user.uid, reminder.id, {
        status: "dismissed",
      });
      setReminders((current) =>
        current.filter((item) => item.id !== reminder.id),
      );
    });
  }

  if (loading || loadedKey !== (user?.uid ?? "")) return <LoadState loading />;
  if (loadFailure !== null)
    return (
      <LoadState
        partial={loadFailure}
        retry={() => setAttempt((value) => value + 1)}
      />
    );

  if (!upcoming.length && !reminders.length) {
    return (
      <div className="rounded-lg border bg-white p-6">
        <CalendarDays
          className="mb-4 size-5 text-muted-foreground"
          aria-hidden="true"
        />
        <p className="text-sm text-muted-foreground">
          {t("upcomingPage", "empty")}
        </p>
      </div>
    );
  }

  return (
    <fieldset disabled={mutation.pending} className="min-w-0 space-y-5">
      <DateReminders items={upcoming} />
      {reminders.length ? (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase text-muted-foreground">
            {t("upcomingPage", "reminders")}
          </h2>
          <div className="space-y-2">
            {reminders.map((reminder) => {
              const person = reminder.personId
                ? people.find((item) => item.id === reminder.personId)
                : undefined;
              const daysUntil = differenceInCalendarDays(
                startOfDay(reminder.remindAt.toDate()),
                today,
              );

              return (
                <div
                  key={reminder.id}
                  className="rounded-lg border bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="flex items-center gap-2 font-medium">
                        <Bell
                          className="size-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                        {reminder.title}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {person?.displayName ??
                          t("upcomingPage", "personalReminder")}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-medium ${daysUntil < 0 ? "text-amber-800" : ""}`}
                      >
                        {formatRelativeDateLabel(daysUntil, locale)}
                      </span>
                      {person ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/people/${person.id}`}>
                            {t("upcomingPage", "open")}
                          </Link>
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t("upcomingPage", "dismissReminder", {
                          title: reminder.title,
                        })}
                        onClick={() => dismissReminder(reminder)}
                      >
                        <Check className="size-4" aria-hidden="true" />
                        {t("upcomingPage", "dismiss")}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <MutationError failed={mutation.failed} />
        </section>
      ) : null}
      {groups.map((group) => {
        const dates = upcoming.filter((date) => date.group === group.id);
        if (!dates.length) {
          return null;
        }

        return (
          <section key={group.id} className="space-y-3">
            <h2 className="text-sm font-semibold uppercase text-muted-foreground">
              {t("upcomingPage", group.labelKey)}
            </h2>
            <div className="space-y-2">
              {dates.map((date) => (
                <div
                  key={date.id}
                  className="rounded-lg border bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-medium">{date.title}</p>
                      <p className="text-sm text-muted-foreground">
                        {date.person?.displayName ??
                          t("upcomingPage", "someone")}{" "}
                        - {date.dateLabel}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-medium">
                        {formatRelativeDateLabel(date.daysUntil, locale)}
                      </span>
                      {date.person ? (
                        <Button asChild variant="outline" size="sm">
                          <Link href={`/people/${date.person.id}`}>
                            {t("upcomingPage", "open")}
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </fieldset>
  );
}

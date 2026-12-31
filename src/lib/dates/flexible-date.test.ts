import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildUpcomingDates,
  flexibleDateFromInput,
  getNextAnnualOccurrence,
  getOneTimeOccurrence,
} from "@/lib/dates/flexible-date";
import type { ImportantDate, Person } from "@/types";

describe("flexible date utilities", () => {
  it("parses dates without a known year", () => {
    assert.deepEqual(flexibleDateFromInput("2000-03-14", false), {
      month: 3,
      day: 14,
      precision: "month-day",
    });
  });

  it("calculates next annual occurrence after this year's date has passed", () => {
    const next = getNextAnnualOccurrence(
      { month: 1, day: 10, precision: "month-day" },
      new Date(2026, 1, 1),
    );

    assert.equal(next?.getFullYear(), 2027);
    assert.equal(next?.getMonth(), 0);
    assert.equal(next?.getDate(), 10);
  });

  it("handles Feb 29 consistently across leap and non-leap years", () => {
    const nonLeapBefore = getNextAnnualOccurrence(
      { month: 2, day: 29, precision: "month-day" },
      new Date(2026, 1, 1),
    );
    assert.equal(nonLeapBefore?.getFullYear(), 2026);
    assert.equal(nonLeapBefore?.getMonth(), 1);
    assert.equal(nonLeapBefore?.getDate(), 28);

    const leapDay = getNextAnnualOccurrence(
      { month: 2, day: 29, precision: "month-day" },
      new Date(2028, 1, 1),
    );
    assert.equal(leapDay?.getFullYear(), 2028);
    assert.equal(leapDay?.getMonth(), 1);
    assert.equal(leapDay?.getDate(), 29);

    const afterLeapDay = getNextAnnualOccurrence(
      { month: 2, day: 29, precision: "month-day" },
      new Date(2028, 2, 1),
    );
    assert.equal(afterLeapDay?.getFullYear(), 2029);
    assert.equal(afterLeapDay?.getMonth(), 1);
    assert.equal(afterLeapDay?.getDate(), 28);
  });

  it("returns null for past one-time dates and the exact date for future ones", () => {
    assert.equal(
      getOneTimeOccurrence(
        { year: 2025, month: 5, day: 1, precision: "full" },
        new Date(2026, 0, 1),
      ),
      null,
    );
    const future = getOneTimeOccurrence(
      { year: 2026, month: 5, day: 1, precision: "full" },
      new Date(2026, 0, 1),
    );
    assert.equal(future?.getFullYear(), 2026);
    assert.equal(future?.getMonth(), 4);
    assert.equal(future?.getDate(), 1);
  });

  it("groups upcoming dates by relative window", () => {
    const person = makePerson("person-1", "Maria Silva");
    const dates = [
      makeDate("today", "Birthday", {
        month: 8,
        day: 8,
        precision: "month-day",
      }),
      makeDate("week", "Anniversary", {
        month: 8,
        day: 9,
        precision: "month-day",
      }),
      makeDate("month", "Name day", {
        month: 8,
        day: 30,
        precision: "month-day",
      }),
      makeDate("later", "Holiday", {
        month: 12,
        day: 1,
        precision: "month-day",
      }),
    ];

    const upcoming = buildUpcomingDates(dates, [person], new Date(2026, 7, 8));

    assert.deepEqual(
      upcoming.map((date) => date.group),
      ["today", "this-week", "this-month", "later"],
    );
  });
});

function makeDate(
  id: string,
  title: string,
  date: ImportantDate["date"],
): ImportantDate {
  return {
    id,
    ownerId: "owner-1",
    personId: "person-1",
    title,
    date,
    kind: "custom",
    repeatsAnnually: true,
    createdAt: undefined as never,
    updatedAt: undefined as never,
  };
}

function makePerson(id: string, displayName: string): Person {
  return {
    id,
    ownerId: "owner-1",
    displayName,
    firstName: displayName,
    source: "manual",
    createdAt: undefined as never,
    updatedAt: undefined as never,
  };
}

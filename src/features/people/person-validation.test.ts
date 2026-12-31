import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizeContactPoints } from "@/features/people/person-format";
import { personSchema } from "@/features/people/person-validation";

describe("person validation", () => {
  it("requires a first name after trimming whitespace", () => {
    const result = personSchema.safeParse({
      firstName: "   ",
      email: "",
    });

    assert.equal(result.success, false);
  });

  it("allows an empty optional email", () => {
    const result = personSchema.safeParse({
      firstName: "Maria",
      email: "",
    });

    assert.equal(result.success, true);
  });

  it("rejects malformed email addresses", () => {
    const result = personSchema.safeParse({
      firstName: "Maria",
      email: "maria-at-example",
    });

    assert.equal(result.success, false);
  });

  it("validates multiple emails and preserves labels and primary flags", () => {
    assert.equal(
      personSchema.safeParse({
        firstName: "Maria",
        emails: [
          { label: "Work", value: "maria@work.test", primary: true },
          { label: "Personal", value: "not-an-email" },
        ],
      }).success,
      false,
    );
    assert.equal(
      personSchema.safeParse({
        firstName: "Maria",
        emails: [
          { label: "Work", value: "maria@work.test", primary: true },
          { label: "Personal", value: "maria@home.test" },
          { label: "", value: "" },
        ],
      }).success,
      true,
    );
    assert.deepEqual(
      normalizeContactPoints([
        { label: " Work ", value: " maria@work.test " },
        { label: "", value: "   " },
        { label: "Home", value: "maria@home.test", primary: true },
      ]),
      [
        { value: "maria@work.test", label: "Work" },
        { value: "maria@home.test", label: "Home", primary: true },
      ],
    );
    assert.deepEqual(
      normalizeContactPoints([{ label: "Mobile", value: "+351 912 000 000" }]),
      [{ value: "+351 912 000 000", label: "Mobile", primary: true }],
    );
  });
});

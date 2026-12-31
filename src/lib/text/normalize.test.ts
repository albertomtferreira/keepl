import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizeSearchText } from "./normalize";

describe("normalizeSearchText", () => {
  it("lowercases, trims, and strips diacritics across supported locales", () => {
    assert.equal(normalizeSearchText("  Inês Ferreira  "), "ines ferreira");
    assert.equal(normalizeSearchText("João Conceição"), "joao conceicao");
    assert.equal(normalizeSearchText("Élodie Garçon"), "elodie garcon");
    assert.equal(normalizeSearchText("Cumpleaños"), "cumpleanos");
  });

  it("handles undefined and blank input safely", () => {
    assert.equal(normalizeSearchText(undefined), "");
    assert.equal(normalizeSearchText("   "), "");
  });
});

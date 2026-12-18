import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * Revenue sharing (§14) is the one place where the honest answer was "the
 * brief does not say".
 *
 * A share of turnover, of turnover excluding GST, of sales after returns and
 * of margin are four different numbers on the same month's trading. Two
 * businesses pay each other on the result, so the failure mode here is not a
 * crash — it is a plausible figure computed from a term nobody agreed, sent
 * out monthly, and believed.
 *
 * These tests hold that line: the screen asks for the terms, shows its
 * working, and never seeds a rate of its own.
 */

const dir = import.meta.dirname;
const read = (...parts: string[]) =>
  fs.readFileSync(path.join(dir, ...parts), "utf8");

const ui = read("pharmacy-revenue-share-ui.tsx");
const page = read("PharmacyReportsPage.tsx");
const service = read("..", "..", "..", "..", "services", "pharmacy.service.ts");

test("the settlement is reachable and its terms are editable", () => {
  assert.match(page, /\{\s*\n?\s*id: "revshare",/);
  assert.match(page, /<RevenueSharePanel/);
  assert.match(page, /pharmacyService\.listRevenueShareAgreements\(\)/);
  assert.match(page, /pharmacyService\.buildRevenueShareStatement\(/);
  assert.match(ui, /pharmacyService\.saveRevenueShareAgreement\(/);

  for (const method of [
    "listRevenueShareAgreements",
    "saveRevenueShareAgreement",
    "buildRevenueShareStatement",
  ]) {
    assert.match(
      service,
      new RegExp(`async ${method}\\(`),
      `${method} is called but not defined on the service`,
    );
  }
});

test("reading a settlement and setting its terms are separate rights", () => {
  // An accountant checks what is owed; agreeing what is owed is a commercial
  // decision, and one permission for both would give the wrong person either
  // too much or too little.
  assert.match(page, /canEditTerms=\{hasPermissionSlug\(/);
  assert.match(page, /"tenant:pharmacy\.billing:payment"/);
  assert.match(ui, /\{canEditTerms \? \(/);
});

test("a new agreement is never seeded with a plausible rate", () => {
  // 10% reads as a considered figure and gets saved unread; 0% is obviously
  // nobody's agreement and has to be typed over.
  assert.match(ui, /slabs: \[\{ uptoAmount: null, percent: 0 \}\]/);
  assert.doesNotMatch(ui, /percent: [1-9]\d*\s*\}\]/);
});

test("every negotiated term is asked for, with the reason it matters", () => {
  for (const term of [
    "includeTax",
    "netOfDiscounts",
    "netOfReturns",
    "deductCogs",
    "slabsAreMarginal",
  ]) {
    assert.match(
      ui,
      new RegExp(`checked=\\{value\\.${term}\\}`),
      `${term} is stored but never asked for, so it would be whatever the default was`,
    );
  }
  // Notes, not just labels: a tickbox called "Include GST" tells somebody
  // nothing about which way their own contract reads.
  assert.match(ui, /note="Usually not/);
  assert.match(ui, /single biggest fork in the terms/);
});

test("a clinic with no agreement is told why there is no number", () => {
  // Rather than a zero, an error, or a figure from an assumed base.
  assert.match(ui, /No revenue-sharing terms are on file/);
  assert.match(ui, /four different numbers on the same/);
});

test("the statement shows its working, not just a total", () => {
  // A partner handed one number can only disagree with all of it.
  assert.match(ui, /How the base was reached/);
  assert.match(ui, /How the rate was applied/);
  assert.match(ui, /working\.baseWorking\.map/);
  assert.match(ui, /working\.slabWorking\.map/);
});

test("the minimum guarantee is shown as the higher of the two, not the sum", () => {
  // The other reading exists, so this one has to be visible enough to
  // disagree with rather than buried in the arithmetic.
  assert.match(ui, /higher, so this is what is owed/);
  assert.match(ui, /not reached — the share was higher/);
});

test("a period the terms do not cover is flagged rather than hidden", () => {
  // Computed anyway — somebody comparing quarters has a reason to look — but
  // never presented as if the agreement covered it.
  assert.match(ui, /\{coverageNote\}/);
});

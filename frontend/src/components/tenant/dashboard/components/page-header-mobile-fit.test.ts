import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(
  new URL("./PageHeader.tsx", import.meta.url),
  "utf8",
);
const mobile = source.slice(source.indexOf("{/* Mobile Layout - Stacked */}"));
const band = source.slice(
  source.indexOf("data-in-route-modal"),
  source.indexOf("{/* Desktop Layout */}"),
);

test("on a phone the header actions wrap instead of running off the screen", () => {
  // At 390px "Add Allergy" and the overflow menu ended 65px past the edge.
  assert.match(mobile, /<div className="flex flex-wrap items-center justify-between gap-2">/);
  assert.match(mobile, /<div className="flex min-w-0 items-center gap-2">/);
  assert.match(mobile, /<div className="ml-auto flex items-center gap-2">/);
  assert.doesNotMatch(mobile, /<h1 className="[^"]*whitespace-nowrap/);
});

test("on a phone a route modal keeps its title readable", () => {
  // The title shared one row with the actions and came down to "A...".
  assert.match(band, /gap-3 rounded-xl[^"]*max-sm:flex-wrap/);
  assert.match(band, /<div className="flex min-w-0 items-center gap-2 max-sm:order-1 max-sm:flex-1">/);
  assert.match(band, /className="ml-auto flex flex-shrink-0 items-center gap-2 max-sm:order-3 max-sm:basis-full max-sm:justify-end /);
  assert.match(band, /className="ml-1 inline-flex size-8 flex-shrink-0 [^"]*max-sm:order-2/);
});

test("the consultations date and export actions wrap on a phone", () => {
  const list = readFileSync(
    new URL(
      "../../features/consultations/ConsultationsListPage.tsx",
      import.meta.url,
    ),
    "utf8",
  );
  // Export ended 19px past the edge at 390px.
  assert.match(
    list,
    /actions=\{\(\s*<div className="flex flex-wrap items-center justify-end gap-3">/,
  );
});

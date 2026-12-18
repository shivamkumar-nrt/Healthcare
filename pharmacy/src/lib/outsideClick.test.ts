import assert from "node:assert/strict";
import test from "node:test";

import { isOutsidePopup } from "./outsideClick";

/*
 * The pharmacy switcher is a Select inside the profile menu, and a Select draws
 * its list in a portal on <body>. The menu took a press on that list for a click
 * outside, closed itself, and the pick was lost: Sub could never be selected.
 */
const inside = { closest: () => null } as unknown as Element;
const elsewhere = { closest: () => null } as unknown as Element;
const listOption = {
  closest: (selector: string) => (selector.includes("listbox") ? {} : null),
} as unknown as Element;
const popup = { contains: (target: unknown) => target === inside } as unknown as Element;

test("a press elsewhere on the page closes the popup", () => {
  assert.equal(isOutsidePopup(elsewhere, popup), true);
});

test("a press inside the popup keeps it open", () => {
  assert.equal(isOutsidePopup(inside, popup), false);
});

test("a press on a Select's list keeps it open, though the list is in a portal", () => {
  assert.equal(isOutsidePopup(listOption, popup), false);
});

test("nothing to compare against counts as outside", () => {
  assert.equal(isOutsidePopup(elsewhere, null), true);
});

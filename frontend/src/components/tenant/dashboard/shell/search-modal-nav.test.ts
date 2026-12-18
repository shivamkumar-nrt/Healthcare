import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { nextSearchIndex } from "./search-modal-nav";

/**
 * Quick Search (17-11-2026): the arrows walk the list the footer advertises,
 * the modal never grows past the screen, and the input's buttons fit.
 */

describe("nextSearchIndex", () => {
  test("down starts at the top, walks, and wraps", () => {
    assert.equal(nextSearchIndex(-1, 3, "down"), 0);
    assert.equal(nextSearchIndex(0, 3, "down"), 1);
    assert.equal(nextSearchIndex(2, 3, "down"), 0);
  });

  test("up starts at the bottom, walks, and wraps", () => {
    assert.equal(nextSearchIndex(-1, 3, "up"), 2);
    assert.equal(nextSearchIndex(2, 3, "up"), 1);
    assert.equal(nextSearchIndex(0, 3, "up"), 2);
  });

  test("an empty list picks nothing, and a stale index is pulled back in", () => {
    assert.equal(nextSearchIndex(0, 0, "down"), -1);
    assert.equal(nextSearchIndex(5, 3, "down"), 0);
    assert.equal(nextSearchIndex(5, 3, "up"), 2);
  });
});

describe("SearchModal layout", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "SearchModal.tsx"),
    "utf8",
  );

  test("the modal is capped to the screen and only the list scrolls", () => {
    assert.match(source, /max-h-\[calc\(100dvh-2rem\)\]/);
    assert.match(source, /ref=\{listRef\}[\s\S]{0,200}overflow-y-auto/);
    assert.doesNotMatch(source, /<ScrollArea/);
  });

  test("the arrows and Enter drive the list", () => {
    assert.match(source, /event\.key === "ArrowDown"/);
    assert.match(source, /event\.key === "ArrowUp"/);
    assert.match(source, /navItems\[activeIndex\]\.select\(\)/);
    assert.match(source, /scrollIntoView\(\{ block: "nearest" \}\)/);
  });

  test("the input carries no second ESC badge; the footer shows it", () => {
    const input = source.slice(
      source.indexOf("{/* Search Input Section */}"),
      source.indexOf("{/* Results Section */}"),
    );
    assert.doesNotMatch(input, /<kbd/);
    assert.match(input, /aria-label="Clear search"/);
  });
});

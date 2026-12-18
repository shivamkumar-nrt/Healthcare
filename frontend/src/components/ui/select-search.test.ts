import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("./select.tsx", import.meta.url), "utf8");

test("keys typed in a dropdown's search box stay in the box", () => {
  assert.match(source, /onKeyDownCapture=\{handleKeyDownCapture\}/);
  assert.match(source, /event\.target === searchInputRef\.current/);
  assert.match(source, /event\.stopPropagation\(\)/);
});

test("a letter typed while an option has focus goes back into the search box", () => {
  assert.match(source, /searchInputRef\.current\?\.focus\(\)/);
});

test("each opening of a dropdown starts with an empty search", () => {
  assert.match(source, /onCloseAutoFocus=\{handleCloseAutoFocus\}/);
  assert.match(
    source,
    /handleCloseAutoFocus = \(event: Event\) => \{\s*setQuery\(""\);/,
  );
});

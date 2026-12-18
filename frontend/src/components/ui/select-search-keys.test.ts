import assert from "node:assert/strict";
import { test } from "node:test";
import { belongsInSearchBox } from "./select-search-keys.ts";

const key = (value: string, extra: Partial<KeyboardEvent> = {}) => ({
  key: value,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...extra,
});

test("letters typed while an option has focus go to the search box", () => {
  assert.equal(belongsInSearchBox(key("a")), true);
  assert.equal(belongsInSearchBox(key("1")), true);
});

test("deleting while an option has focus edits the search box", () => {
  assert.equal(belongsInSearchBox(key("Backspace")), true);
  assert.equal(belongsInSearchBox(key("Delete")), true);
});

test("keys that drive the list stay with the list", () => {
  for (const value of [" ", "Enter", "ArrowDown", "ArrowUp", "Escape", "Tab"]) {
    assert.equal(belongsInSearchBox(key(value)), false, value);
  }
  assert.equal(belongsInSearchBox(key("a", { ctrlKey: true })), false);
  assert.equal(belongsInSearchBox(key("a", { metaKey: true })), false);
  assert.equal(belongsInSearchBox(key("a", { altKey: true })), false);
});

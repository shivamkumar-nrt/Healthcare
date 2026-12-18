import assert from "node:assert/strict";
import test from "node:test";

import { opensPos } from "./globalShortcuts";

const key = (overrides: Partial<Parameters<typeof opensPos>[0]> = {}) => ({
  key: "p",
  code: "KeyP",
  altKey: true,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...overrides,
});

test("Alt+P opens the POS from any other screen", () => {
  assert.equal(opensPos(key(), "/dashboard"), true);
  assert.equal(opensPos(key(), "/rx-queue"), true);
  // A keyboard where Alt+P types a symbol still sends KeyP.
  assert.equal(opensPos(key({ key: "π" }), "/delivery"), true);
});

test("on the POS, Alt+P stays the prescribing doctor shortcut", () => {
  assert.equal(opensPos(key(), "/pos"), false);
  assert.equal(opensPos(key(), "/pos?tab=RX"), false);
});

test("only plain Alt+P", () => {
  assert.equal(opensPos(key({ altKey: false }), "/dashboard"), false);
  assert.equal(opensPos(key({ ctrlKey: true }), "/dashboard"), false);
  assert.equal(opensPos(key({ shiftKey: true }), "/dashboard"), false);
  assert.equal(opensPos(key({ key: "o", code: "KeyO" }), "/dashboard"), false);
});

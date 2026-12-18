import assert from "node:assert/strict";
import test from "node:test";

import {
  fieldKeyFor,
  isControlTarget,
  isTypingTarget,
  PAYMENT_MODE_KEYS,
  paymentKeyOutcome,
  paymentModeKey,
  POS_SHORTCUTS,
  shortcutFor,
} from "./posShortcuts";

test("every function key on the legend does what the legend says", () => {
  for (const shortcut of POS_SHORTCUTS.filter((s) => /^F\d+$/.test(s.keys))) {
    assert.equal(shortcutFor({ key: shortcut.keys }, false), shortcut.action, shortcut.keys);
    // Function keys work while typing in a field too: the counter lives in fields.
    assert.equal(shortcutFor({ key: shortcut.keys }, true), shortcut.action, shortcut.keys);
  }
});

test("hold and help have their control-key forms", () => {
  assert.equal(shortcutFor({ key: "h", ctrlKey: true }, true), "hold");
  assert.equal(shortcutFor({ key: "H", metaKey: true }, false), "hold");
  assert.equal(shortcutFor({ key: "/", ctrlKey: true }, false), "help");
  assert.equal(shortcutFor({ key: "p", ctrlKey: true }, false), null);
});

test("cart keys stay with the field while typing", () => {
  assert.equal(shortcutFor({ key: "ArrowDown" }, false), "lineDown");
  assert.equal(shortcutFor({ key: "ArrowDown" }, true), null);
  assert.equal(shortcutFor({ key: "+" }, false), "qtyUp");
  assert.equal(shortcutFor({ key: "-" }, true), null);
  assert.equal(shortcutFor({ key: "Delete" }, false), "removeLine");
  assert.equal(shortcutFor({ key: "Delete" }, true), null);
});

test("ordinary keys and Alt combinations are left alone", () => {
  assert.equal(shortcutFor({ key: "z" }, false), null);
  assert.equal(shortcutFor({ key: "F2", altKey: true }, false), null);
});

test("fields are recognised as typing targets", () => {
  assert.equal(isTypingTarget({ tagName: "input" } as unknown as EventTarget), true);
  assert.equal(isTypingTarget({ tagName: "SELECT" } as unknown as EventTarget), true);
  assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget), true);
  assert.equal(isTypingTarget({ tagName: "BUTTON" } as unknown as EventTarget), false);
  assert.equal(isTypingTarget(null), false);
});

test("F4 waits for a re-priced cart instead of being dropped", () => {
  assert.equal(paymentKeyOutcome(0, false), "none");
  assert.equal(paymentKeyOutcome(0, true), "none");
  // A Disc % was just edited: the quote is in flight.
  assert.equal(paymentKeyOutcome(2, true), "wait");
  assert.equal(paymentKeyOutcome(2, false), "open");
});

test("Enter edits the selected line only when nothing else takes it", () => {
  assert.equal(shortcutFor({ key: "Enter" }, false), "editLine");
  // In a field, or on a button, Enter belongs to that field or button.
  assert.equal(shortcutFor({ key: "Enter" }, true), null);
  assert.equal(shortcutFor({ key: "Enter" }, false, true), null);
});

test("Home and End jump to the first and last cart line", () => {
  assert.equal(shortcutFor({ key: "Home" }, false), "firstLine");
  assert.equal(shortcutFor({ key: "End" }, false), "lastLine");
  assert.equal(shortcutFor({ key: "Home" }, true), null);
});

test("Alt+1 to 5 pick the payment modes in screen order", () => {
  assert.deepEqual([...PAYMENT_MODE_KEYS], ["Cash", "Card", "UPI", "Wallet", "Credit"]);
  assert.equal(paymentModeKey({ key: "1", altKey: true }), 0);
  assert.equal(paymentModeKey({ key: "5", altKey: true }), 4);
  assert.equal(paymentModeKey({ key: "6", altKey: true }), null);
  assert.equal(paymentModeKey({ key: "0", altKey: true }), null);
  assert.equal(paymentModeKey({ key: "1" }), null);
  // Ctrl+digit is the browser's tab switch; left alone.
  assert.equal(paymentModeKey({ key: "1", altKey: true, ctrlKey: true }), null);
});

test("buttons and links are recognised as controls", () => {
  assert.equal(isControlTarget({ tagName: "BUTTON" } as unknown as EventTarget), true);
  assert.equal(isControlTarget({ tagName: "a" } as unknown as EventTarget), true);
  assert.equal(
    isControlTarget({ tagName: "DIV", getAttribute: () => "button" } as unknown as EventTarget),
    true,
  );
  assert.equal(isControlTarget({ tagName: "BODY", getAttribute: () => null } as unknown as EventTarget), false);
  assert.equal(isControlTarget(null), false);
});

test("Alt+letters go to the bill's fields from anywhere", () => {
  assert.equal(fieldKeyFor({ key: "d", altKey: true }), "pos-bill-disc");
  assert.equal(fieldKeyFor({ key: "N", altKey: true }), "pos-name");
  assert.equal(fieldKeyFor({ key: "p", altKey: true }), "pos-doctor");
  assert.equal(fieldKeyFor({ key: "r", altKey: true }), "pos-remark");
  assert.equal(fieldKeyFor({ key: "d" }), null);
  assert.equal(fieldKeyFor({ key: "x", altKey: true }), null);
  assert.equal(fieldKeyFor({ key: "d", altKey: true, ctrlKey: true }), null);
});

test("Ctrl+arrows move the cart line even from inside a field", () => {
  assert.equal(shortcutFor({ key: "ArrowDown", ctrlKey: true }, true), "lineDown");
  assert.equal(shortcutFor({ key: "ArrowUp", ctrlKey: true }, false), "lineUp");
});

test("letters act on the selected line only off a field", () => {
  assert.equal(shortcutFor({ key: "q" }, false), "editLine");
  assert.equal(shortcutFor({ key: "Q" }, false), "editLine");
  assert.equal(shortcutFor({ key: "d" }, false), "lineDiscount");
  assert.equal(shortcutFor({ key: "e" }, false), "fefoReason");
  assert.equal(shortcutFor({ key: "s" }, false), "substitutes");
  assert.equal(shortcutFor({ key: "a" }, false), "approval");
  assert.equal(shortcutFor({ key: "q" }, true), null);
});

test("a number box (Disc %) passes its letters to the cart", () => {
  assert.equal(shortcutFor({ key: "q" }, true, false, true), "editLine");
  assert.equal(shortcutFor({ key: "d" }, true, false, true), "lineDiscount");
  assert.equal(shortcutFor({ key: "e" }, true, false, true), "fefoReason");
  assert.equal(shortcutFor({ key: "5" }, true, false, true), null);
  assert.equal(shortcutFor({ key: "ArrowUp" }, true, false, true), null);
  // A text box keeps every letter.
  assert.equal(shortcutFor({ key: "q" }, true, false, false), null);
});

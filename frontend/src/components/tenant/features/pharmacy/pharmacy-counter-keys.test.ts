import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  COUNTER_SHORTCUTS,
  emptyScanState,
  feedScanner,
  formatChord,
  resolveShortcut,
} from "./pharmacy-counter-keys.ts";

const press = (
  key: string,
  modifiers: Partial<{
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  }> = {},
) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...modifiers,
});

describe("resolveShortcut", () => {
  it("maps the function keys the counter works from", () => {
    assert.equal(resolveShortcut(press("F2")), "focusSearch");
    assert.equal(resolveShortcut(press("F9")), "completeSale");
    assert.equal(resolveShortcut(press("F8")), "holdBill");
  });

  it("treats Cmd as Ctrl, because the counter may be a Mac", () => {
    assert.equal(
      resolveShortcut(press("Delete", { metaKey: true })),
      "newBill",
    );
    assert.equal(
      resolveShortcut(press("Delete", { ctrlKey: true })),
      "newBill",
    );
  });

  it("does not fire a chorded shortcut without its modifier", () => {
    // Backspace alone must delete a character, not the last line of the bill.
    assert.equal(resolveShortcut(press("Backspace")), null);
    assert.equal(
      resolveShortcut(press("Backspace", { ctrlKey: true })),
      "removeLastLine",
    );
  });

  it("returns null for a key that means nothing here", () => {
    assert.equal(resolveShortcut(press("q")), null);
    assert.equal(resolveShortcut(press("F1")), null);
  });

  it("lets Escape out even while typing", () => {
    assert.equal(
      resolveShortcut(press("Escape"), { isTyping: true }),
      "dismiss",
    );
  });

  it("never binds a bare printable key", () => {
    // A pharmacist typing a drug name must not trigger anything. Any bare
    // single-character binding would make the search box unusable.
    const offenders = COUNTER_SHORTCUTS.filter(
      (binding) =>
        binding.chord.key.length === 1 &&
        !binding.chord.ctrl &&
        !binding.chord.alt,
    );
    assert.deepEqual(offenders, []);
  });

  it("binds each action exactly once", () => {
    const actions = COUNTER_SHORTCUTS.map((binding) => binding.action);
    assert.equal(new Set(actions).size, actions.length);
  });

  it("binds each chord exactly once", () => {
    const chords = COUNTER_SHORTCUTS.map((binding) =>
      formatChord(binding.chord),
    );
    assert.equal(new Set(chords).size, chords.length);
  });
});

describe("formatChord", () => {
  it("reads the way a help card should", () => {
    assert.equal(formatChord({ key: "F9" }), "F9");
    assert.equal(formatChord({ key: "Delete", ctrl: true }), "Ctrl + Delete");
    assert.equal(formatChord({ key: " " }), "Space");
  });
});

describe("feedScanner", () => {
  /** Type a whole string at a fixed inter-key gap. */
  const type = (text: string, gapMs: number, startAt = 1000) => {
    let state = emptyScanState();
    let now = startAt;
    let scanned: string | null = null;
    for (const character of text) {
      const result = feedScanner(state, { key: character }, now);
      state = result.state;
      now += gapMs;
    }
    const closed = feedScanner(state, { key: "Enter" }, now);
    scanned = closed.scanned;
    return { scanned, state: closed.state };
  };

  it("recognises a fast burst ending in Enter as a scan", () => {
    const { scanned } = type("8901234567890", 8);
    assert.equal(scanned, "8901234567890");
  });

  it("ignores a human typing the same characters", () => {
    // ~120ms between keys is a fast typist, and nothing like a scanner.
    const { scanned } = type("8901234567890", 120);
    assert.equal(scanned, null);
  });

  it("ignores a burst too short to be a barcode", () => {
    const { scanned } = type("12", 8);
    assert.equal(scanned, null);
  });

  it("abandons the burst when a non-character key interrupts it", () => {
    let state = emptyScanState();
    let now = 1000;
    for (const character of "8901") {
      state = feedScanner(state, { key: character }, now).state;
      now += 8;
    }
    // An arrow key means a person is involved.
    state = feedScanner(state, { key: "ArrowLeft" }, now).state;
    assert.equal(state.buffer, "");

    now += 8;
    const closed = feedScanner(state, { key: "Enter" }, now);
    assert.equal(closed.scanned, null);
  });

  it("starts a new burst when the gap says the last one ended", () => {
    let state = emptyScanState();
    state = feedScanner(state, { key: "9" }, 1000).state;
    // A long pause: this is a different keystroke entirely.
    state = feedScanner(state, { key: "8" }, 5000).state;
    assert.equal(state.buffer, "8");
  });

  it("clears the buffer after a scan, so two scans do not merge", () => {
    const first = type("8901234567890", 8, 1000);
    assert.equal(first.state.buffer, "");
    assert.equal(first.state.lastAt, null);

    const second = type("4006381333931", 8, 9000);
    assert.equal(second.scanned, "4006381333931");
  });

  it("does not report a scan on a bare Enter", () => {
    const result = feedScanner(emptyScanState(), { key: "Enter" }, 1000);
    assert.equal(result.scanned, null);
  });
});

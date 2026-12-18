import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  DIALOG_LAYER_SELECTOR,
  guardAgainstOtherLayers,
  isEventInOtherDialogLayer,
} from "./dialog-layers";

/** A stand-in element whose `closest` answers with a fixed layer. */
function elementIn(layer: object | null) {
  return {
    closest(selector: string) {
      assert.equal(selector, DIALOG_LAYER_SELECTOR);
      return layer;
    },
  };
}

function fakeEvent(target: unknown) {
  return {
    target: target as EventTarget | null,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

test("the selector covers Radix dialogs, alert dialogs, sheets and hand-built ones", () => {
  for (const part of [
    '[data-slot="dialog-content"]',
    '[data-slot="alert-dialog-content"]',
    '[data-slot="sheet-content"]',
    '[role="dialog"]',
    '[role="alertdialog"]',
  ]) {
    assert.ok(DIALOG_LAYER_SELECTOR.split(",").includes(part), part);
  }
});

test("an event inside another dialog layer belongs to that layer", () => {
  const own = {};
  const other = {};
  assert.equal(isEventInOtherDialogLayer(elementIn(other), own), true);
});

test("an event inside this dialog, or in no dialog at all, is not another layer's", () => {
  const own = {};
  assert.equal(isEventInOtherDialogLayer(elementIn(own), own), false);
  assert.equal(isEventInOtherDialogLayer(elementIn(null), own), false);
});

test("targets that are not elements are treated as outside, not as a layer", () => {
  const own = {};
  for (const target of [null, undefined, "x", 1, {}, { closest: "nope" }]) {
    assert.equal(isEventInOtherDialogLayer(target, own), false);
  }
});

test("the guard cancels an event from a layer on top and keeps it from the caller", () => {
  const own = {};
  const calls: unknown[] = [];
  const guarded = guardAgainstOtherLayers(
    own,
    (event: ReturnType<typeof fakeEvent>) => calls.push(event),
  );
  const event = fakeEvent(elementIn({}));
  guarded(event);
  assert.equal(event.defaultPrevented, true, "the dialog underneath stays open");
  assert.deepEqual(calls, [], "its own outside / Escape handler never sees it");
});

test("the guard passes a genuine outside event through untouched", () => {
  const own = {};
  const calls: unknown[] = [];
  const guarded = guardAgainstOtherLayers(
    own,
    (event: ReturnType<typeof fakeEvent>) => calls.push(event),
  );
  const outside = fakeEvent(elementIn(null));
  guarded(outside);
  assert.equal(outside.defaultPrevented, false, "the dialog may still dismiss");
  assert.deepEqual(calls, [outside]);

  const inside = fakeEvent(elementIn(own));
  guarded(inside);
  assert.equal(inside.defaultPrevented, false);
  assert.equal(calls.length, 2);
});

test("the guard works without a caller handler", () => {
  const guarded = guardAgainstOtherLayers({}, undefined);
  const fromAbove = fakeEvent(elementIn({}));
  guarded(fromAbove);
  assert.equal(fromAbove.defaultPrevented, true);
  const outside = fakeEvent(elementIn(null));
  guarded(outside);
  assert.equal(outside.defaultPrevented, false);
});

for (const [file, primitive] of [
  ["dialog.tsx", "<DialogPrimitive.Content"],
  ["sheet.tsx", "<SheetPrimitive.Content"],
] as const) {
  test(`${file}: the content routes every dismissal path through the guard`, () => {
    const source = fs.readFileSync(path.join(import.meta.dirname, file), "utf8");
    assert.ok(source.includes('import { guardAgainstOtherLayers } from "./dialog-layers";'));
    for (const prop of [
      "onEscapeKeyDown",
      "onPointerDownOutside",
      "onFocusOutside",
      "onInteractOutside",
    ]) {
      assert.match(
        source,
        new RegExp(`${prop}=\\{guardAgainstOtherLayers\\(\\s*own,\\s*${prop},?\\s*\\)\\}`),
        prop,
      );
    }
    // The guard props come after the caller's spread, so they cannot be overridden.
    const content = source.slice(source.indexOf(primitive));
    assert.ok(content.indexOf("{...props}") < content.indexOf("onEscapeKeyDown={guard"));
    assert.ok(source.includes("ref={setContentRef}"));
  });
}

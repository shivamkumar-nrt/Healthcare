import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * OPD > appointment > Add Service, driven from the keyboard.
 *
 * Reported as "keyboard action not working": typing in the sheet's search
 * filtered the services, but ↓/↑ and Enter did nothing — the only way to add
 * one was clicking its + button. The search now uses the shared keyboard hook
 * (`src/lib/use-picker-keyboard.ts`, whose key rules are tested there); these
 * guard the wiring. The same sheet is used by the booking wizard, so both get it.
 */

const dir = import.meta.dirname;
const sheet = fs
  .readFileSync(path.join(dir, "ServicePickerSheet.tsx"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

describe("Add service sheet keyboard", () => {
  test("the search field takes the keys and announces itself as a combobox", () => {
    assert.match(sheet, /const keyboard = usePickerKeyboard\(\{/);
    assert.match(sheet, /\{\.\.\.keyboard\.comboboxProps\}/);
    assert.match(sheet, /onKeyDown=\{keyboard\.onKeyDown\}/);
  });

  test("the list is always shown, so Escape is left to close the sheet", () => {
    assert.match(sheet, /inline: true,/);
  });

  test("results are a listbox of options that never take focus from the field", () => {
    assert.match(sheet, /id=\{listboxId\}\s+role="listbox"/);
    assert.match(sheet, /role="option"\s+aria-selected=\{index === keyboard\.activeIndex\}/);
    assert.match(sheet, /tabIndex=\{-1\}/);
  });

  test("Enter and a click add through the same path", () => {
    assert.match(sheet, /onPick: pickOption,/);
    assert.match(sheet, /if \(!isAdding\) pickOption\(option\);/);
    assert.match(sheet, /selectable: !isAdding,/, "no second add while one is being saved");
  });

  test("the highlight is not reset by a re-render that keeps the same matches", () => {
    assert.match(sheet, /const visible = useMemo\(\s*\(\) => filterServicePickerOptions\(options, search\),\s*\[options, search\],?\s*\)/);
  });
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * Appointment Booking > Select Patient, driven from the keyboard.
 *
 * Reported as "keyboard action not working": typing a name listed matching
 * patients, but ↓/↑ did nothing, so reception had to reach for the mouse at the
 * very first step of every booking. The search now uses the shared keyboard
 * hook (`src/lib/use-picker-keyboard.ts`, whose key rules are tested there);
 * these guard the wiring on this screen.
 */

const dir = import.meta.dirname;
const wizard = fs.readFileSync(path.join(dir, "ReceptionBookingWizard.tsx"), "utf8");

describe("booking patient search keyboard", () => {
  test("the search field takes its keys and announces itself as a combobox", () => {
    assert.match(wizard, /const patientKeyboard = usePickerKeyboard\(\{/);
    assert.match(wizard, /\{\.\.\.patientKeyboard\.comboboxProps\}/);
    assert.match(wizard, /onKeyDown=\{patientKeyboard\.onKeyDown\}/);
  });

  test("results are a listbox of options that never steal focus from the field", () => {
    assert.match(wizard, /id=\{patientListboxId\}\s+role="listbox"/);
    assert.match(wizard, /role="option"\s+aria-selected=\{index === patientKeyboard\.activeIndex\}/);
    assert.match(wizard, /tabIndex=\{-1\}/);
  });

  // Two paths would let Enter load a patient differently from a click.
  test("Enter and a click load the patient the same way", () => {
    assert.match(wizard, /onPick: pickPatient,/);
    assert.match(wizard, /onClick=\{\(\) => pickPatient\(patient\)\}/);
  });

  test("typing after Escape brings the matches back", () => {
    assert.match(wizard, /setQuery\(event\.target\.value\);\s+setIsResultListDismissed\(false\);/);
  });

  /*
   * Why the hook claims Escape before any dialog: this wizard is opened in
   * dialogs that honour Escape. If every host started refusing it, the claim
   * would be harmless; while any honours it, Escape on the list would otherwise
   * close the whole booking form. Asserted so the reason stays true.
   */
  test("at least one host dialog honours Escape, which is why the list claims it", () => {
    const features = path.join(dir, "..");
    const honouring = [
      path.join(features, "opd", "OPDDashboardPage.tsx"),
      path.join(features, "schedule", "ScheduleCalendarPage.tsx"),
    ].filter((host) => {
      const source = fs.readFileSync(host, "utf8");
      const at = source.indexOf("<ReceptionBookingWizard");
      const dialog = source.slice(source.lastIndexOf("<DialogContent", at), at);
      return !/onEscapeKeyDown=\{\(event\) => event\.preventDefault\(\)\}/.test(dialog);
    });
    assert.ok(honouring.length > 0);
  });
});

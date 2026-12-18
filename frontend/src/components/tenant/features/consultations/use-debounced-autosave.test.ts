import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import { autosaveStatus, isAutosaveDirty } from "./use-debounced-autosave.ts";

describe("consultation auto-save", () => {
  test("nothing is saved until the doctor changes something", () => {
    // Not loaded yet: never dirty, whatever the editor holds.
    assert.equal(isAutosaveDirty({ enabled: false, baseline: null, lastSaved: null, signature: "a" }), false);
    // Loaded, untouched.
    assert.equal(isAutosaveDirty({ enabled: true, baseline: "a", lastSaved: null, signature: "a" }), false);
    // Typed.
    assert.equal(isAutosaveDirty({ enabled: true, baseline: "a", lastSaved: null, signature: "b" }), true);
    // Saved, then nothing new.
    assert.equal(isAutosaveDirty({ enabled: true, baseline: "a", lastSaved: "b", signature: "b" }), false);
    // Typing back to what was loaded after a save is still a change to save.
    assert.equal(isAutosaveDirty({ enabled: true, baseline: "a", lastSaved: "b", signature: "a" }), true);
  });

  test("the status says what is happening", () => {
    const at = new Date();
    assert.equal(autosaveStatus({ saving: true, failed: true, dirty: true, savedAt: at }), "saving");
    assert.equal(autosaveStatus({ saving: false, failed: true, dirty: true, savedAt: at }), "error");
    assert.equal(autosaveStatus({ saving: false, failed: false, dirty: true, savedAt: null }), "pending");
    assert.equal(autosaveStatus({ saving: false, failed: false, dirty: false, savedAt: at }), "saved");
    assert.equal(autosaveStatus({ saving: false, failed: false, dirty: false, savedAt: null }), "idle");
  });

  test("the consultation screen saves on its own, safely", () => {
    const page = readFileSync(join(import.meta.dirname, "StartConsultationPage.tsx"), "utf8");
    // Only from data that really loaded: an editor emptied by a failed load
    // must never be saved over the stored note or prescription.
    assert.match(page, /enabled: isDoctorNoteLoaded/);
    assert.match(page, /!isPrescriptionDetailLoading && isPrescriptionLoadOk && !isPrescriptionSigned/);
    // The answer is not written back into what the doctor is typing.
    assert.match(page, /savePrescriptionProgress\("drafted", \{ hydrate: false \}\)/);
    // The doctor note has no Save button any more.
    assert.doesNotMatch(page, /handleSaveDoctorNote|isSavingDoctorNote/);
    assert.match(page, /status=\{doctorNoteAutosave\.status\}/);
    // Observations and the Examination tab are saved too.
    assert.match(page, /status=\{patientNotesAutosave\.status\}/);
    assert.doesNotMatch(page, /handleSavePatientNotes/);
    assert.match(page, /setExamination\(hydratedState\.examination\)/);
  });
});

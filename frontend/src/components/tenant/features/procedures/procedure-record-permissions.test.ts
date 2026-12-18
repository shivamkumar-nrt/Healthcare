import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * Reception may start a procedure record but not change or sign one (the API
 * guards update with procedure.workflow:update, staff sign-offs with
 * procedure.workflow:status and the doctor's with opd.consultation:emr).
 * The user asked that such controls are not shown at all, rather than shown
 * and refused with "Permission denied".
 */
const PAGE = fs.readFileSync(
  path.join(import.meta.dirname, "ProcedureRecordPage.tsx"),
  "utf8",
);

describe("procedure record controls follow the user's permissions", () => {
  test("each control is gated on the permission its endpoint requires", () => {
    assert.match(PAGE, /canUpdateRecord =[\s\S]*?"tenant:procedure\.workflow:update"/);
    assert.match(PAGE, /canSignAsTherapist =[\s\S]*?"tenant:procedure\.workflow:therapist-sign-off"/);
    assert.match(PAGE, /canSignAsFloorManager =[\s\S]*?"tenant:procedure\.workflow:floor-sign-off"/);
    assert.match(PAGE, /canSignAsDoctor =[\s\S]*?"tenant:opd\.consultation:emr"/);
  });

  test("a saved record without update permission is read-only with no save button", () => {
    assert.match(PAGE, /const readOnly = Boolean\(record\) && !canUpdateRecord;/);
    assert.match(PAGE, /const disabled = locked \|\| isSaving \|\| readOnly;/);
    assert.match(PAGE, /\{readOnly && !locked \? \(/);
    assert.match(PAGE, /step === "record" && !locked && !readOnly \?/);
  });

  test("sign-off buttons and amendments are hidden without the right", () => {
    // Each staff card on its own permission.
    assert.equal((PAGE.match(/canSign=\{canSignAsTherapist\}/g) ?? []).length, 1);
    assert.equal((PAGE.match(/canSign=\{canSignAsFloorManager\}/g) ?? []).length, 1);
    assert.equal((PAGE.match(/canSign=\{canSignAsDoctor\}/g) ?? []).length, 1);
    assert.match(PAGE, /!canSign \? \(\s*<p[^>]*>Awaiting sign-off<\/p>/);
    assert.match(PAGE, /\{locked && canUpdateRecord \? \(/);
  });
});

/**
 * A Therapist books and writes up sittings but does not manage them: on the
 * calendar's booking popup it sees only the record and the patient's details.
 */
const POPUP = fs.readFileSync(
  path.join(import.meta.dirname, "ProcedureBookingModal.tsx"),
  "utf8",
);

describe("booking popup for procedure staff who only sign as therapist", () => {
  test("is view-only when the therapist sign-off is held without status", () => {
    assert.match(
      POPUP,
      /const viewOnly =\s*can\("procedure\.workflow", "therapist-sign-off"\) &&\s*!can\("procedure\.workflow", "status"\);/,
    );
    assert.match(POPUP, /const canUpdate = !viewOnly && can\("procedure\.workflow", "update"\);/);
  });

  test("hides book-another and full edit, and disables every field", () => {
    assert.match(POPUP, /\{onBookAnother && !viewOnly \? \(/);
    assert.match(POPUP, /\{viewOnly \? \(\s*<span \/>\s*\) : \(\s*<Button[\s\S]*?Full edit/);
    // Six since the Room row went (02-11-2026).
    assert.ok((POPUP.match(/disabled=\{viewOnly\}/g) ?? []).length >= 6);
  });
});

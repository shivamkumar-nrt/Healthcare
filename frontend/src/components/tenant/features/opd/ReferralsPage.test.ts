import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("referral create validates doctor departments before sending payload", () => {
  const filePath = path.join(import.meta.dirname, "ReferralsPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /if \(!selectedSourceDoctor\?\.departmentId\) \{/);
  assert.match(source, /Selected referring doctor must have a department/);
  assert.match(source, /sourceDepartmentId: selectedSourceDoctor\.departmentId/);
  assert.doesNotMatch(source, /sourceDepartmentId: selectedSourceDoctor\?\.departmentId \|\| ""/);
  assert.match(source, /Selected target doctor must have a department/);
  assert.match(source, /form\.formState\.errors\.sourceDoctorId\?\.message/);
});

/*
 * "Data is not refreshing": a referral was saved but the list still showed the
 * old rows. Creating only reset to page one, which is no change when the desk is
 * already there, so nothing was fetched.
 */
test("creating a referral fetches the list again even on page one", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  assert.match(code, /\}, \[loadReferrals, refreshToken, activeBranchId\]\);/, "the load effect re-runs on the token");
  const afterCreate = code.slice(code.indexOf("await appointmentsService.createReferral(payload);"));
  assert.match(afterCreate.slice(0, 400), /setRefreshToken\(\(token\) => token \+ 1\);/);
});

/*
 * "Referral is not showing based on selected branch": the picked branch rides
 * on every request, but the list was never fetched again when it changed.
 */
test("changing the header branch fetches the list again from page one", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  assert.match(code, /const activeBranchId = activeBranch\?\.id \?\? null;/);
  assert.match(code, /\}, \[loadReferrals, refreshToken, activeBranchId\]\);/);
  assert.match(code, /\}, \[debouncedSearch, statusFilter, typeFilter, activeBranchId\]\);/);
});

/*
 * "Same doctor for Referring doctor and Target doctor creates the referral."
 */
test("an internal referral to the referring doctor is refused on the target field", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");
  const schema = source.slice(source.indexOf("const newReferralSchema"), source.indexOf("type NewReferralFormValues"));

  assert.match(schema, /value\.targetDoctorId === value\.sourceDoctorId/);
  assert.match(schema, /path: \["targetDoctorId"\],\s*message: "Target doctor must be different from the referring doctor"/);
  const onSubmit = source.slice(source.indexOf("const onSubmit"), source.indexOf("const columns"));
  assert.match(onSubmit, /lower\.includes\("must be different"\)/);
});

test("a status change refreshes the counters, not just the row", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  // The change itself is sent by `updateStatus`, shared by every action and the
  // decline dialog (QA A220).
  const action = code.slice(code.indexOf("const updateStatus"), code.indexOf("const openReferralDetail"));
  assert.match(action, /setRefreshToken\(\(token\) => token \+ 1\);/);
});

test("a slower, older list request cannot overwrite a newer one", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");
  assert.match(source, /const seq = \+\+requestSeq\.current;/);
  assert.match(source, /if \(seq !== requestSeq\.current\) return;\s+setReferrals\(response\.items\);/);
});

/*
 * "Referrals - create time accepting old date": the appointment date on a new
 * referral took any day, including ones already over.
 */
test("a referral's appointment date cannot be in the past", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");

  // The picker offers no past day…
  assert.match(source, /type="date"\s+min=\{getTodayIsoDate\(\)\}/);
  // …a typed one is refused before the request…
  assert.match(source, /value\.targetAppointmentDate < getTodayIsoDate\(\)/);
  assert.match(source, /path: \["targetAppointmentDate"\],\s+message: "Appointment date cannot be in the past"/);
  // …and the refusal is shown under the field, which is now labelled.
  assert.match(source, /form\.formState\.errors\.targetAppointmentDate\?\.message/);
  assert.match(source, /id="referral-target-appointment-date"\s+label="Preferred appointment date"/);
  // The form's own message, not the browser's tooltip, like every other field here.
  assert.match(source, /<form onSubmit=\{onSubmit\} noValidate/);
});

/*
 * "Referrals - mandatory sign needed": the New Referral form was placeholders
 * only, so nothing said what it would refuse to save without — and the patient
 * and external doctor-name/department errors were never displayed at all.
 */
test("every field the schema requires carries the mark and shows its own error", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");
  const field = (label: string) => {
    const at = source.indexOf(`label="${label}"`);
    assert.notEqual(at, -1, `${label} is labelled`);
    return source.slice(source.lastIndexOf("<ReferralFormField", at), source.indexOf(">", at) + 1);
  };
  const isMarked = (tag: string) => /\srequired[\s>]/.test(tag);

  // Required by newReferralSchema: patientId, sourceDoctorId, and by type the
  // target doctor or the external name + department.
  for (const [label, key] of [
    ["Patient", "patientId"],
    ["Referred by", "sourceDoctorId"],
    ["Referred to", "targetDoctorId"],
    ["Doctor name", "targetDoctorName"],
    ["Department", "targetDepartmentName"],
  ] as const) {
    const tag = field(label);
    assert.ok(isMarked(tag), `${label} is marked required`);
    assert.ok(tag.includes(`error={form.formState.errors.${key}?.message}`), `${label} shows its error`);
  }
  // The two enums have defaults but are still values the referral must have.
  assert.ok(isMarked(field("Type")));
  assert.ok(isMarked(field("Urgency")));

  for (const optional of ["Hospital", "Diagnosis", "Preferred appointment date", "Reason for referral", "Additional notes"]) {
    assert.ok(!isMarked(field(optional)), `${optional} is optional`);
  }

  assert.ok(source.includes('<span aria-hidden="true" className="ml-0.5 text-red-500">'));
  assert.ok(source.includes('<span className="sr-only"> (required)</span>'));
});

/*
 * #95: an outside doctor could not be reached. External referrals take an
 * optional doctor email and phone, validated like the API, sent only on the
 * external branch of the payload, and shown in the details drawer.
 */
test("external referrals carry optional doctor email and phone", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  assert.match(code, /targetDoctorEmail: z\.string\(\)\.trim\(\)\.max\(320/);
  assert.ok(code.includes(String.raw`REFERRAL_DOCTOR_PHONE_PATTERN = /^[+0-9()\-\s]{6,32}$/;`), "phone rule mirrors the API");
  assert.match(code, /path: \["targetDoctorEmail"\], message: "Enter a valid doctor email address"/);
  assert.match(code, /path: \["targetDoctorPhone"\], message: "Enter a valid doctor phone number"/);

  // Only on the external side of the payload.
  const externalBranch = code.slice(code.indexOf("targetDoctorName: values.targetDoctorName"));
  assert.match(externalBranch.slice(0, 500), /targetDoctorEmail: values\.targetDoctorEmail\?\.trim\(\) \|\| undefined/);
  assert.match(externalBranch.slice(0, 500), /targetDoctorPhone: values\.targetDoctorPhone\?\.trim\(\) \|\| undefined/);
  const internalBranch = code.slice(code.indexOf('...(values.referralType === "Internal"'), code.indexOf("targetDoctorName: values.targetDoctorName"));
  assert.doesNotMatch(internalBranch, /targetDoctorEmail/);

  // The inputs live in the external block of the form, with their errors.
  const externalForm = code.slice(code.indexOf('id="referral-target-doctor-name"'), code.indexOf('title="Clinical details"'));
  assert.match(externalForm, /form\.register\("targetDoctorEmail"\)/);
  assert.match(externalForm, /form\.register\("targetDoctorPhone"\)/);
  assert.match(externalForm, /form\.formState\.errors\.targetDoctorEmail\?\.message/);
  assert.match(externalForm, /form\.formState\.errors\.targetDoctorPhone\?\.message/);

  // API refusals land on the field.
  assert.match(code, /form\.setError\("targetDoctorEmail"/);
  assert.match(code, /form\.setError\("targetDoctorPhone"/);

  // And the details drawer shows them.
  assert.match(code, /<ReferralDetailField label="Doctor email" value=\{referral\.targetDoctorEmail\} \/>/);
  assert.match(code, /<ReferralDetailField label="Doctor phone" value=\{referral\.targetDoctorPhone\} \/>/);
});

/*
 * QA A220 / A227 / A228: Decline asks for a reason (sent as the API's
 * feedbackNotes and shown in the details drawer); Accept and Complete are
 * confirmed first, like Cancel.
 */
test("status changes are confirmed, and a decline carries its reason", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  const handler = code.slice(code.indexOf("const handleStatusAction"), code.indexOf("const openReferralDetail"));
  assert.match(handler, /if \(status === "Declined"\) \{\s*setDecliningReferral\(referral\);\s*return;\s*\}/);
  assert.match(handler, /await confirmAction\(\s*referralStatusConfirmation\(status, referral\.patientName\),?\s*\)/);
  assert.doesNotMatch(handler, /status === "Declined" \|\| status === "Cancelled"/, "no status skips the confirmation");

  assert.match(code, /<ReferralDeclineDialog/);
  assert.match(code, /updateReferralStatus\(referral\.id, feedbackNotes === undefined \? \{ status \} : \{ status, feedbackNotes \}\)/);
  assert.match(code, /label=\{referral\.status === "Declined" \? "Reason for declining" : "Feedback"\}/);

  const dialog = fs.readFileSync(path.join(import.meta.dirname, "ReferralDeclineDialog.tsx"), "utf8");
  assert.match(dialog, /useForm<ReferralDeclineValues>/);
  assert.match(dialog, /zodResolver\(referralDeclineSchema\)/);
  assert.match(dialog, /setError\("reason"/);
  assert.ok(dialog.includes('<span aria-hidden="true" className="ml-0.5 text-red-500">'), "required mark");
});

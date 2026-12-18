import assert from "node:assert/strict";
import test from "node:test";

import { createAdmissionSchema, emptyForm } from "../admission-form";
import {
  NEW_ADMISSION_STEPS,
  addComplaint,
  addDaysToDate,
  expectedStayDays,
  firstStepWithError,
  removeComplaint,
  splitComplaints,
  stepsWithErrors,
} from "./steps";

test("every admission field belongs to exactly one step", () => {
  // `ward` only remembers the picked bed's ward; the bed itself is validated.
  const formFields = Object.keys(emptyForm).filter((field) => field !== "ward");
  const owners = new Map<string, string[]>();
  for (const step of NEW_ADMISSION_STEPS) {
    for (const field of step.fields) {
      owners.set(field, [...(owners.get(field) ?? []), step.id]);
    }
  }
  for (const field of formFields) {
    assert.equal(owners.get(field)?.length, 1, `${field} → ${owners.get(field)}`);
  }
  assert.deepEqual([...owners.keys()].filter((f) => !formFields.includes(f)), []);
});

test("an empty form sends the desk back to the first step with a problem", () => {
  const result = createAdmissionSchema("INR").safeParse({ ...emptyForm });
  assert.equal(result.success, false);
  const fields = result.error!.issues.map((issue) => String(issue.path[0]));
  assert.equal(firstStepWithError(NEW_ADMISSION_STEPS, fields), 0);
  const marked = stepsWithErrors(NEW_ADMISSION_STEPS, fields);
  // Patient, admission, bed, attendant and payment all need input; review doesn't.
  assert.deepEqual([...marked].sort(), [0, 1, 2, 3, 4]);
  assert.equal(firstStepWithError(NEW_ADMISSION_STEPS, []), -1);
});

test("MLC details are flagged even while later steps are still empty", () => {
  const result = createAdmissionSchema("INR").safeParse({
    ...emptyForm,
    patientId: "p-1",
    isMlc: true,
  });
  const fields = result.error!.issues.map((issue) => String(issue.path[0]));
  assert.ok(fields.includes("mlcNumber"));
  assert.ok(fields.includes("mlcPoliceStation"));
});

test("expected discharge can't be before the admission date", () => {
  const schema = createAdmissionSchema("INR");
  const errorsFor = (expectedDischarge: string) => {
    const result = schema.safeParse({
      ...emptyForm,
      admittedOn: "2026-10-06T10:00",
      expectedDischarge,
    });
    return result.success
      ? []
      : result.error.issues.filter((i) => i.path[0] === "expectedDischarge");
  };
  assert.equal(errorsFor("2026-10-05").length, 1);
  assert.equal(errorsFor("2026-10-06").length, 0);
  assert.equal(errorsFor("").length, 0);
});

test("complaint chips are de-duplicated and trimmed", () => {
  let value = addComplaint("", " Fever ");
  value = addComplaint(value, "cough");
  value = addComplaint(value, "FEVER");
  assert.equal(value, "Fever, cough");
  assert.deepEqual(splitComplaints("a, ,b,"), ["a", "b"]);
  assert.equal(removeComplaint(value, "Fever"), "cough");
});

test("quick discharge dates and the stay length count both ends", () => {
  assert.equal(addDaysToDate("2026-10-30T09:00", 3), "2026-11-02");
  assert.equal(expectedStayDays("2026-10-06T22:00", "2026-10-06"), 1);
  assert.equal(expectedStayDays("2026-10-06T09:00", "2026-10-09"), 4);
  assert.equal(expectedStayDays("2026-10-06T09:00", "2026-10-05"), null);
  assert.equal(expectedStayDays("2026-10-06T09:00", ""), null);
});

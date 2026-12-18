import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  describePatientContactFailure,
  resolvePatientContactChanges,
} from "./appointment-patient-contact.helpers.ts";

/**
 * Editing a patient's phone number on the appointment form.
 *
 * Reported from the clinic: the number was changed, "Appointment updated
 * successfully" was shown, and reopening the booking showed the old number
 * again. The form accepted the edit, reported success, and discarded it — the
 * save built an appointment payload, which carries a `patientId` and no contact
 * fields, so for an existing patient the three editable fields went nowhere.
 * They were only ever written on the path that CREATES a patient.
 */

const patient = {
  fullName: "Nobita",
  phone: "+91 74782 34656",
  email: "nobita@gmail.com",
};

describe("which patient fields a booking save has to write", () => {
  test("a changed phone number is sent, in the API's format", () => {
    const changes = resolvePatientContactChanges(patient, {
      ...patient,
      phone: "+91 98765 43210",
    });

    assert.deepEqual(changes, { fullName: "Nobita", phone: "+919876543210" });
  });

  test("nothing is sent when nothing changed", () => {
    /*
     * Not just tidiness. Editing a patient needs
     * `patient.registration:create`, which a receptionist who may edit bookings
     * need not hold — writing on every save would fail an edit that never
     * touched the patient.
     */
    assert.equal(resolvePatientContactChanges(patient, { ...patient }), null);
  });

  test("the same number typed differently is not a change", () => {
    // "+917478234656" and "+91 74782 34656" are one number. Comparing the
    // display strings would call every save a change.
    assert.equal(
      resolvePatientContactChanges(patient, {
        ...patient,
        phone: "+917478234656",
      }),
      null,
    );
    assert.equal(
      resolvePatientContactChanges(patient, { ...patient, phone: "7478234656" }),
      null,
    );
  });

  test("email case and stray spaces are not a change", () => {
    // The server lowercases and trims what it stores, so a raw comparison would
    // report a difference that writing could never settle.
    assert.equal(
      resolvePatientContactChanges(patient, {
        ...patient,
        email: "  Nobita@Gmail.com ",
      }),
      null,
    );
  });

  test("a changed name is sent", () => {
    const changes = resolvePatientContactChanges(patient, {
      ...patient,
      fullName: "Nobita Nobi",
    });

    assert.deepEqual(changes, { fullName: "Nobita Nobi" });
  });

  test("the name always rides along, because the API requires it", () => {
    // Even when only the email moved.
    const changes = resolvePatientContactChanges(patient, {
      ...patient,
      email: "nobi@gmail.com",
    });

    assert.deepEqual(changes, { fullName: "Nobita", email: "nobi@gmail.com" });
  });

  test("all three move together when all three changed", () => {
    const changes = resolvePatientContactChanges(patient, {
      fullName: "Nobita Nobi",
      phone: "+91 98765 43210",
      email: "nobi@gmail.com",
    });

    assert.deepEqual(changes, {
      fullName: "Nobita Nobi",
      phone: "+919876543210",
      email: "nobi@gmail.com",
    });
  });

  test("clearing the email is a change, not a no-op", () => {
    // The desk removing a wrong address has to reach the record; an empty
    // string must not be mistaken for "nothing to do".
    const changes = resolvePatientContactChanges(patient, {
      ...patient,
      email: "",
    });

    assert.deepEqual(changes, { fullName: "Nobita", email: "" });
  });
});

describe("what the desk is told when the contact details are refused", () => {
  test("says nothing was saved, and why", () => {
    assert.equal(
      describePatientContactFailure("Another shared patient already exists for this phone number."),
      "Nothing was saved — the patient's contact details could not be changed: Another shared patient already exists for this phone number.",
    );
  });

  test("still says nothing was saved when there is no reason", () => {
    assert.equal(
      describePatientContactFailure(),
      "Nothing was saved — the patient's contact details could not be changed.",
    );
  });

  test("the wording cannot be filed under the date, time, doctor or payment field", () => {
    // The form files a server message under the first field name it contains;
    // "updated" alone would have sent this to the Date field.
    const lowered = describePatientContactFailure().toLowerCase();
    for (const word of ["payment", "slot", "time", "date", "doctor"]) {
      assert.ok(!lowered.includes(word), word);
    }
  });
});

describe("how the booking page wires it up", () => {
  const PAGE = fs.readFileSync(
    path.join(import.meta.dirname, "CreateAppointmentPage.tsx"),
    "utf8",
  );

  test("an existing patient's edits are written, not only a new patient's", () => {
    // The whole bug: the contact fields were saved only on the branch that
    // creates a patient, and the `else` did not exist.
    assert.match(PAGE, /const existing = await getPatientById\(patientId\);/);
    assert.match(PAGE, /await updatePatient\(patientId, changes\);/);
  });

  test("the record is read back before it is written", () => {
    // So an unchanged booking edit stays one request and needs no patient-edit
    // permission.
    assert.match(PAGE, /resolvePatientContactChanges\(/);
    assert.match(PAGE, /if \(changes\) \{/);
  });

  test("a contact failure stops the save instead of reporting success", () => {
    /*
     * Reported: the mobile number edit showed "successfully updated" and the old
     * number was still there afterwards. The server had refused the number, the
     * refusal was a warning, and the appointment save, its success toast and the
     * navigation all went ahead on top of it.
     */
    const code = PAGE.replace(/\/\*[\s\S]*?\*\//g, "");
    const handler = code.slice(code.indexOf("} catch (contactError) {"), code.indexOf("} catch (contactError) {") + 300);
    assert.match(handler, /throw new Error\(\s*describePatientContactFailure\(/);
    assert.doesNotMatch(handler, /toast\.warning/);
  });
});

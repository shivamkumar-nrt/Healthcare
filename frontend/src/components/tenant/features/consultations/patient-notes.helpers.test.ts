import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildPatientNoteSections,
  splitConsultTypeNote,
} from "./patient-notes.helpers.ts";

const note = (overrides: Record<string, unknown>) =>
  ({
    chiefComplaint: null,
    symptoms: [],
    allergies: [],
    examination: null,
    diagnosis: [],
    clinicalNotes: null,
    followUpNotes: null,
    appointmentNotes: null,
    generalInstructions: null,
    doctorNote: [],
    ...overrides,
  }) as never;

describe("patient notes", () => {
  test("the booking's consult type is split from what was written", () => {
    assert.deepEqual(
      splitConsultTypeNote("Consult type: New consultation • Bring old reports"),
      { consultType: "New consultation", rest: "Bring old reports" },
    );
    assert.deepEqual(
      splitConsultTypeNote("Consult type: Follow-up\nRash is better"),
      { consultType: "Follow-up", rest: "Rash is better" },
    );
    assert.deepEqual(splitConsultTypeNote("Rash is better"), {
      consultType: null,
      rest: "Rash is better",
    });
  });

  // User spec 27-10-2026: Chief Complaint, Follow-Up Notes, Clinical Notes,
  // Examination Note, Advice, Doctor Note - nothing else, in that order.
  test("a visit shows the spec's notes, in the spec's order", () => {
    const { consultType, sections } = buildPatientNoteSections(
      note({
        chiefComplaint: "Abdominal pain",
        symptoms: ["Acne marks (Location: Abdomen)"],
        allergies: ["Dust"],
        examination: "Mild acanthosis on the shins",
        diagnosis: ["Acanthosis nigricans (L83)"],
        clinicalNotes: "Consult type: New consultation • Review diet",
        followUpNotes: "Come fasting",
        generalInstructions: "Rest for a day",
        doctorNote: ["Suspect contact dermatitis", " "],
        appointmentNotes: "Consult type: New consultation • Wants a female doctor",
      }),
    );
    assert.equal(consultType, "New consultation");
    assert.deepEqual(
      sections.map((section) => section.label),
      [
        "Chief Complaint",
        "Follow-Up Notes",
        "Clinical Notes",
        "Examination Note",
        "Advice",
        "Doctor Note",
      ],
    );
    assert.equal(sections[2].text, "Review diet");
    assert.equal(sections[4].text, "Rest for a day");
    assert.deepEqual(sections[5].items, ["Suspect contact dermatitis"]);
  });

  test("the booking note is a separate note and is not shown here", () => {
    const { sections } = buildPatientNoteSections(
      note({ appointmentNotes: "Consult type: X • Wants a female doctor" }),
    );
    assert.deepEqual(sections, []);
  });
});

import assert from "node:assert/strict";
import test from "node:test";
import type { NursingNoteResponseDto } from "../../../../services/ipd-clinical.service.ts";
import type { ClinicalNote, DoctorVisit } from "../../../../services/ipd-rounds.service.ts";
import {
  buildTimeline,
  dayHeading,
  filledSoapSections,
  formatVisitDuration,
  soapHasContent,
} from "./visits-notes.helpers.ts";

const visit = (id: string, startedAt: string): DoctorVisit => ({
  id,
  admissionId: "a",
  doctorId: "d",
  doctorName: "Dr A",
  visitType: "Round",
  startedAt,
  endedAt: null,
  durationMinutes: null,
  remarks: null,
  source: "manual",
});

const doctorNote = (id: string, createdAt: string, signedAt: string | null): ClinicalNote => ({
  id,
  admissionId: "a",
  visitId: null,
  authorId: "d",
  authorName: "Dr A",
  noteType: "Progress",
  subjective: null,
  objective: null,
  assessment: "Improving",
  plan: null,
  status: signedAt ? "Signed" : "Draft",
  signedAt,
  isPrivate: false,
  entryMode: "manual",
  createdAt,
  addenda: [],
});

const nursingNote = (id: string, recordedAt: string): NursingNoteResponseDto => ({
  id,
  admissionId: "a",
  patientId: "p",
  patientName: "P",
  ward: "W",
  bedNumber: "B1",
  nurseName: "Nurse",
  category: "Progress",
  priority: "Normal",
  note: "ok",
  recordedAt,
  acknowledgedByName: null,
  acknowledgedAt: null,
});

const input = {
  visits: [visit("v1", "2026-10-07T04:00:00.000Z")],
  doctorNotes: [doctorNote("n1", "2026-10-07T04:10:00.000Z", "2026-10-07T04:20:00.000Z")],
  nursingNotes: [nursingNote("m1", "2026-10-07T05:00:00.000Z")],
};

test("the timeline merges visits and notes, newest first", () => {
  assert.deepEqual(
    buildTimeline(input, "all").map((entry) => entry.id),
    ["m1", "n1", "v1"],
  );
});

test("a signed note sits at its signing time, a draft at its creation time", () => {
  const timeline = buildTimeline(
    {
      visits: [],
      doctorNotes: [
        doctorNote("signed", "2026-10-07T01:00:00.000Z", "2026-10-07T09:00:00.000Z"),
        doctorNote("draft", "2026-10-07T05:00:00.000Z", null),
      ],
      nursingNotes: [],
    },
    "all",
  );
  assert.deepEqual(timeline.map((entry) => entry.id), ["signed", "draft"]);
});

test("filters keep doctor entries or nursing entries only", () => {
  assert.deepEqual(buildTimeline(input, "doctor").map((e) => e.kind), ["doctor-note", "visit"]);
  assert.deepEqual(buildTimeline(input, "nursing").map((e) => e.kind), ["nursing-note"]);
});

test("a note needs at least one filled section", () => {
  assert.equal(soapHasContent({}), false);
  assert.equal(soapHasContent({ subjective: "  ", plan: "\n" }), false);
  assert.equal(soapHasContent({ plan: "Continue" }), true);
});

test("only filled sections are shown, in SOAP order", () => {
  assert.deepEqual(
    filledSoapSections({ subjective: null, objective: "BP 120/80", assessment: " ", plan: "Review" }),
    [
      { label: "Objective", text: "BP 120/80" },
      { label: "Plan", text: "Review" },
    ],
  );
});

test("visit durations read naturally", () => {
  assert.equal(formatVisitDuration(null), "");
  assert.equal(formatVisitDuration(0), "under a minute");
  assert.equal(formatVisitDuration(42), "42 min");
  assert.equal(formatVisitDuration(60), "1 h");
  assert.equal(formatVisitDuration(65), "1 h 5 min");
});

test("day headings say Today and Yesterday, otherwise the date", () => {
  assert.equal(dayHeading("2026-10-07", "2026-10-07"), "Today");
  assert.equal(dayHeading("2026-10-06", "2026-10-07"), "Yesterday");
  assert.match(dayHeading("2026-09-30", "2026-10-07"), /^30 Sep\w* 2026$/);
  // Month rollover: yesterday of the 1st is the last day of the previous month.
  assert.equal(dayHeading("2026-09-30", "2026-10-01"), "Yesterday");
});

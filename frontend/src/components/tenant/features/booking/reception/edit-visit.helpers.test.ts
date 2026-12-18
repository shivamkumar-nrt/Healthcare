import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  buildEditVisitSeed,
  droppedHalves,
  freeOwnSlots,
} from "./edit-visit.helpers.ts";

/**
 * "Full edit" on the appointment popup opens the reception booking wizard on
 * the booked visit. These are the rules that only exist because the booking
 * already does.
 */

const visit = {
  visitId: "group-1",
  reference: "VST-2026-00002",
  patientId: "patient-1",
  timingMode: "sequential",
  consult: {
    appointmentId: "appointment-1",
    doctorId: "doctor-1",
    departmentId: "department-1",
    branchId: "branch-a",
    appointmentDate: "2026-10-09",
    startTime: "16:00",
    durationMinutes: 15,
    consultType: "New consultation",
    notes: null,
    status: "scheduled",
    services: [
      {
        procedureCatalogId: null,
        name: "New Consultation",
        quantity: 1,
        unitPrice: 0,
        source: "custom",
      },
    ],
  },
  procedure: {
    scheduledCaseId: "sitting-1",
    kind: "catalog" as const,
    procedureId: "procedure-1",
    procedureName: "Chemical Peel",
    therapistId: "therapist-1",
    branchId: "branch-a",
    roomId: "room-1",
    roomLabel: "Procedure Room 1",
    scheduledDate: "2026-10-09",
    scheduledTime: "16:45",
    durationMinutes: 30,
    patientPackageId: null,
    price: 1500,
    status: "Scheduled",
    services: [],
  },
};

const color = () => "#123456";

describe("opening the wizard on a booked visit", () => {
  test("ticks both halves and fills each panel, slot included", () => {
    const seed = buildEditVisitSeed(visit, color);

    assert.equal(seed.includeConsult, true);
    assert.equal(seed.includeProcedure, true);
    assert.deepEqual(
      {
        doctorId: seed.consult?.doctorId,
        date: seed.consult?.date,
        selectedTime: seed.consult?.selectedTime,
        duration: seed.consult?.duration,
        consultType: seed.consult?.consultType,
      },
      {
        doctorId: "doctor-1",
        date: "2026-10-09",
        selectedTime: "16:00",
        duration: 15,
        consultType: "New consultation",
      },
    );
    assert.deepEqual(
      seed.consult?.services?.map((line) => [line.kind, line.name]),
      [["service", "New Consultation"]],
    );
  });

  test("the procedure panel's first line is the booked procedure", () => {
    const seed = buildEditVisitSeed(visit, color);

    assert.equal(seed.procedure?.source, "new");
    assert.equal(seed.procedure?.consultantId, "");
    assert.equal(seed.procedure?.therapistId, "therapist-1");
    assert.equal(seed.procedure?.selectedTime, "16:45");
    assert.equal(seed.procedure?.duration, 30);
    assert.deepEqual(
      seed.procedure?.services?.map((line) => [line.kind, line.id, line.price]),
      [["procedure", "procedure-1", 1500]],
    );
    assert.equal(seed.lockedProcedure, null);
  });

  test("a consultation with no procedure opens with only the consult ticked", () => {
    const seed = buildEditVisitSeed({ ...visit, procedure: null }, color);
    assert.equal(seed.includeConsult, true);
    assert.equal(seed.includeProcedure, false);
  });

  test("a package sitting is kept as booked, not edited here", () => {
    const seed = buildEditVisitSeed(
      {
        ...visit,
        procedure: { ...visit.procedure, kind: "package-sitting" as const },
      },
      color,
    );
    assert.equal(seed.includeProcedure, false);
    assert.equal(seed.lockedProcedure?.kind, "package-sitting");
    assert.equal(seed.lockedProcedure?.scheduledTime, "16:45");
  });

  test("an online booking without a consult type seeds an empty one, not undefined", () => {
    const seed = buildEditVisitSeed(
      { ...visit, consult: { ...visit.consult, consultType: null } },
      color,
    );
    assert.equal(seed.consult?.consultType, "");
  });
});

describe("the booking's own slots read as free", () => {
  const slots = [
    {
      startTime: "15:45",
      endTime: "16:00",
      label: "3:45 PM",
      isAvailable: true,
    },
    {
      startTime: "16:00",
      endTime: "16:15",
      label: "4:00 PM",
      isAvailable: false,
      blockedReason: "Booked",
    },
    {
      startTime: "16:15",
      endTime: "16:30",
      label: "4:15 PM",
      isAvailable: false,
      blockedReason: "Booked",
    },
  ];

  test("its current slot can be kept", () => {
    const shown = freeOwnSlots(
      slots as never,
      { date: "2026-10-09", start: "16:00", durationMinutes: 15 },
      { date: "2026-10-09" },
    );
    assert.equal(shown?.[1].isAvailable, true);
    // Someone else's booking right after it stays taken.
    assert.equal(shown?.[2].isAvailable, false);
  });

  test("only on its own day", () => {
    const shown = freeOwnSlots(
      slots as never,
      { date: "2026-10-09", start: "16:00", durationMinutes: 15 },
      { date: "2026-10-10" },
    );
    assert.equal(shown?.[1].isAvailable, false);
  });
});

describe("removing a booked half", () => {
  test("is what needs a reason", () => {
    assert.deepEqual(
      droppedHalves(visit, { consult: true, procedure: false }),
      { consult: false, procedure: true },
    );
    assert.deepEqual(droppedHalves(visit, { consult: true, procedure: true }), {
      consult: false,
      procedure: false,
    });
  });

  test("a consultation that is already finished is not 'dropped'", () => {
    assert.deepEqual(
      droppedHalves(
        { ...visit, consult: { ...visit.consult, status: "completed" } },
        { consult: false, procedure: true },
      ),
      { consult: false, procedure: false },
    );
  });
});

describe("Full edit on the appointment popup", () => {
  const CALENDAR = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "..",
      "..",
      "schedule",
      "ScheduleCalendarPage.tsx",
    ),
    "utf8",
  );
  const WIZARD = fs.readFileSync(
    path.join(import.meta.dirname, "..", "ReceptionBookingWizard.tsx"),
    "utf8",
  );

  test("opens the booking wizard on the visit, not a separate page", () => {
    assert.doesNotMatch(
      CALENDAR,
      /navigateTo\(\s*`\/tenant-dashboard\/opd\/appointments\/\$\{appt\.id\}\/edit`/,
    );
    assert.match(
      CALENDAR,
      /openReceptionBooking\(\s*\{\s*editAppointmentId: appt\.id,/,
    );
  });

  test("the wizard saves an edit as an update, with the patient locked", () => {
    assert.match(WIZARD, /bookingService\.updateVisit\(editAppointmentId,/);
    assert.match(
      WIZARD,
      /bookingService\s*\.getVisitForEdit\(editAppointmentId\)/,
    );
    assert.match(WIZARD, /disabled=\{isEditing\}/);
    assert.match(WIZARD, /isEditing \? "Save changes →"/);
  });
});

describe("the therapist fee on a booked sitting", () => {
  test("reopens as the fee picked, not as an extra line", () => {
    const seed = buildEditVisitSeed(
      { ...visit, procedure: { ...visit.procedure, therapistFeeType: "Spa" } },
      color,
    );
    assert.equal(seed.procedure?.therapistFeeType, "Spa");
    assert.equal(seed.procedure?.services?.length, 1);
  });

  test("is empty on a sitting booked without one", () => {
    const seed = buildEditVisitSeed(visit, color);
    assert.equal(seed.procedure?.therapistFeeType, "");
  });
});

describe("editing an Aesthetic Consultation (02-11-2026)", () => {
  test("reopens with its consultant and an optional therapist", () => {
    const seed = buildEditVisitSeed(
      {
        ...visit,
        procedure: {
          ...visit.procedure,
          isAestheticConsultation: true,
          consultantId: "consultant-1",
          therapistId: null,
        },
      },
      color,
    );

    assert.equal(seed.procedure?.consultantId, "consultant-1");
    assert.equal(seed.procedure?.therapistId, "");
    assert.equal(
      seed.procedure?.services?.[0]?.systemKey,
      "aesthetic-consultation",
    );
  });
});

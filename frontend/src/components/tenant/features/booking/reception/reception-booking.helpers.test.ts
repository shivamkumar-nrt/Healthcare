import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  computeChipState,
  getDerived,
  getReceptionValidation,
  groupReceptionSlotsByPeriod,
  markElapsedReceptionSlots,
  packageServiceDrafts,
  packageSittingProcedureId,
  pickNextAvailable,
  procedureExtraServices,
  selectedProcedureId,
  splitPatientSearchQuery,
  sumBookingServices,
  toReceptionSlots,
  toVisitServiceLines,
  withPackageServices,
  type BookingServiceDraft,
  type PanelState,
  type ReceptionBookingState,
  type ReceptionSlot,
  isAestheticConsultationPanel,
  describeSlotBlock,
} from "./reception-booking.helpers.ts";
import { getBookingBlockers } from "./reception-booking.helpers.ts";
import {
  consultDurationFor,
  consultDurationOptions,
  consultFeeFor,
  consultTypeForDoctor,
  consultTypeOptions,
  therapistFeeFor,
} from "./reception-booking.helpers.ts";


function slot(
  startTime: string,
  isAvailable = true,
  availableCount = 1,
): ReceptionSlot {
  return {
    startTime,
    endTime: startTime,
    label: startTime,
    isAvailable,
    availableCount,
  };
}

function panel(overrides: Partial<PanelState> = {}): PanelState {
  return {
    branchId: "b1",
    date: "2026-07-14",
    duration: 45,
    selectedTime: "",
    doctorId: "",
    departmentId: "",
    consultType: "",
    source: "package",
    packageId: "",
    consultantId: "",
    therapistId: "",
    therapistFeeType: "",
    services: [],
    ...overrides,
  };
}

function serviceDraft(
  overrides: Partial<BookingServiceDraft> = {},
): BookingServiceDraft {
  return {
    key: "k1",
    kind: "service",
    id: "svc-1",
    name: "Dressing",
    price: 400,
    color: "#4E5D82",
    ...overrides,
  };
}

describe("booking service drafts", () => {
  test("sends a procedure by id, so the line keeps its catalogue link", () => {
    assert.deepEqual(
      toVisitServiceLines([
        serviceDraft({ kind: "procedure", id: "proc-1", price: 4500 }),
      ]),
      [{ procedureCatalogId: "proc-1", quantity: 1, unitPrice: 4500 }],
    );
  });

  test("sends a consultation service or package by name and price", () => {
    // Neither has a column on the service line, so both travel as a snapshot —
    // the same rule the appointment's own picker uses.
    assert.deepEqual(toVisitServiceLines([serviceDraft()]), [
      { name: "Dressing", quantity: 1, unitPrice: 400 },
    ]);
    assert.deepEqual(
      toVisitServiceLines([
        serviceDraft({
          kind: "package",
          id: "pkg-1",
          name: "LHR x6",
          price: 24000,
        }),
      ]),
      [{ name: "LHR x6", quantity: 1, unitPrice: 24000 }],
    );
  });

  test("keeps a service added twice as two lines", () => {
    const lines = toVisitServiceLines([
      serviceDraft({ key: "k1" }),
      serviceDraft({ key: "k2" }),
    ]);

    assert.equal(lines.length, 2);
  });

  test("the session's procedure is the first procedure line on the panel", () => {
    // Reception picks it in Services now, not from a separate procedure master,
    // so what is scheduled and what is billed are the same line.
    assert.equal(
      selectedProcedureId(
        panel({
          services: [
            serviceDraft({ key: "k1", name: "Consultation" }),
            serviceDraft({ key: "k2", kind: "procedure", id: "proc-1" }),
            serviceDraft({ key: "k3", kind: "procedure", id: "proc-2" }),
          ],
        }),
      ),
      "proc-1",
    );
  });

  test("consultation services and packages are never mistaken for the procedure", () => {
    assert.equal(selectedProcedureId(panel()), "");
    assert.equal(
      selectedProcedureId(
        panel({
          services: [
            serviceDraft(),
            serviceDraft({ key: "k2", kind: "package", id: "pkg-1" }),
          ],
        }),
      ),
      "",
    );
  });

  test("the procedure itself is not sent as an extra, so it is billed once", () => {
    // The API prices the scheduled procedure from the catalogue and bills these
    // lines on top of it; sending it through both doors would charge it twice.
    const extras = procedureExtraServices(
      panel({
        source: "new",
        services: [
          serviceDraft({ key: "k1", kind: "procedure", id: "proc-1" }),
          serviceDraft({ key: "k2", name: "Dressing" }),
          serviceDraft({ key: "k3", kind: "procedure", id: "proc-2" }),
        ],
      }),
    );

    // The second procedure is a genuine extra and stays.
    assert.deepEqual(
      extras.map((service) => service.key),
      ["k2", "k3"],
    );
  });

  test("a package sitting sends every line it is charged for", () => {
    const covered = serviceDraft({
      key: "pkg",
      kind: "procedure",
      id: "proc-pkg",
      price: 0,
      prepaid: true,
    });
    const services = [
      serviceDraft({ key: "k1", kind: "procedure", id: "proc-1" }),
      serviceDraft({ key: "k2" }),
    ];

    // The package covers its own procedure, so every added line is an extra.
    assert.deepEqual(
      procedureExtraServices(
        panel({ source: "package", services: [covered, ...services] }),
      ),
      services,
    );
  });

  test("a package that lists no procedure: the first one added is the sitting", () => {
    // "Package 1" on production: recorded without a procedure, so the API had
    // nothing to schedule and refused with "Select the procedure to schedule."
    const sitting = panel({
      source: "package",
      packageId: "p1",
      services: [
        serviceDraft({ key: "k1", kind: "procedure", id: "proc-1" }),
        serviceDraft({ key: "k2" }),
      ],
    });

    assert.equal(packageSittingProcedureId(sitting), "proc-1");
    // Covered by the package, not charged as an extra.
    assert.deepEqual(
      procedureExtraServices(sitting).map((service) => service.key),
      ["k2"],
    );
  });

  test("a package's own line is the sitting's procedure", () => {
    const sitting = panel({
      source: "package",
      packageId: "p1",
      services: [
        serviceDraft({ key: "k1", kind: "procedure", id: "proc-extra" }),
        serviceDraft({
          key: "pkg",
          kind: "procedure",
          id: "proc-pkg",
          prepaid: true,
        }),
      ],
    });

    assert.equal(packageSittingProcedureId(sitting), "proc-pkg");
  });

  test("what a package covers is shown as pre-paid, never billed and never sent", () => {
    const lines = packageServiceDrafts({
      id: "pkg-1",
      procedures: [
        { procedureId: "proc-1", procedureName: "Laser — Full Face" },
      ],
    });

    assert.equal(lines.length, 1);
    assert.equal(lines[0].kind, "procedure");
    assert.equal(lines[0].id, "proc-1");
    assert.equal(lines[0].price, 0);
    assert.equal(lines[0].prepaid, true);

    // It is a sitting the patient already bought, so it must not reach the API
    // as a chargeable line, and it is not the procedure being *chosen* either.
    const withExtra = panel({
      source: "package",
      services: [...lines, serviceDraft({ key: "extra" })],
    });
    assert.deepEqual(
      procedureExtraServices(withExtra).map((service) => service.key),
      ["extra"],
    );
    assert.equal(selectedProcedureId(withExtra), "");
  });

  test("a package with no template contributes no lines", () => {
    assert.deepEqual(packageServiceDrafts({ id: "pkg-1" }), []);
    assert.deepEqual(packageServiceDrafts({ id: "pkg-1", procedures: [] }), []);
  });

  test("switching package swaps its lines and leaves the extras alone", () => {
    const extra = serviceDraft({ key: "extra", name: "Numbing cream" });
    const first = packageServiceDrafts({
      id: "pkg-1",
      procedures: [{ procedureId: "proc-1", procedureName: "Laser" }],
    });
    const second = packageServiceDrafts({
      id: "pkg-2",
      procedures: [{ procedureId: "proc-2", procedureName: "Peel" }],
    });

    const afterFirst = withPackageServices([extra], first);
    assert.deepEqual(
      afterFirst.map((service) => service.name),
      ["Numbing cream", "Laser"],
    );

    const afterSwitch = withPackageServices(afterFirst, second);
    assert.deepEqual(
      afterSwitch.map((service) => service.name),
      ["Numbing cream", "Peel"],
    );

    // Switching to "New Procedure" hands over no package lines at all.
    assert.deepEqual(
      withPackageServices(afterSwitch, []).map((service) => service.name),
      ["Numbing cream"],
    );
  });

  test("totals what the services add to the visit", () => {
    assert.equal(
      sumBookingServices([
        serviceDraft({ price: 400 }),
        serviceDraft({ key: "k2", price: 1200.5 }),
      ]),
      1600.5,
    );
    assert.equal(sumBookingServices([]), 0);
  });
});

/** What package p1 covers, as picking it puts it in Services. */
const COVERED_LINE: BookingServiceDraft = {
  key: "pkg-p1",
  kind: "procedure",
  id: "proc-pkg",
  name: "Laser — Full Face",
  price: 0,
  color: "#4E5D82",
  prepaid: true,
};

function state(
  overrides: Partial<ReceptionBookingState> = {},
): ReceptionBookingState {
  return {
    step: 3,
    furthestStep: 3,
    includeConsult: true,
    includeProcedure: true,
    consult: panel({ duration: 20, doctorId: "d1" }),
    procedure: panel({
      duration: 45,
      therapistId: "t1",
      packageId: "p1",
      services: [COVERED_LINE],
    }),
    timingMode: "sequential",
    gapOverride: false,
    ...overrides,
  };
}

describe("reception slot mapping", () => {
  test("keeps booked slots (for greying) and builds an AM/PM label", () => {
    const mapped = toReceptionSlots([
      {
        startTime: "11:00",
        endTime: "11:15",
        isAvailable: false,
        availableCount: 0,
      },
      {
        startTime: "13:30",
        endTime: "14:15",
        isAvailable: true,
        availableCount: 1,
      },
    ]);
    assert.equal(mapped.length, 2);
    assert.equal(mapped[0].isAvailable, false);
    assert.equal(mapped[0].label, "11:00 AM");
    assert.equal(mapped[1].label, "1:30 PM");
  });

  test("groups morning/evening at the 12:00 boundary", () => {
    const groups = groupReceptionSlotsByPeriod([
      slot("11:45"),
      slot("12:00"),
      slot("17:30"),
    ]);
    assert.deepEqual(
      groups.morning.map((s) => s.startTime),
      ["11:45"],
    );
    assert.deepEqual(
      groups.evening.map((s) => s.startTime),
      ["12:00", "17:30"],
    );
  });
});

describe("computeChipState", () => {
  const base = {
    panel: "procedure" as const,
    panelSelectedTime: "",
    otherStart: null as number | null,
    otherEnd: null as number | null,
    duration: 45,
    sameDay: false,
    timingMode: "sequential" as const,
    gapOverride: false,
  };

  test("booked when the slot is unavailable", () => {
    assert.equal(
      computeChipState({ ...base, slot: slot("11:00", false, 0) }),
      "booked",
    );
  });

  test("selected when it matches the panel's chosen time", () => {
    assert.equal(
      computeChipState({
        ...base,
        slot: slot("12:30"),
        panelSelectedTime: "12:30",
      }),
      "selected",
    );
  });

  test("consult grid never shows conflicts", () => {
    assert.equal(
      computeChipState({
        ...base,
        panel: "consult",
        slot: slot("11:00"),
        sameDay: true,
        otherStart: 660,
        otherEnd: 700,
      }),
      "available",
    );
  });

  test("procedure too close to the consult is a conflict (sequential, 20-min gap)", () => {
    // consult ends at 690 (11:30); a 45-min proc starting 11:35 (695) < 690+20
    assert.equal(
      computeChipState({
        ...base,
        slot: slot("11:35"),
        sameDay: true,
        otherStart: 670,
        otherEnd: 690,
      }),
      "conflict",
    );
  });

  test("gap override clears the sequential conflict", () => {
    assert.equal(
      computeChipState({
        ...base,
        slot: slot("11:35"),
        sameDay: true,
        otherStart: 670,
        otherEnd: 690,
        gapOverride: true,
      }),
      "available",
    );
  });

  test("procedure with enough gap after the consult is available", () => {
    // 12:30 (750) >= 690 + 20
    assert.equal(
      computeChipState({
        ...base,
        slot: slot("12:30"),
        sameDay: true,
        otherStart: 670,
        otherEnd: 690,
      }),
      "available",
    );
  });

  test("parallel flow marks an overlapping slot overlap-ok (gold)", () => {
    // proc 11:00 (660)+45 overlaps consult [670,690]
    assert.equal(
      computeChipState({
        ...base,
        slot: slot("11:00"),
        sameDay: true,
        otherStart: 670,
        otherEnd: 690,
        timingMode: "parallel",
      }),
      "overlap-ok",
    );
  });
});

describe("pickNextAvailable", () => {
  test("returns the earliest free slot per date and flags other-location picks", () => {
    const picks = pickNextAvailable({
      baseDate: "2026-07-14",
      orderedDates: ["2026-07-14", "2026-07-15"],
      panelBranchId: "b1",
      branchByDate: { "2026-07-15": "b2" },
      slotsByDate: {
        "2026-07-14": [slot("11:00", false, 0), slot("12:30"), slot("11:30")],
        "2026-07-15": [slot("18:30")],
      },
    });
    assert.equal(picks.length, 2);
    assert.equal(picks[0].startTime, "11:30"); // earliest available on the 14th
    assert.equal(picks[0].label, "Selected date");
    assert.equal(picks[0].otherLocation, false);
    assert.equal(picks[1].otherLocation, true); // b2 != b1
  });
});

describe("getReceptionValidation", () => {
  /*
   * "Complete every selected appointment" told a receptionist nothing.
   *
   * A booking held up by an unchosen therapist looked exactly like one held up
   * by anything else, and the therapist field read "Any available" as though
   * it had already been answered — so the submit button sat dead with no way
   * to find out why. Every condition `canReview` tests now names itself.
   */
  test("blocks review and names each thing still missing", () => {
    const s = state();
    const validation = getReceptionValidation(s, getDerived(s));

    assert.equal(validation.canReview, false);
    // The fixture already carries a doctor, room, therapist and package, so
    // the two slots are all that is genuinely outstanding here.
    assert.deepEqual(validation.missing, [
      "a consultation slot",
      "a procedure slot",
    ]);
  });

  test("an unchosen therapist is named on its own", () => {
    // The case that produced the dead button: everything else answered.
    const s = state({
      consult: panel({ duration: 20, doctorId: "d1", selectedTime: "11:00" }),
      procedure: panel({
        duration: 45,
        packageId: "p1",
        services: [COVERED_LINE],
        selectedTime: "12:30",
      }),
    });
    const validation = getReceptionValidation(s, getDerived(s));

    assert.equal(validation.canReview, false);
    assert.deepEqual(validation.missing, ["a therapist"]);
  });

  test("a package that lists no procedure asks for one before review", () => {
    const s = state({
      consult: panel({ duration: 20, doctorId: "d1", selectedTime: "11:00" }),
      procedure: panel({
        duration: 45,
        therapistId: "t1",
        packageId: "p1",
        services: [],
        selectedTime: "12:30",
      }),
    });
    const validation = getReceptionValidation(s, getDerived(s));

    assert.equal(validation.canReview, false);
    assert.deepEqual(validation.missing, [
      "the sitting's procedure (add it under Services)",
    ]);
  });

  test("a complete booking has nothing left to name", () => {
    const s = state({
      consult: panel({ duration: 20, doctorId: "d1", selectedTime: "11:00" }),
      procedure: panel({
        duration: 45,
        therapistId: "t1",
        packageId: "p1",
        services: [COVERED_LINE],
        selectedTime: "12:30",
      }),
    });
    const validation = getReceptionValidation(s, getDerived(s));

    assert.equal(validation.canReview, true);
    assert.deepEqual(validation.missing, []);
  });

  test("a new-procedure session asks for the procedure by name", () => {
    const s = state({
      includeConsult: false,
      procedure: panel({
        source: "new",
        therapistId: "t1",
        selectedTime: "12:30",
      }),
    });

    assert.deepEqual(getReceptionValidation(s, getDerived(s)).missing, [
      "a procedure from Services",
    ]);
  });

  test("allows review once slots are chosen with a valid gap", () => {
    const s = state({
      consult: panel({ duration: 20, doctorId: "d1", selectedTime: "11:00" }),
      procedure: panel({
        duration: 45,
        therapistId: "t1",
        packageId: "p1",
        services: [COVERED_LINE],
        selectedTime: "12:30",
      }),
    });
    const validation = getReceptionValidation(s, getDerived(s));
    assert.equal(validation.hasConflict, false);
    assert.equal(validation.canReview, true);
  });

  test("a new-procedure session is not reviewable until Services names the procedure", () => {
    const withoutProcedure = state({
      includeConsult: false,
      procedure: panel({
        source: "new",
        therapistId: "t1",
        selectedTime: "12:30",
        // A consultation service is billable but is not a procedure, so it
        // cannot be the thing being scheduled.
        services: [serviceDraft()],
      }),
    });
    assert.equal(
      getReceptionValidation(withoutProcedure, getDerived(withoutProcedure))
        .canReview,
      false,
    );

    const withProcedure = state({
      includeConsult: false,
      procedure: panel({
        source: "new",
        therapistId: "t1",
        selectedTime: "12:30",
        services: [serviceDraft({ kind: "procedure", id: "proc-1" })],
      }),
    });
    assert.equal(
      getReceptionValidation(withProcedure, getDerived(withProcedure))
        .canReview,
      true,
    );
  });

  test("flags a residual same-day sequential conflict", () => {
    const s = state({
      consult: panel({ duration: 20, doctorId: "d1", selectedTime: "11:00" }),
      procedure: panel({
        duration: 45,
        therapistId: "t1",
        packageId: "p1",
        services: [COVERED_LINE],
        selectedTime: "11:25", // 685 < consultEnd(680)+20
      }),
    });
    const validation = getReceptionValidation(s, getDerived(s));
    assert.equal(validation.hasConflict, true);
    assert.equal(validation.canReview, false);
  });
});

describe("splitPatientSearchQuery", () => {
  test("returns nothing for an empty query", () => {
    assert.deepEqual(splitPatientSearchQuery("   "), {});
  });

  test("treats a phone-shaped query as the phone number", () => {
    assert.deepEqual(splitPatientSearchQuery(" +91 98110 12345 "), {
      phone: "+91 98110 12345",
    });
  });

  test("treats anything else as the patient name", () => {
    assert.deepEqual(splitPatientSearchQuery("  Meera Nair "), {
      name: "Meera Nair",
    });
  });

  test("treats a UHID as a name, not a phone", () => {
    assert.deepEqual(splitPatientSearchQuery("TW-2024-0187"), {
      name: "TW-2024-0187",
    });
  });
});

describe("pressing Review before everything is filled in", () => {
  test("the toast lists every missing field", () => {
    const s = state();
    const validation = getReceptionValidation(s, getDerived(s));
    assert.deepEqual(getBookingBlockers(s, validation, true), [
      "a consultation slot",
      "a procedure slot",
    ]);
  });

  test("nothing ticked and no patient are named too", () => {
    const s = state({ includeConsult: false, includeProcedure: false });
    const validation = getReceptionValidation(s, getDerived(s));
    assert.deepEqual(getBookingBlockers(s, validation, false), [
      "a patient",
      "tick Consultation or Procedure",
    ]);
  });

  test("a procedure too close to the consultation says how to fix it", () => {
    const blockers = getBookingBlockers(
      { includeConsult: true, includeProcedure: true },
      { missing: [], hasConflict: true },
      true,
    );
    assert.match(blockers[0], /at least 20 min after the consultation/);
  });

  test("the button stays clickable and the toast carries the list", () => {
    const wizard = fs.readFileSync(
      path.join(import.meta.dirname, "..", "ReceptionBookingWizard.tsx"),
      "utf8",
    );
    assert.doesNotMatch(wizard, /disabled=\{!validation\.canReview \|\| isBooking\}/);
    assert.match(wizard, /toast\.error\("Complete these to continue"/);
  });
});

describe("doctor consultation types", () => {
  const delaware = {
    fee: 500,
    consultationTypes: [
      { name: "General Consultation", amount: 2000 },
      { name: "FollowUp", amount: 1000 },
      { name: "New Procedure", amount: 3000 },
    ],
  };
  const plain = { fee: 750, consultationTypes: [] };

  test("lists the doctor's own consultations as consult types", () => {
    assert.deepEqual(consultTypeOptions(delaware), [
      "General Consultation",
      "FollowUp",
      "New Procedure",
    ]);
  });

  test("falls back to the generic list for a doctor with none", () => {
    assert.deepEqual(consultTypeOptions(plain), [
      "Follow-up",
      "New consultation",
      "Procedure review",
    ]);
    assert.deepEqual(consultTypeOptions(undefined).length, 3);
  });

  test("keeps a booked type listed when editing", () => {
    assert.deepEqual(
      consultTypeOptions(delaware, "Old type").at(-1),
      "Old type",
    );
    assert.equal(consultTypeOptions(delaware, "followup").length, 3);
  });

  test("picks the doctor's first consultation unless the current one is theirs", () => {
    assert.equal(
      consultTypeForDoctor(delaware, "New consultation"),
      "General Consultation",
    );
    assert.equal(consultTypeForDoctor(delaware, "followup"), "FollowUp");
    assert.equal(consultTypeForDoctor(plain, "Follow-up"), "Follow-up");
    assert.equal(consultTypeForDoctor(plain, ""), "New consultation");
  });

  test("an online booking with no consult type does not crash the picker", () => {
    // A public-page or portal booking reaches Full edit with no consult type.
    const missing = undefined as unknown as string;
    assert.equal(
      consultTypeForDoctor(delaware, missing),
      "General Consultation",
    );
    assert.equal(consultTypeForDoctor(plain, missing), "New consultation");
  });

  test("quotes the chosen type's amount, else the doctor's base fee", () => {
    assert.equal(consultFeeFor(delaware, "FollowUp"), 1000);
    assert.equal(consultFeeFor(delaware, "New Procedure"), 3000);
    assert.equal(consultFeeFor(delaware, "Procedure review"), 500);
    assert.equal(consultFeeFor(plain, "Follow-up"), 750);
    assert.equal(consultFeeFor(undefined, "FollowUp"), 0);
  });

  test("a zero-priced type is free, not the base fee", () => {
    const waived = {
      fee: 500,
      consultationTypes: [{ name: "Review", amount: 0 }],
    };
    assert.equal(consultFeeFor(waived, "Review"), 0);
  });

  test("an unpriced profile falls back to the first priced type", () => {
    // Onboarded doctors keep their fee only on their consultation types; a
    // type they do not list used to be quoted (and billed) at 0.
    const onboarded = {
      fee: 0,
      consultationTypes: [
        { name: "Review", amount: 0 },
        { name: "General Consultation", amount: 1500 },
      ],
    };
    assert.equal(consultFeeFor(onboarded, "New consultation"), 1500);
    assert.equal(
      consultFeeFor({ fee: 0, consultationTypes: [] }, "New consultation"),
      0,
    );
  });
});

describe("consultation length", () => {
  const doctor = {
    consultationTypes: [
      { name: "General Consultation", durationMinutes: 30 },
      { name: "FollowUp", durationMinutes: 15 },
      { name: "Quick check", durationMinutes: 0 },
    ],
  };

  test("takes the length the doctor set for the chosen type", () => {
    assert.equal(consultDurationFor(doctor, "general consultation"), 30);
    assert.equal(consultDurationFor(doctor, "FollowUp"), 15);
    assert.equal(consultDurationFor(doctor, "Quick check"), null);
    assert.equal(consultDurationFor(doctor, "Unknown"), null);
    assert.equal(consultDurationFor(undefined, "FollowUp"), null);
  });

  test("adds a type's own length to the duration choices", () => {
    assert.deepEqual(consultDurationOptions([15, 20, 30], 45), [15, 20, 30, 45]);
    assert.deepEqual(consultDurationOptions([15, 20, 30], 20), [15, 20, 30]);
    assert.deepEqual(consultDurationOptions([15, 20, 30], null), [15, 20, 30]);
  });
});

describe("elapsed slots", () => {
  const grid = (): ReceptionSlot[] => [
    { startTime: "11:30", endTime: "12:15", label: "11:30 AM", isAvailable: true, availableCount: 1 },
    { startTime: "16:30", endTime: "17:15", label: "4:30 PM", isAvailable: true, availableCount: 1 },
    { startTime: "17:15", endTime: "18:00", label: "5:15 PM", isAvailable: true, availableCount: 1 },
    { startTime: "09:00", endTime: "09:45", label: "9:00 AM", isAvailable: false, availableCount: 0, blockedReason: "reserved" },
  ];
  // Mon 12 Oct 2026, 5:05 pm local.
  const now = new Date(2026, 9, 12, 17, 5);

  test("today, a slot whose start has passed is no longer bookable", () => {
    const marked = markElapsedReceptionSlots(grid(), "2026-10-12", now)!;
    assert.equal(marked[0].isAvailable, false);
    assert.equal(marked[0].availableCount, 0);
    assert.equal(marked[0].blockedReason, "elapsed");
    // 4:30 pm started before 5:05 pm, so it is gone even while it runs (QA 21-10).
    assert.equal(marked[1].isAvailable, false);
    assert.equal(marked[1].blockedReason, "elapsed");
    assert.equal(marked[2].isAvailable, true);
    // Another reason is kept.
    assert.equal(marked[3].blockedReason, "reserved");
  });

  test("a later day is untouched and an earlier day is all gone", () => {
    const later = grid();
    assert.equal(markElapsedReceptionSlots(later, "2026-10-13", now), later);
    const earlier = markElapsedReceptionSlots(grid(), "2026-10-11", now)!;
    assert.ok(earlier.every((slot) => !slot.isAvailable));
  });

  test("quick picks never offer an elapsed slot", () => {
    const marked = markElapsedReceptionSlots(grid(), "2026-10-12", now)!;
    const picks = marked.filter((slot) => slot.isAvailable && slot.availableCount > 0);
    assert.deepEqual(picks.map((slot) => slot.startTime), ["17:15"]);
  });

  test("a slot starting this very minute can still be booked", () => {
    const atStart = new Date(2026, 9, 12, 17, 15);
    const marked = markElapsedReceptionSlots(grid(), "2026-10-12", atStart)!;
    assert.equal(marked[2].isAvailable, true);
  });

  test("no slots stays no slots", () => {
    assert.equal(markElapsedReceptionSlots(null, "2026-10-12", now), null);
  });
});

test("the wizard greys elapsed slots in both panels against a ticking clock", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "..", "ReceptionBookingWizard.tsx"),
    "utf8",
  );
  assert.match(source, /markElapsedReceptionSlots\(\s*consultSlots,/);
  assert.match(source, /markElapsedReceptionSlots\(\s*procedureSlots,/);
  assert.match(source, /setInterval\(\(\) => setSlotClock\(new Date\(\)\)/);
});

describe("therapist fee on a procedure (16-10-2026)", () => {
  const ravi = {
    consultationTypes: [
      { name: "Spa", amount: 800 },
      { name: "Massage", amount: 1200 },
    ],
  };

  test("is the picked fee type's amount, matched like a consult type", () => {
    assert.equal(therapistFeeFor(ravi, "Spa"), 800);
    assert.equal(therapistFeeFor(ravi, " massage "), 1200);
  });

  test("is nothing until one is picked — there is no fallback fee", () => {
    assert.equal(therapistFeeFor(ravi, ""), 0);
    assert.equal(therapistFeeFor(ravi, "Facial"), 0);
    assert.equal(therapistFeeFor(null, "Spa"), 0);
  });
});

describe("booking a package sitting with a balance still owed (16-10-2026)", () => {
  const wizard = fs.readFileSync(
    path.join(import.meta.dirname, "..", "ReceptionBookingWizard.tsx"),
    "utf8",
  );

  test("warns on the panel and in review, but does not block the booking", () => {
    assert.match(wizard, /\(selectedPackage\.balanceDue \?\? 0\) > 0/);
    assert.match(wizard, /or book anyway/);
    assert.match(wizard, /Package balance still due/);
    // Not among what stops the booking.
    assert.doesNotMatch(wizard, /missing\.push\([^)]*balance/i);
  });
});

test("a procedure created from the service picker appears without a reload", () => {
  const wizard = fs.readFileSync(
    path.join(import.meta.dirname, "..", "ReceptionBookingWizard.tsx"),
    "utf8",
  );
  assert.match(wizard, /setCatalogReloadKey\(\(key\) => key \+ 1\)/);
  assert.match(wizard, /\[state\.procedure\.branchId, catalogReloadKey\]/);
});

describe("Aesthetic Consultation and staff booking (02-11-2026)", () => {
  const consultationLine = serviceDraft({
    kind: "procedure",
    id: "aec-1",
    name: "Aesthetic Consultation",
    systemKey: "aesthetic-consultation",
  });
  const peelLine = serviceDraft({ kind: "procedure", id: "peel-1", name: "Peel" });

  test("a session whose procedure is the default consultation is one", () => {
    assert.equal(
      isAestheticConsultationPanel(
        panel({ source: "new", services: [consultationLine] }),
      ),
      true,
    );
    assert.equal(
      isAestheticConsultationPanel(panel({ source: "new", services: [peelLine] })),
      false,
    );
  });

  test("no room is ever asked for", () => {
    const s = state({
      includeConsult: false,
      procedure: panel({
        source: "new",
        therapistId: "t1",
        services: [peelLine],
        selectedTime: "12:30",
      }),
    });
    const validation = getReceptionValidation(s, getDerived(s));

    assert.equal(validation.canReview, true);
    assert.deepEqual(validation.missing, []);
  });

  test("a consultation needs its consultant, not a therapist", () => {
    const s = state({
      includeConsult: false,
      procedure: panel({
        source: "new",
        services: [consultationLine],
        selectedTime: "12:30",
      }),
    });
    assert.deepEqual(getReceptionValidation(s, getDerived(s)).missing, [
      "an Aesthetic Consultant",
    ]);

    const withConsultant = state({
      includeConsult: false,
      procedure: panel({
        source: "new",
        consultantId: "c1",
        services: [consultationLine],
        selectedTime: "12:30",
      }),
    });
    const validation = getReceptionValidation(
      withConsultant,
      getDerived(withConsultant),
    );
    assert.equal(validation.canReview, true);
  });

  test("a consultant's own blocks read as the consultant's", () => {
    assert.equal(describeSlotBlock("consultant-busy"), "Consultant already booked");
    assert.equal(
      describeSlotBlock("consultant-off"),
      "Outside the consultant's timings",
    );
  });
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildPrescriptionFollowUpBookingUrl,
  buildPatientBookingClinicOptions,
  defaultConsultationTypeId,
  doctorFeeRange,
  portalSlotClass,
  portalSlotState,
  formatLocalDateOnly,
  getFutureFollowUpDate,
  parseLockedPrescriptionFollowUpParams,
  resolveLockedPrescriptionFollowUp,
  resolvePreferredBookingClinicId,
} from "./patient-book.helpers.ts";

test("formatLocalDateOnly preserves the local calendar day", () => {
  const date = new Date(2026, 3, 22, 23, 45, 0);

  assert.equal(formatLocalDateOnly(date), "2026-04-22");
});

test("buildPatientBookingClinicOptions falls back to tenant data when clinic metadata is absent", () => {
  const result = buildPatientBookingClinicOptions({
    tenants: [
      {
        id: "tenant-1",
        name: "Main Branch",
        slug: "main-branch",
      },
    ],
    clinics: [],
  });

  assert.deepEqual(result, [
    {
      id: "tenant-1",
      name: "Main Branch",
      slug: "main-branch",
      currency: "INR",
      address: "Main Branch",
      logo: "MB",
      rating: null,
      doctors: null,
      specialties: [],
    },
  ]);
});

test("resolvePreferredBookingClinicId selects the matching tenant slug", () => {
  const clinicId = resolvePreferredBookingClinicId({
    preferredTenantId: null,
    preferredTenantSlug: "main-branch",
    clinics: [
      {
        id: "tenant-1",
        name: "Main Branch",
        slug: "main-branch",
        currency: "INR",
        address: "Main Branch",
        logo: "MB",
        rating: null,
        doctors: null,
        specialties: [],
      },
    ],
  });

  assert.equal(clinicId, "tenant-1");
});

test("buildPrescriptionFollowUpBookingUrl locks the original clinic, doctor, and branch", () => {
  const url = buildPrescriptionFollowUpBookingUrl({
    prescriptionId: "rx-1",
    tenantId: "tenant-1",
    tenantSlug: "main-branch",
    doctorId: "doctor-1",
    branchId: "branch-1",
    departmentId: "dept-1",
    followUpDate: "2026-04-28",
  });

  assert.equal(
    url,
    "/book?source=prescription&prescriptionId=rx-1&tenantId=tenant-1&tenantSlug=main-branch&doctorId=doctor-1&branchId=branch-1&departmentId=dept-1&followUpDate=2026-04-28",
  );
});

test("resolveLockedPrescriptionFollowUp validates the locked booking context", () => {
  const context = parseLockedPrescriptionFollowUpParams({
    source: "prescription",
    prescriptionId: "rx-1",
    tenantId: "tenant-1",
    tenantSlug: "main-branch",
    doctorId: "doctor-1",
    branchId: "branch-1",
    departmentId: "dept-1",
    followUpDate: "2026-04-28",
  });

  const resolution = resolveLockedPrescriptionFollowUp({
    context,
    clinics: [
      {
        id: "tenant-1",
        name: "Main Branch",
        slug: "main-branch",
        currency: "INR",
        address: "Main Branch",
        logo: "MB",
        rating: null,
        doctors: null,
        specialties: [],
      },
    ],
    doctors: [
      {
        id: "doctor-1",
        name: "Dr. Test",
        avatar: "DT",
        fullName: "Dr. Test",
        department: "Cardiology",
        specialization: "Cardiology",
        fee: 500,
        experience: 10,
        languages: ["English"],
        videoConsult: true,
        consultationTypes: [],
        rating: 4.8,
        nextAvailable: "",
        departmentId: "dept-1",
        departmentName: "Cardiology",
        branchId: "branch-1",
        branchName: "Main Branch",
        locations: [
          {
            branchId: "branch-1",
            branchName: "Main Branch",
            departmentId: "dept-1",
            departmentName: "Cardiology",
          },
        ],
      },
    ],
  });

  assert.deepEqual(resolution, {
    status: "ready",
    clinicId: "tenant-1",
    doctorId: "doctor-1",
    branchId: "branch-1",
    departmentId: "dept-1",
  });
});

test("resolveLockedPrescriptionFollowUp blocks when the original branch is unavailable", () => {
  const resolution = resolveLockedPrescriptionFollowUp({
    context: {
      source: "prescription",
      prescriptionId: "rx-1",
      tenantId: "tenant-1",
      tenantSlug: "main-branch",
      doctorId: "doctor-1",
      branchId: "branch-404",
      departmentId: "dept-1",
      followUpDate: null,
    },
    clinics: [
      {
        id: "tenant-1",
        name: "Main Branch",
        slug: "main-branch",
        currency: "INR",
        address: "Main Branch",
        logo: "MB",
        rating: null,
        doctors: null,
        specialties: [],
      },
    ],
    doctors: [
      {
        id: "doctor-1",
        name: "Dr. Test",
        avatar: "DT",
        fullName: "Dr. Test",
        department: "Cardiology",
        specialization: "Cardiology",
        fee: 500,
        experience: 10,
        languages: ["English"],
        videoConsult: true,
        consultationTypes: [],
        rating: 4.8,
        nextAvailable: "",
        departmentId: "dept-1",
        departmentName: "Cardiology",
        branchId: "branch-1",
        branchName: "Main Branch",
        locations: [
          {
            branchId: "branch-1",
            branchName: "Main Branch",
            departmentId: "dept-1",
            departmentName: "Cardiology",
          },
        ],
      },
    ],
  });

  assert.deepEqual(resolution, {
    status: "blocked",
    reason: "location_unavailable",
    message:
      "The original follow-up location is no longer bookable for this doctor.",
  });
});

test("getFutureFollowUpDate keeps only today-or-future dates", () => {
  const today = new Date("2026-04-21T09:00:00");

  assert.equal(
    formatLocalDateOnly(getFutureFollowUpDate("2026-04-25", today) as Date),
    "2026-04-25",
  );
  assert.equal(getFutureFollowUpDate("2026-04-20", today), undefined);
});

const consultTypes = [
  {
    id: "t-1",
    name: "General Consultation",
    durationMinutes: 15,
    amount: 1500,
  },
  { id: "t-2", name: "Follow-up", durationMinutes: 10, amount: 800 },
];

test("doctorFeeRange spans the doctor's consultation types", () => {
  assert.deepEqual(
    doctorFeeRange({ fee: 1500, consultationTypes: consultTypes }),
    { min: 800, max: 1500 },
  );
});

test("doctorFeeRange falls back to the base fee without priced types", () => {
  assert.deepEqual(doctorFeeRange({ fee: 700, consultationTypes: [] }), {
    min: 700,
    max: 700,
  });
});

test("defaultConsultationTypeId asks when a doctor offers several", () => {
  assert.equal(
    defaultConsultationTypeId(consultTypes, { followUp: false }),
    "",
  );
  assert.equal(
    defaultConsultationTypeId([consultTypes[0]], { followUp: false }),
    "t-1",
  );
});

test("defaultConsultationTypeId picks the follow-up on a prescription follow-up", () => {
  assert.equal(
    defaultConsultationTypeId(consultTypes, { followUp: true }),
    "t-2",
  );
  assert.equal(
    defaultConsultationTypeId(
      [consultTypes[0], { ...consultTypes[0], id: "t-3", name: "Special" }],
      { followUp: true },
    ),
    "t-1",
  );
});

test("slots: free in light green, booked in light red, chosen in brand", () => {
  assert.match(portalSlotClass({ isAvailable: true }, false), /bg-emerald-50/);
  const booked = portalSlotClass({ isAvailable: false }, false);
  assert.match(booked, /bg-rose-50/);
  assert.match(booked, /cursor-not-allowed/);
  // A booked slot stays red even if it was the one picked before it filled.
  assert.match(portalSlotClass({ isAvailable: false }, true), /bg-rose-50/);
  assert.match(
    portalSlotClass({ isAvailable: true }, true),
    /bg-\[var\(--brand-primary\)\]/,
  );
});

test("both slot pickers use the shared colours and keep booked slots", () => {
  for (const file of [
    "PatientBookPage.tsx",
    "PatientAppointmentDetailPage.tsx",
  ]) {
    const source = fs.readFileSync(
      path.join(import.meta.dirname, file),
      "utf8",
    );
    assert.match(
      source,
      /portalSlotClass\(/,
      `${file} has its own slot colours`,
    );
    assert.match(
      source,
      /<PortalSlotNote slot=\{slot\} \/>/,
      `${file} does not label booked slots`,
    );
  }
  const reschedule = fs.readFileSync(
    path.join(import.meta.dirname, "PatientAppointmentDetailPage.tsx"),
    "utf8",
  );
  assert.match(reschedule, /setSlots\(response\.slots\)/);
});

test("a slot shared by several patients is booked only when every place is taken", () => {
  // Doctor sees 3 patients per slot, 1 already booked: still open.
  assert.deepEqual(
    portalSlotState({
      isAvailable: true,
      availableCount: 2,
      maxPatientsPerSlot: 3,
    }),
    { state: "open", placesLeft: 2 },
  );
  // All 3 places taken: booked (red).
  assert.deepEqual(
    portalSlotState({
      isAvailable: false,
      availableCount: 0,
      maxPatientsPerSlot: 3,
    }),
    { state: "full", placesLeft: null },
  );
  assert.match(
    portalSlotClass(
      { isAvailable: true, availableCount: 2, maxPatientsPerSlot: 3 },
      false,
    ),
    /bg-emerald-50/,
  );
});

test("a slot whose time has passed today is not shown as booked", () => {
  const passed = {
    isAvailable: false,
    availableCount: 1,
    maxPatientsPerSlot: 1,
  };
  assert.equal(portalSlotState(passed).state, "passed");
  assert.doesNotMatch(portalSlotClass(passed, false), /bg-rose-50/);
});

test("an untouched shared slot shows no count; one patient per slot never does", () => {
  assert.equal(
    portalSlotState({
      isAvailable: true,
      availableCount: 3,
      maxPatientsPerSlot: 3,
    }).placesLeft,
    null,
  );
  assert.deepEqual(
    portalSlotState({
      isAvailable: true,
      availableCount: 1,
      maxPatientsPerSlot: 1,
    }),
    { state: "open", placesLeft: null },
  );
});

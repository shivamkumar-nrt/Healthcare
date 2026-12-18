import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  advanceConsultationToCompleted,
  completeConsultationStartWithVitals,
  saveConsultationStartVitals,
} from "./start-consultation-vitals.actions.ts";
import type { SmartVitalsFormValues } from "./consultation-vitals.helpers.ts";

function createValues(
  overrides: Partial<SmartVitalsFormValues> = {},
): SmartVitalsFormValues {
  return {
    systolic: "120",
    diastolic: "80",
    pulse: "72",
    temp: "98.6",
    spo2: "98",
    respiratoryRate: "16",
    weight: "70",
    height: "170",
    painScore: 1,
    notes: "",
    ...overrides,
  };
}

describe("start consultation vitals actions", () => {
  test("save draft path upserts vitals without updating consultation status", async () => {
    let statusCalls = 0;
    const result = await saveConsultationStartVitals(
      "appointment-1",
      createValues({ notes: "Stable" }),
      {
        upsertAppointmentVitals: async (_appointmentId, payload) => ({
          ...payload,
          notes: payload.notes ?? null,
          recordedBy: "Nurse Jane",
          recordedAt: "10:15 AM",
        }),
        updateAppointmentStatus: async () => {
          statusCalls += 1;
        },
      },
    );

    assert.equal(result.ok, true);
    assert.equal(result.savedVitals?.recordedBy, "Nurse Jane");
    assert.equal(statusCalls, 0);
  });

  test("save draft skips vitals persistence when the form is blank", async () => {
    let upsertCalls = 0;

    const result = await saveConsultationStartVitals(
      "appointment-empty-draft",
      createValues({
        systolic: "",
        diastolic: "",
        pulse: "",
        temp: "",
        spo2: "",
        respiratoryRate: "",
        weight: "",
        height: "",
        painScore: 0,
      }),
      {
        upsertAppointmentVitals: async () => {
          upsertCalls += 1;
          return {
            bp: "",
            pulse: 0,
            temp: 0,
            spo2: 0,
            weight: 0,
            height: 0,
            respiratoryRate: 0,
            painScore: 0,
            notes: null,
            recordedBy: null,
            recordedAt: "",
          };
        },
      },
    );

    assert.equal(result.ok, true);
    assert.equal(result.savedVitals, null);
    assert.equal(result.payload, null);
    assert.equal(upsertCalls, 0);
  });

  test("complete path upserts vitals before walking appointment through allowed statuses", async () => {
    const statusCalls: string[] = [];

    const result = await completeConsultationStartWithVitals(
      "appointment-2",
      createValues(),
      {
        upsertAppointmentVitals: async (_appointmentId, payload) => {
          return {
            ...payload,
            notes: payload.notes ?? null,
            recordedBy: "Nurse Sam",
            recordedAt: "11:00 AM",
          };
        },
        updateAppointmentStatus: async (_appointmentId, payload) => {
          statusCalls.push(payload.status);
          return { ok: true };
        },
      },
      "scheduled",
    );

    assert.equal(result.ok, true);
    assert.deepEqual(statusCalls, [
      "checked_in",
      "in_consultation",
      "completed",
    ]);
  });

  test("complete path only sends final completion when appointment is already in consultation", async () => {
    const statusCalls: string[] = [];

    const result = await completeConsultationStartWithVitals(
      "appointment-2b",
      createValues(),
      {
        upsertAppointmentVitals: async (_appointmentId, payload) => ({
          ...payload,
          notes: payload.notes ?? null,
          recordedBy: "Nurse Sam",
          recordedAt: "11:00 AM",
        }),
        updateAppointmentStatus: async (_appointmentId, payload) => {
          statusCalls.push(payload.status);
          return { ok: true };
        },
      },
      "in_consultation",
    );

    assert.equal(result.ok, true);
    assert.deepEqual(statusCalls, ["completed"]);
  });

  test("advanceConsultationToCompleted ignores stale duplicate intermediate transitions", async () => {
    const statusCalls: string[] = [];

    const result = await advanceConsultationToCompleted(
      "appointment-stale-status",
      {
        updateAppointmentStatus: async (_appointmentId, payload) => {
          statusCalls.push(payload.status);

          if (payload.status === "checked_in") {
            throw new Error(
              "Appointment cannot transition from checked_in to checked_in.",
            );
          }

          return { ok: true };
        },
      },
      "scheduled",
    );

    assert.equal(result.ok, true);
    assert.deepEqual(statusCalls, ["checked_in", "in_consultation", "completed"]);
  });

  test("complete path surfaces unpaid consultation gate as recoverable result", async () => {
    const result = await completeConsultationStartWithVitals(
      "appointment-unpaid",
      createValues(),
      {
        upsertAppointmentVitals: async (_appointmentId, payload) => ({
          ...payload,
          notes: payload.notes ?? null,
          recordedBy: "Nurse Joy",
          recordedAt: "11:30 AM",
        }),
        updateAppointmentStatus: async (_appointmentId, payload) => {
          if (payload.status === "in_consultation") {
            throw new Error(
              "Consultation cannot start until consultation invoice is paid or waived.",
            );
          }

          return { ok: true };
        },
      },
      "checked_in",
    );

    assert.equal(result.ok, false);
    assert.equal(result.error, "unpaid_start_required");
  });

  test("complete path can finish consultation without vitals", async () => {
    let upsertCalls = 0;
    const statusCalls: string[] = [];

    const result = await completeConsultationStartWithVitals(
      "appointment-no-vitals",
      createValues({
        systolic: "",
        diastolic: "",
        pulse: "",
        temp: "",
        spo2: "",
        respiratoryRate: "",
        weight: "",
        height: "",
        painScore: 0,
      }),
      {
        upsertAppointmentVitals: async () => {
          upsertCalls += 1;
          return {
            bp: "",
            pulse: 0,
            temp: 0,
            spo2: 0,
            weight: 0,
            height: 0,
            respiratoryRate: 0,
            painScore: 0,
            notes: null,
            recordedBy: null,
            recordedAt: "",
          };
        },
        updateAppointmentStatus: async (_appointmentId, payload) => {
          statusCalls.push(payload.status);
          return { ok: true };
        },
      },
      "scheduled",
    );

    assert.equal(result.ok, true);
    assert.equal(result.savedVitals, null);
    assert.equal(result.payload, null);
    assert.equal(upsertCalls, 0);
    assert.deepEqual(statusCalls, [
      "checked_in",
      "in_consultation",
      "completed",
    ]);
  });

  test("upsert failure prevents completion status update", async () => {
    let statusCalls = 0;

    await assert.rejects(
      completeConsultationStartWithVitals(
        "appointment-3",
        createValues(),
        {
          upsertAppointmentVitals: async () => {
            throw new Error("Vitals save failed");
          },
          updateAppointmentStatus: async () => {
            statusCalls += 1;
            return { ok: true };
          },
        },
        "scheduled",
      ),
      /Vitals save failed/,
    );

    assert.equal(statusCalls, 0);
  });

  test("impossible vitals validation prevents both save and complete actions", async () => {
    let upsertCalls = 0;
    let statusCalls = 0;
    const invalidValues = createValues({
      systolic: "80",
      diastolic: "90",
    });

    const saveResult = await saveConsultationStartVitals(
      "appointment-4",
      invalidValues,
      {
        upsertAppointmentVitals: async () => {
          upsertCalls += 1;
          return {
            bp: "",
            pulse: 0,
            temp: 0,
            spo2: 0,
            weight: 0,
            height: 0,
            respiratoryRate: 0,
            painScore: 0,
            notes: null,
            recordedBy: null,
            recordedAt: "",
          };
        },
      },
    );

    const completeResult = await completeConsultationStartWithVitals(
      "appointment-4",
      invalidValues,
      {
        upsertAppointmentVitals: async () => {
          upsertCalls += 1;
          return {
            bp: "",
            pulse: 0,
            temp: 0,
            spo2: 0,
            weight: 0,
            height: 0,
            respiratoryRate: 0,
            painScore: 0,
            notes: null,
            recordedBy: null,
            recordedAt: "",
          };
        },
        updateAppointmentStatus: async () => {
          statusCalls += 1;
          return { ok: true };
        },
      },
      "scheduled",
    );

    assert.equal(saveResult.ok, false);
    assert.equal(saveResult.error, "validation");
    assert.equal(completeResult.ok, false);
    assert.equal(completeResult.error, "validation");
    assert.equal(upsertCalls, 0);
    assert.equal(statusCalls, 0);
  });

  test("complete path rejects cancelled or no-show appointments before status updates", async () => {
    await assert.rejects(
      completeConsultationStartWithVitals(
        "appointment-5",
        createValues(),
        {
          upsertAppointmentVitals: async (_appointmentId, payload) => ({
            ...payload,
            notes: payload.notes ?? null,
            recordedBy: "Nurse Joy",
            recordedAt: "11:30 AM",
          }),
          updateAppointmentStatus: async () => ({ ok: true }),
        },
        "cancelled",
      ),
      /Appointment cannot be completed from cancelled status/,
    );
  });
});

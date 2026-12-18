import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildVisibleDoctorIds,
  DEFAULT_VISIBLE_DOCTOR_LIMIT,
  getDefaultVisibleDoctorIds,
  sanitizeVisibleDoctorIds,
} from "./ScheduleCalendarVisibleDoctors.helpers.ts";

function createDoctors(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    doctorId: `doctor-${index + 1}`,
  }));
}

describe("schedule calendar visible doctors helpers", () => {
  test("shows the first 10 doctors by default", () => {
    const doctors = createDoctors(14);

    assert.equal(DEFAULT_VISIBLE_DOCTOR_LIMIT, 10);
    assert.deepEqual(getDefaultVisibleDoctorIds(doctors), [
      "doctor-1",
      "doctor-2",
      "doctor-3",
      "doctor-4",
      "doctor-5",
      "doctor-6",
      "doctor-7",
      "doctor-8",
      "doctor-9",
      "doctor-10",
    ]);
  });

  test("keeps only valid visible doctor ids and removes duplicates", () => {
    const doctors = createDoctors(12);

    assert.deepEqual(
      sanitizeVisibleDoctorIds(doctors, [
        "doctor-11",
        "doctor-11",
        "doctor-2",
        "doctor-12",
        "doctor-99",
      ]),
      ["doctor-11", "doctor-2", "doctor-12"],
    );
  });

  test("builds visible ids from the selected doctors in calendar order", () => {
    const doctors = createDoctors(13);

    assert.deepEqual(
      buildVisibleDoctorIds(doctors, ["doctor-12", "doctor-11"]),
      [
        "doctor-11",
        "doctor-12",
      ],
    );
  });

  test("falls back to the default doctor set when no valid doctor is selected", () => {
    const doctors = createDoctors(12);

    assert.deepEqual(
      buildVisibleDoctorIds(doctors, ["doctor-99"]),
      [
        "doctor-1",
        "doctor-2",
        "doctor-3",
        "doctor-4",
        "doctor-5",
        "doctor-6",
        "doctor-7",
        "doctor-8",
        "doctor-9",
        "doctor-10",
      ],
    );
  });

  test("shows every doctor when every doctor is selected", () => {
    const doctors = createDoctors(4);

    assert.deepEqual(
      buildVisibleDoctorIds(doctors, [
        "doctor-4",
        "doctor-3",
        "doctor-2",
        "doctor-1",
      ]),
      [
        "doctor-1",
        "doctor-2",
        "doctor-3",
        "doctor-4",
      ],
    );
  });
});

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SortingState } from "@tanstack/react-table";

import {
  buildPatientAppointmentsFilters,
  buildPatientAppointmentsPath,
  isPatientAppointmentsColumnServerSortable,
  mapPatientAppointmentsSortingToApi,
} from "./patient-appointments.helpers.ts";

describe("patient appointments helpers", () => {
  test("builds the patient appointment route from the selected patient id", () => {
    assert.equal(
      buildPatientAppointmentsPath("patient-1"),
      "/patients/all-patients/patient-1/appointments",
    );
  });

  test("translates page filters into backend-supported appointment query filters", () => {
    assert.deepEqual(
      buildPatientAppointmentsFilters({
        patientId: "patient-1",
        searchQuery: " knee pain ",
        statusFilter: "Checked-In",
        visitTypeFilter: "Teleconsultation",
        doctorId: "doctor-2",
        dateFrom: "2026-04-01",
        dateTo: "2026-04-30",
      }),
      {
        patientId: "patient-1",
        search: "knee pain",
        status: "checked_in",
        visitType: "Teleconsultation",
        doctorId: "doctor-2",
        dateFrom: "2026-04-01",
        dateTo: "2026-04-30",
      },
    );

    assert.deepEqual(
      buildPatientAppointmentsFilters({
        patientId: "patient-2",
        searchQuery: "   ",
        statusFilter: "all",
        visitTypeFilter: "all",
        doctorId: "all",
        dateFrom: "",
        dateTo: "",
      }),
      {
        patientId: "patient-2",
        search: undefined,
        status: undefined,
        visitType: undefined,
        doctorId: undefined,
        dateFrom: undefined,
        dateTo: undefined,
      },
    );
  });

  test("maps supported table sorting to backend appointment sort fields", () => {
    assert.deepEqual(mapPatientAppointmentsSortingToApi([]), {
      field: "appointmentDate",
      direction: "DESC",
    });

    const visitTypeSort: SortingState = [{ id: "visitType", desc: false }];
    assert.deepEqual(mapPatientAppointmentsSortingToApi(visitTypeSort), {
      field: "visitType",
      direction: "ASC",
    });

    const statusSort: SortingState = [{ id: "status", desc: true }];
    assert.deepEqual(mapPatientAppointmentsSortingToApi(statusSort), {
      field: "status",
      direction: "DESC",
    });

    const timeSort: SortingState = [{ id: "startTime", desc: false }];
    assert.deepEqual(mapPatientAppointmentsSortingToApi(timeSort), {
      field: "startTime",
      direction: "ASC",
    });
  });

  test("flags only server-backed sortable columns", () => {
    assert.equal(isPatientAppointmentsColumnServerSortable("appointmentDate"), true);
    assert.equal(isPatientAppointmentsColumnServerSortable("visitType"), true);
    assert.equal(isPatientAppointmentsColumnServerSortable("doctorName"), false);
  });
});

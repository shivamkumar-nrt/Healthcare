import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SortingState } from "@tanstack/react-table";

import {
  getConsultationActionVisibility,
  hasPermissionSlug,
  isConsultationsColumnServerSortable,
  mapConsultationsSortingToApi,
} from "./consultations-list.helpers.ts";

describe("consultations list helpers", () => {
  test("supports exact and namespaced permission slug checks", () => {
    const granted = new Set([
      "tenant:opd.appointment:booking",
      "org:tenant:opd.appointment:reschedule",
    ]);

    assert.equal(
      hasPermissionSlug(granted, "tenant:opd.appointment:booking"),
      true,
    );
    assert.equal(
      hasPermissionSlug(granted, "tenant:opd.appointment:reschedule"),
      true,
    );
    assert.equal(
      hasPermissionSlug(granted, "tenant:opd.consultation:prescription"),
      false,
    );
  });

  test("returns action visibility based on status and permissions", () => {
    assert.deepEqual(
      getConsultationActionVisibility({
        status: "Waiting",
        canManageAppointments: true,
        canRescheduleAppointments: true,
      }),
      {
        canStartConsultation: true,
        canMarkComplete: false,
        canCancel: true,
      },
    );

    assert.deepEqual(
      getConsultationActionVisibility({
        status: "In-Progress",
        canManageAppointments: true,
        canRescheduleAppointments: false,
      }),
      {
        canStartConsultation: false,
        canMarkComplete: true,
        canCancel: false,
      },
    );

    assert.deepEqual(
      getConsultationActionVisibility({
        status: "Completed",
        canManageAppointments: true,
        canRescheduleAppointments: true,
      }),
      {
        canStartConsultation: false,
        canMarkComplete: false,
        canCancel: false,
      },
    );
  });

  test("maps core sortable columns to backend sort fields", () => {
    assert.deepEqual(mapConsultationsSortingToApi([]), {
      field: "appointmentDate",
      direction: "DESC",
    });

    const statusSort: SortingState = [{ id: "status", desc: false }];
    assert.deepEqual(mapConsultationsSortingToApi(statusSort), {
      field: "status",
      direction: "ASC",
    });

    const typeSort: SortingState = [{ id: "type", desc: true }];
    assert.deepEqual(mapConsultationsSortingToApi(typeSort), {
      field: "visitType",
      direction: "DESC",
    });

    const startTimeSort: SortingState = [{ id: "startTime", desc: true }];
    assert.deepEqual(mapConsultationsSortingToApi(startTimeSort), {
      field: "startTime",
      direction: "DESC",
    });
  });

  test("falls back to default sort for unsupported columns", () => {
    const unsupportedSort: SortingState = [{ id: "patientName", desc: false }];
    assert.deepEqual(mapConsultationsSortingToApi(unsupportedSort), {
      field: "appointmentDate",
      direction: "DESC",
    });
    assert.equal(isConsultationsColumnServerSortable("patientName"), false);
    assert.equal(isConsultationsColumnServerSortable("status"), true);
  });
});

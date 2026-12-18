import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildSchedulesListQuery } from "./schedules.service.helpers.ts";

describe("buildSchedulesListQuery", () => {
  test("builds search, filter, sort, and pagination params", () => {
    const query = buildSchedulesListQuery(
      {
        search: "rajesh",
        doctorId: "doctor-1",
        departmentId: "dept-1",
        branchId: "branch-1",
        archived: false,
      },
      {
        page: 2,
        pageSize: 20,
      },
      {
        field: "doctorName",
        direction: "ASC",
      },
    );

    assert.equal(
      query,
      "?search=rajesh&filter.departmentId=%24eq%3Adept-1&filter.doctorId=%24eq%3Adoctor-1&filter.branchId=%24eq%3Abranch-1&filter.isArchived=%24eq%3Afalse&page=2&limit=20&sortBy=doctor.profile.firstName%3AASC",
    );
  });

  test("falls back to createdAt descending", () => {
    assert.equal(
      buildSchedulesListQuery({}, { page: 1, pageSize: 10 }),
      "?page=1&limit=10&sortBy=createdAt%3ADESC",
    );
  });
});

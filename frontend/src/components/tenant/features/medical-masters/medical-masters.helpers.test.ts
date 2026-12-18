import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDiagnosisLookupQuery,
  buildMedicalMasterListQuery,
  mapDiagnosisSortingToApi,
  mapNamedMedicalMasterSortingToApi,
} from "./medical-masters.helpers.ts";

test("buildMedicalMasterListQuery serializes diagnosis filters", () => {
  assert.equal(
    buildMedicalMasterListQuery({
      search: "hyper",
      status: "Active",
      source: "system",
      page: 2,
      pageSize: 25,
      sort: { field: "description", direction: "DESC" },
    }),
    "?search=hyper&filter.isActive=%24eq%3Atrue&filter.source=%24eq%3Asystem&page=2&limit=25&sortBy=description%3ADESC",
  );
});

test("buildDiagnosisLookupQuery omits empty search", () => {
  assert.equal(buildDiagnosisLookupQuery({ limit: 8 }), "?limit=8");
});

test("mapDiagnosisSortingToApi maps table columns to backend sort", () => {
  assert.deepEqual(mapDiagnosisSortingToApi([{ id: "status", desc: true }]), {
    field: "isActive",
    direction: "DESC",
  });
});

test("mapNamedMedicalMasterSortingToApi falls back to default", () => {
  assert.deepEqual(mapNamedMedicalMasterSortingToApi([]), {
    field: "name",
    direction: "ASC",
  });
});

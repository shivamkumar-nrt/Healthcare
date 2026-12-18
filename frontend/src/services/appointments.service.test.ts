import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { buildAppointmentDashboardQuery } from "./appointments.service.helpers.ts";

test("buildAppointmentDashboardQuery includes appointmentDate and branchId", () => {
  assert.equal(
    buildAppointmentDashboardQuery({
      appointmentDate: "2026-04-10",
      branchId: "branch-1",
    }),
    "?appointmentDate=2026-04-10&branchId=branch-1",
  );
});

test("buildAppointmentDashboardQuery returns an empty string without filters", () => {
  assert.equal(buildAppointmentDashboardQuery(), "");
});

test("subscribeCalendarStream forwards date range filters", () => {
  const servicePath = path.join(import.meta.dirname, "appointments.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(
    source,
    /if \(filters\.dateFrom\)\s*\{\s*params\.set\("dateFrom", filters\.dateFrom\);\s*\}/,
  );
  assert.match(
    source,
    /if \(filters\.dateTo\)\s*\{\s*params\.set\("dateTo", filters\.dateTo\);\s*\}/,
  );
});

test("OPD prescription send and export use relative API paths", () => {
  const servicePath = path.join(import.meta.dirname, "appointments.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /`\/appointments\/\$\{id\}\/prescription\/send`/);
  assert.match(source, /`\/appointments\/export\$\{buildAppointmentsListQuery/);
  assert.doesNotMatch(source, /auth_token|localhost|127\.0\.0\.1/);
});

test("patient journey section summary is POST-only on a relative path", () => {
  const servicePath = path.join(import.meta.dirname, "appointments.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /getPatientJourneySectionSummary: async/);
  assert.match(
    source,
    /`\/appointments\/\$\{appointmentId\}\/patient-journey\/\$\{section\}\/summary`/,
  );
  // POST, never GET: an LLM call must not be firable by a prefetch or a
  // cache revalidation, only by an explicit button press.
  assert.match(
    source,
    /patient-journey\/\$\{section\}\/summary`,\s*\{\s*method: "POST"/,
  );
});

test("AI intake processing uses the relative appointment proxy path", () => {
  const servicePath = path.join(import.meta.dirname, "appointments.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /processAiIntakeAudio: async/);
  assert.match(source, /`\/appointments\/\$\{id\}\/ai-intake\/process`/);
  assert.doesNotMatch(source, /\/api\/v1\/appointments\/\$\{id\}\/ai-intake/);
});

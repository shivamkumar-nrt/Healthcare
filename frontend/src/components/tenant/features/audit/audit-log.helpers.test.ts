import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  canViewLoginHistory,
  normalizeAuditLogResponse,
} from "./audit-log.helpers.ts";

test("audit log normalizer returns shaped empty data", () => {
  const normalized = normalizeAuditLogResponse();

  assert.deepEqual(normalized.rows, []);
  assert.equal(normalized.stats.total, 0);
  assert.deepEqual(normalized.filterOptions.modules, []);
});

test("audit page has no generated mock data dependency", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "AuditLogPage.tsx"),
    "utf8",
  );

  assert.doesNotMatch(source, /generateMockData|ALL_ENTRIES|const USERS =|const MODULES =|Mock Data/);
  assert.match(source, /auditLogService\.listLogs/);
  assert.match(source, /auditLogService\.getExportUrl/);
});

test("login history needs staff:read or operations reports, not just a dashboard", () => {
  assert.equal(canViewLoginHistory(new Set(["tenant:dashboard:read"])), false);
  assert.equal(
    canViewLoginHistory(new Set(["tenant:nav.reports.login-history:read"])),
    false,
  );
  assert.equal(canViewLoginHistory(new Set()), false);
  assert.equal(canViewLoginHistory(new Set(["tenant:staff:read"])), true);
  assert.equal(
    canViewLoginHistory(new Set(["tenant:analytics.reports:operations"])),
    true,
  );
});

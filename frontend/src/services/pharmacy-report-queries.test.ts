import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const source = fs.readFileSync(
  path.join(import.meta.dirname, "pharmacy.service.ts"),
  "utf8",
);

/**
 * `buildQuery` adds `page=1&limit=100` unless it is told not to.
 *
 * That default exists for the paginated list endpoints and is wrong for
 * everything else. The API validates with `forbidNonWhitelisted`, so a report
 * endpoint whose DTO does not declare `page` rejects the whole request —
 * which is exactly how every new report tab shipped broken: the screens were
 * right, the DTOs were right, and the query string carried two parameters
 * nobody had asked for.
 *
 * Worse than the 400 would have been the version that "worked": `limit=100`
 * silently capping an audit trail at a hundred rows is the kind of truncation
 * a compliance report must never do quietly.
 *
 * So this pins the rule rather than the symptom.
 */
const NON_PAGINATED_ENDPOINTS = [
  "SalesReport",
  "RxConversionReport",
  "ClosingStockReport",
  "StockValuation",
  "MovementReport",
  "GrnRegisterReport",
  "SupplierRecoveryReport",
  "AuditTrailReport",
  "OpsKpiReport",
  "PatientCreditReport",
  "DayEndReport",
  "ExportLog",
  "Reservations",
  "TransfersInTransit",
  "DiscountApprovers",
];

describe("report queries do not send pagination the API will refuse", () => {
  for (const endpoint of NON_PAGINATED_ENDPOINTS) {
    test(`${endpoint} opts out of the default page and limit`, () => {
      const marker = `ApiEndpoints.Pharmacy.${endpoint}`;
      const at = source.indexOf(marker);
      assert.notEqual(at, -1, `${endpoint} is not called anywhere`);

      // The call and its options sit within a few lines of the endpoint name.
      const call = source.slice(at, at + 400);
      assert.match(
        call,
        /defaultPagination:\s*false/,
        `${endpoint} still sends page and limit — the API will reject the request`,
      );
    });
  }
});

describe("buildQuery still has the behaviour those calls opt out of", () => {
  // If the default ever goes away, the assertions above become vacuous and
  // would keep passing while testing nothing at all.
  test("it adds page and limit unless told otherwise", () => {
    assert.match(source, /const paginated = options\.defaultPagination !== false/);
    assert.match(source, /if \(paginated\) \{/);
    assert.match(source, /query\.set\("page", "1"\)/);
    assert.match(source, /query\.set\("limit", "100"\)/);
  });

  // The other half of the same fact. A plain-DTO route rejects
  // `filter.status=$eq:Held` exactly as it rejects `page` — both come from
  // `forbidNonWhitelisted` — so one flag has to govern both. Split them and a
  // call site gets one right and the other wrong, which is how the
  // reservations screen shipped 400ing on every load.
  test("it only uses nestjs-paginate filter syntax on paginated routes", () => {
    assert.match(source, /if \(paginated && PAGINATE_FILTER_KEYS\.has\(key\)\)/);
    assert.match(source, /query\.set\(`filter\.\$\{key\}`, `\$eq:\$\{value\}`\)/);
  });
});

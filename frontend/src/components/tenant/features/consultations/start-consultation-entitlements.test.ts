import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getStartConsultationEntitlements } from "./start-consultation-entitlements.ts";

function canFrom(grants: readonly string[]) {
  const granted = new Set(grants);

  return (feature: string, action = "read") => {
    const actions = Array.isArray(action) ? action : [action];
    return actions.some((requiredAction) =>
      granted.has(`${feature}:${requiredAction}`),
    );
  };
}

describe("start consultation entitlements", () => {
  test("enables lab orders only from laboratory order access", () => {
    assert.deepEqual(
      getStartConsultationEntitlements(
        canFrom(["diagnostics.laboratory:orders"]),
      ),
      {
        canUseLabOrders: true,
        canUseProcedures: false,
      },
    );
  });

  test("enables procedures from catalog or workflow access", () => {
    assert.equal(
      getStartConsultationEntitlements(
        canFrom(["procedure.catalog:read"]),
      ).canUseProcedures,
      true,
    );
    assert.equal(
      getStartConsultationEntitlements(
        canFrom(["procedure.workflow:update"]),
      ).canUseProcedures,
      true,
    );
  });

  test("hides lab and procedure panels when both entitlements are absent", () => {
    assert.deepEqual(getStartConsultationEntitlements(canFrom([])), {
      canUseLabOrders: false,
      canUseProcedures: false,
    });
  });
});

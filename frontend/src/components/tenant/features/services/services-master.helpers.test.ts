import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { nextProcedureCode } from "./services-master.helpers";

/*
 * A procedure cannot be saved without a code, and the editor never used to ask
 * for one: a draft that started as a consultation and was switched to
 * "Procedure" kept its empty code and was rejected on every save, with no field
 * to fix it in. The editor now prefills from here on that switch, so these pin
 * what it prefills with.
 */
describe("next procedure code", () => {
  test("starts at PROC-001 when the catalogue has no procedures yet", () => {
    assert.equal(nextProcedureCode([]), "PROC-001");
  });

  test("continues past the highest existing PROC-###, not the count", () => {
    // Gaps matter: reusing PROC-002 from a deleted procedure would collide with
    // whatever still references it.
    assert.equal(nextProcedureCode(["PROC-001", "PROC-004"]), "PROC-005");
  });

  test("ignores a clinic's own scheme rather than trying to extend it", () => {
    assert.equal(nextProcedureCode(["XMLD-PROC-8", "SVC-001"]), "PROC-001");
  });

  test("survives the blanks and nulls a mixed catalogue actually contains", () => {
    assert.equal(nextProcedureCode([null, undefined, "", "  PROC-009  "]), "PROC-010");
  });

  test("pads to three digits and keeps going past them", () => {
    assert.equal(nextProcedureCode(["PROC-099"]), "PROC-100");
    assert.equal(nextProcedureCode(["PROC-999"]), "PROC-1000");
  });
});

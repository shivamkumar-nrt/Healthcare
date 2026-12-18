import assert from "node:assert/strict";
import { test } from "node:test";
import { auditChangeRows, auditDetailHeading } from "./audit-detail.helpers.ts";

const UUID = "01a16254-1ddf-7843-b509-7eb3716d046d";

test("each audit tab names its own drawer", () => {
  const entry = { action: "DELETE", resource: "Procedure Rooms", userName: "Vivek Singh" };
  assert.deepEqual(auditDetailHeading("activity", entry), {
    title: "Activity Details",
    description: "DELETE · Procedure Rooms",
  });
  assert.deepEqual(auditDetailHeading("login-history", { ...entry, action: "LOGIN" }), {
    title: "Login Details",
    description: "LOGIN · Vivek Singh",
  });
  assert.deepEqual(auditDetailHeading("data-changes", entry), {
    title: "Data Change Details",
    description: "DELETE · Procedure Rooms",
  });
});

test("change rows leave out id fields and uuid values", () => {
  const rows = auditChangeRows(
    { id: UUID, code: "OT-2", roomTypeId: UUID, branch_id: UUID, name: "OT 2" },
    undefined,
  );
  assert.deepEqual(
    rows.map((row) => row.label),
    ["Code", "Name"],
  );
  assert.equal(rows[0].before, "OT-2");
  assert.equal(rows[0].after, "—");
  assert.equal(rows[0].changed, true);
});

test("a uuid hidden inside a value is taken out", () => {
  const [row] = auditChangeRows(
    { notes: `[source:procedure:${UUID}] Procedure fee` },
    { notes: "Procedure fee" },
  );
  assert.equal(row.before, "Procedure fee");
  assert.equal(row.after, "Procedure fee");
});

test("a field whose only value was a uuid is dropped", () => {
  assert.deepEqual(auditChangeRows({ linkedRecord: UUID }, { linkedRecord: null }), []);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildTokenDisplayUrl,
  findNewlyServingTokens,
  readTokenDisplayBranchId,
  TOKEN_DISPLAY_PATH,
} from "./token-display.helpers.ts";
import { canAccessPath } from "../../../../lib/route-permissions.ts";

const BRANCH = "0192f0aa-1111-7aaa-8bbb-1234567890ab";

test("the board URL carries a valid branch and drops junk", () => {
  assert.equal(
    buildTokenDisplayUrl(BRANCH),
    `${TOKEN_DISPLAY_PATH}?branch=${BRANCH}`,
  );
  assert.equal(buildTokenDisplayUrl(undefined), TOKEN_DISPLAY_PATH);
  assert.equal(buildTokenDisplayUrl("all"), TOKEN_DISPLAY_PATH);
  assert.equal(readTokenDisplayBranchId(`?branch=${BRANCH}`), BRANCH);
  assert.equal(readTokenDisplayBranchId("?branch=<script>"), null);
  assert.equal(readTokenDisplayBranchId(null), null);
});

test("only tokens called since the last read are highlighted", () => {
  assert.equal(
    findNewlyServingTokens(null, [{ doctorId: "a", nowServing: ["T-1"] }]).size,
    0,
  );
  const fresh = findNewlyServingTokens(
    [{ doctorId: "a", nowServing: ["T-1"] }],
    [
      { doctorId: "a", nowServing: ["T-1", "T-3"] },
      { doctorId: "b", nowServing: ["T-1"] },
    ],
  );
  assert.deepEqual([...fresh].sort(), ["a|T-3", "b|T-1"]);
});

test("the board sits under the queue's own route permission", () => {
  assert.equal(
    canAccessPath(TOKEN_DISPLAY_PATH, new Set(["tenant:nav.opd.queue:read"])),
    true,
  );
  assert.equal(canAccessPath(TOKEN_DISPLAY_PATH, new Set()), false);
});

test("the board never renders patient fields and is opened from the queue", () => {
  const page = fs.readFileSync(
    path.join(import.meta.dirname, "TokenDisplayPage.tsx"),
    "utf8",
  );
  assert.doesNotMatch(page, /patientName|patientNumber|chiefComplaint/);
  const queue = fs.readFileSync(
    path.join(import.meta.dirname, "ConsultationQueuePage.tsx"),
    "utf8",
  );
  assert.match(queue, /buildTokenDisplayUrl\(requestBranchId\)/);
  assert.match(queue, /Token display/);
});

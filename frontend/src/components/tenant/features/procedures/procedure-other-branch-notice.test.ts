import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { otherBranchSaveNotice } from "./procedure-branch-options.ts";

const BRANCHES = [
  { id: "b1", name: "MG Road" },
  { id: "b2", name: "Koramangala" },
];

// QA #68: a room saved under another branch seemed to vanish from the list.
test("says where the record went when it is not the header branch", () => {
  assert.equal(
    otherBranchSaveNotice("b2", "b1", BRANCHES),
    "Saved under Koramangala. Switch branch to see it.",
  );
  assert.equal(
    otherBranchSaveNotice("b9", "b1", BRANCHES),
    "Saved under another branch. Switch branch to see it.",
  );
});

test("stays quiet for the viewed branch or an all-branches header", () => {
  assert.equal(otherBranchSaveNotice("b1", "b1", BRANCHES), null);
  assert.equal(otherBranchSaveNotice("b2", null, BRANCHES), null);
  assert.equal(otherBranchSaveNotice("", "b1", BRANCHES), null);
});

test("room and package saves both use it", () => {
  for (const file of ["AddRoomPage.tsx", "AddPackagePage.tsx"]) {
    const source = fs.readFileSync(path.join(import.meta.dirname, file), "utf8");
    assert.match(source, /otherBranchSaveNotice\(/, file);
  }
});

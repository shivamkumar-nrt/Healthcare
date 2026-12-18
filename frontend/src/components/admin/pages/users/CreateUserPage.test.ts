import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("admin user form does not collect branch assignment", () => {
  const filePath = path.join(import.meta.dirname, "CreateUserPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.doesNotMatch(source, /branchId: z\.string/);
  assert.doesNotMatch(source, /usersService\.getAssignableBranches\(\)/);
  assert.doesNotMatch(source, /Select Branch/);
  assert.doesNotMatch(source, /branchId: values\.branchId/);
  assert.doesNotMatch(source, /branchIds: \[values\.branchId\]/);
  assert.doesNotMatch(source, /primaryBranchId: values\.branchId/);
});

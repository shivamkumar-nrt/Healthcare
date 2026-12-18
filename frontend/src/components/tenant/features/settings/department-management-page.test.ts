import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("department management delete action uses the shared alert dialog confirmation", () => {
  const filePath = path.join(import.meta.dirname, "DepartmentManagementPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /AlertDialogContent/);
  assert.match(source, /setPendingDeleteDept\(row\.original\)/);
  assert.match(source, /Are you sure you want to delete/);
  assert.match(source, /void handleDelete\(pendingDeleteDept\)/);
});

test("department management form keeps code marked and validated as required", () => {
  const filePath = path.join(import.meta.dirname, "DepartmentManagementPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /code:\s*z[\s\S]*?min\(1,\s*"Department code is required"\)/);
  assert.match(source, /Code \*/);
});

test("department management hides each mutating action without its own permission", () => {
  const filePath = path.join(import.meta.dirname, "DepartmentManagementPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const canCreateDepartments = can\("departments", "create"\)/);
  assert.match(source, /const canUpdateDepartments = can\("departments", "update"\)/);
  assert.match(source, /const canDeleteDepartments = can\("departments", "delete"\)/);
  assert.match(source, /const canImportDepartments = can\("departments", "import"\)/);
  assert.match(source, /\.\.\.\(canImportDepartments/);
  assert.match(source, /\.\.\.\(canCreateDepartments/);
  assert.match(source, /\{canUpdateDepartments && \(/);
  assert.match(source, /\{canDeleteDepartments && \(/);
  assert.match(source, /if \(!canDeleteDepartments\) \{\s*return;\s*\}/);
});

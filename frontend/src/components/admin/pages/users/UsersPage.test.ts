import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("admin users page does not offer self-deactivation", () => {
  const filePath = path.join(import.meta.dirname, "UsersPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /user: currentUser/);
  assert.match(source, /You cannot deactivate your own account\./);
  assert.match(source, /row\.original\.id !== currentUser\?\.id/);
  assert.match(source, /user\.id !== currentUser\?\.id/);
});

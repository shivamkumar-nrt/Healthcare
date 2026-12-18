import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const read = (file: string) =>
  fs.readFileSync(path.join(import.meta.dirname, file), "utf8");

test("platform users list hides deactivate and delete for the platform owner", () => {
  const source = read("UsersPage.tsx");

  assert.match(source, /isOwner: user\.isTenantOwner === true/);
  assert.match(source, /!\(row\.original\.isOwner && row\.original\.status === "Active"\)/);
  assert.match(source, /canUserDelete && !row\.original\.isOwner/);
  assert.match(source, /!\(user\.isOwner && user\.status === "Active"\)/);
  assert.match(source, /canUserDelete && !user\.isOwner/);
});

test("edit user locks the platform owner's role and status", () => {
  const source = read("CreateUserPage.tsx");

  assert.match(source, /setIsOwner\(existingUser\?\.isTenantOwner === true\)/);
  assert.match(source, /disabled=\{isOwner\}/);
  assert.match(source, /platform owner account/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("tenant profile edit enables image avatar upload through profile form", () => {
  const source = readFileSync(
    "src/components/tenant/features/account/TenantEditProfilePage.tsx",
    "utf8",
  );

  assert.match(source, /AvatarImage/);
  assert.match(source, /avatar: z\s*\.string\(\)/);
  // A photo over 2 MB is refused up front instead of failing Save silently.
  assert.match(source, /file\.size > AVATAR_MAX_BYTES/);
  assert.match(source, /errors\.avatar\?\.message/);
  assert.match(source, /avatar: profile\.profile\?\.avatar \|\| ""/);
  assert.match(source, /avatar: values\.avatar\?\.trim\(\) \|\| ""/);
  assert.match(source, /accept="image\/\*"/);
  assert.match(source, /readImageAsDataUrl/);
  assert.match(source, /setValue\("avatar", dataUrl/);
  assert.match(source, /setValue\("avatar", ""/);
  assert.doesNotMatch(source, /Avatar upload is not enabled yet/);
});

test("tenant profile page renders saved profile avatar image", () => {
  const source = readFileSync(
    "src/components/tenant/features/account/TenantProfilePage.tsx",
    "utf8",
  );

  assert.match(source, /AvatarImage/);
  assert.match(source, /src=\{profile\.profile\.avatar\}/);
});

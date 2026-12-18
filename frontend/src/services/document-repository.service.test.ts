import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

test("document repository service uses relative API endpoints", () => {
  const servicePath = join(
    import.meta.dirname,
    "document-repository.service.ts",
  );
  const source = readFileSync(servicePath, "utf8");

  assert.match(source, /\/document-repository\/templates/);
  assert.match(source, /\/document-repository\/patient-copies/);
  assert.doesNotMatch(source, /https?:\/\/[^"']+\/api/);
  assert.doesNotMatch(source, /auth_token/);
});

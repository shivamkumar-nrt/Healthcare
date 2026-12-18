import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("procedure room masters service uses tenant proxy paths", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "procedure-room-masters.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /"\/procedures\/rooms\/masters\/options"/);
  assert.match(source, /`\/procedures\/rooms\/masters\/\$\{category\}/);
  assert.match(source, /filter\.isActive/);
});

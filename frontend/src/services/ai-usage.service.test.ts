import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("./ai-usage.service.ts", import.meta.url),
  "utf8",
);

test("AI usage service uses relative client API paths", () => {
  assert.match(source, /[`"]\/ai-usage\/summary/);
  assert.match(source, /[`"]\/admin\/ai-usage\/summary/);
  assert.doesNotMatch(source, /http:\/\/localhost:3010/);
  assert.doesNotMatch(source, /fetch\(/);
});

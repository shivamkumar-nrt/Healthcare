import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("lab service exposes relative export endpoints only", () => {
  const apiPath = path.join(import.meta.dirname, "../config/api.ts");
  const servicePath = path.join(import.meta.dirname, "lab.service.ts");
  const apiSource = fs.readFileSync(apiPath, "utf8");
  const serviceSource = fs.readFileSync(servicePath, "utf8");

  assert.match(apiSource, /TestsExport: "\/lab\/tests\/export"/);
  assert.match(apiSource, /OrdersExport: "\/lab\/orders\/export"/);
  assert.match(apiSource, /SamplesExport: "\/lab\/samples\/export"/);
  assert.match(apiSource, /ResultsExport: "\/lab\/results\/export"/);
  assert.match(serviceSource, /ApiEndpoints\.Lab\.TestsExport/);
  assert.match(serviceSource, /ApiEndpoints\.Lab\.OrdersExport/);
  assert.match(serviceSource, /ApiEndpoints\.Lab\.SamplesExport/);
  assert.match(serviceSource, /ApiEndpoints\.Lab\.ResultsExport/);
  assert.doesNotMatch(serviceSource, /auth_token|localhost|127\.0\.0\.1/);
});

test("lab exports preserve list query parameters", () => {
  const servicePath = path.join(import.meta.dirname, "lab.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /`\$\{ApiEndpoints\.Lab\.TestsExport\}\$\{buildQuery\(filters\)\}`/);
  assert.match(source, /`\$\{ApiEndpoints\.Lab\.OrdersExport\}\$\{buildQuery\(filters\)\}`/);
  assert.match(source, /`\$\{ApiEndpoints\.Lab\.SamplesExport\}\$\{buildQuery\(filters\)\}`/);
  assert.match(source, /`\$\{ApiEndpoints\.Lab\.ResultsExport\}\$\{buildQuery\(filters\)\}`/);
});


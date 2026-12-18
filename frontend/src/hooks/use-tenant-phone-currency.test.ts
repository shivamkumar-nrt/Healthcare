import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("tenant phone currency fallbacks default to INR", () => {
  const hookPath = path.join(import.meta.dirname, "use-tenant-phone-currency.ts");
  const source = fs.readFileSync(hookPath, "utf8");

  assert.match(source, /const DEFAULT_TENANT_PHONE_CURRENCY: PhoneCurrency = "INR"/);
  assert.match(source, /\.catch\(\(\): PhoneCurrency => \{\s*cachedCurrency = DEFAULT_TENANT_PHONE_CURRENCY;/s);
  assert.match(source, /readStoredCurrency\(\) \?\? cachedCurrency \?\? DEFAULT_TENANT_PHONE_CURRENCY/);
});

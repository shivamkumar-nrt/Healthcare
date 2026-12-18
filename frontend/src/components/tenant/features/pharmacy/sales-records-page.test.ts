import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("sales records shows separate date and time columns and customer type only", () => {
  const filePath = path.join(import.meta.dirname, "SalesRecordsPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /compareSalesByDateTimeDesc/);
  assert.match(
    source,
    /setSales\(\[\.\.\.data\]\.sort\(compareSalesByDateTimeDesc\)\)/,
  );
  assert.match(source, /header: "Date"/);
  assert.match(source, /formatSaleDate\(row\.original\.createdAt\)/);
  assert.match(source, /header: "Time"/);
  assert.match(source, /formatSaleTime\(row\.original\.createdAt\)/);
  assert.match(source, /header: "Type"/);
  assert.match(
    source,
    /formatCustomerTypeLabel\(row\.original\.customerType\)/,
  );
  assert.doesNotMatch(
    source,
    /<p className="text-xs text-gray-500 dark:text-zinc-400">\s*\{row\.original\.statusLabel\}/,
  );
});

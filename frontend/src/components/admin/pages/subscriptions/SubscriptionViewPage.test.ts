import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("subscription overview amount card has no leading currency icon", () => {
  const filePath = path.join(import.meta.dirname, "SubscriptionViewPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.doesNotMatch(
    source,
    /<DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" \/>\s*<span className="text-xs text-gray-600 dark:text-zinc-400">\s*Amount/,
  );
  assert.match(
    source,
    /<span className="text-xs text-gray-600 dark:text-zinc-400">\s*Amount\s*<\/span>\s*<\/div>\s*<p className="text-2xl font-semibold text-gray-900 dark:text-white">\s*\{formatCurrencyAmount\(subscription\.amount, subscription\.currency\)\}/,
  );
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(
  new URL("./notifications.service.ts", import.meta.url),
  "utf8",
);

test("notifications service targets the user notification endpoints", () => {
  assert.match(source, /ApiEndpoints\.Notifications\.List/);
  assert.match(source, /ApiEndpoints\.Notifications\.MarkRead/);
  assert.match(source, /ApiEndpoints\.Notifications\.MarkAllRead/);
  assert.match(source, /ApiEndpoints\.Notifications\.ById/);
});

test("notifications service subscribes to the tenant-scoped SSE stream", () => {
  assert.match(
    source,
    /new EventSource\(\s*buildClientApiUrl\(ApiEndpoints\.Notifications\.Stream\)/s,
  );
  assert.match(
    source,
    /eventSource\.addEventListener\("notification\.changed", handleChange\)/,
  );
});

test("notifications service filters the list on the server", () => {
  // Unread is readAt IS NULL, read is its negation; both allowed by the API.
  assert.match(source, /params\.set\("filter\.readAt", "\$null"\)/);
  assert.match(source, /params\.set\("filter\.readAt", "\$not:\$null"\)/);
  assert.match(source, /params\.set\("filter\.type", `\$eq:\$\{filters\.type\}`\)/);
  assert.match(source, /params\.set\("search", search\)/);
});

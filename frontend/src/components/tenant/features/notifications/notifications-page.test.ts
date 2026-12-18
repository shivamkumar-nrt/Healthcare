import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const source = read("./NotificationsPage.tsx");
const routeSource = read(
  "../../../../app/(tenant)/tenant/(dashboard)/account/notifications/page.tsx",
);
const openSource = read("../../dashboard/shell/useOpenNotification.ts");

test("the notifications page is routed under /account", () => {
  // /account is open to every signed-in user; the API checks notification:read.
  assert.match(routeSource, /<NotificationsPage \/>/);
});

test("the notifications page is a server-paginated table", () => {
  assert.match(source, /<DataTable/);
  assert.match(source, /manualPagination/);
  assert.match(source, /pageCount=\{totalPages\}/);
  assert.match(source, /totalRows=\{totalRows\}/);
  assert.match(
    source,
    /notificationsService\.getNotifications\(currentPage, pageSize, \{/,
  );
  assert.doesNotMatch(source, /getNotifications\(1,\s*50\)/);
});

test("the notifications page filters by status, type and search", () => {
  assert.match(source, /readState,/);
  assert.match(source, /type: typeFilter/);
  assert.match(source, /search: debouncedSearch/);
});

test("clicking a notification row opens its target", () => {
  assert.match(source, /onRowClick=\{\(notification\) => void openTarget\(notification\)\}/);
  assert.match(source, /useOpenNotification\(\)/);
});

test("actions are permission gated", () => {
  assert.match(source, /can\("notification", "update"\)/);
  assert.match(source, /can\("notification", "delete"\)/);
  assert.match(source, /canDeleteNotifications && \(/);
});

test("opening a notification handles chat, pharmacy and EMR links", () => {
  assert.match(openSource, /requestOpenLiveChat\(notification\.entityId\)/);
  assert.match(openSource, /resolvePharmacyAppLinkFromWindow\(notification\.actionUrl\)/);
  assert.match(openSource, /router\.push\(notification\.actionUrl\)/);
});

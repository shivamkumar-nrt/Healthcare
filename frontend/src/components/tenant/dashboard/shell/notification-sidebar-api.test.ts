import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TEST_ACCESS_SOURCE } from "../../../../lib/__fixtures__/test-manifest.ts";

const source = readFileSync(
  new URL("./NotificationSidebar.tsx", import.meta.url),
  "utf8",
);
const layoutSource = readFileSync(
  new URL("./TenantDashboardLayout.tsx", import.meta.url),
  "utf8",
);

test("tenant notification sidebar uses the live notification service", () => {
  assert.match(source, /notificationsService/);
  assert.match(source, /notificationsService\.getNotifications\(/);
  assert.match(source, /notificationsService\.subscribeToStream/);
  assert.match(source, /notificationsService\.markAsRead/);
  assert.match(source, /notificationsService\.markAllAsRead/);
  assert.match(source, /notificationsService\.deleteNotification/);
});

test("tenant notification sidebar loads notifications in chunks", () => {
  // One page at a time, the next one as the end of the list scrolls in.
  assert.match(source, /NOTIFICATION_SIDEBAR_PAGE_SIZE = 20/);
  assert.doesNotMatch(source, /getNotifications\(1,\s*50\)/);
  assert.match(source, /new IntersectionObserver\(/);
  assert.match(source, /loadMoreNotifications/);
  // The unread tab is the server's unread list, not a slice of the first page.
  assert.match(source, /readState: activeTab/);
  assert.match(source, /notificationsService\.getUnreadCount\(\)/);
});

test("tenant notification sidebar links to the full notifications page", () => {
  assert.match(source, /NOTIFICATIONS_PAGE_PATH = "\/account\/notifications"/);
  assert.match(source, /View all notifications/);
  assert.match(source, /router\.push\(NOTIFICATIONS_PAGE_PATH\)/);
});

test("clicking a notification row opens its target", () => {
  assert.match(source, /useOpenNotification\(\)/);
  assert.match(source, /hasNotificationTarget\(notification\)/);
  assert.match(source, /onClick=\{\s*isClickable \? \(\) => void openNotificationTarget\(notification\)/);
  // The row's own buttons must not also trigger the row.
  assert.match(source, /event\.stopPropagation\(\)/);
});

test("tenant notification sidebar no longer depends on mock notification data", () => {
  assert.doesNotMatch(source, /Mock notifications data/);
  assert.doesNotMatch(source, /const allNotifications/);
  assert.doesNotMatch(source, /console\.log\("Navigate to:/);
});

test("tenant dashboard bell red dot is driven by unread notifications", () => {
  // The server's unread total, not a count of the first 50 rows (which capped
  // the badge at 50), with a periodic refresh in case the live stream drops.
  assert.match(layoutSource, /notificationsService\.getUnreadCount\(\)/);
  assert.match(layoutSource, /window\.setInterval\(/);
  assert.match(layoutSource, /notificationsService\.subscribeToStream/);
  assert.match(layoutSource, /unreadNotificationCount > 0/);
  assert.doesNotMatch(
    layoutSource,
    /<Bell className="w-4 h-4" \/>\s*<span className="absolute top-1 right-1 w-1\.5 h-1\.5 bg-red-500 rounded-full"><\/span>/,
  );
});

test("tenant dashboard notification requests are permission gated", () => {
  assert.match(layoutSource, /tenant\.header\.notifications/);
  assert.match(layoutSource, /if \(!canUseNotifications\)/);
  assert.match(layoutSource, /\{canUseNotifications && \(/);
});

// Which tabs these are is the manifest's to say, so the list is asserted there
// and only the wiring is asserted here. Grepping the layout for the tab ids was
// how these tests read before the tree moved to the API; that would now pass
// against a layout that had stopped consulting the manifest at all.
test("multiple-pharmacy location tabs are hidden when multiple pharmacies are disabled", () => {
  assert.match(layoutSource, /pharmacyService\.getPosSettings\(\)/);
  assert.match(layoutSource, /settings\.enableMultiplePharmacies/);
  assert.match(layoutSource, /shouldHideMultiplePharmacyTabs/);
  // Read from the tree as written: the module is dormant, so the shipped
  // manifest carries no pharmacy behaviour at all. What is asserted here is
  // that the shell takes the list from the manifest rather than holding its
  // own copy, which is as true asleep as awake.
  assert.deepEqual(
    [...TEST_ACCESS_SOURCE.behaviour.multiplePharmacyTabs],
    ["pharmacy/pharmacies"],
  );
  assert.match(
    layoutSource,
    /isMultiplePharmacyTab\(access, module\.id, tab\.id\)/,
  );
  // The redirect target is the manifest's, not a path spelled out in the shell.
  assert.match(
    layoutSource,
    /navigate\(access\.behaviour\.pharmacyFallbackPath, \{ replace: true \}\)/,
  );
  assert.equal(
    TEST_ACCESS_SOURCE.behaviour.pharmacyFallbackPath,
    "/pharmacy/dashboard",
  );
});

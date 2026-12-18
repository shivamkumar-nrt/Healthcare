import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { matchProcedureModalRoute } from "./procedure-route-modals.helpers.ts";

/**
 * In Procedures and Procedure Master, the list is the only page.
 *
 * Creating, viewing and editing all happen over the list they came from. The
 * routes still exist — a bookmark, a refresh or a link shared with a colleague
 * has to keep working — but each renders its list with that screen open, never
 * a bare form on its own. Reaching the same screen two ways used to produce two
 * different things, and the standalone one had no list behind it to return to.
 *
 * This reads the route files rather than rendering them, because the failure it
 * guards against is someone adding a route the ordinary way: a new
 * `add/page.tsx` that renders the form directly looks completely reasonable in
 * review, and silently reintroduces the page.
 */

const ROUTES_DIR = path.join(
  import.meta.dirname,
  "../../../../app/(tenant)/tenant/(dashboard)",
);

/** The tab pages — the menu itself. Everything else must open over one. */
const INDEX_ROUTES = new Set([
  // Hospital Infrastructure — its own module, every screen under its one tab.
  "hospital-infrastructure/manage",
  "hospital-infrastructure/manage/rooms",
  "hospital-infrastructure/manage/buildings",
  "hospital-infrastructure/manage/floors",
  "hospital-infrastructure/manage/wards",
  "hospital-infrastructure/manage/beds",
  "hospital-infrastructure/manage/bed-categories",
  "hospital-infrastructure/manage/bed-features",
  "hospital-infrastructure/manage/features",
  "hospital-infrastructure/manage/room-statuses",
  "hospital-infrastructure/manage/equipment-statuses",
  "hospital-infrastructure/manage/room-types",
  // Procedure Master keeps a read-only rooms list to book against. Its room
  // masters moved to Hospital Infrastructure, and what is left at the old
  // address is a catch-all that only redirects there - no list, no screen
  // over it.
  "procedure-master/rooms",
  "procedure-master/room-masters/[[...rest]]",
  "procedure-master/room-schedule",
  "procedure-master/equipment",
  "procedure-master/consumables",
  "procedure-master/suppliers",
  "procedure-master/purchase-orders",
  "procedure-master/packages",
  "procedures/catalog",
  "procedures/log",
  "procedures/record",
  "procedures/scheduled",
  "procedures/scheduled-list",
  // Redirects, which render no screen of their own.
  "procedures/schedule",
  "procedures/[...legacy]",
]);

/**
 * Screens that may only ever appear inside a dialog.
 *
 * `RoomSchedulePage` is deliberately absent: it is the Room Schedule tab, a
 * menu destination in its own right, and *also* opens as a dialog when reached
 * from the Rooms list. Being a page there is correct — it is an index.
 */
const MODAL_ONLY_COMPONENTS = [
  "AddRoomPage",
  "ViewRoomPage",
  "AddProcedureEquipmentPage",
  "ViewProcedureEquipmentPage",
  "AddProcedureConsumablePage",
  "ViewProcedureConsumablePage",
  "AddProcedureInventorySupplierPage",
  "ViewProcedureInventorySupplierPage",
  "AddProcedurePurchaseOrderPage",
  "ViewProcedurePurchaseOrderPage",
  "AddPackagePage",
  "ViewPackagePage",
  "AddProcedurePage",
  "ViewProcedurePage",
  "ViewScheduledProcedurePage",
  "ScheduleProcedurePage",
];

function routeFiles(): { route: string; source: string }[] {
  const found: { route: string; source: string }[] = [];

  const walk = (dir: string, prefix: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, prefix ? `${prefix}/${entry.name}` : entry.name);
      } else if (entry.name === "page.tsx") {
        found.push({ route: prefix, source: fs.readFileSync(full, "utf8") });
      }
    }
  };

  for (const menu of ["procedure-master", "procedures", "hospital-infrastructure"]) {
    walk(path.join(ROUTES_DIR, menu), menu);
  }
  return found;
}

const ROUTES = routeFiles();

test("the route listing is not empty, so the checks below are not vacuous", () => {
  assert.ok(ROUTES.length > 30, `only found ${ROUTES.length} routes`);
});

test("no CRUD screen is rendered as a page of its own", () => {
  const offenders: string[] = [];

  for (const { route, source } of ROUTES) {
    // What the route actually puts on screen.
    const rendered = [...source.matchAll(/return <([A-Za-z]+)/g)].map(
      (match) => match[1],
    );
    for (const component of rendered) {
      if (MODAL_ONLY_COMPONENTS.includes(component)) {
        offenders.push(`/${route} renders <${component}> directly`);
      }
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `these routes are pages again — each should render its list and pass the ` +
      `screen to open:\n  ${offenders.join("\n  ")}`,
  );
});

test("every non-index route opens a screen over its list", () => {
  const offenders: string[] = [];

  for (const { route, source } of ROUTES) {
    if (INDEX_ROUTES.has(route)) continue;
    if (!/initialModalRoute|initialScreen/.test(source)) {
      offenders.push(`/${route}`);
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `these routes render something but never say which screen to open over ` +
      `the list:\n  ${offenders.join("\n  ")}`,
  );
});

test("each route hands over the screen its own URL names", () => {
  for (const { route, source } of ROUTES) {
    if (INDEX_ROUTES.has(route)) continue;

    const declared = source.match(/initialModalRoute=(?:"([^"]+)"|\{`([^`]+)`\})/);
    if (!declared) continue; // the calendar's two screens use `initialScreen`

    // `[id]` in the route becomes `${id}` in the path it passes on.
    const expected = "/" + route.replace(/\[id\]/g, "${id}");
    const actual = declared[1] ?? declared[2];
    assert.equal(
      actual,
      expected,
      `/${route} opens ${actual}, which is a different screen from the one ` +
        `its own URL names`,
    );
  }
});

test("every screen a route opens is one the host can render", () => {
  for (const { route, source } of ROUTES) {
    const declared = source.match(/initialModalRoute=(?:"([^"]+)"|\{`([^`]+)`\})/);
    if (!declared) continue;

    // A concrete id, since the route carries a template.
    const probe = (declared[1] ?? declared[2]).replace(/\$\{id\}/g, "abc");
    assert.ok(
      matchProcedureModalRoute(probe),
      `/${route} asks for ${probe}, which no modal route matches — the ` +
        `dialog would never open and the list would look inert`,
    );
  }
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  canAccessTenantPath,
  canSeeTenantModule,
  canShowTenantAction,
  hasTenantPermissionAndFeature,
  isTenantDoctorUser,
} from "./tenant-permissions.ts";
import {
  TEST_ACCESS,
  TEST_IN_APP_PHARMACY_DORMANT,
  TEST_MANIFEST,
  TEST_UNBUILT_INSURANCE_TAB_IDS,
} from "./__fixtures__/test-manifest.ts";

/**
 * Proof that moving the navigation tree to the API changed no decision.
 *
 * The tree, the 171 route rules, the plan-feature map and the module gate used
 * to be written out by hand in this directory. Replacing hand-written tables
 * with a payload is the kind of change that is easy to get 99% right and
 * impossible to eyeball: a single mis-escaped pattern or a lost ordering silently
 * opens a screen to the wrong role, or closes one to everybody, and nothing
 * throws either way.
 *
 * So the old implementation's answers were recorded first — every path the app
 * has, against every permission set worth asking about, under three plan
 * shapes — and this replays them against the manifest-driven implementation.
 * A single differing bit fails the suite and names the path and the role.
 *
 * The fixture is a frozen record of behaviour, not a description of the app. It
 * should change only when a deliberate access change is made, and the diff then
 * says exactly which screens moved.
 */

type Golden = {
  paths: string[];
  moduleIds: string[];
  actionKeys: string[];
  permissions: string[];
  setNames: string[];
  setSlugs: Record<string, string[]>;
  access: Record<string, string>;
  modules: Record<string, string>;
  actions: Record<string, string>;
  doctor: Record<string, string>;
  featureGate: Record<string, string>;
};

const golden: Golden = JSON.parse(
  fs.readFileSync(
    path.join(import.meta.dirname, "__fixtures__/tenant-access.golden.json"),
    "utf8",
  ),
);

const PLAN_MODES: Array<[string, Set<string> | undefined]> = [
  ["full", new Set(TEST_ACCESS.allPlanFeatureSlugs)],
  ["none", new Set<string>()],
  ["undefined", undefined],
];

/** Names the first disagreement rather than dumping two 235-character strings. */
function assertBits(
  actual: string,
  expected: string,
  label: string,
  names: string[],
) {
  if (actual === expected) {
    return;
  }
  assert.equal(
    actual.length,
    expected.length,
    `${label}: produced ${actual.length} answers, expected ${expected.length}`,
  );
  for (let i = 0; i < expected.length; i++) {
    if (actual[i] !== expected[i]) {
      assert.fail(
        `${label}: "${names[i]}" was ${expected[i] === "1" ? "allowed" : "refused"} before and is ${actual[i] === "1" ? "allowed" : "refused"} now`,
      );
    }
  }
}

describe("the golden record is usable", () => {
  test("it covers the whole app, so the checks below are not vacuous", () => {
    assert.ok(golden.paths.length > 200, `only ${golden.paths.length} paths`);
    assert.ok(golden.setNames.length > 300);
    assert.ok(golden.permissions.length > 300);
    assert.equal(Object.keys(golden.access).length, golden.setNames.length * 3);
  });

  test("the manifest under test is the real one", () => {
    assert.ok(TEST_MANIFEST.modules.length > 10);
    // Counted below what the pharmacy module contributed, since it is dormant
    // and its rules no longer ship. The point of the check is that a real
    // manifest is under test rather than an empty one.
    assert.ok(
      TEST_MANIFEST.routeRules.length > 100,
      `only ${TEST_MANIFEST.routeRules.length} route rules`,
    );
    assert.ok(TEST_ACCESS.isLoaded);
  });
});

/**
 * The golden record, with the one deliberate change since it was taken.
 *
 * Pharmacy moved out of this application - it is the standalone terminal now -
 * and the module here was put dormant, which refuses every `/pharmacy/...`
 * path to everybody. That is the intended effect, so it is expressed here
 * rather than written into the fixture: the record keeps saying who could open
 * what before, and this says exactly what changed and why. Every other bit is
 * still compared untouched, so a pharmacy change cannot smuggle in a billing
 * one.
 */
const PHARMACY_PATH_INDEXES = golden.paths
  .map((p, index) => (p === "/pharmacy" || p.startsWith("/pharmacy/") ? index : -1))
  .filter((index) => index >= 0);

/**
 * The next deliberate change, made the same way: Insurance & TPA ships only
 * Claims (QA A195). Pre-Auth, Cashless, TPA Management and Settlements were
 * demo screens with no API, so they are withheld - refused to everybody - until
 * they are built. Claims and every other insurance path keep their recorded
 * bits.
 */
const WITHHELD_INSURANCE_PATH_INDEXES = golden.paths
  .map((p, index) =>
    TEST_UNBUILT_INSURANCE_TAB_IDS.some(
      (tabId) =>
        p === `/insurance/${tabId}` || p.startsWith(`/insurance/${tabId}/`),
    )
      ? index
      : -1,
  )
  .filter((index) => index >= 0);

function expectedAccessBits(key: string): string {
  const bits = golden.access[key]!.split("");
  if (TEST_IN_APP_PHARMACY_DORMANT) {
    for (const index of PHARMACY_PATH_INDEXES) {
      bits[index] = "0";
    }
  }
  for (const index of WITHHELD_INSURANCE_PATH_INDEXES) {
    bits[index] = "0";
  }
  return bits.join("");
}

/**
 * The second deliberate change: Dashboard → My Dashboard was removed with its
 * permission (27-10-2026). Its path no longer has a screen and its permission
 * no longer exists, so neither is compared. Only these two entries are left
 * out; every other bit still has to match.
 */
/*
 * The third: Insurance & TPA was rebuilt (HIMS merge of the insurance work).
 * The single Claims screen gave way to Cashless Claims and Reimbursement
 * Claims, each with its own permission, and the old Pre-Auth and Cashless demo
 * tabs gave way to Pre-Authorizations and Cashless Claims. The old addresses
 * have no screen in the menu and their navigation permissions are gone.
 */
const REMOVED_PATHS = new Set([
  "/dashboard/my-dashboard",
  "/insurance/claims",
  "/insurance/claims/create",
]);
const REMOVED_PERMISSIONS = new Set([
  "tenant:nav.dashboard.my-dashboard:read",
  "tenant:nav.insurance.claims:read",
  "tenant:nav.insurance.pre-auth:read",
  "tenant:nav.insurance.cashless:read",
]);

function withoutRemoved(bits: string, names: string[], removed: Set<string>) {
  return bits
    .split("")
    .filter((_, index) => !removed.has(names[index]!))
    .join("");
}

describe("the dormant module is why, and the only why", () => {
  test("the record still covers the pharmacy paths it is adjusted for", () => {
    // If the golden record ever stops carrying pharmacy paths, the adjustment
    // above silently becomes a no-op and stops proving anything.
    assert.ok(
      PHARMACY_PATH_INDEXES.length > 10,
      `only ${PHARMACY_PATH_INDEXES.length} pharmacy paths in the record`,
    );
  });

  test("they were reachable before it was put to sleep", () => {
    // The adjustment has to be doing work. If these were already refused to
    // everybody, dormancy would be untested here.
    const everyoneKey = `full|${golden.setNames[0]}`;
    const anyWasAllowed = golden.setNames.some((setName) =>
      PHARMACY_PATH_INDEXES.some(
        (index) => golden.access[`full|${setName}`]?.[index] === "1",
      ),
    );

    assert.ok(
      golden.access[everyoneKey],
      "the golden record has no full-plan rows",
    );
    assert.ok(anyWasAllowed, "no role could open a pharmacy path before either");
  });
});

describe("the withheld insurance tabs are the only other why", () => {
  test("the record still covers one path per withheld tab, and nothing else under Insurance", () => {
    // Without these the adjustment above is a silent no-op.
    assert.equal(
      WITHHELD_INSURANCE_PATH_INDEXES.length,
      TEST_UNBUILT_INSURANCE_TAB_IDS.length,
    );
    const zeroed = WITHHELD_INSURANCE_PATH_INDEXES.map((i) => golden.paths[i]);
    assert.ok(!zeroed.some((p) => p?.startsWith("/insurance/claims")));
  });

  test("they were reachable before they were withheld", () => {
    for (const index of WITHHELD_INSURANCE_PATH_INDEXES) {
      const anyWasAllowed = golden.setNames.some(
        (setName) => golden.access[`full|${setName}`]?.[index] === "1",
      );
      assert.ok(anyWasAllowed, `${golden.paths[index]} was never reachable`);
    }
  });
});

describe("route access is unchanged", () => {
  for (const [planName, planSet] of PLAN_MODES) {
    for (const setName of golden.setNames) {
      test(`${planName} plan / ${setName}`, () => {
        const granted = new Set(golden.setSlugs[setName]);
        const actual = golden.paths
          .map((p) =>
            canAccessTenantPath(TEST_ACCESS, p, granted, planSet) ? "1" : "0",
          )
          .join("");
        assertBits(
          withoutRemoved(actual, golden.paths, REMOVED_PATHS),
          withoutRemoved(
            expectedAccessBits(`${planName}|${setName}`),
            golden.paths,
            REMOVED_PATHS,
          ),
          `${planName}/${setName}`,
          golden.paths.filter((p) => !REMOVED_PATHS.has(p)),
        );
      });
    }
  }
});

describe("module visibility is unchanged", () => {
  const plan = new Set(TEST_ACCESS.allPlanFeatureSlugs);
  for (const setName of golden.setNames) {
    test(setName, () => {
      const granted = new Set(golden.setSlugs[setName]);
      const actual = golden.moduleIds
        .map((id) => (canSeeTenantModule(TEST_ACCESS, id, granted, plan) ? "1" : "0"))
        .join("");
      assertBits(actual, golden.modules[setName], setName, golden.moduleIds);
    });
  }
});

describe("header actions, the doctor test and the plan gate are unchanged", () => {
  const plan = new Set(TEST_ACCESS.allPlanFeatureSlugs);

  test("action permissions", () => {
    for (const setName of golden.setNames) {
      const granted = new Set(golden.setSlugs[setName]);
      const actual = golden.actionKeys
        .map((key) =>
          canShowTenantAction(TEST_ACCESS, key, granted, plan) ? "1" : "0",
        )
        .join("");
      assertBits(actual, golden.actions[setName], setName, golden.actionKeys);
    }
  });

  test("who counts as a doctor", () => {
    for (const setName of golden.setNames) {
      const granted = new Set(golden.setSlugs[setName]);
      assert.equal(
        isTenantDoctorUser(TEST_ACCESS, granted) ? "1" : "0",
        golden.doctor[setName],
        `doctor classification changed for ${setName}`,
      );
    }
  });

  test("which permissions their plan entitles", () => {
    for (const [planName, planSet] of PLAN_MODES) {
      const actual = golden.permissions
        .map((slug) =>
          hasTenantPermissionAndFeature(
            TEST_ACCESS,
            new Set([slug]),
            slug,
            planSet,
          )
            ? "1"
            : "0",
        )
        .join("");
      assertBits(
        withoutRemoved(actual, golden.permissions, REMOVED_PERMISSIONS),
        withoutRemoved(
          golden.featureGate[planName]!,
          golden.permissions,
          REMOVED_PERMISSIONS,
        ),
        `plan:${planName}`,
        golden.permissions.filter((slug) => !REMOVED_PERMISSIONS.has(slug)),
      );
    }
  });
});

describe("an empty manifest refuses everything", () => {
  /**
   * The failure mode that matters while the manifest is in flight. It must be
   * "show nothing", never "show everything", because the shell renders before
   * the fetch resolves on a cold session.
   */
  test("no path opens, whatever the user holds", async () => {
    const { EMPTY_TENANT_ACCESS_MANIFEST } = await import(
      "./tenant-navigation-manifest.ts"
    );
    const everything = new Set(golden.permissions);
    for (const p of golden.paths) {
      if (p.startsWith("/account") || p.startsWith("/profile")) {
        // Account paths are allowed by prefix, and the empty manifest has no
        // prefixes either — so these are refused too. Asserted below.
      }
      assert.equal(
        canAccessTenantPath(EMPTY_TENANT_ACCESS_MANIFEST, p, everything),
        false,
        `${p} opened against an empty manifest`,
      );
    }
  });
});

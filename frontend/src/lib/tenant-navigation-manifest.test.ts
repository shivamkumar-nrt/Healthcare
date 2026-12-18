import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  compileTenantNavigationManifest,
  isTenantNavigationManifest,
  EMPTY_TENANT_ACCESS_MANIFEST,
} from "./tenant-navigation-manifest.ts";
import { knownTenantNavigationIconNames } from "./tenant-navigation-icons.ts";
import { TEST_ACCESS, TEST_MANIFEST } from "./__fixtures__/test-manifest.ts";

/**
 * The frontend's half of the manifest contract.
 *
 * The manifest's own consistency — every tab reachable, every rule compiling,
 * no shadowed duplicates — is asserted where it is written, in the backend's
 * `tenant-navigation.manifest.spec.ts`. What is left for this side is what only
 * this side can get wrong: rendering a description it did not write.
 *
 * Two failures matter here and neither raises anything at runtime. An icon name
 * this build does not know renders a placeholder, and a payload that is not
 * really a manifest compiles into one that refuses every path — which looks
 * exactly like a permissions bug and is very hard to trace back to a cache.
 */

describe("compiling a manifest", () => {
  test("produces a loaded access manifest with the same modules and rules", () => {
    const compiled = compileTenantNavigationManifest(TEST_MANIFEST);
    assert.equal(compiled.isLoaded, true);
    assert.equal(compiled.modules.length, TEST_MANIFEST.modules.length);
    assert.equal(compiled.routeRules.length, TEST_MANIFEST.routeRules.length);
  });

  test("keeps route rules in declaration order, because matching is first-wins", () => {
    const compiled = compileTenantNavigationManifest(TEST_MANIFEST);
    for (let i = 0; i < TEST_MANIFEST.routeRules.length; i++) {
      assert.equal(
        compiled.routeRules[i].pattern.source,
        TEST_MANIFEST.routeRules[i].pattern,
        `rule ${i} moved during compilation`,
      );
    }
  });

  test("the empty manifest is not loaded and holds no rules", () => {
    // The whole point of it: no rules means every path matches nothing, and
    // matching nothing is a refusal. A caller that runs before the fetch
    // resolves therefore shows too little, never too much.
    assert.equal(EMPTY_TENANT_ACCESS_MANIFEST.isLoaded, false);
    assert.equal(EMPTY_TENANT_ACCESS_MANIFEST.routeRules.length, 0);
    assert.equal(EMPTY_TENANT_ACCESS_MANIFEST.modules.length, 0);
  });
});

describe("recognising a manifest before trusting it", () => {
  test("accepts the real one", () => {
    assert.equal(isTenantNavigationManifest(TEST_MANIFEST), true);
  });

  for (const [label, mutate] of [
    ["null", () => null],
    ["a string", () => "manifest"],
    ["an empty object", () => ({})],
    [
      "a manifest with no modules",
      () => ({ ...TEST_MANIFEST, modules: [] }),
    ],
    [
      "a manifest with no route rules",
      () => ({ ...TEST_MANIFEST, routeRules: [] }),
    ],
    [
      "a manifest whose behaviour block was dropped",
      () => {
        const { behaviour, ...rest } = TEST_MANIFEST;
        void behaviour;
        return rest;
      },
    ],
    [
      "a module missing its icon",
      () => ({
        ...TEST_MANIFEST,
        modules: TEST_MANIFEST.modules.map((entry, index) =>
          index === 0 ? { ...entry, icon: undefined } : entry,
        ),
      }),
    ],
  ] as Array<[string, () => unknown]>) {
    test(`refuses ${label}`, () => {
      assert.equal(isTenantNavigationManifest(mutate()), false);
    });
  }
});

describe("every module the manifest declares has an icon this build can render", () => {
  /**
   * The fallback is a real glyph, so a missing name is invisible rather than
   * broken — which is right for a manifest that has run ahead of the deployed
   * bundle, and wrong as a permanent state. Asserted so the two stay in step.
   */
  const known = new Set(knownTenantNavigationIconNames());

  for (const entry of TEST_MANIFEST.modules) {
    test(`${entry.id} → ${entry.icon}`, () => {
      assert.ok(
        known.has(entry.icon),
        `${entry.id} asks for the "${entry.icon}" icon, which is not in the registry — it would render the placeholder`,
      );
    });
  }
});

describe("the shell renders the manifest rather than a copy of it", () => {
  const LAYOUT = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "../components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
    ),
    "utf8",
  );

  test("the sidebar is built from the manifest", () => {
    assert.match(LAYOUT, /const sidebarModules = useMemo\(\(\) => toNavModules\(access\)/);
  });

  test("no module or tab literal survives in the shell", () => {
    // The literal that used to live here was 380 lines and the third copy of a
    // tree that already existed twice. A regression would most likely arrive as
    // "just one more tab, inline" — so the shape itself is refused.
    assert.doesNotMatch(
      LAYOUT,
      /const sidebarModules: NavModule\[\] = \[/,
      "the sidebar has been hardcoded again",
    );
    for (const entry of TEST_MANIFEST.modules) {
      assert.doesNotMatch(
        LAYOUT,
        new RegExp(`id: "${entry.id}", label: "${entry.label}"`),
        `${entry.id} is declared inline in the shell as well as in the manifest`,
      );
    }
  });

  test("the URL aliases, hidden tabs and landing paths come from the manifest", () => {
    assert.match(LAYOUT, /access\.behaviour\.moduleAliases\[moduleId\]/);
    assert.match(LAYOUT, /access\.behaviour\.doctorHiddenTabs\.has\(/);
    assert.match(LAYOUT, /access\.behaviour\.doctorLandingPath/);
    assert.match(LAYOUT, /access\.behaviour\.pharmacyFallbackPath/);
    assert.match(LAYOUT, /access\.behaviour\.posPath/);
    assert.match(LAYOUT, /access\.behaviour\.standalonePages/);
  });

  test("the shell waits for the manifest before rendering anything", () => {
    // Without this the first paint of a cold session runs against the empty
    // manifest, finds no permitted route, and bounces the user to their
    // profile. It waits through `isAccessContextResolving`, which folds the
    // manifest in with permissions and the plan so the render gate and the
    // redirect guard cannot wait on different things.
    assert.match(LAYOUT, /navigationManifestLoading\);/);
    assert.match(LAYOUT, /isAccessContextResolving \|\|/);
  });
});

describe("the compiled manifest exposes what the callers need", () => {
  test("module ids and the fullest plan are derived, not restated", () => {
    assert.deepEqual(
      [...TEST_ACCESS.knownModuleIds],
      TEST_MANIFEST.modules.map((entry) => entry.id),
    );
    for (const feature of Object.values(
      TEST_MANIFEST.explicitPermissionFeatureMap,
    )) {
      assert.ok(
        TEST_ACCESS.allPlanFeatureSlugs.has(feature),
        `${feature} is required by a permission but missing from the fullest plan`,
      );
    }
  });

  test("behaviour tab lists compile to sets", () => {
    assert.ok(TEST_ACCESS.behaviour.doctorHiddenTabs instanceof Set);
    assert.ok(TEST_ACCESS.behaviour.multiplePharmacyTabs instanceof Set);
    assert.ok(TEST_ACCESS.behaviour.branchWorkspaceHiddenTabs instanceof Set);
  });

  test("every behaviour key names a tab that exists", () => {
    const tabs = new Set(
      TEST_MANIFEST.modules.flatMap((entry) =>
        entry.tabs.map((tab) => `${entry.id}/${tab.id}`),
      ),
    );
    const declared = [
      ...TEST_MANIFEST.behaviour.doctorHiddenTabs,
      ...TEST_MANIFEST.behaviour.multiplePharmacyTabs,
      ...TEST_MANIFEST.behaviour.branchWorkspaceHiddenTabs,
    ];
    assert.deepEqual(
      declared.filter((key) => !tabs.has(key)),
      [],
      "a behaviour rule names a tab the manifest does not declare, so it does nothing",
    );
  });

  test("every alias points at a module that exists", () => {
    for (const [from, alias] of Object.entries(
      TEST_MANIFEST.behaviour.moduleAliases,
    )) {
      assert.ok(
        TEST_ACCESS.knownModuleIds.has(alias.moduleId),
        `the "${from}" alias points at "${alias.moduleId}", which is not a module`,
      );
    }
  });
});

describe("a manifest that never arrives is not an infinite spinner", () => {
  /**
   * The one failure this refactor introduced, and the reason it is bounded.
   *
   * Before, the shell held the tree in its own bundle and always had one. Now a
   * cold session with a dropped request has no navigation at all and every
   * route check refuses — so an unbounded wait would strand the user on a
   * spinner with no way out but a reload. The context retries four times and
   * then says so; the shell renders that instead of the loader.
   */
  const AUTH = fs.readFileSync(
    path.join(import.meta.dirname, "../contexts/AuthContext.tsx"),
    "utf8",
  );
  const LAYOUT = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "../components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
    ),
    "utf8",
  );

  test("a warm cache is revalidated, so a deploy reaches an open tab", () => {
    /*
     * The cache is a first-paint optimisation, not a source of truth.
     *
     * Skipping the request whenever anything was cached meant a tab that
     * cached a manifest before a deploy kept the old menu for as long as it
     * stayed open — and `sessionStorage` survives a reload, so refreshing did
     * not help. The only cure was closing the tab. That is exactly how a
     * restructured menu can ship correctly and still be invisible.
     */
    assert.match(AUTH, /hasRevalidatedManifestRef/);
    assert.match(
      AUTH,
      /if \(navigationManifest\.isLoaded && hasRevalidatedManifestRef\.current\) \{/,
    );
    // And a failed revalidation must not blank an app that is already working
    // off the cached copy.
    assert.match(
      AUTH,
      /if \(!navigationManifest\.isLoaded\) \{\s+setNavigationManifestFailed\(true\);/,
    );
  });

  test("the fetch retries with a backoff and then gives up", () => {
    assert.match(AUTH, /NAVIGATION_MANIFEST_RETRY_DELAYS = \[0, 1_000, 3_000, 8_000\]/);
    assert.match(AUTH, /setNavigationManifestFailed\(true\)/);
  });

  test("a payload that does not validate counts as a failure, not a success", () => {
    // Accepting it would compile an empty manifest and refuse every path
    // silently, which reads as a permissions bug rather than a network one.
    assert.match(AUTH, /throw new Error\("navigation manifest failed validation"\)/);
  });

  test("the shell offers a retry rather than holding the loader", () => {
    assert.match(LAYOUT, /if \(navigationManifestFailed\) \{/);
    assert.match(LAYOUT, /onClick=\{retryNavigationManifest\}/);
    // And the loader must not also be gated on the failed flag, or the two
    // states would fight and the spinner would win.
    assert.match(
      AUTH,
      /!navigationManifest\.isLoaded && !navigationManifestFailed/,
    );
  });
});

describe("Procedure Master carries the reference data out of Procedures", () => {
  /**
   * Procedures had twelve tabs, eight of them reference data somebody
   * configures once a quarter, sitting between the three screens a clinician
   * opens between sittings. Those eight are their own module now.
   *
   * Asserted as an exact list in an exact order, not as a set of "contains"
   * checks: the point of the change was the shape of the menu, and a test that
   * passes when a thirteenth tab reappears is not protecting it.
   */
  const moduleTabs = (id: string) =>
    TEST_MANIFEST.modules
      .find((entry) => entry.id === id)
      ?.tabs.map((tab) => `${tab.id}:${tab.label}`);

  test("Procedures keeps only what happens to a patient", () => {
    assert.deepEqual(moduleTabs("procedures"), [
      "scheduled:Calendar",
      "record:Procedure Record",
      "log:Procedure Log",
    ]);
  });

  test("Procedure Master holds the estate, the stock and the suppliers", () => {
    // Order set by the user, 15-10-2026. Room Masters left the strip on
    // 09-12-2026 - its screens are Hospital Infrastructure's - so it is last
    // and `shownUnder` Rooms; `moduleTabs` still lists it because the
    // permission it grants guards the addresses that now redirect.
    assert.deepEqual(moduleTabs("procedure-master"), [
      "room-schedule:Room Schedule",
      "equipment:Equipment",
      "consumables:Consumables",
      "rooms:Rooms",
      "room-masters:Room Masters",
      "suppliers:Suppliers",
      "purchase-orders:Purchase Orders",
      "packages:Packages",
    ]);
  });

  test("the strip Procedure Master actually draws has no Room Masters button", () => {
    const strip = TEST_MANIFEST.modules
      .find((entry) => entry.id === "procedure-master")
      ?.tabs.filter((tab) => !tab.shownUnder)
      .map((tab) => tab.id);
    assert.deepEqual(strip, [
      "room-schedule",
      "equipment",
      "consumables",
      "rooms",
      "suppliers",
      "purchase-orders",
      "packages",
    ]);
  });

  test("Hospital Infrastructure is its own module, right after Procedure Master", () => {
    const ids = TEST_MANIFEST.modules.map((entry) => entry.id);
    assert.equal(ids.indexOf("hospital-infrastructure"), ids.indexOf("procedure-master") + 1);
    assert.deepEqual(moduleTabs("hospital-infrastructure"), ["manage:Hospital Infrastructure"]);
  });

  test("both room sections ask for the same room permissions", () => {
    // Procedure Master's rooms list only reads, and its Add and Edit links
    // cross into Hospital Infrastructure, but the old addresses still resolve.
    // Neither section may be a back door into the other's rules.
    const required = (path: string) =>
      TEST_MANIFEST.routeRules.find((entry) => new RegExp(entry.pattern).test(path))?.required ?? [];
    for (const [opd, ward] of [
      ["/procedure-master/rooms", "/hospital-infrastructure/manage/rooms"],
      ["/procedure-master/rooms/add", "/hospital-infrastructure/manage/rooms/add"],
      ["/procedure-master/rooms/r1/edit", "/hospital-infrastructure/manage/rooms/r1/edit"],
    ]) {
      assert.ok(required(opd).length > 0, `${opd} has no rule`);
      assert.deepEqual(required(opd), required(ward), `${opd} and ${ward} ask for different permissions`);
    }
    assert.deepEqual(
      required("/hospital-infrastructure/manage/rooms/r1/duplicate"),
      ["tenant:procedure.rooms:create"],
    );
  });

  test("it sits next to Procedures in the sidebar", () => {
    const ids = TEST_MANIFEST.modules.map((entry) => entry.id);
    assert.equal(
      ids.indexOf("procedure-master"),
      ids.indexOf("procedures") + 1,
      "Procedure Master should follow the module it was carved out of",
    );
  });

  test("every tab is gated on the module's own namespace or its domain", () => {
    /*
     * Six tabs keep the domain permission their screens already enforced;
     * Rooms and Room Schedule carry a minted navigation permission, which now
     * reads `nav.procedure-master.*` rather than naming the module they left.
     *
     * The rename is only safe because a migration grants the new slug to every
     * role holding either the old one or `tenant:procedure.rooms:read` — the
     * backend spec asserts that side. Anything outside these two namespaces
     * would be a permission this module never had.
     */
    const master = TEST_MANIFEST.modules.find(
      (entry) => entry.id === "procedure-master",
    );
    for (const tab of master!.tabs) {
      assert.match(
        tab.permission,
        /^tenant:(procedure\.|nav\.procedure-master\.)/,
        `${tab.id} is gated on ${tab.permission}, which belongs to neither the procedure domain nor this module`,
      );
    }
    // And no tab is still gated on the namespace the module moved out of.
    assert.deepEqual(
      master!.tabs.filter((tab) =>
        tab.permission.startsWith("tenant:nav.procedures."),
      ),
      [],
      "a Procedure Master tab is still gated on a Procedures navigation permission",
    );
  });

  test("its plan features are its own, matching Medical Masters", () => {
    // A feature category is the module a clinic sees once the plan is bought,
    // so the two masters modules should read the same way in the plan editor.
    const featureOf = (permission: string) =>
      TEST_MANIFEST.explicitPermissionFeatureMap[permission];
    const master = TEST_MANIFEST.modules.find(
      (entry) => entry.id === "procedure-master",
    );
    for (const tab of master!.tabs) {
      const feature = featureOf(tab.permission);
      assert.ok(feature, `${tab.id} resolves to no plan feature`);
      assert.match(
        feature,
        /^clinical\.procedure-(master|inventory)\./,
        `${tab.id} is entitled by ${feature}, which is not a Procedure Master feature`,
      );
    }
    // The Procedures module keeps its own, so buying one is not buying both.
    const procedures = TEST_MANIFEST.modules.find(
      (entry) => entry.id === "procedures",
    );
    for (const tab of procedures!.tabs) {
      assert.equal(featureOf(tab.permission), "clinical.procedures.read");
    }
  });

  test("the moved screens are reachable at their new paths and nowhere else new", () => {
    const opens = (path: string, slug: string) => {
      const rule = TEST_MANIFEST.routeRules.find((entry) =>
        new RegExp(entry.pattern).test(path),
      );
      return !!rule && rule.required.includes(slug);
    };

    const master = TEST_MANIFEST.modules.find(
      (entry) => entry.id === "procedure-master",
    );
    for (const tab of master!.tabs) {
      assert.ok(
        opens(`/procedure-master/${tab.id}`, tab.permission),
        `/procedure-master/${tab.id} is not opened by ${tab.permission}`,
      );
    }
  });

  test("every legacy path still resolves, so a stale bookmark redirects", () => {
    /*
     * The shell guards the current path before the page mounts. Without a rule
     * of its own an old URL is refused, the guard sends the user to their
     * default landing, and the redirect page never runs — so the bookmark drops
     * them on the dashboard instead of on the screen they asked for.
     */
    const master = TEST_MANIFEST.modules.find(
      (entry) => entry.id === "procedure-master",
    );
    for (const tab of master!.tabs) {
      const rule = TEST_MANIFEST.routeRules.find((entry) =>
        new RegExp(entry.pattern).test(`/procedures/${tab.id}`),
      );
      assert.ok(rule, `/procedures/${tab.id} has no rule, so it cannot redirect`);
      assert.ok(
        rule.required.includes(tab.permission),
        `/procedures/${tab.id} is gated more narrowly than the screen it redirects to`,
      );
    }
  });

  test("the retired Schedule tab leaves no permission behind it", () => {
    const slugs = TEST_MANIFEST.modules.flatMap((entry) =>
      entry.tabs.map((tab) => tab.permission),
    );
    assert.ok(!slugs.includes("tenant:nav.procedures.schedule:read"));
    // And nothing is still gated on it, which would refuse that path outright
    // once the permission seeder stops minting the slug.
    for (const rule of TEST_MANIFEST.routeRules) {
      assert.ok(
        !rule.required.includes("tenant:nav.procedures.schedule:read"),
        `${rule.pattern} still requires the retired schedule permission`,
      );
    }
  });
});

describe("the shell waits for the whole access context, not half of it", () => {
  /**
   * A fresh sign-in drew an empty sidebar and redirected the user to their
   * profile page; a reload was fine. That reads as a caching quirk and is not.
   *
   * Permissions and plan features are two halves of one answer. Until both have
   * arrived every check refuses, because `hasTenantPermissionAndFeature` takes
   * an empty plan-feature set at face value — so no module survives filtering,
   * and `getFirstPermittedTenantPath` concludes the user may open nothing and
   * sends them to `/account/profile`. A reload only looked right because the
   * cache was warm by then.
   *
   * The permission half already had a "not resolved yet" guard. The plan-feature
   * half did not, and could not be inferred from the set alone — an empty set is
   * indistinguishable from a plan that grants nothing — so the context reports
   * whether the server has actually answered.
   */
  const AUTH_SRC = fs.readFileSync(
    path.join(import.meta.dirname, "../contexts/AuthContext.tsx"),
    "utf8",
  );
  const LAYOUT_SRC = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "../components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
    ),
    "utf8",
  );

  test("the context reports whether plan features have actually resolved", () => {
    assert.match(AUTH_SRC, /planFeaturesResolved: boolean;/);
    // Set on both branches of the profile response: a plan that genuinely
    // grants nothing must resolve too, or that tenant waits forever.
    assert.ok(
      (AUTH_SRC.match(/setPlanFeaturesResolved\(true\)/g) ?? []).length >= 2,
      "an empty plan-feature response must still count as resolved",
    );
    // And cleared on the way out, or a signed-out session looks resolved on the
    // way back in.
    assert.match(AUTH_SRC, /setPlanFeaturesResolved\(false\)/);
  });

  test("the shell blocks on all three, in one place", () => {
    /*
     * Permissions, plan, and the module list. The manifest was the one left
     * out, and it is the one that always loses the race at sign-in: it is
     * fetched only once a session exists, so there is always a window where the
     * user and their entitlements have arrived and the modules have not. The
     * redirect ran inside that window, found nothing it could open because
     * there was nothing yet, and sent the user to their profile.
     */
    assert.match(LAYOUT_SRC, /const isAccessContextResolving =/);
    assert.match(LAYOUT_SRC, /permissionsLoading \|\|/);
    assert.match(LAYOUT_SRC, /!planFeaturesResolved \|\|/);
    assert.match(LAYOUT_SRC, /permissionSlugs\.size === 0 \|\|/);
    assert.match(LAYOUT_SRC, /navigationManifestLoading\);/);
    // Used by the render gate, the URL-sync effect and (since 16-10-2026) the
    // "module not allowed" redirect. If any of them does not wait, it
    // redirects on an answer that has not arrived — refreshing /lab/orders
    // landed on OPD that way.
    assert.equal(
      (LAYOUT_SRC.match(/isAccessContextResolving \|\|/g) ?? []).length,
      3,
      "the render gate and both redirect guards must wait on it",
    );

    // And the manifest must be inside that flag, not checked separately beside
    // it — a separate check is what let the redirect run without it.
    assert.doesNotMatch(
      LAYOUT_SRC,
      /isAccessContextResolving \|\|\s*navigationManifestLoading/,
    );
  });
});

/**
 * Clicking a module that lives in another app.
 *
 * Pharmacy is dormant here, so its one remaining tab opens the counter
 * terminal. Two things have to hold, and both are the kind that look fine in
 * review: the click must open the other app rather than route to a path this
 * build does not serve, and it must not mark anything active on the way — the
 * operator is still looking at the page they were on, and a highlighted
 * Pharmacy over the dashboard says they are somewhere they are not.
 */
describe("a module that opens another app", () => {
  const LAYOUT = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "../components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
    ),
    "utf8",
  );

  const moduleChange = (() => {
    const start = LAYOUT.indexOf("const handleModuleChange =");
    assert.ok(start > -1, "handleModuleChange is gone from the shell");
    const end = LAYOUT.indexOf("const handleTabChange =", start);
    assert.ok(end > start, "handleTabChange no longer follows handleModuleChange");
    return LAYOUT.slice(start, end);
  })();

  test("the shell opens it instead of navigating", () => {
    assert.match(moduleChange, /if \(openExternalTab\(firstTab\)\) \{/);
  });

  test("it opens on a new tab it cannot reach back through", () => {
    // A separate origin with a handle on this window is a capability it has no
    // reason to hold.
    assert.match(LAYOUT, /window\.open\(url, "_blank", "noopener,noreferrer"\)/);
  });

  test("nothing is marked active before the app is opened", () => {
    const openAt = moduleChange.indexOf("openExternalTab(firstTab)");
    const activeAt = moduleChange.indexOf("setActiveModuleId(");
    assert.ok(openAt > -1 && activeAt > -1);
    assert.ok(
      openAt < activeAt,
      "the module is marked active before the external check, so clicking Pharmacy highlights it over a page it did not open",
    );
  });

  /**
   * Signing in as somebody whose only module is that app.
   *
   * A pharmacist has no page in this build at all now, so the landing helper
   * answers with the account screen. The redirect has to be decided *before*
   * that answer is used, or they arrive at their own profile on a sign-in that
   * was meant to put them at the counter.
   */
  test("a sign-in by somebody who works there goes to that app", () => {
    const effect = LAYOUT.slice(
      LAYOUT.indexOf("const landingApp ="),
      LAYOUT.indexOf("const currentPath ="),
    );
    assert.ok(effect.length > 0, "the landing redirect is gone from the shell");

    // Replaced, not pushed: there is nothing here to come back to.
    assert.match(effect, /window\.location\.replace\(url\)/);

    /*
     * Order is the whole fix. A pharmacist can search patients, so the
     * "nothing here at all" rule stayed quiet and they landed on the patient
     * list. The workplace rule has to be asked first, and both have to be
     * asked before the path fallback, or the account screen wins.
     */
    const workplaceAt = effect.indexOf("getTenantExternalWorkplaceApp(");
    const nothingHereAt = effect.indexOf("getFirstPermittedExternalApp(");
    assert.ok(
      workplaceAt > -1 && nothingHereAt > workplaceAt,
      "the workplace rule must be consulted before the nothing-here fallback",
    );

    const landingAt = LAYOUT.indexOf("const landingApp =");
    const fallbackAt = LAYOUT.indexOf("const fallbackPath =");
    assert.ok(
      landingAt > -1 && fallbackAt > landingAt,
      "the account-screen fallback is computed before the external landing, so it wins",
    );
  });

  /*
   * Shipped once with `&& !isTenantOpdOnlyMode` on this branch, which read as
   * sensible - tester mode pins the shell to its own route - and silently
   * disabled the whole feature, because this environment runs OPD-only. Every
   * pharmacist went to the OPD route and the redirect looked broken rather
   * than skipped.
   *
   * That flag narrows which of *this* app's modules are shown. It has nothing
   * to say about somebody whose work is in another app.
   */
  test("tester mode does not veto the workplace redirect", () => {
    const branch = LAYOUT.slice(
      LAYOUT.indexOf("const landingApp ="),
      LAYOUT.indexOf("const fallbackPath ="),
    );

    assert.doesNotMatch(
      branch,
      /isTenantOpdOnlyMode/,
      "OPD-only mode is gating the external-workplace redirect again",
    );
  });

  test("the tab strip decides with the same rule the filter uses", () => {
    // `canAccessTenantPath` refuses an external tab outright — it has no route
    // to grant — and the fallback then lands on a path that does not exist.
    assert.match(moduleChange, /canSeeTenantNavigationTab\(/);
  });
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { canAccessTenantPath } from "../../../../lib/tenant-permissions.ts";
import {
  TEST_ACCESS,
  TEST_MANIFEST,
} from "../../../../lib/__fixtures__/test-manifest.ts";

/**
 * The Procedure Record has to be reachable without a booking.
 *
 * It shipped with a route, a permission rule and a global-search entry, and no
 * tab — so the only ways in were a deep link from a scheduled case or typing
 * the URL. Writing up a sitting nobody had scheduled, or reopening one to read
 * it, had no route at all. This is the same one-way door the POS group had, and
 * it is invisible to every other test because each individual piece is correct.
 *
 * The permission on the tab and the permission on the route must also agree: a
 * tab gated more loosely than its route puts a visible tab in front of a screen
 * that refuses to open, which reads as a broken app rather than a missing right.
 */

const LAYOUT_SOURCE = fs.readFileSync(
  path.join(
    import.meta.dirname,
    "../../dashboard/shell/TenantDashboardLayout.tsx",
  ),
  "utf8",
);

const RECORD_PERMISSION = "tenant:procedure.workflow:read";

describe("the procedure record is reachable", () => {
  // Asserted against the manifest, which is where the sidebar is declared now.
  // The shell builds its strip from exactly this list, so a tab present here is
  // a tab that renders.
  test("the Procedures module declares a tab for it", () => {
    const proceduresModule = TEST_MANIFEST.modules.find(
      (module) => module.id === "procedures",
    );

    assert.ok(
      proceduresModule?.tabs.some(
        (tab) => tab.id === "record" && tab.label === "Procedure Record",
      ),
      "Procedures has no Procedure Record tab — the screen is deep-link only",
    );
  });

  test("the role editor can grant it", () => {
    const procedures = TEST_MANIFEST.modules.find(
      (module) => module.id === "procedures",
    );
    const tab = procedures?.tabs.find((entry) => entry.id === "record");

    assert.ok(tab, "no record tab in the navigation permission tree");
    assert.equal(tab.permission, RECORD_PERMISSION);
  });

  test("the permission that shows the tab also opens the route", () => {
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/procedures/record",
        new Set([RECORD_PERMISSION]),
        new Set(TEST_ACCESS.allPlanFeatureSlugs),
      ),
      true,
      "the tab's permission does not open /procedures/record — the tab would be a dead end",
    );
  });

  // `canAccessTenantPath` fails closed, so this also proves a rule exists at
  // all rather than the path being refused for want of one.
  test("it is not open to a user without procedure rights", () => {
    assert.equal(
      canAccessTenantPath(
        TEST_ACCESS,
        "/procedures/record",
        new Set(["tenant:pharmacy.inventory:stock"]),
        new Set(TEST_ACCESS.allPlanFeatureSlugs),
      ),
      false,
    );
  });
});

describe("entry points say which step they want", () => {
  const wizard = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordWizard.tsx"),
    "utf8",
  );
  const page = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordPage.tsx"),
    "utf8",
  );
  const scheduled = fs.readFileSync(
    path.join(import.meta.dirname, "ScheduledProceduresPage.tsx"),
    "utf8",
  );
  const journeyPlans = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "../patients/journey/PatientJourneyPage.tsx",
    ),
    "utf8",
  );

  test("the wizard opens on the history, not on the record", () => {
    assert.match(page, /useState<WizardStepId>\("sessions"\)/);
  });

  test("a booking that names the sitting opens on the record", () => {
    assert.match(scheduled, /step: "record"/);
  });

  test("advising from the patient record opens on the plan", () => {
    assert.match(journeyPlans, /step=plan/);
  });

  // `?step=` is user-controlled, so an unknown value must fall back rather than
  // leave the wizard on a step that renders nothing.
  test("an unknown step is rejected rather than rendered", () => {
    assert.match(wizard, /export function isWizardStep/);
    assert.match(page, /if \(requested && isWizardStep\(requested\)\)/);
  });
});

describe("what a therapist has to do to document a repeat sitting", () => {
  const page = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordPage.tsx"),
    "utf8",
  );
  const wizard = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordWizard.tsx"),
    "utf8",
  );
  const sessionsStep = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordSessionsStep.tsx"),
    "utf8",
  );

  // Session 4 of 6 differs from session 3 in a handful of fields. Retyping
  // forty is where documentation quality dies, not where it is created.
  test("last session's technique can be carried forward in one action", () => {
    assert.match(page, /const repeatLastSession = \(\) => \{/);
    assert.match(page, /carryTechniqueForward\(source\)/);
  });

  // The number today's setting is chosen from belongs on the screen where the
  // choice is made, not one step away in the history.
  test("last session's parameters are shown where today's are set", () => {
    assert.match(page, /Last \{lastSession\.procedureName\}/);
    assert.match(page, /Last session: \{previous\.value\}/);
  });

  test("a session with no recorded response is not shown as uneventful", () => {
    assert.match(page, /Response was not recorded — do not read as uneventful/);
  });

  test("an unfinished record is surfaced rather than left to be found", () => {
    assert.match(sessionsStep, /An unfinished record dated/);
    assert.match(page, /draftDate=\{openDraft\?\.recordDate \?\? null\}/);
  });

  // A half-written record is many minutes of somebody's afternoon.
  test("leaving with unsaved work warns", () => {
    assert.match(page, /window\.addEventListener\("beforeunload", warn\)/);
    assert.match(page, /setIsDirty\(true\)/);
  });

  // A step that ends in a 403 on save loses the work either way.
  test("steps the user cannot complete are not offered", () => {
    assert.match(page, /tenant:patient\.advised-plan:update/);
    assert.match(wizard, /WIZARD_STEPS\.filter\(\(step\) => available\.includes\(step\.id\)\)/);
    assert.match(page, /if \(!availableSteps\.includes\(step\) && availableSteps\.length > 0\)/);
  });

  test("each step is shown by its own permission", () => {
    assert.match(wizard, /consult: "tenant:procedure\.record:consultation"/);
    assert.match(page, /hasPermissionSlug\(permissionSlugs, WIZARD_STEP_PERMISSIONS\[id\]\)/);
    // A way into a step the user cannot open is not offered.
    assert.match(page, /onContinue=\{openStep\("consult"\)\}/);
  });
});

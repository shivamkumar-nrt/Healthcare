import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * Adding or editing a patient happens over the screen you are on.
 *
 * It used to be a full-page navigation: reception on page 3 of a filtered
 * patients list pressed "Add Patient", lost the list, and came back — after
 * saving — to an unfiltered page 1. The intake form is long enough that this
 * was a real cost, and the patient record next to it had already been moved
 * into a dialog for exactly the same reason.
 *
 * These pin the shape of that move rather than its markup: one form component
 * serving both surfaces, one provider, and no surface quietly routing again.
 */

const dir = import.meta.dirname;
const read = (relative: string) =>
  fs.readFileSync(path.join(dir, relative), "utf8");

const FORM = read("CreatePatientPage.tsx");
const MODAL = read("PatientFormModal.tsx");
const CONTEXT = read("patient-form-modal-context.tsx");
const LIST = read("PatientsListPage.tsx");
const VIEW = read("ViewPatientPage.tsx");

test("the dialog reuses the routed form rather than forking it", () => {
  // A second copy of a form this long is a second place to add a field to, and
  // the one that gets forgotten is the one reception is actually using.
  assert.match(MODAL, /import \{ CreatePatientPage \} from "\.\/CreatePatientPage"/);
  assert.match(MODAL, /<CreatePatientPage/);
  assert.match(MODAL, /variant="modal"/);
  assert.match(FORM, /variant\?: "page" \| "modal"/);
});

test("the dialog is told which patient it is for, and never reads the URL", () => {
  /*
   * The sharp edge of embedding a routed form. `useParams` returns whatever is
   * in the address bar, and the dialog opens over screens that have an `:id` of
   * their own — the patient record at `/patients/all-patients/002664`, for one.
   * An "Add Patient" dialog that read the route there would find that id and
   * quietly become an edit form for whoever was on screen behind it.
   */
  assert.match(FORM, /const id = isModal \? patientId : routeId;/);
  assert.match(MODAL, /patientId=\{patientId\}/);
});

test("saving hands the outcome back instead of navigating", () => {
  // A dialog that navigates on save closes the screen underneath it, which is
  // the very thing this change exists to stop.
  assert.match(FORM, /if \(!isModal\) \{\s*\n\s*navigateTo\("\/patients\/all-patients"\);/);
  assert.match(FORM, /onSaved\?\.\(/);
  // And the caller's refresh runs before the dialog closes, so the list behind
  // it is already correct by the time it is uncovered.
  assert.match(CONTEXT, /onSavedRef\.current\?\.\(patientId\);\s*\n\s*closePatientForm\(\);/);
});

test("reopening the dialog does not show the last patient's answers", () => {
  // react-hook-form keeps its defaults across an `open` toggle and the intake
  // answers are plain state, so without a key the second patient opens on the
  // first one's form.
  assert.match(MODAL, /key=\{patientId \?\? "new"\}/);
});

test("every add and edit surface opens the dialog instead of routing", () => {
  for (const [name, source] of [
    ["patients list", LIST],
    ["patient record", VIEW],
  ] as const) {
    assert.match(
      source,
      /usePatientFormModal\(\)/,
      `${name} must open the intake dialog`,
    );
    assert.doesNotMatch(
      source,
      /"\/patients\/all-patients\/create"/,
      `${name} still routes to the create page`,
    );
    assert.doesNotMatch(
      source,
      /all-patients\/\$\{[^}]+\}\/edit/,
      `${name} still routes to the edit page`,
    );
  }

  // And each one refreshes what is behind it, or a saved edit leaves a stale
  // name on screen the moment the dialog closes.
  assert.match(LIST, /onSaved: \(\) => void loadPatients\(\)/);
  assert.match(VIEW, /onSaved: \(\) => setReloadToken\(\(token\) => token \+ 1\)/);
});

test("the dialog opens at the same size as the patient record's", () => {
  /*
   * Adding a patient and reading one are the same object seen two ways, so the
   * two dialogs open the same size. Held to one constant rather than to two
   * matching numbers, because "the same as the detail modal" has to survive the
   * next edit to either file.
   */
  const detail = read("PatientDetailModal.tsx");

  for (const [name, source] of [
    ["intake form", MODAL],
    ["patient record", detail],
  ] as const) {
    // The record may add its own radius and shadow (it keeps its original
    // look rather than the shared modal band), but nothing that sizes it.
    const frameUse = source.match(
      /className=\{(?:PATIENT_MODAL_CONTENT_CLASS|`\$\{PATIENT_MODAL_CONTENT_CLASS\}([^`]*)`)\}/,
    );
    assert.ok(
      frameUse,
      `the ${name} dialog must draw itself in the shared patient-dialog frame`,
    );
    assert.doesNotMatch(
      frameUse[1] ?? "",
      /(?:max-)?[wh]-/,
      `the ${name} dialog must not carry a size of its own`,
    );
    assert.doesNotMatch(
      source,
      /<DialogContent className="/,
      `the ${name} dialog must not carry a width of its own`,
    );
  }
});

test("the dialog is mounted once, app-wide", () => {
  const providers = fs.readFileSync(
    path.join(
      dir,
      "..",
      "..",
      "..",
      "..",
      "app",
      "(tenant)",
      "tenant",
      "(dashboard)",
      "TenantDashboardClientProviders.tsx",
    ),
    "utf8",
  );

  assert.match(providers, /<PatientFormModalProvider>/);
  // Inside the record's provider: the record's Edit action opens the form, so
  // the form's provider has to be reachable from inside the record's tree.
  assert.ok(
    providers.indexOf("<PatientDetailModalProvider>") <
      providers.indexOf("<PatientFormModalProvider>"),
    "the intake form provider must sit inside the patient record provider",
  );
  // One mount, so there is one dialog and one piece of state behind it.
  assert.equal(
    (CONTEXT.match(/<PatientFormModal\b/g) ?? []).length,
    1,
    "the dialog is rendered by its provider and nowhere else",
  );
});

test("the routed form still exists for deep links", () => {
  /*
   * The same bargain the patient record modal struck. Anything already pointing
   * at these paths — a bookmark, the setup guide's call to action, a link in an
   * email — must still land on a working form rather than a 404.
   */
  const appDir = path.join(
    dir,
    "..",
    "..",
    "..",
    "..",
    "app",
    "(tenant)",
    "tenant",
    "(dashboard)",
    "patients",
    "all-patients",
  );

  for (const route of [
    path.join(appDir, "create", "page.tsx"),
    path.join(appDir, "[id]", "edit", "page.tsx"),
  ]) {
    assert.ok(fs.existsSync(route), `${route} must stay reachable`);
    assert.match(fs.readFileSync(route, "utf8"), /<CreatePatientPage \/>/);
  }

  // Which means the page variant must stay the default: the routes render the
  // component with no props at all.
  assert.match(FORM, /variant = "page",/);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { findPatientPackageFromTemplate } from "./reception-booking.helpers.ts";

const strip = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const WIZARD = strip(
  fs.readFileSync(
    path.join(import.meta.dirname, "..", "ReceptionBookingWizard.tsx"),
    "utf8",
  ),
);
const CALENDAR = strip(
  fs.readFileSync(
    path.join(
      import.meta.dirname,
      "..",
      "..",
      "procedures",
      "ScheduledProceduresPage.tsx",
    ),
    "utf8",
  ),
);

const pkg = (
  id: string,
  procedurePackageId: string | null,
  sittingsRemaining: number,
) => ({ id, procedurePackageId, sittingsRemaining });

/*
 * QA A230: "Book" on a procedure package opened the booking without the
 * package; reception had to pick it again once the patient was chosen.
 */
test("the patient's own purchase of the package is found", () => {
  const packages = [
    pkg("pp-1", "template-a", 2),
    pkg("pp-2", "template-b", 0),
    pkg("pp-3", "template-b", 3),
    pkg("pp-4", null, 5),
  ];
  assert.equal(findPatientPackageFromTemplate(packages, "template-a")?.id, "pp-1");
  // One with sittings left, before a used-up one.
  assert.equal(findPatientPackageFromTemplate(packages, "template-b")?.id, "pp-3");
  assert.equal(findPatientPackageFromTemplate(packages, "template-x"), null);
  assert.equal(findPatientPackageFromTemplate(packages, ""), null);
});

test("Book on a package carries the package into the booking", () => {
  // The calendar passes the package the booking was started from.
  assert.match(CALENDAR, /searchParams\.get\("type"\) === "package"/);
  assert.match(CALENDAR, /procedurePackageId:/);

  // The wizard opens on a procedure, and selects the package once the
  // patient's packages have loaded — a purchase with a sitting left to book
  // (package-sale.helpers wraps findPatientPackageFromTemplate for that).
  assert.match(WIZARD, /procedurePackageId\?: string;/);
  assert.match(WIZARD, /bookablePurchaseOfPackage\(\s*snapshot\.activePackages,/);
  const effect = WIZARD.slice(
    WIZARD.search(/bookablePurchaseOfPackage\(\s*snapshot/),
  );
  assert.match(
    effect.slice(0, 1500),
    /packageSittingPatch\(state\.procedure\.services, bought\)/,
  );
});

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * Every large, information-heavy modal is as wide as the Patient Detail modal
 * (user decision, 15-10-2026). The shared size and the patient frame are read
 * as source so a change to one alone fails here.
 */
const root = path.join(import.meta.dirname, "..");
const DIALOG = fs.readFileSync(path.join(root, "components/ui/dialog.tsx"), "utf8");
const PATIENT_FRAME = fs.readFileSync(
  path.join(root, "components/tenant/features/patients/patient-modal-frame.ts"),
  "utf8",
);

const widthOf = (source: string, name: string) => {
  const match = source.match(new RegExp(`${name} =\\s*"([^"]+)"`));
  assert.ok(match, `${name} not found`);
  return (match[1].match(/\b(?:sm:)?(?:w|max-w)-\[[^\]]+\]/g) ?? []).sort();
};

describe("wide modals share the Patient Detail modal's width", () => {
  test("MODAL_WIDE_SIZE_CLASS has exactly the patient frame's width classes", () => {
    assert.deepEqual(
      widthOf(DIALOG, "MODAL_WIDE_SIZE_CLASS"),
      widthOf(PATIENT_FRAME, "PATIENT_MODAL_CONTENT_CLASS"),
    );
  });

  test("the large modals use the shared size, not their own width", () => {
    const users = [
      "components/tenant/dashboard/shell/PatientQuickSidebar.tsx",
      "components/tenant/features/opd/OPDDashboardPage.tsx",
      "components/tenant/features/procedures/ProcedureLogPage.tsx",
      "components/tenant/features/procedures/ScheduledProceduresPage.tsx",
      "components/tenant/features/schedule/ScheduleCalendarPage.tsx",
      "components/tenant/features/calendar/RouteModal.tsx",
      "components/tenant/features/team/staff-wizard/StaffFormModal.tsx",
    ];
    for (const file of users) {
      const source = fs.readFileSync(path.join(root, file), "utf8");
      assert.match(source, /\$\{MODAL_WIDE_SIZE_CLASS\}/, file);
      // 1180px is allowed: the OPD appointment popup and the procedure
      // calendar popup keep their own size (user decision, 15-10-2026).
      assert.doesNotMatch(source, /w-\[min\(1280px,96vw\)\]/, file);
    }
  });
});

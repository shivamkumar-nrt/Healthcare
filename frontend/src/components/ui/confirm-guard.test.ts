import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const COMPONENTS_DIR = path.resolve(import.meta.dirname, "..");

/** A call that deletes, cancels or otherwise cannot simply be undone. */
const DESTRUCTIVE_CALL =
  /\b[A-Za-z]*(?:Service|service|Api|api|client|Client)\.(?:delete|remove|cancel|deactivate|disable|revoke|reject|void|archive|discard|terminate|unassign|unlink|purge|bulkDelete)[A-Za-z]*\(/;
/** A status change to cancelled / no-show / inactive sent to the server. */
const DESTRUCTIVE_STATUS =
  /(?:update|set|change|mark)[A-Za-z]*Status\w*\([^)]*["'](?:cancelled|Cancelled|CANCELLED|canceled|no_show|NO_SHOW|no-show|inactive|Inactive|INACTIVE|rejected|Rejected)["']/;

/**
 * Files that confirm through a dialog of their own (one that also collects a
 * reason, or an AlertDialog built before confirmAction existed). Each entry
 * says where that confirmation is, so a reviewer can check it.
 */
const CONFIRMED_BY_OWN_DIALOG: Record<string, string> = {
  "tenant/features/billing/InvoicesListPage.tsx":
    "cancel invoice: cancel Dialog (confirmCancel); reject refund: Dialog requiring a note",
  "tenant/features/billing/ViewInvoicePage.tsx":
    "reject refund: Dialog requiring a note (isRejectRefundDialogOpen)",
  "tenant/features/consultations/ConsultationsListPage.tsx": "cancel: cancel Dialog naming the patient",
  "tenant/features/lab/ViewLabOrderPage.tsx": "cancel: CancelLabOrderDialog",
  "tenant/features/services/ServicesMastersPage.tsx": "delete: AlertDialog (pendingDelete)",
  "tenant/features/settings/DepartmentManagementPage.tsx": "delete: AlertDialog (pendingDeleteDept)",
  "tenant/features/settings/HolidayManagementPage.tsx": "delete: AlertDialog (pendingDeleteHoliday)",
  "tenant/features/settings/TenantAddressesSettings.tsx": "delete and deactivate: AlertDialogs",
  "tenant/features/subscription/SubscriptionManagementPage.tsx":
    "cancel at period end: showCancelConfirm Dialog",
  "tenant/features/team/TenantRolesPage.tsx": "delete: Dialog (deletingRole)",
  "tenant/features/team/TenantStaffPage.tsx":
    "delete: Dialog (deletingStaff); reject onboarding: review Dialog requiring a note",
  "tenant/features/team/components/RoleChangeRequestsPanel.tsx":
    "reject: Dialog requiring a note (submitReject)",
  "tenant/features/pharmacy/MedicineListPage.tsx": "delete: Dialog (isDeleteDialogOpen, confirmDelete)",
  "tenant/features/pharmacy/IndentsPage.tsx": "cancel: window.prompt for a reason; dismiss aborts",
  "tenant/features/pharmacy/TransfersPage.tsx": "cancel: reason Dialog (cancelTarget)",
  "tenant/features/pharmacy/accounting/VoucherEntryPage.tsx":
    "cancel: window.prompt for a reason; dismiss aborts",
  "tenant/features/pharmacy/transactions/ReplacementsPage.tsx":
    "cancel: window.prompt for a reason; dismiss aborts",
  "tenant/features/procedures/ProcedureConsumablesPage.tsx": "delete: ConfirmDeleteDialog (pendingDelete)",
  "tenant/features/procedures/ProcedureInventorySuppliersPage.tsx":
    "delete: ConfirmDeleteDialog (pendingDelete)",
  "tenant/features/procedures/ProcedureRoomMastersPage.tsx": "delete: AlertDialog (pendingDeleteRow)",
  "tenant/features/medical-masters/DiagnosisMastersPage.tsx": "delete: ConfirmDeleteDialog (pendingDelete)",
  "tenant/features/medical-masters/NamedMedicalMastersPage.tsx":
    "delete: ConfirmDeleteDialog (pendingDelete)",
  "tenant/features/medical-masters/PrescriptionTemplatesMasterPage.tsx":
    "delete: ConfirmDeleteDialog (pendingDelete)",
  "tenant/features/blood-bank/BloodBankBanksDetailPage.tsx": "delete and deactivate: BloodBankConfirmDialog",
  "tenant/features/blood-bank/BloodBankBanksStoragePanel.tsx": "deactivate: BloodBankConfirmDialog",
  "tenant/features/blood-bank/BloodBankCrossMatchDialogs.tsx": "cancel: reason Dialog",
  "tenant/features/blood-bank/BloodBankDisposalActions.tsx": "reject: reason dialog; cancel: confirm dialog (onConfirm)",
  "tenant/features/blood-bank/BloodBankDonorsPage.tsx": "delete and status change: AlertDialogs",
  "tenant/features/blood-bank/BloodBankScreeningDialogs.tsx": "cancel: Dialog requiring a reason",
  "tenant/features/blood-bank/BloodBankSettingsBanksTab.tsx": "delete and deactivate: BloodBankConfirmDialog",
  "tenant/features/blood-bank/BloodBankSettingsMastersTab.tsx": "delete and deactivate: BloodBankConfirmDialog",
  "tenant/features/blood-bank/BloodBankTestingUnitSheet.tsx": "reject and cancel: reason dialog",
  "tenant/features/blood-bank/BloodBankTransferActionDialogs.tsx": "reject: reason dialog; cancel: confirm dialog",
  "tenant/features/blood-bank/BloodBankWastagePage.tsx": "reject: BloodBankCollectionReasonDialog",
};

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith(".tsx") && !entry.name.includes(".test.") ? [full] : [];
  });
}

test("every destructive action asks for confirmation first", () => {
  const offenders = sourceFiles(COMPONENTS_DIR)
    .map((file) => path.relative(COMPONENTS_DIR, file).split(path.sep).join("/"))
    .filter((rel) => !rel.startsWith("ui/"))
    .filter((rel) => {
      const source = fs.readFileSync(path.join(COMPONENTS_DIR, rel), "utf8");
      if (!DESTRUCTIVE_CALL.test(source) && !DESTRUCTIVE_STATUS.test(source)) return false;
      if (source.includes("confirmAction(")) return false;
      return !(rel in CONFIRMED_BY_OWN_DIALOG);
    });

  assert.deepEqual(offenders, []);
});

test("allowlist entries still exist and still need the exception", () => {
  for (const rel of Object.keys(CONFIRMED_BY_OWN_DIALOG)) {
    const file = path.join(COMPONENTS_DIR, rel);
    assert.ok(fs.existsSync(file), `${rel} no longer exists`);
    const source = fs.readFileSync(file, "utf8");
    assert.ok(
      DESTRUCTIVE_CALL.test(source) || DESTRUCTIVE_STATUS.test(source),
      `${rel} no longer makes a destructive call; drop it from the allowlist`,
    );
  }
});

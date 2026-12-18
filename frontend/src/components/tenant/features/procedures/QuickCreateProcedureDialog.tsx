"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { branchesService, type BranchOption } from "@/services/branches.service";
import {
  departmentsService,
  type DepartmentOption,
} from "@/services/departments.service";
import { usersService } from "@/services/users.service";
import {
  ServiceCatalogueEditor,
  type StaffOption,
} from "@/components/tenant/features/services/ServiceCatalogueEditor";
import {
  saveDraft,
  validateDraft,
  type SavedService,
} from "@/components/tenant/features/services/service-catalogue.actions";
import {
  emptyServiceCatalogueSettings,
  SERVICE_COLOR_PALETTE,
  type ServiceCatalogueDraft,
} from "@/components/tenant/features/services/service-catalogue.helpers";

function newProcedureDraft(
  branchId: string | null,
  departmentId: string,
): ServiceCatalogueDraft {
  return {
    ...emptyServiceCatalogueSettings(),
    // Offered at the package's branch, so it shows up in this package's list
    // straight away; widening it to more branches is one tick in the form.
    branchIds: branchId ? [branchId] : [],
    kind: "procedure",
    id: null,
    code: "",
    name: "",
    subType: "Minor",
    departmentId,
    description: "",
    durationValue: "30",
    durationUnit: "minutes",
    price: "0",
    gstPercent: "0",
    isActive: true,
    calendarColor: SERVICE_COLOR_PALETTE[0],
    taxTreatment: "exempt",
  };
}

/**
 * Creates a procedure service from the package form, in the Services master's
 * own editor, so a package can be built when the branch has no procedures yet
 * without leaving the half-filled package.
 */
export function QuickCreateProcedureDialog({
  open,
  onOpenChange,
  branchId,
  departmentId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The package's branch; the new procedure is offered there. */
  branchId: string | null;
  /** The package's department, as a starting point. */
  departmentId: string;
  onCreated: (saved: SavedService) => void;
}) {
  const [draft, setDraft] = useState<ServiceCatalogueDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);

  // A fresh form every time it opens, seeded from the package.
  useEffect(() => {
    if (open) {
      setDraft(newProcedureDraft(branchId, departmentId));
    }
  }, [branchId, departmentId, open]);

  useEffect(() => {
    if (!open || branches.length > 0 || departments.length > 0) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const [branchOptions, departmentOptions, staffOptions] =
        await Promise.all([
          branchesService.getBranchOptions().catch(() => [] as BranchOption[]),
          departmentsService
            .getDepartmentOptions()
            .catch(() => [] as DepartmentOption[]),
          usersService
            .getUsers({ status: "active" }, { pageSize: 200 })
            .then((response) =>
              response.data.map((user) => ({
                id: user.id,
                name:
                  [user.profile?.firstName, user.profile?.lastName]
                    .filter(Boolean)
                    .join(" ") || user.email,
                subtitle: user.role?.name ?? null,
              })),
            )
            .catch(() => [] as StaffOption[]),
        ]);
      if (cancelled) return;
      setBranches(branchOptions.filter((branch) => branch.isActive !== false));
      setDepartments(
        departmentOptions.filter((option) => option.isActive !== false),
      );
      setStaff(staffOptions);
    })();
    return () => {
      cancelled = true;
    };
  }, [branches.length, departments.length, open]);

  const handleCreate = useCallback(async () => {
    if (!draft) return;
    const invalid = validateDraft(draft);
    if (invalid) {
      toast.error(invalid.message);
      return;
    }
    setSaving(true);
    try {
      const saved = await saveDraft(draft);
      toast.success(`${saved.name} added to services`);
      onCreated(saved);
      onOpenChange(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create this procedure",
      );
    } finally {
      setSaving(false);
    }
  }, [draft, onCreated, onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-3xl"
        // A long form: a stray click behind it or Escape must not throw away
        // what was typed. Close and Cancel are the way out.
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>New procedure service</DialogTitle>
          <DialogDescription>
            Saved to the Services master and added to this package.
          </DialogDescription>
        </DialogHeader>
        {draft ? (
          <ServiceCatalogueEditor
            draft={draft}
            onChange={(patch) =>
              setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
            }
            branches={branches}
            staff={staff}
            departments={departments}
            allowedKinds={["procedure"]}
            canEdit
            saving={saving}
            isDirty
            statusLabel={null}
            onSave={() => void handleCreate()}
            onDiscard={() => onOpenChange(false)}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

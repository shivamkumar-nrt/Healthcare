"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Check, Loader2, Pause, Play, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  Divider,
  SettingsSection,
} from "@/components/admin/pages/settings/PaymentGatewaySettings";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  buildPharmacyManagementPayload,
  pharmacyManagementProblem,
  pharmacyManagementService,
  type BranchModeChoice,
  type PharmacyManagement,
  type PharmacyMode,
  type PharmacyOperator,
} from "@/services/pharmacy-management.service";

const MODE_LABELS: Record<PharmacyMode, string> = {
  off: "Off - no pharmacy",
  internal: "Internal - the hospital runs it",
  external: "External - an outside operator runs it",
};

const SHORT_MODE_LABELS: Record<PharmacyMode, string> = {
  off: "Off",
  internal: "Internal",
  external: "External",
};

interface BranchDraft {
  branchId: string;
  branchName: string;
  choice: BranchModeChoice;
  operatorId: string | null;
}

/**
 * Administration → Pharmacy: who runs the hospital's pharmacy.
 *
 * Hospital-wide first, then each branch can follow it or override it. When
 * a setting is External, the outside operator is picked (or added) right
 * here: an operator is a business of its own whose sales, stock and books the
 * hospital never sees - only who they are and whether they are trading.
 */
export function TenantPharmacySettings() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canManage = can("pharmacy.operators", "manage");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<PharmacyManagement | null>(null);
  const [globalMode, setGlobalMode] = useState<PharmacyMode>("internal");
  const [globalOperatorId, setGlobalOperatorId] = useState<string | null>(null);
  const [branches, setBranches] = useState<BranchDraft[]>([]);
  const [operators, setOperators] = useState<PharmacyOperator[]>([]);
  /** Where a newly added operator goes: hospital-wide, or a branch id. */
  const [addingFor, setAddingFor] = useState<"global" | string | null>(null);

  const apply = useCallback((data: PharmacyManagement) => {
    setSaved(data);
    setGlobalMode(data.global.mode);
    setGlobalOperatorId(data.global.operatorId);
    setOperators(data.operators);
    setBranches(
      data.branches.map((row) => ({
        branchId: row.branchId,
        branchName: row.branchName,
        choice: row.mode ?? "inherit",
        operatorId: row.operatorId,
      })),
    );
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      apply(await pharmacyManagementService.get());
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not load the setting.",
      );
    } finally {
      setLoading(false);
    }
  }, [apply]);

  useEffect(() => {
    void load();
  }, [load]);

  // A branch admin manages their own branch's pharmacy only (the server
  // says so); the hospital-wide setting and suspending an operator are not
  // theirs.
  const isHospitalWide = saved?.canManageHospitalWide !== false;

  const branchNames = useMemo(
    () => new Map(branches.map((row) => [row.branchId, row.branchName])),
    [branches],
  );

  /** Who runs each branch as the form stands: its own choice, or the hospital-wide one. */
  const runs = (row: BranchDraft) =>
    row.choice === "inherit"
      ? {
          mode: globalMode,
          operatorId: globalMode === "external" ? globalOperatorId : null,
        }
      : {
          mode: row.choice,
          operatorId: row.choice === "external" ? row.operatorId : null,
        };
  const operatorName = (id: string | null) =>
    operators.find((operator) => operator.id === id)?.name ?? null;
  /** The branches each operator runs, so none is left looking unattached. */
  const branchesByOperator = useMemo(() => {
    const result = new Map<string, string[]>();
    for (const row of branches) {
      const effective =
        row.choice === "inherit"
          ? { mode: globalMode, operatorId: globalOperatorId }
          : { mode: row.choice, operatorId: row.operatorId };
      if (effective.mode !== "external" || !effective.operatorId) continue;
      result.set(effective.operatorId, [
        ...(result.get(effective.operatorId) ?? []),
        row.branchName,
      ]);
    }
    return result;
  }, [branches, globalMode, globalOperatorId]);

  const handleSave = async () => {
    const payload = buildPharmacyManagementPayload(
      { mode: globalMode, operatorId: globalOperatorId },
      branches,
    );
    const problem = pharmacyManagementProblem(payload, branchNames);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      apply(await pharmacyManagementService.update(payload));
      toast.success("Pharmacy setting saved.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save the setting.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (saved) {
      apply(saved);
    }
  };

  const setBranch = (branchId: string, patch: Partial<BranchDraft>) => {
    setBranches((current) =>
      current.map((row) =>
        row.branchId === branchId ? { ...row, ...patch } : row,
      ),
    );
  };

  const toggleOperator = async (operator: PharmacyOperator) => {
    const suspending = operator.status === "active";
    if (
      suspending &&
      !window.confirm(
        `Suspend ${operator.name}? Everyone there is signed out. They can sign in read-only for 30 days to export their data, then their access closes.`,
      )
    ) {
      return;
    }
    try {
      if (suspending) {
        await pharmacyManagementService.suspendOperator(operator.id);
        toast.success(`${operator.name} suspended.`);
      } else {
        await pharmacyManagementService.reactivateOperator(operator.id);
        toast.success(`${operator.name} is trading again.`);
      }
      const fresh = await pharmacyManagementService.get();
      setOperators(fresh.operators);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not change it.",
      );
    }
  };

  const operatorPicker = (
    value: string | null,
    onChange: (operatorId: string) => void,
    target: "global" | string,
  ) => (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={value ?? ""}
        disabled={!canManage}
        onValueChange={onChange}
      >
        <SelectTrigger className="w-full sm:w-[220px]">
          <SelectValue placeholder="Choose the operator" />
        </SelectTrigger>
        <SelectContent>
          {operators.map((operator) => (
            <SelectItem key={operator.id} value={operator.id}>
              {operator.name}
              {operator.status !== "active" ? " (suspended)" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {canManage && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setAddingFor(target)}
        >
          <Plus className="w-4 h-4 mr-1" />
          Add operator
        </Button>
      )}
    </div>
  );

  const primaryBranchId =
    saved?.branches.find((row) => row.isPrimary)?.branchId ??
    saved?.branches[0]?.branchId ??
    "";

  return (
    <>
      <PageHeader
        title={activeTab.label}
        breadcrumbs={[
          { label: "Settings", onClick: () => undefined },
          { label: activeTab.label },
        ]}
        actions={[
          ...(canManage
            ? [
                {
                  label: "Reset",
                  icon: RotateCcw,
                  onClick: handleReset,
                  variant: "outline" as const,
                  disabled: saving || loading,
                },
                {
                  label: saving
                    ? "Saving..."
                    : loading
                      ? "Loading..."
                      : "Save Changes",
                  icon: saving || loading ? Loader2 : Check,
                  onClick: () => void handleSave(),
                  variant: "primary" as const,
                  disabled: saving || loading,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          {isHospitalWide && (
            <>
              <SettingsSection
                title="Hospital-wide"
                description="Who runs the pharmacy across the hospital. Every branch follows this unless it is overridden below."
              >
                <div className="grid gap-4">
                  <div className="max-w-md">
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Pharmacy
                    </Label>
                    <Select
                      value={globalMode}
                      disabled={!canManage || loading}
                      onValueChange={(mode) =>
                        setGlobalMode(mode as PharmacyMode)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(MODE_LABELS) as PharmacyMode[]).map(
                          (mode) => (
                            <SelectItem key={mode} value={mode}>
                              {MODE_LABELS[mode]}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  {globalMode === "external" && (
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        Default operator
                      </Label>
                      {operatorPicker(
                        globalOperatorId,
                        setGlobalOperatorId,
                        "global",
                      )}
                    </div>
                  )}
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    Internal: the hospital&apos;s own Pharmacy Admin and staff
                    run it. External: an outside business runs it on its own
                    books - the hospital sees who they are, never their sales,
                    stock or accounts. Pharmacy bills never go on the hospital
                    invoice.
                  </p>
                </div>
              </SettingsSection>

              <Divider />
            </>
          )}

          <SettingsSection
            title={isHospitalWide ? "Branch overrides" : "Your branch"}
            description={
              isHospitalWide
                ? "A branch can run its pharmacy differently from the rest of the hospital. An outside operator gets the prescriptions written at the branches it runs."
                : "Who runs the pharmacy at the branch you manage. An outside operator gets the prescriptions written there."
            }
          >
            <div className="grid gap-3">
              {branches.length === 0 && !loading && (
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  No branches yet.
                </p>
              )}
              {branches.map((row) => {
                const effective: PharmacyMode = runs(row).mode;
                const runBy = operatorName(runs(row).operatorId);
                return (
                  <div
                    key={row.branchId}
                    className="grid lg:grid-cols-[minmax(0,180px)_200px_minmax(0,1fr)] gap-3 items-center"
                  >
                    <div>
                      <p className="text-sm text-gray-900 dark:text-white">
                        {row.branchName}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-zinc-400">
                        Runs: {SHORT_MODE_LABELS[effective]}
                        {effective === "external" &&
                          ` · ${runBy ?? "no operator picked"}`}
                      </p>
                    </div>
                    <Select
                      value={row.choice}
                      disabled={!canManage || loading}
                      onValueChange={(choice) =>
                        setBranch(row.branchId, {
                          choice: choice as BranchModeChoice,
                        })
                      }
                    >
                      <SelectTrigger
                        aria-label={`Pharmacy at ${row.branchName}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="inherit">
                          Same as hospital-wide
                        </SelectItem>
                        {(Object.keys(SHORT_MODE_LABELS) as PharmacyMode[]).map(
                          (mode) => (
                            <SelectItem key={mode} value={mode}>
                              {SHORT_MODE_LABELS[mode]}
                            </SelectItem>
                          ),
                        )}
                      </SelectContent>
                    </Select>
                    <div>
                      {row.choice === "external" &&
                        operatorPicker(
                          row.operatorId,
                          (operatorId) =>
                            setBranch(row.branchId, { operatorId }),
                          row.branchId,
                        )}
                      {/* Following a hospital-wide External, the branch still
                          shows who runs it, and picking someone else gives
                          this branch its own operator. */}
                      {row.choice === "inherit" &&
                        globalMode === "external" &&
                        operatorPicker(
                          globalOperatorId,
                          (operatorId) =>
                            setBranch(
                              row.branchId,
                              operatorId === globalOperatorId
                                ? { choice: "inherit", operatorId: null }
                                : { choice: "external", operatorId },
                            ),
                          row.branchId,
                        )}
                    </div>
                  </div>
                );
              })}
            </div>
          </SettingsSection>

          <Divider />

          <SettingsSection
            title="Outside operators"
            description="Businesses the hospital has rented its pharmacy to. Suspending one signs everyone there out; they keep read-only access for 30 days to export their data."
          >
            <div className="grid gap-2">
              {operators.length === 0 && (
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  None. Choose External above to add one.
                </p>
              )}
              {operators.map((operator) => (
                <div
                  key={operator.id}
                  className="flex flex-wrap items-center justify-between gap-3 border border-gray-200 dark:border-zinc-800 rounded-md px-3 py-2"
                >
                  <div>
                    <p className="text-sm font-medium text-gray-900 dark:text-white">
                      {operator.name}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      {operator.admin?.name ?? "—"}
                      {operator.admin?.email
                        ? ` · ${operator.admin.email}`
                        : ""}
                      {` · ${operator.staffCount} staff`}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      {branchesByOperator.get(operator.id)?.length
                        ? `Runs the pharmacy at: ${branchesByOperator.get(operator.id)?.join(", ")}`
                        : "Not running the pharmacy at any branch"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`text-xs font-medium ${
                        operator.status === "active"
                          ? "text-green-700 dark:text-green-400"
                          : "text-gray-500 dark:text-zinc-400"
                      }`}
                    >
                      {operator.status === "active"
                        ? "Active"
                        : `Suspended${
                            operator.exportClosesAt
                              ? ` · export until ${new Date(operator.exportClosesAt).toLocaleDateString()}`
                              : ""
                          }`}
                    </span>
                    {canManage && isHospitalWide && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void toggleOperator(operator)}
                      >
                        {operator.status === "active" ? (
                          <>
                            <Pause className="w-4 h-4 mr-1" />
                            Suspend
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4 mr-1" />
                            Reactivate
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </SettingsSection>
        </div>
      </div>

      {addingFor !== null && (
        <AddOperatorDialog
          hostBranchId={addingFor === "global" ? primaryBranchId : addingFor}
          onClose={() => setAddingFor(null)}
          onCreated={(operator) => {
            setOperators((current) => [operator, ...current]);
            if (addingFor === "global") {
              setGlobalOperatorId(operator.id);
            } else {
              // Added from a branch's row: that branch now runs External with
              // it, even if it was following the hospital-wide setting.
              setBranch(addingFor, {
                choice: "external",
                operatorId: operator.id,
              });
            }
            setAddingFor(null);
            toast.success(
              `${operator.name} added. Save Changes to hand the pharmacy to them, and share the sign-in with their admin privately.`,
            );
          }}
        />
      )}
    </>
  );
}

const operatorSchema = z.object({
  name: z.string().trim().min(2, "Enter the business name.").max(160),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((value) => !value || /^[0-9A-Z]{15}$/.test(value), {
      message: "A GSTIN is 15 letters and digits.",
    }),
  drugLicense20: z.string().trim().max(120),
  drugLicense21: z.string().trim().max(120),
  adminName: z.string().trim().min(2, "Enter their admin's name.").max(120),
  adminEmail: z.string().trim().email("Enter a valid email."),
  adminPhone: z
    .string()
    .trim()
    .refine(
      (value) =>
        !value || /^(\+?91)?[6-9]\d{9}$/.test(value.replace(/[\s-]/g, "")),
      { message: "Enter a 10-digit mobile number." },
    ),
  adminPassword: z
    .string()
    .min(8, "Use 8 to 72 characters.")
    .max(72, "Use 8 to 72 characters."),
});

type OperatorValues = z.infer<typeof operatorSchema>;

/** Which form field a refusal from the API is about. */
function operatorErrorField(message: string): keyof OperatorValues | null {
  const lowered = message.toLowerCase();
  if (lowered.includes("email")) return "adminEmail";
  if (lowered.includes("gstin")) return "gstin";
  if (lowered.includes("phone")) return "adminPhone";
  if (lowered.includes("password")) return "adminPassword";
  if (lowered.includes("name")) return "name";
  return null;
}

function AddOperatorDialog({
  hostBranchId,
  onClose,
  onCreated,
}: {
  hostBranchId: string;
  onClose: () => void;
  onCreated: (operator: PharmacyOperator) => void;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<OperatorValues>({
    resolver: zodResolver(operatorSchema),
    defaultValues: {
      name: "",
      gstin: "",
      drugLicense20: "",
      drugLicense21: "",
      adminName: "",
      adminEmail: "",
      adminPhone: "",
      adminPassword: "",
    },
  });
  const [copyCatalogue, setCopyCatalogue] = useState(true);

  const submit = handleSubmit(async (values) => {
    try {
      const operator = await pharmacyManagementService.createOperator({
        name: values.name,
        hostBranchId,
        gstin: values.gstin || undefined,
        drugLicense20: values.drugLicense20 || undefined,
        drugLicense21: values.drugLicense21 || undefined,
        adminName: values.adminName,
        adminEmail: values.adminEmail,
        adminPhone: values.adminPhone || undefined,
        adminPassword: values.adminPassword,
        copyMedicineCatalogue: copyCatalogue,
      });
      onCreated(operator);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not add the operator.";
      const field = operatorErrorField(message);
      if (field) {
        setError(field, { type: "server", message });
      } else {
        toast.error(message);
      }
    }
  });

  const field = (
    name: keyof OperatorValues,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <div>
      <Label
        htmlFor={`operator-${name}`}
        className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
      >
        {label}
      </Label>
      <Input id={`operator-${name}`} {...register(name)} {...props} />
      {errors[name] && (
        <p className="text-xs text-red-600 mt-1">{errors[name]?.message}</p>
      )}
    </div>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add an outside operator</DialogTitle>
          <DialogDescription>
            A business that runs the pharmacy on its own books. Their admin
            signs in at this hospital&apos;s address and changes this password
            at first sign-in.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="grid gap-4">
          <div className="grid md:grid-cols-2 gap-4">
            {field("name", "Business name *", {
              placeholder: "e.g. MedPlus Pharmacy",
            })}
            {field("gstin", "GSTIN", {
              placeholder: "15 characters",
              maxLength: 15,
            })}
            {field("drugLicense20", "Drug licence (Form 20)")}
            {field("drugLicense21", "Drug licence (Form 21)")}
            {field("adminName", "Their admin's name *")}
            {field("adminEmail", "Their admin's email *", { type: "email" })}
            {field("adminPhone", "Their admin's phone", { type: "tel" })}
            {field("adminPassword", "Temporary password *", {
              type: "password",
              autoComplete: "new-password",
            })}
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={copyCatalogue}
              onChange={(event) => setCopyCatalogue(event.target.checked)}
            />
            Start their item master from our medicine names (no prices or stock)
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 mr-1 animate-spin" />
              ) : (
                <Check className="w-4 h-4 mr-1" />
              )}
              Add operator
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

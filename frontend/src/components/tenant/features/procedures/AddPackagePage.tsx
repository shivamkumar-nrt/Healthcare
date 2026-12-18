"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, type Path, type PathValue } from "react-hook-form";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Save, RotateCcw, Plus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import { procedureCatalogService } from "@/services/procedure-catalog.service";
import { procedurePackagesService } from "@/services/procedure-packages.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { QuickCreateProcedureDialog } from "./QuickCreateProcedureDialog";
import { useAuth } from "@/contexts/AuthContext";
import {
  otherBranchSaveNotice,
  withSavedBranchOption,
} from "./procedure-branch-options";
import {
  emptyProcedurePackageFormValues,
  calculateProcedurePackageIndividualTotal,
  calculateProcedurePackagePricing,
  mapProcedurePackageServerError,
  procedurePackageFormSchema,
  toProcedurePackagePayload,
  type ProcedurePackageFormValues,
} from "./procedure-packages.helpers";

type ProcedureOption = {
  id: string;
  name: string;
  code: string;
  category: string;
  departmentName: string;
  baseCost: number;
  totalCost?: number | null;
  isActive: boolean;
};

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 0,
    // GST can land on paise; show them rather than round the total away.
    maximumFractionDigits: 2,
  }).format(n);
}

export function AddPackagePage({
  id,
  initialName,
  onCreated,
}: {
  id?: string;
  /**
   * Seeds the name on a new package.
   *
   * Set when this screen is opened from a field the user was already typing a
   * package name into — retyping it here would be the second time they had
   * said the same thing.
   */
  initialName?: string;
  /**
   * Called instead of navigating to the saved package.
   *
   * The default ending — land on the new package's own screen — is right when
   * this was reached from the packages list, and wrong when it was opened from
   * a plan that is waiting for the package: there the caller wants the record
   * back so it can select it, and the screen should simply close.
   */
  onCreated?: (packageId: string) => void;
}) {
  const {
    isHeaderPinned,
    setIsHeaderPinned,
    navigateTo,
    activeBranch,
    availableBranches,
  } = useTenantDashboardContext();
  const { can } = useAuth();
  // Creating a procedure from here posts to the procedure catalogue.
  const canCreateProcedure = can("procedure.catalog", "create");
  const [isCreateProcedureOpen, setIsCreateProcedureOpen] = useState(false);
  // Bumped after a procedure is created here, to reload the branch's list.
  const [procedureReloadKey, setProcedureReloadKey] = useState(0);

  const isEditing = Boolean(id);
  const [loading, setLoading] = useState(true);
  // The package's saved branch, kept as an option even if it is no longer one
  // this user can pick (deactivated, or outside their branches).
  const [savedBranch, setSavedBranch] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const branchOptions = useMemo(
    () => withSavedBranchOption(availableBranches, savedBranch),
    [availableBranches, savedBranch],
  );
  const [procedures, setProcedures] = useState<ProcedureOption[]>([]);
  const [initialState, setInitialState] =
    useState<ProcedurePackageFormValues>(emptyProcedurePackageFormValues);
  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<ProcedurePackageFormValues>({
    resolver: zodResolver(procedurePackageFormSchema),
    defaultValues: emptyProcedurePackageFormValues,
  });

  const form = watch();

  useEffect(() => {
    let cancelled = false;

    const loadPageData = async () => {
      try {
        setLoading(true);

        const [proceduresResponse, packageDetail] =
          await Promise.all([
            procedureCatalogService.listProcedures(
              { status: "Active" },
              { page: 1, pageSize: 100 },
              { field: "name", direction: "ASC" },
            ),
            id
              ? procedurePackagesService.getPackageById(id)
              : Promise.resolve(null),
          ]);

        if (cancelled) {
          return;
        }

        setProcedures(
          proceduresResponse.data.map((procedure) => ({
            id: procedure.id,
            name: procedure.name,
            code: procedure.code,
            category: procedure.category,
            departmentName: procedure.departmentName,
            baseCost: procedure.baseCost,
            totalCost: procedure.totalCost,
            isActive: procedure.isActive,
          })),
        );

        setSavedBranch(
          packageDetail?.branchId
            ? {
                id: packageDetail.branchId,
                name: packageDetail.branchName || "Saved branch",
              }
            : null,
        );
        const nextState: ProcedurePackageFormValues = packageDetail
          ? {
              name: packageDetail.name,
              code: packageDetail.code,
              branchId: packageDetail.branchId,
              description: packageDetail.description ?? "",
              selectedProcIds: packageDetail.procedures.map(
                (procedure) => procedure.procedureId,
              ),
              roomCharges: String(packageDetail.roomCharges ?? 0),
              packagePrice: String(packageDetail.packagePrice ?? ""),
              gstPercent: String(packageDetail.gstPercent ?? 0),
              validity: String(packageDetail.validity ?? 30),
              medications: [{ name: "", qty: "" }],
            }
          : {
              // A new package opens with nothing chosen — no branch and no
              // procedures — so nothing is saved by default (28-10-2026).
              ...emptyProcedurePackageFormValues,
              // Carried from the field this screen was opened out of, so the
              // name is not asked for twice.
              name: initialName?.trim() || emptyProcedurePackageFormValues.name,
              code: `PKG-${String(proceduresResponse.data.length + 1).padStart(3, "0")}`,
            };

        setInitialState(nextState);
        reset(nextState);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load package form",
        );
        navigateTo("/procedure-master/packages", { replace: true });
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadPageData();

    return () => {
      cancelled = true;
    };
  }, [id, initialName, navigateTo, reset]);

  /*
   * The procedures a package can include are the Procedure services of the
   * Services catalogue (Medical Masters -> Services), as it lists them for the
   * package's branch: active ones offered at that branch or at all branches.
   * The list followed no branch before, so a branch-only service such as one
   * offered at another clinic could be packaged here. Reloaded when the
   * package's branch changes; procedures already in the package stay listed
   * so editing never silently drops one.
   */
  const packageBranchId = form.branchId;
  useEffect(() => {
    if (loading || !packageBranchId) {
      return;
    }
    let cancelled = false;
    const loadBranchProcedures = async () => {
      try {
        const options: ProcedureOption[] = [];
        let page = 1;
        let totalPages = 1;
        while (page <= totalPages && page <= 20) {
          const response = await procedureCatalogService.listProcedures(
            { status: "Active", branchId: packageBranchId },
            { page, pageSize: 100 },
            { field: "name", direction: "ASC" },
          );
          options.push(
            ...response.data.map((procedure) => ({
              id: procedure.id,
              name: procedure.name,
              code: procedure.code,
              category: procedure.category,
              departmentName: procedure.departmentName,
              baseCost: procedure.baseCost,
              totalCost: procedure.totalCost,
              isActive: procedure.isActive,
            })),
          );
          totalPages = response.meta?.totalPages ?? 1;
          page += 1;
        }
        if (cancelled) return;
        setProcedures((current) => {
          const selected = new Set(getValues("selectedProcIds"));
          const listed = new Set(options.map((option) => option.id));
          const keep = current.filter(
            (procedure) => selected.has(procedure.id) && !listed.has(procedure.id),
          );
          return [...options, ...keep];
        });
      } catch (error) {
        if (!cancelled) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Could not load the procedure services for this branch",
          );
        }
      }
    };
    void loadBranchProcedures();
    return () => {
      cancelled = true;
    };
  }, [getValues, loading, packageBranchId, procedureReloadKey]);

  const selectedProcedures = useMemo(
    () =>
      procedures.filter((procedure) =>
        form.selectedProcIds.includes(procedure.id),
      ),
    [form.selectedProcIds, procedures],
  );

  const individualTotal = useMemo(
    () => calculateProcedurePackageIndividualTotal(selectedProcedures),
    [selectedProcedures],
  );

  // A package is charged at its package price alone — no room charges, no
  // GST. The services' own total is display-only.
  const pricing = calculateProcedurePackagePricing({
    individualTotal,
    roomCharges: 0,
    packagePrice: form.packagePrice,
    gstPercent: 0,
  });

  const updateField = useCallback(
    <T extends keyof ProcedurePackageFormValues>(
      field: T,
      value: ProcedurePackageFormValues[T],
    ) => {
      setValue(
        field as Path<ProcedurePackageFormValues>,
        value as PathValue<ProcedurePackageFormValues, Path<ProcedurePackageFormValues>>,
        {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
        },
      );
    },
    [setValue],
  );

  const toggleProc = useCallback((procId: string) => {
    const selectedProcIds = form.selectedProcIds.includes(procId)
      ? form.selectedProcIds.filter((selectedId) => selectedId !== procId)
      : [...form.selectedProcIds, procId];
    updateField("selectedProcIds", selectedProcIds);
  }, [form.selectedProcIds, updateField]);

  const handleReset = useCallback(() => {
    reset(initialState);
  }, [initialState, reset]);

  const onSubmit = async (values: ProcedurePackageFormValues) => {
    try {
      // Room charges and GST are no longer asked for, so they are saved as
      // zero — an edited package drops any it was saved with before.
      const payload = toProcedurePackagePayload({
        ...values,
        roomCharges: "0",
        gstPercent: "0",
      });

      const saved =
        isEditing && id
          ? await procedurePackagesService.updatePackage(id, payload)
          : await procedurePackagesService.createPackage(payload);

      toast.success(isEditing ? "Package updated!" : "Package created!", {
        description:
          otherBranchSaveNotice(
            values.branchId,
            activeBranch?.id,
            branchOptions,
          ) ?? undefined,
      });
      if (!isEditing && onCreated) {
        onCreated(saved.id);
        return;
      }
      navigateTo(`/procedure-master/packages/${saved.id}`, { replace: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save package";
      mapProcedurePackageServerError(message, (field, issue) => {
        if (field === "root") {
          setError("root", issue);
          return;
        }
        setError(field, issue);
      });
      toast.error(message);
    }
  };

  if (loading) {
    return <ProcedurePageSkeleton variant="form" />;
  }

  return (
    <>
      <PageHeader
        title={isEditing ? "Edit Package" : "New Package"}
        breadcrumbs={[
          {
            label: "Procedure Master",
            onClick: () => navigateTo("/procedure-master/packages"),
          },
          {
            label: "Packages",
            onClick: () => navigateTo("/procedure-master/packages"),
          },
          { label: isEditing ? `Edit ${id}` : "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
          },
          {
            label: isEditing ? "Update" : "Create Package",
            icon: Save,
            onClick: () => void handleSubmit(onSubmit)(),
            variant: "primary",
            disabled: isSubmitting,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden"
        >
          {errors.root?.message ? (
            <div className="px-4 md:px-6 py-3 text-sm text-red-600 border-b border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900/60">
              {errors.root.message}
            </div>
          ) : null}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Package name, code, and branch.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Package Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    {...register("name")}
                    placeholder="e.g. Cataract Surgery Package"
                  />
                  {errors.name?.message ? (
                    <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Code
                  </Label>
                  <Input
                    {...register("code")}
                    onChange={(e) =>
                      updateField("code", e.target.value.toUpperCase())
                    }
                    placeholder="PKG-XXX"
                  />
                  {errors.code?.message ? (
                    <p className="mt-1 text-xs text-red-500">{errors.code.message}</p>
                  ) : null}
                </div>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Branch <span className="text-red-500">*</span>
                </Label>
                <Controller
                  control={control}
                  name="branchId"
                  render={({ field }) => (
                    <Select
                      // Controlled from the start, so the placeholder shows until
                      // a branch is chosen.
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select branch">
                          {branchOptions.find((branch) => branch.id === field.value)?.name}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {branchOptions.map((branch) => (
                          <SelectItem key={branch.id} value={branch.id}>
                            {branch.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                {errors.branchId?.message ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.branchId.message}
                  </p>
                ) : null}
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Description
                </Label>
                <Textarea
                  {...register("description")}
                  placeholder="Describe what's included in this package..."
                  rows={3}
                />
              </div>
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  Included Procedures
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Procedure services from the Services catalogue offered at this
                  package&apos;s branch.
                </p>
              </div>
              {canCreateProcedure ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!form.branchId}
                  onClick={() => setIsCreateProcedureOpen(true)}
                  className="gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </Button>
              ) : null}
            </div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {procedures.length === 0 ? (
                <p className="px-3 py-4 text-xs text-gray-500 dark:text-zinc-400">
                  {canCreateProcedure
                    ? "No procedure services at this branch yet. Use Add to create one."
                    : "No procedure services at this branch yet."}
                </p>
              ) : null}
              {procedures.map((procedure) => {
                const isSelected = form.selectedProcIds.includes(procedure.id);
                return (
                  <div
                    key={procedure.id}
                    className={`flex items-center justify-between px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0 cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-[var(--brand-primary)]/5"
                        : "hover:bg-gray-50 dark:hover:bg-zinc-900"
                    }`}
                    onClick={() => toggleProc(procedure.id)}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-4 h-4 rounded border-2 flex items-center justify-center ${
                          isSelected
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]"
                            : "border-gray-300 dark:border-zinc-600"
                        }`}
                      >
                        {isSelected && (
                          <svg
                            viewBox="0 0 12 12"
                            className="w-2.5 h-2.5 text-white"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                          >
                            <path d="M2 6l3 3 5-5" />
                          </svg>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p
                          className="text-xs text-gray-900 dark:text-white truncate"
                          style={{ fontWeight: 500 }}
                        >
                          {procedure.name}
                        </p>
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                          {procedure.code} · {procedure.category} ·{" "}
                          {procedure.departmentName}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs text-gray-500 dark:text-zinc-400 shrink-0 ml-3">
                      {formatCurrency(procedure.totalCost ?? procedure.baseCost)}
                    </span>
                  </div>
                );
              })}
            </div>
            {form.selectedProcIds.length > 0 && (
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-2">
                {form.selectedProcIds.length} procedure
                {form.selectedProcIds.length > 1 ? "s" : ""} selected
              </p>
            )}
            {errors.selectedProcIds?.message ? (
              <p className="text-xs text-red-500 mt-2">
                {errors.selectedProcIds.message}
              </p>
            ) : null}
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Pricing
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                The patient pays the package price. The services&apos; own
                prices are shown for comparison only.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Package Price (INR) <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.packagePrice}
                    onChange={(e) =>
                      updateField("packagePrice", e.target.value)
                    }
                    placeholder="0"
                  />
                  {errors.packagePrice?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.packagePrice.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Validity (days)
                  </Label>
                  <Input
                    type="number"
                    min={1}
                    value={form.validity}
                    onChange={(e) => updateField("validity", e.target.value)}
                    placeholder="30"
                  />
                  {errors.validity?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.validity.message}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                      The minimum number of days the package is used over.
                    </p>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                <div className="space-y-2">
                  {/* What the services would cost one by one — shown for
                      comparison, struck through, and never charged. */}
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      Individual services total
                    </span>
                    <span className="flex items-baseline gap-2">
                      {pricing.savings > 0 ? (
                        <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          You save {formatCurrency(pricing.savings)}
                        </span>
                      ) : null}
                      <span
                        className="text-sm text-gray-400 dark:text-zinc-500 line-through"
                        data-testid="package-individual-total"
                      >
                        {formatCurrency(pricing.individualTotal)}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-gray-200 dark:border-zinc-700 pt-2">
                    <span
                      className="text-xs text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Final price
                    </span>
                    <span
                      className="text-sm"
                      style={{ fontWeight: 700, color: "var(--brand-primary)" }}
                      data-testid="package-final-price"
                    >
                      {formatCurrency(pricing.finalPrice)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {isSubmitting && (
            <div className="px-4 py-3 text-sm text-gray-500 dark:text-zinc-400">
              Saving package...
            </div>
          )}
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </div>
      <QuickCreateProcedureDialog
        open={isCreateProcedureOpen}
        onOpenChange={setIsCreateProcedureOpen}
        branchId={form.branchId || null}
        departmentId=""
        onCreated={(saved) => {
          // Reload the branch's procedures and tick the new one.
          setProcedureReloadKey((key) => key + 1);
          if (!getValues("selectedProcIds").includes(saved.id)) {
            updateField("selectedProcIds", [
              ...getValues("selectedProcIds"),
              saved.id,
            ]);
          }
        }}
      />
    </>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Edit,
  Eye,
  Loader2,
  MoreHorizontal,
  Plus,
  Save,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import {
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import type { MedicalMasterStatusFilter } from "@/components/tenant/features/medical-masters/medical-masters.helpers";
import {
  insuranceMastersService,
  type InsuranceProviderItem,
  type TpaItem,
} from "@/services/insurance-masters.service";
import { branchesService, type BranchItem } from "@/services/branches.service";

const MANAGE_PERMISSION = "tenant:insurance.sla-rule:update";

const TRANSACTION_TYPES = [
  "ELIGIBILITY",
  "PRE_AUTHORIZATION",
  "DISCHARGE_AUTHORIZATION",
  "CASHLESS_CLAIM",
  "REIMBURSEMENT_CLAIM",
  "QUERY",
] as const;

const TRANSACTION_TYPE_LABELS: Record<(typeof TRANSACTION_TYPES)[number], string> = {
  ELIGIBILITY: "Eligibility",
  PRE_AUTHORIZATION: "Pre-Authorization",
  DISCHARGE_AUTHORIZATION: "Discharge Authorization",
  CASHLESS_CLAIM: "Cashless Claim",
  REIMBURSEMENT_CLAIM: "Reimbursement Claim",
  QUERY: "Query",
};

type StatusValue = "Active" | "Inactive";

type SlaRuleRow = {
  id: string;
  branchId: string;
  branchName: string;
  insurerId: string;
  insurerName: string;
  tpaId: string;
  tpaName: string;
  transactionType: (typeof TRANSACTION_TYPES)[number];
  turnaroundHours: number;
  effectiveFrom: string;
  effectiveTo: string;
  status: StatusValue;
  createdAt: string;
  updatedAt: string;
};

const formSchema = z.object({
  branchId: z.string().trim().min(1, "Branch is required"),
  insurerId: z.string().trim().optional().or(z.literal("")),
  tpaId: z.string().trim().optional().or(z.literal("")),
  transactionType: z.enum(TRANSACTION_TYPES),
  turnaroundHours: z
    .string()
    .trim()
    .min(1, "Turnaround hours is required")
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, "Must be more than 0"),
  effectiveFrom: z.string().trim().optional().or(z.literal("")),
  effectiveTo: z.string().trim().optional().or(z.literal("")),
  status: z.enum(["Active", "Inactive"]),
});

type FormValues = z.infer<typeof formSchema>;

const emptyValues: FormValues = {
  branchId: "",
  insurerId: "",
  tpaId: "",
  transactionType: "PRE_AUTHORIZATION",
  turnaroundHours: "",
  effectiveFrom: "",
  effectiveTo: "",
  status: "Active",
};

function mapRow(item: {
  id: string;
  branchId: string;
  branchName?: string | null;
  insurerId?: string | null;
  insurerName?: string | null;
  tpaId?: string | null;
  tpaName?: string | null;
  transactionType: string;
  turnaroundHours: number;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}): SlaRuleRow {
  return {
    id: item.id,
    branchId: item.branchId,
    branchName: item.branchName ?? "—",
    insurerId: item.insurerId ?? "",
    insurerName: item.insurerName ?? "Any Insurer",
    tpaId: item.tpaId ?? "",
    tpaName: item.tpaName ?? "Any TPA",
    transactionType: item.transactionType as (typeof TRANSACTION_TYPES)[number],
    turnaroundHours: item.turnaroundHours,
    effectiveFrom: item.effectiveFrom ?? "—",
    effectiveTo: item.effectiveTo ?? "—",
    status: item.isActive ? "Active" : "Inactive",
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(row: SlaRuleRow): FormValues {
  return {
    branchId: row.branchId,
    insurerId: row.insurerId,
    tpaId: row.tpaId,
    transactionType: row.transactionType,
    turnaroundHours: String(row.turnaroundHours),
    effectiveFrom: row.effectiveFrom === "—" ? "" : row.effectiveFrom,
    effectiveTo: row.effectiveTo === "—" ? "" : row.effectiveTo,
    status: row.status,
  };
}

export function SlaRulesPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const clinicBranches = useMemo(
    () =>
      branches.filter(
        (branch) =>
          branch.isActive &&
          (branch.type === "clinic" || branch.type === "branch"),
      ),
    [branches],
  );
  const [insurers, setInsurers] = useState<InsuranceProviderItem[]>([]);
  const [tpas, setTpas] = useState<TpaItem[]>([]);

  const [rows, setRows] = useState<SlaRuleRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<MedicalMasterStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<SlaRuleRow | null>(null);
  const [viewRow, setViewRow] = useState<SlaRuleRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: emptyValues,
  });
  const selectedBranchId = watch("branchId");

  useEffect(() => {
    void branchesService
      .listBranches({}, { page: 1, pageSize: 500 })
      .then((response) => setBranches(response.data))
      .catch(() => toast.error("Failed to load branches"));
  }, []);

  useEffect(() => {
    void insuranceMastersService
      .lookupActiveInsuranceProviders(200)
      .then(setInsurers)
      .catch(() => toast.error("Failed to load insurance providers"));
  }, []);

  useEffect(() => {
    void insuranceMastersService
      .lookupActiveTpas(200)
      .then(setTpas)
      .catch(() => toast.error("Failed to load TPAs"));
  }, []);

  useEffect(() => {
    if (isDialogOpen && editingRow === null && !selectedBranchId && activeBranch?.id) {
      const match = clinicBranches.find((branch) => branch.id === activeBranch.id);
      if (match) {
        setValue("branchId", match.id, { shouldValidate: true });
      }
    }
  }, [activeBranch?.id, clinicBranches, editingRow, isDialogOpen, selectedBranchId, setValue]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listInsuranceSlaRules({
        status: statusFilter,
        page: currentPage,
        pageSize,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load SLA rules",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, statusFilter]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openAdd = () => {
    setEditingRow(null);
    reset(emptyValues);
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: SlaRuleRow) => {
      if (!canManage) return;
      setEditingRow(row);
      reset(mapRowToFormValues(row));
      setIsDialogOpen(true);
    },
    [canManage, reset],
  );

  const handleDelete = useCallback(async (row: SlaRuleRow) => {
    if (!canManage) return;
    const confirmed = await confirmAction({
      title: `Delete SLA rule ${TRANSACTION_TYPE_LABELS[row.transactionType]} (${row.insurerName} · ${row.tpaName})?`,
      description: "The SLA rule is permanently removed. This cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting SLA rule...");
    try {
      await insuranceMastersService.deleteInsuranceSlaRule(row.id);
      toast.success("SLA rule deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete SLA rule",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, viewRow?.id]);

  const handleSave = async (values: FormValues) => {
    const payload = {
      branchId: values.branchId,
      insurerId: values.insurerId?.trim() || undefined,
      tpaId: values.tpaId?.trim() || undefined,
      transactionType: values.transactionType,
      turnaroundHours: Number(values.turnaroundHours),
      effectiveFrom: values.effectiveFrom?.trim() || undefined,
      effectiveTo: values.effectiveTo?.trim() || undefined,
      isActive: values.status === "Active",
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating SLA rule..." : "Creating SLA rule...",
    );

    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updateInsuranceSlaRule(editingRow.id, payload);
      } else {
        await insuranceMastersService.createInsuranceSlaRule(payload);
      }
      toast.success(
        editingRow ? "SLA rule updated successfully" : "SLA rule created successfully",
        { id: loadingToast },
      );
      setIsDialogOpen(false);
      setEditingRow(null);
      reset(emptyValues);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save SLA rule",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<SlaRuleRow>[] = useMemo(
    () => [
      {
        accessorKey: "transactionType",
        header: "Transaction Type",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {TRANSACTION_TYPE_LABELS[row.original.transactionType]}
          </span>
        ),
      },
      {
        accessorKey: "insurerName",
        header: "Scope",
        enableSorting: false,
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {row.original.insurerName}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.tpaName}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "branchName",
        header: "Branch",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.branchName}
          </span>
        ),
      },
      {
        accessorKey: "turnaroundHours",
        header: "TAT",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.turnaroundHours}h
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 ${
              row.original.status === "Active"
                ? "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900"
                : "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700"
            }`}
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => setViewRow(row.original)}>
                <Eye className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canManage && (
                <DropdownMenuItem onClick={() => openEdit(row.original)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {canManage && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => void handleDelete(row.original)}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [canManage, handleDelete, openEdit],
  );

  return (
    <>
      <PageHeader
        title="SLA / TAT Rules"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "SLA / TAT Rules" }]}
        actions={
          canManage
            ? [
                {
                  label: "Add Rule",
                  icon: Plus,
                  onClick: openAdd,
                  variant: "primary" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col lg:flex-row gap-3">
              <Select
                value={statusFilter}
                onValueChange={(value) =>
                  setStatusFilter(value as MedicalMasterStatusFilter)
                }
              >
                <SelectTrigger className="h-9 text-sm w-full lg:w-[160px]">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </Card>
        }
      />

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={rows}
          onRowClick={(row) => setViewRow(row)}
          loading={loading}
          loadingText="Refreshing SLA rules..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          emptyState={
            <div className="text-center py-12">
              <Timer className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No SLA rules found</p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} rules
            </div>
          }
        />
      </div>

      {isDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setIsDialogOpen(false)}
          />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                {editingRow ? "Edit SLA Rule" : "Add SLA Rule"}
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setIsDialogOpen(false)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={handleSubmit(handleSave)}>
              <div className="px-6 py-4 space-y-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Branch *
                  </Label>
                  <Controller
                    control={control}
                    name="branchId"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select branch" />
                        </SelectTrigger>
                        <SelectContent>
                          {clinicBranches.map((branch) => (
                            <SelectItem key={branch.id} value={branch.id}>
                              {branch.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.branchId?.message && (
                    <p className="mt-1 text-xs text-red-500">{errors.branchId.message}</p>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Transaction Type *
                  </Label>
                  <Controller
                    control={control}
                    name="transactionType"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {TRANSACTION_TYPES.map((type) => (
                            <SelectItem key={type} value={type}>
                              {TRANSACTION_TYPE_LABELS[type]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Insurer (optional)
                    </Label>
                    <Controller
                      control={control}
                      name="insurerId"
                      render={({ field }) => (
                        <Select
                          value={field.value || "any"}
                          onValueChange={(value) => field.onChange(value === "any" ? "" : value)}
                        >
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue placeholder="Any Insurer" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="any">Any Insurer</SelectItem>
                            {insurers.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      TPA (optional)
                    </Label>
                    <Controller
                      control={control}
                      name="tpaId"
                      render={({ field }) => (
                        <Select
                          value={field.value || "any"}
                          onValueChange={(value) => field.onChange(value === "any" ? "" : value)}
                        >
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue placeholder="Any TPA" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="any">Any TPA</SelectItem>
                            {tpas.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Turnaround Hours *
                    </Label>
                    <Input
                      type="number"
                      {...register("turnaroundHours")}
                      className="h-9 text-sm"
                      placeholder="24"
                    />
                    {errors.turnaroundHours?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.turnaroundHours.message}</p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Status
                    </Label>
                    <Controller
                      control={control}
                      name="status"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Active">Active</SelectItem>
                            <SelectItem value="Inactive">Inactive</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Effective From
                    </Label>
                    <input
                      type="date"
                      {...register("effectiveFrom")}
                      className="h-9 w-full text-sm rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Effective To
                    </Label>
                    <input
                      type="date"
                      {...register("effectiveTo")}
                      className="h-9 w-full text-sm rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3"
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4 mr-1.5" />
                  )}
                  {editingRow ? "Update" : "Create"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setViewRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="min-w-0">
                <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                  {TRANSACTION_TYPE_LABELS[viewRow.transactionType]}
                </h2>
                <span className="text-xs text-white/85">
                  {viewRow.insurerName} · {viewRow.tpaName}
                </span>
              </div>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setViewRow(null)}
              >
                <X />
              </button>
            </div>
            <div className="px-6 py-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: "Branch", value: viewRow.branchName },
                  { label: "Status", value: viewRow.status },
                  { label: "Turnaround", value: `${viewRow.turnaroundHours} hours` },
                  { label: "Effective From", value: viewRow.effectiveFrom },
                  { label: "Effective To", value: viewRow.effectiveTo },
                  { label: "Updated", value: viewRow.updatedAt },
                ].map((item) => (
                  <div key={item.label}>
                    <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                      {item.label}
                    </span>
                    <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canManage && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setViewRow(null);
                    openEdit(viewRow);
                  }}
                >
                  <Edit className="w-4 h-4 mr-1.5" />
                  Edit
                </Button>
              )}
              <Button variant="outline" onClick={() => setViewRow(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

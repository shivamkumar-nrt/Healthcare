"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  MoreHorizontal,
  Plus,
  Save,
  Scale,
  Trash2,
  X,
  Zap,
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
import { Textarea } from "@/components/ui/textarea";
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
import {
  insuranceMastersService,
  type ClaimSettlementItem,
  type PaymentReconciliationStatusFilter,
} from "@/services/insurance-masters.service";

const MANAGE_PERMISSION = "tenant:insurance.reconciliation:update";
const CREATE_PERMISSION = "tenant:insurance.reconciliation:create";

type ReconciliationStatus =
  | "PENDING"
  | "RECONCILED"
  | "SHORT_SETTLEMENT"
  | "EXCESS_SETTLEMENT"
  | "DISPUTED";

const STATUS_LABELS: Record<ReconciliationStatus, string> = {
  PENDING: "Pending",
  RECONCILED: "Reconciled",
  SHORT_SETTLEMENT: "Short Settlement",
  EXCESS_SETTLEMENT: "Excess Settlement",
  DISPUTED: "Disputed",
};

const STATUS_CLASSES: Record<ReconciliationStatus, string> = {
  PENDING: "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700",
  RECONCILED: "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900",
  SHORT_SETTLEMENT: "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900",
  EXCESS_SETTLEMENT: "bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900",
  DISPUTED: "bg-red-500/10 text-red-600 border-red-200 dark:border-red-900",
};

type ReconciliationRow = {
  id: string;
  branchName: string;
  settlementId: string;
  settlementNumber: string | null;
  claimReference: string | null;
  patientName: string | null;
  insurerName: string | null;
  reconciliationNumber: string;
  expectedAmount: number;
  receivedAmount: number | null;
  variance: number | null;
  bankReference: string | null;
  reconciliationDate: string | null;
  status: ReconciliationStatus;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
};

const createFormSchema = z.object({
  settlementId: z.string().trim().min(1, "A settled settlement is required"),
});
type CreateFormValues = z.infer<typeof createFormSchema>;

const reconcileFormSchema = z.object({
  receivedAmount: z
    .string()
    .trim()
    .min(1, "Received amount is required")
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, "Must be 0 or more"),
  bankReference: z.string().trim().min(1, "Bank reference is required").max(100),
  reconciliationDate: z.string().trim().min(1, "Date is required"),
  remarks: z.string().trim().max(2000).optional().or(z.literal("")),
});
type ReconcileFormValues = z.infer<typeof reconcileFormSchema>;

const disputeFormSchema = z.object({
  remarks: z.string().trim().min(1, "Remarks are required").max(2000),
});
type DisputeFormValues = z.infer<typeof disputeFormSchema>;

function mapRow(item: {
  id: string;
  branchName?: string | null;
  settlementId: string;
  settlementNumber?: string | null;
  claimReference?: string | null;
  patientName?: string | null;
  insurerName?: string | null;
  reconciliationNumber: string;
  expectedAmount: number;
  receivedAmount?: number | null;
  variance?: number | null;
  bankReference?: string | null;
  reconciliationDate?: string | null;
  status: string;
  remarks?: string | null;
  createdAt: string;
  updatedAt: string;
}): ReconciliationRow {
  return {
    id: item.id,
    branchName: item.branchName ?? "—",
    settlementId: item.settlementId,
    settlementNumber: item.settlementNumber ?? null,
    claimReference: item.claimReference ?? null,
    patientName: item.patientName ?? null,
    insurerName: item.insurerName ?? null,
    reconciliationNumber: item.reconciliationNumber,
    expectedAmount: item.expectedAmount,
    receivedAmount: item.receivedAmount ?? null,
    variance: item.variance ?? null,
    bankReference: item.bankReference ?? null,
    reconciliationDate: item.reconciliationDate ?? null,
    status: (item.status as ReconciliationStatus) ?? "PENDING",
    remarks: item.remarks ?? null,
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function formatCurrency(value: number | null) {
  return value !== null ? `₹${value.toLocaleString("en-IN")}` : "—";
}

export function ReconciliationsPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);

  const [settlements, setSettlements] = useState<ClaimSettlementItem[]>([]);

  const [rows, setRows] = useState<ReconciliationRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<PaymentReconciliationStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [viewRow, setViewRow] = useState<ReconciliationRow | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [reconcileRow, setReconcileRow] = useState<ReconciliationRow | null>(null);
  const [disputeRow, setDisputeRow] = useState<ReconciliationRow | null>(null);

  const createForm = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: { settlementId: "" },
  });
  const reconcileForm = useForm<ReconcileFormValues>({
    resolver: zodResolver(reconcileFormSchema),
    defaultValues: {
      receivedAmount: "",
      bankReference: "",
      reconciliationDate: new Date().toISOString().slice(0, 10),
      remarks: "",
    },
  });
  const disputeForm = useForm<DisputeFormValues>({
    resolver: zodResolver(disputeFormSchema),
    defaultValues: { remarks: "" },
  });

  useEffect(() => {
    void insuranceMastersService
      .lookupSettledSettlements(200)
      .then(setSettlements)
      .catch(() => toast.error("Failed to load settled settlements"));
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listPaymentReconciliations({
        status: statusFilter,
        page: currentPage,
        pageSize,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load reconciliation records",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, statusFilter]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openCreate = () => {
    createForm.reset({ settlementId: "" });
    setIsCreateOpen(true);
  };

  const handleCreate = async (values: CreateFormValues) => {
    if (!activeBranch?.id) {
      toast.error("Select an active branch before creating a reconciliation record.");
      return;
    }
    const loadingToast = toast.loading("Creating reconciliation record...");
    try {
      setSaving(true);
      await insuranceMastersService.createPaymentReconciliation({
        branchId: activeBranch.id,
        settlementId: values.settlementId,
      });
      toast.success("Reconciliation record created successfully", { id: loadingToast });
      setIsCreateOpen(false);
      createForm.reset({ settlementId: "" });
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to create reconciliation record",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = useCallback(async (row: ReconciliationRow) => {
    if (!canManage || row.status !== "PENDING") return;
    const confirmed = await confirmAction({
      title: `Delete reconciliation record ${row.reconciliationNumber}?`,
      description: "The reconciliation record is permanently removed. This cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting reconciliation record...");
    try {
      await insuranceMastersService.deletePaymentReconciliation(row.id);
      toast.success("Reconciliation record deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete record",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, viewRow?.id]);

  const openReconcile = useCallback(
    (row: ReconciliationRow) => {
      if (!canManage || row.status !== "PENDING") return;
      setReconcileRow(row);
      reconcileForm.reset({
        receivedAmount: String(row.expectedAmount),
        bankReference: "",
        reconciliationDate: new Date().toISOString().slice(0, 10),
        remarks: "",
      });
    },
    [canManage, reconcileForm],
  );

  const handleReconcile = async (values: ReconcileFormValues) => {
    if (!reconcileRow) return;
    const loadingToast = toast.loading("Recording bank receipt...");
    try {
      setSaving(true);
      await insuranceMastersService.reconcilePayment(reconcileRow.id, {
        receivedAmount: Number(values.receivedAmount),
        bankReference: values.bankReference.trim(),
        reconciliationDate: values.reconciliationDate,
        remarks: values.remarks?.trim() || undefined,
      });
      toast.success("Reconciliation recorded successfully", { id: loadingToast });
      setReconcileRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record reconciliation",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAutoReconcile = useCallback(
    async (item: ReconciliationRow) => {
      if (!canManage || !item.settlementId) return;
      const loadingToast = toast.loading("Auto-matching remittance with bank books...");
      try {
        await insuranceMastersService.autoReconcilePaymentFromSettlement(item.settlementId);
        toast.success("Payment reconciled! Bank transaction ledger matched.", {
          id: loadingToast,
        });
        if (viewRow?.id === item.id) setViewRow(null);
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to auto-reconcile",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows, viewRow?.id],
  );

  const openDispute = useCallback(
    (row: ReconciliationRow) => {
      if (
        !canManage ||
        (row.status !== "RECONCILED" &&
          row.status !== "SHORT_SETTLEMENT" &&
          row.status !== "EXCESS_SETTLEMENT")
      )
        return;
      setDisputeRow(row);
      disputeForm.reset({ remarks: "" });
    },
    [canManage, disputeForm],
  );

  const handleDispute = async (values: DisputeFormValues) => {
    if (!disputeRow) return;
    const loadingToast = toast.loading("Raising dispute...");
    try {
      setSaving(true);
      await insuranceMastersService.disputePaymentReconciliation(disputeRow.id, {
        remarks: values.remarks.trim(),
      });
      toast.success("Dispute raised", { id: loadingToast });
      setDisputeRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to raise dispute",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<ReconciliationRow>[] = useMemo(
    () => [
      {
        accessorKey: "reconciliationNumber",
        header: "Reconciliation",
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {row.original.reconciliationNumber}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.settlementNumber ?? "—"} · {row.original.claimReference ?? "—"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "patientName",
        header: "Patient",
        enableSorting: false,
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {row.original.patientName ?? "—"}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.insurerName ?? "—"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "expectedAmount",
        header: "Expected",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {formatCurrency(row.original.expectedAmount)}
          </span>
        ),
      },
      {
        accessorKey: "receivedAmount",
        header: "Received",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {formatCurrency(row.original.receivedAmount)}
          </span>
        ),
      },
      {
        accessorKey: "variance",
        header: "Variance",
        cell: ({ row }) => {
          const variance = row.original.variance;
          return (
            <span
              className={`text-sm ${
                variance === null
                  ? "text-gray-700 dark:text-zinc-300"
                  : variance === 0
                    ? "text-green-600"
                    : variance < 0
                      ? "text-amber-600"
                      : "text-blue-600"
              }`}
            >
              {formatCurrency(variance)}
            </span>
          );
        },
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const isVings =
            row.original.bankReference?.startsWith("VINGS-") ||
            row.original.remarks?.includes("VINGS");
          return (
            <div className="flex items-center gap-1.5 flex-wrap">
              <Badge
                variant="outline"
                className={`text-[0.625rem] px-1.5 py-0 ${STATUS_CLASSES[row.original.status]}`}
              >
                {STATUS_LABELS[row.original.status]}
              </Badge>
              {isVings && (
                <span className="inline-flex items-center text-[0.625rem] px-1.5 py-0 rounded border font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800">
                  VINGS
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={() => setViewRow(item)}>
                  <Eye className="w-4 h-4 mr-2" />
                  View Details
                </DropdownMenuItem>
                {canManage && item.status === "PENDING" && (
                  <DropdownMenuItem onClick={() => void handleQuickAutoReconcile(item)}>
                    <Zap className="w-4 h-4 mr-2 text-emerald-500" />
                    Auto-Match Bank Remittance
                  </DropdownMenuItem>
                )}
                {canManage && item.status === "PENDING" && (
                  <DropdownMenuItem onClick={() => openReconcile(item)}>
                    <CheckCircle2 className="w-4 h-4 mr-2" />
                    Manual Reconcile
                  </DropdownMenuItem>
                )}
                {canManage &&
                  ["RECONCILED", "SHORT_SETTLEMENT", "EXCESS_SETTLEMENT"].includes(item.status) && (
                    <DropdownMenuItem onClick={() => openDispute(item)}>
                      <AlertTriangle className="w-4 h-4 mr-2" />
                      Raise Dispute
                    </DropdownMenuItem>
                  )}
                {canManage && item.status === "PENDING" && (
                  <DropdownMenuItem
                    className="text-red-600 dark:text-red-400"
                    onClick={() => void handleDelete(item)}
                  >
                    <Trash2 className="w-4 h-4 mr-2" />
                    Delete
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canManage, handleDelete, handleQuickAutoReconcile, openDispute, openReconcile],
  );

  return (
    <>
      <PageHeader
        title="Reconciliation"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "Reconciliation" }]}
        actions={
          canCreate
            ? [
                {
                  label: "New Reconciliation",
                  icon: Plus,
                  onClick: openCreate,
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
                  setStatusFilter(value as PaymentReconciliationStatusFilter)
                }
              >
                <SelectTrigger className="h-9 text-sm w-full lg:w-[200px]">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  {(Object.keys(STATUS_LABELS) as ReconciliationStatus[]).map((status) => (
                    <SelectItem key={status} value={status}>
                      {STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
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
          loadingText="Refreshing reconciliation records..."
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
              <Scale className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No reconciliation records found</p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} records
            </div>
          }
        />
      </div>

      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setIsCreateOpen(false)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                New Reconciliation
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setIsCreateOpen(false)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={createForm.handleSubmit(handleCreate)}>
              <div className="px-6 py-4 space-y-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Settled Settlement *
                  </Label>
                  <Controller
                    control={createForm.control}
                    name="settlementId"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select a settled settlement" />
                        </SelectTrigger>
                        <SelectContent>
                          {settlements.map((settlement) => (
                            <SelectItem key={settlement.id} value={settlement.id}>
                              {settlement.settlementNumber} · {settlement.patientName ?? "—"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {createForm.formState.errors.settlementId?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.settlementId.message}
                    </p>
                  )}
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                    Only settlements already marked Settled are shown.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>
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
                  Create
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reconcileRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setReconcileRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Record Bank Receipt
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setReconcileRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={reconcileForm.handleSubmit(handleReconcile)}>
              <div className="px-6 py-4 space-y-4">
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {reconcileRow.reconciliationNumber} · Expected {formatCurrency(reconcileRow.expectedAmount)}
                </p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Received Amount *
                  </Label>
                  <Input
                    type="number"
                    {...reconcileForm.register("receivedAmount")}
                    className="h-9 text-sm"
                  />
                  {reconcileForm.formState.errors.receivedAmount?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {reconcileForm.formState.errors.receivedAmount.message}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Bank Reference *
                    </Label>
                    <Input
                      {...reconcileForm.register("bankReference")}
                      className="h-9 text-sm"
                      placeholder="e.g. HDFC-TXN-00991122"
                    />
                    {reconcileForm.formState.errors.bankReference?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {reconcileForm.formState.errors.bankReference.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Date *
                    </Label>
                    <input
                      type="date"
                      {...reconcileForm.register("reconciliationDate")}
                      className="h-9 w-full text-sm rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3"
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Remarks
                  </Label>
                  <Textarea
                    {...reconcileForm.register("remarks")}
                    className="text-sm min-h-[70px]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setReconcileRow(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  Confirm
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {disputeRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setDisputeRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Raise Dispute
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setDisputeRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={disputeForm.handleSubmit(handleDispute)}>
              <div className="px-6 py-4 space-y-4">
                <p className="text-xs text-gray-500 dark:text-zinc-400">{disputeRow.reconciliationNumber}</p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Remarks *
                  </Label>
                  <Textarea
                    {...disputeForm.register("remarks")}
                    className="text-sm min-h-[80px]"
                    placeholder="e.g. Amount credited does not match the approved amount."
                  />
                  {disputeForm.formState.errors.remarks?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {disputeForm.formState.errors.remarks.message}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setDisputeRow(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  Confirm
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
                  {viewRow.reconciliationNumber}
                </h2>
                <span className="text-xs text-white/85">
                  {viewRow.settlementNumber ?? "—"}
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
                  { label: "Status", value: STATUS_LABELS[viewRow.status] },
                  { label: "Patient", value: viewRow.patientName ?? "—" },
                  { label: "Insurer", value: viewRow.insurerName ?? "—" },
                  { label: "Expected", value: formatCurrency(viewRow.expectedAmount) },
                  { label: "Received", value: formatCurrency(viewRow.receivedAmount) },
                  { label: "Variance", value: formatCurrency(viewRow.variance) },
                  { label: "Bank Reference", value: viewRow.bankReference ?? "—" },
                  { label: "Date", value: viewRow.reconciliationDate ?? "—" },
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
              {viewRow.remarks && (
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Remarks
                  </span>
                  <p className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">
                    {viewRow.remarks}
                  </p>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canManage && viewRow.status === "PENDING" && viewRow.settlementId && (
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => void handleQuickAutoReconcile(viewRow)}
                >
                  <Zap className="w-4 h-4 mr-1.5" />
                  Auto-Match Remittance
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

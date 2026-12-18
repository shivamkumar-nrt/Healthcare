"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  AlertTriangle,
  Ban,
  CircleDollarSign,
  Eye,
  FileText,
  Landmark,
  Loader2,
  MoreHorizontal,
  Plus,
  Save,
  Trash2,
  Wallet,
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
  type ClaimSettlementStatusFilter,
} from "@/services/insurance-masters.service";

const MANAGE_PERMISSION = "tenant:insurance.settlement:update";
const CREATE_PERMISSION = "tenant:insurance.settlement:create";

const CLAIM_TYPE_LABELS: Record<"CASHLESS_CLAIM" | "REIMBURSEMENT_CLAIM", string> = {
  CASHLESS_CLAIM: "Cashless Claim",
  REIMBURSEMENT_CLAIM: "Reimbursement Claim",
};

const PAYMENT_MODES = ["NEFT", "RTGS", "UPI", "CHEQUE", "OTHER"] as const;

type SettlementStatus =
  | "PENDING"
  | "PROCESSING"
  | "SETTLED"
  | "FAILED"
  | "DISPUTED"
  | "CANCELLED";

const STATUS_LABELS: Record<SettlementStatus, string> = {
  PENDING: "Pending",
  PROCESSING: "Processing",
  SETTLED: "Settled",
  FAILED: "Failed",
  DISPUTED: "Disputed",
  CANCELLED: "Cancelled",
};

const STATUS_CLASSES: Record<SettlementStatus, string> = {
  PENDING: "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700",
  PROCESSING: "bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900",
  SETTLED: "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900",
  FAILED: "bg-red-500/10 text-red-600 border-red-200 dark:border-red-900",
  DISPUTED: "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900",
  CANCELLED: "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700",
};

type SettlementRow = {
  id: string;
  branchName: string;
  settlementNumber: string;
  claimType: "CASHLESS_CLAIM" | "REIMBURSEMENT_CLAIM";
  claimId: string;
  claimReference: string | null;
  patientName: string | null;
  insurerName: string | null;
  claimedAmount: number;
  approvedAmount: number | null;
  deductions: number | null;
  settledAmount: number | null;
  shortfallAmount: number | null;
  paymentReference: string | null;
  paymentMode: string | null;
  settlementDate: string | null;
  status: SettlementStatus;
  remarks: string | null;
  createdAt: string;
  updatedAt: string;
};

const createFormSchema = z.object({
  claimKey: z.string().trim().min(1, "A claim is required"),
});
type CreateFormValues = z.infer<typeof createFormSchema>;

const processFormSchema = z.object({
  approvedAmount: z.string().trim().optional().or(z.literal("")),
  deductions: z.string().trim().optional().or(z.literal("")),
  remarks: z.string().trim().max(2000).optional().or(z.literal("")),
});
type ProcessFormValues = z.infer<typeof processFormSchema>;

const settleFormSchema = z.object({
  settledAmount: z
    .string()
    .trim()
    .min(1, "Settled amount is required")
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, "Must be 0 or more"),
  paymentReference: z.string().trim().min(1, "Payment reference is required").max(100),
  paymentMode: z.enum(PAYMENT_MODES),
  settlementDate: z.string().trim().min(1, "Settlement date is required"),
  remarks: z.string().trim().max(2000).optional().or(z.literal("")),
});
type SettleFormValues = z.infer<typeof settleFormSchema>;

const disputeFormSchema = z.object({
  remarks: z.string().trim().min(1, "Remarks are required").max(2000),
});
type DisputeFormValues = z.infer<typeof disputeFormSchema>;

function mapRow(item: {
  id: string;
  branchName?: string | null;
  settlementNumber: string;
  claimType: string;
  claimId: string;
  claimReference?: string | null;
  patientName?: string | null;
  insurerName?: string | null;
  claimedAmount: number;
  approvedAmount?: number | null;
  deductions?: number | null;
  settledAmount?: number | null;
  shortfallAmount?: number | null;
  paymentReference?: string | null;
  paymentMode?: string | null;
  settlementDate?: string | null;
  status: string;
  remarks?: string | null;
  createdAt: string;
  updatedAt: string;
}): SettlementRow {
  return {
    id: item.id,
    branchName: item.branchName ?? "—",
    settlementNumber: item.settlementNumber,
    claimType: item.claimType as SettlementRow["claimType"],
    claimId: item.claimId,
    claimReference: item.claimReference ?? null,
    patientName: item.patientName ?? null,
    insurerName: item.insurerName ?? null,
    claimedAmount: item.claimedAmount,
    approvedAmount: item.approvedAmount ?? null,
    deductions: item.deductions ?? null,
    settledAmount: item.settledAmount ?? null,
    shortfallAmount: item.shortfallAmount ?? null,
    paymentReference: item.paymentReference ?? null,
    paymentMode: item.paymentMode ?? null,
    settlementDate: item.settlementDate ?? null,
    status: (item.status as SettlementStatus) ?? "PENDING",
    remarks: item.remarks ?? null,
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function formatCurrency(value: number | null) {
  return value !== null ? `₹${value.toLocaleString("en-IN")}` : "—";
}

type SettleableClaim = {
  id: string;
  claimType: "CASHLESS_CLAIM" | "REIMBURSEMENT_CLAIM";
  label: string;
  claimedAmount: number;
};

export function SettlementsPage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);

  const [claims, setClaims] = useState<SettleableClaim[]>([]);

  const [rows, setRows] = useState<SettlementRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<ClaimSettlementStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [viewRow, setViewRow] = useState<SettlementRow | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [processRow, setProcessRow] = useState<SettlementRow | null>(null);
  const [settleRow, setSettleRow] = useState<SettlementRow | null>(null);
  const [disputeRow, setDisputeRow] = useState<{ row: SettlementRow; mode: "fail" | "dispute" } | null>(
    null,
  );

  const createForm = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: { claimKey: "" },
  });
  const processForm = useForm<ProcessFormValues>({
    resolver: zodResolver(processFormSchema),
    defaultValues: { approvedAmount: "", deductions: "", remarks: "" },
  });
  const settleForm = useForm<SettleFormValues>({
    resolver: zodResolver(settleFormSchema),
    defaultValues: {
      settledAmount: "",
      paymentReference: "",
      paymentMode: "NEFT",
      settlementDate: "",
      remarks: "",
    },
  });
  const disputeForm = useForm<DisputeFormValues>({
    resolver: zodResolver(disputeFormSchema),
    defaultValues: { remarks: "" },
  });

  useEffect(() => {
    void insuranceMastersService
      .lookupSettleableClaims(200)
      .then(setClaims)
      .catch(() => toast.error("Failed to load approved claims"));
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listClaimSettlements({
        status: statusFilter,
        page: currentPage,
        pageSize,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load settlements",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, statusFilter]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openCreate = () => {
    createForm.reset({ claimKey: "" });
    setIsCreateOpen(true);
  };

  const handleCreate = async (values: CreateFormValues) => {
    const [claimType, claimId] = values.claimKey.split("::");
    const selected = claims.find((c) => c.id === claimId && c.claimType === claimType);
    if (!selected || !activeBranch?.id) {
      toast.error("Select an active branch and claim before creating a settlement.");
      return;
    }
    const loadingToast = toast.loading("Creating settlement record...");
    try {
      setSaving(true);
      await insuranceMastersService.createClaimSettlement({
        branchId: activeBranch.id,
        claimType: selected.claimType,
        claimId: selected.id,
        claimedAmount: selected.claimedAmount,
      });
      toast.success("Settlement record created successfully", { id: loadingToast });
      setIsCreateOpen(false);
      createForm.reset({ claimKey: "" });
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to create settlement",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = useCallback(async (row: SettlementRow) => {
    if (!canManage || row.status !== "PENDING") return;
    const confirmed = await confirmAction({
      title: `Delete settlement ${row.settlementNumber}?`,
      description: "The settlement is permanently removed. This cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting settlement...");
    try {
      await insuranceMastersService.deleteClaimSettlement(row.id);
      toast.success("Settlement deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete settlement",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, viewRow?.id]);

  const handleCancel = useCallback(
    async (row: SettlementRow) => {
      if (!canManage) return;
      const confirmed = await confirmAction({
        title: `Cancel settlement ${row.settlementNumber}?`,
        description:
          "The settlement is marked cancelled and can no longer be processed or settled. This cannot be undone.",
        confirmLabel: "Cancel settlement",
        cancelLabel: "Keep settlement",
      });
      if (!confirmed) return;
      const loadingToast = toast.loading("Cancelling settlement...");
      try {
        await insuranceMastersService.cancelClaimSettlement(row.id);
        toast.success("Settlement cancelled", { id: loadingToast });
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to cancel settlement",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows],
  );

  const openProcess = useCallback(
    (row: SettlementRow) => {
      if (!canManage || row.status !== "PENDING") return;
      setProcessRow(row);
      processForm.reset({
        approvedAmount: row.approvedAmount !== null ? String(row.approvedAmount) : "",
        deductions: row.deductions !== null ? String(row.deductions) : "",
        remarks: "",
      });
    },
    [canManage, processForm],
  );

  const handleProcess = async (values: ProcessFormValues) => {
    if (!processRow) return;
    const loadingToast = toast.loading("Updating settlement...");
    try {
      setSaving(true);
      await insuranceMastersService.processClaimSettlement(processRow.id, {
        approvedAmount: values.approvedAmount?.trim() ? Number(values.approvedAmount) : undefined,
        deductions: values.deductions?.trim() ? Number(values.deductions) : undefined,
        remarks: values.remarks?.trim() || undefined,
      });
      toast.success("Settlement moved to processing", { id: loadingToast });
      setProcessRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update settlement",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const openSettle = useCallback(
    (row: SettlementRow) => {
      if (!canManage || (row.status !== "PENDING" && row.status !== "PROCESSING")) return;
      setSettleRow(row);
      settleForm.reset({
        settledAmount: String(row.approvedAmount ?? row.claimedAmount),
        paymentReference: "",
        paymentMode: "NEFT",
        settlementDate: new Date().toISOString().slice(0, 10),
        remarks: "",
      });
    },
    [canManage, settleForm],
  );

  const handleSettle = async (values: SettleFormValues) => {
    if (!settleRow) return;
    const loadingToast = toast.loading("Recording settlement...");
    try {
      setSaving(true);
      await insuranceMastersService.settleClaimSettlement(settleRow.id, {
        settledAmount: Number(values.settledAmount),
        paymentReference: values.paymentReference.trim(),
        paymentMode: values.paymentMode,
        settlementDate: values.settlementDate,
        remarks: values.remarks?.trim() || undefined,
      });
      toast.success("Settlement recorded successfully", { id: loadingToast });
      setSettleRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record settlement",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleVingsSync = useCallback(
    async (item: SettlementRow) => {
      if (!canManage) return;
      const loadingToast = toast.loading("Syncing settlement remittance from Vidal VINGS gateway...");
      try {
        await insuranceMastersService.syncVingsClaimSettlement(item.id);
        toast.success("Settlement advice synced! UTR remittance credited via NEFT.", {
          id: loadingToast,
        });
        if (viewRow?.id === item.id) setViewRow(null);
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to sync VINGS settlement",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows, viewRow?.id],
  );

  const openDispute = useCallback(
    (row: SettlementRow, mode: "fail" | "dispute") => {
      if (!canManage) return;
      setDisputeRow({ row, mode });
      disputeForm.reset({ remarks: "" });
    },
    [canManage, disputeForm],
  );

  const handleDispute = async (values: DisputeFormValues) => {
    if (!disputeRow) return;
    const loadingToast = toast.loading(
      disputeRow.mode === "fail" ? "Marking as failed..." : "Raising dispute...",
    );
    try {
      setSaving(true);
      if (disputeRow.mode === "fail") {
        await insuranceMastersService.markClaimSettlementFailed(disputeRow.row.id, {
          remarks: values.remarks.trim(),
        });
      } else {
        await insuranceMastersService.disputeClaimSettlement(disputeRow.row.id, {
          remarks: values.remarks.trim(),
        });
      }
      toast.success(
        disputeRow.mode === "fail" ? "Settlement marked failed" : "Dispute raised",
        { id: loadingToast },
      );
      setDisputeRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update settlement",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<SettlementRow>[] = useMemo(
    () => [
      {
        accessorKey: "settlementNumber",
        header: "Settlement",
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {row.original.settlementNumber}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {CLAIM_TYPE_LABELS[row.original.claimType]} · {row.original.claimReference ?? "—"}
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
        accessorKey: "claimedAmount",
        header: "Claimed",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {formatCurrency(row.original.claimedAmount)}
          </span>
        ),
      },
      {
        accessorKey: "settledAmount",
        header: "Settled",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {formatCurrency(row.original.settledAmount)}
          </span>
        ),
      },
      {
        accessorKey: "shortfallAmount",
        header: "Shortfall (Patient Due)",
        cell: ({ row }) =>
          row.original.shortfallAmount ? (
            <span className="text-sm text-amber-600 dark:text-amber-400">
              {formatCurrency(row.original.shortfallAmount)}
            </span>
          ) : (
            <span className="text-sm text-gray-400 dark:text-zinc-500">—</span>
          ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const isVings =
            row.original.paymentReference?.startsWith("VINGS-") ||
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
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={() => setViewRow(item)}>
                  <Eye className="w-4 h-4 mr-2" />
                  View Details
                </DropdownMenuItem>
                {item.status === "SETTLED" && (
                  <DropdownMenuItem
                    onClick={() =>
                      window.open(
                        insuranceMastersService.getClaimSettlementPdfUrl(item.id),
                        "_blank",
                        "noopener,noreferrer",
                      )
                    }
                  >
                    <FileText className="w-4 h-4 mr-2" />
                    Download Statement
                  </DropdownMenuItem>
                )}
                {canManage && item.status === "PENDING" && (
                  <DropdownMenuItem onClick={() => openProcess(item)}>
                    <CircleDollarSign className="w-4 h-4 mr-2" />
                    Process
                  </DropdownMenuItem>
                )}
                {canManage &&
                  (item.status === "PENDING" || item.status === "PROCESSING") &&
                  item.claimType === "CASHLESS_CLAIM" && (
                    <DropdownMenuItem onClick={() => void handleVingsSync(item)}>
                      <Zap className="w-4 h-4 mr-2 text-emerald-500" />
                      Sync Vidal (VINGS) Settlement
                    </DropdownMenuItem>
                  )}
                {canManage &&
                  (item.status === "PENDING" || item.status === "PROCESSING") && (
                    <DropdownMenuItem onClick={() => openSettle(item)}>
                      <Wallet className="w-4 h-4 mr-2" />
                      Record Settlement
                    </DropdownMenuItem>
                  )}
                {canManage && item.status === "SETTLED" && (
                  <DropdownMenuItem onClick={() => openDispute(item, "dispute")}>
                    <AlertTriangle className="w-4 h-4 mr-2" />
                    Raise Dispute
                  </DropdownMenuItem>
                )}
                {item.status === "SETTLED" && (
                  <DropdownMenuItem onClick={() => router.push("/insurance/reconciliations")}>
                    <Landmark className="w-4 h-4 mr-2" />
                    View in Reconciliations
                  </DropdownMenuItem>
                )}
                {canManage &&
                  (item.status === "PENDING" || item.status === "PROCESSING") && (
                    <DropdownMenuItem onClick={() => openDispute(item, "fail")}>
                      <AlertTriangle className="w-4 h-4 mr-2" />
                      Mark Failed
                    </DropdownMenuItem>
                  )}
                {canManage && item.status !== "SETTLED" && item.status !== "CANCELLED" && (
                  <DropdownMenuItem
                    className="text-amber-600 dark:text-amber-400"
                    onClick={() => void handleCancel(item)}
                  >
                    <Ban className="w-4 h-4 mr-2" />
                    Cancel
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
    [canManage, handleCancel, handleDelete, handleVingsSync, openDispute, openProcess, openSettle, router],
  );

  return (
    <>
      <PageHeader
        title="Settlements"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "Settlements" }]}
        actions={
          canCreate
            ? [
                {
                  label: "New Settlement",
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
                  setStatusFilter(value as ClaimSettlementStatusFilter)
                }
              >
                <SelectTrigger className="h-9 text-sm w-full lg:w-[200px]">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  {(Object.keys(STATUS_LABELS) as SettlementStatus[]).map((status) => (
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
          loadingText="Refreshing settlements..."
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
              <CircleDollarSign className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No settlements found</p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} settlements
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
                New Settlement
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
                    Approved Claim *
                  </Label>
                  <Controller
                    control={createForm.control}
                    name="claimKey"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select an approved claim" />
                        </SelectTrigger>
                        <SelectContent>
                          {claims.map((claim) => (
                            <SelectItem
                              key={`${claim.claimType}::${claim.id}`}
                              value={`${claim.claimType}::${claim.id}`}
                            >
                              {CLAIM_TYPE_LABELS[claim.claimType]} · {claim.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {createForm.formState.errors.claimKey?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.claimKey.message}
                    </p>
                  )}
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                    Only approved (or partially approved) cashless/reimbursement claims are shown.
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

      {processRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setProcessRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Process Settlement
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setProcessRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={processForm.handleSubmit(handleProcess)}>
              <div className="px-6 py-4 space-y-4">
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {processRow.settlementNumber} · Claimed {formatCurrency(processRow.claimedAmount)}
                </p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Approved Amount
                  </Label>
                  <Input
                    type="number"
                    {...processForm.register("approvedAmount")}
                    className="h-9 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Deductions
                  </Label>
                  <Input
                    type="number"
                    {...processForm.register("deductions")}
                    className="h-9 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Remarks
                  </Label>
                  <Textarea
                    {...processForm.register("remarks")}
                    className="text-sm min-h-[70px]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setProcessRow(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  Save
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {settleRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setSettleRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Record Settlement
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setSettleRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={settleForm.handleSubmit(handleSettle)}>
              <div className="px-6 py-4 space-y-4">
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {settleRow.settlementNumber} · Approved {formatCurrency(settleRow.approvedAmount)}
                </p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Settled Amount *
                  </Label>
                  <Input
                    type="number"
                    {...settleForm.register("settledAmount")}
                    className="h-9 text-sm"
                  />
                  {settleForm.formState.errors.settledAmount?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {settleForm.formState.errors.settledAmount.message}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Payment Mode *
                    </Label>
                    <Controller
                      control={settleForm.control}
                      name="paymentMode"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PAYMENT_MODES.map((mode) => (
                              <SelectItem key={mode} value={mode}>
                                {mode}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Settlement Date *
                    </Label>
                    <input
                      type="date"
                      {...settleForm.register("settlementDate")}
                      className="h-9 w-full text-sm rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3"
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Payment Reference *
                  </Label>
                  <Input
                    {...settleForm.register("paymentReference")}
                    className="h-9 text-sm"
                    placeholder="e.g. NEFT-REF-00981234"
                  />
                  {settleForm.formState.errors.paymentReference?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {settleForm.formState.errors.paymentReference.message}
                    </p>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Remarks
                  </Label>
                  <Textarea
                    {...settleForm.register("remarks")}
                    className="text-sm min-h-[70px]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setSettleRow(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  Confirm Settlement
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
                {disputeRow.mode === "fail" ? "Mark Settlement Failed" : "Raise Dispute"}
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
                <p className="text-xs text-gray-500 dark:text-zinc-400">{disputeRow.row.settlementNumber}</p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Remarks *
                  </Label>
                  <Textarea
                    {...disputeForm.register("remarks")}
                    className="text-sm min-h-[80px]"
                    placeholder={
                      disputeRow.mode === "fail"
                        ? "e.g. Payment reversed by the bank."
                        : "e.g. Amount credited does not match the approved amount."
                    }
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
                  {viewRow.settlementNumber}
                </h2>
                <span className="text-xs text-white/85">
                  {CLAIM_TYPE_LABELS[viewRow.claimType]} · {viewRow.claimReference ?? "—"}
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
                  { label: "Claimed", value: formatCurrency(viewRow.claimedAmount) },
                  { label: "Approved", value: formatCurrency(viewRow.approvedAmount) },
                  { label: "Deductions", value: formatCurrency(viewRow.deductions) },
                  { label: "Settled", value: formatCurrency(viewRow.settledAmount) },
                  { label: "Shortfall (Patient Due)", value: formatCurrency(viewRow.shortfallAmount) },
                  { label: "Payment Mode", value: viewRow.paymentMode ?? "—" },
                  { label: "Payment Reference", value: viewRow.paymentReference ?? "—" },
                  { label: "Settlement Date", value: viewRow.settlementDate ?? "—" },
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
              {viewRow.status === "SETTLED" && (
                <Button
                  variant="outline"
                  onClick={() =>
                    window.open(
                      insuranceMastersService.getClaimSettlementPdfUrl(viewRow.id),
                      "_blank",
                      "noopener,noreferrer",
                    )
                  }
                >
                  <FileText className="w-4 h-4 mr-1.5" />
                  Download Statement
                </Button>
              )}
              {viewRow.status === "SETTLED" && (
                <Button
                  variant="outline"
                  className="border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200"
                  onClick={() => router.push("/insurance/reconciliations")}
                >
                  <Landmark className="w-4 h-4 mr-1.5" />
                  View in Reconciliations
                </Button>
              )}
              {canManage &&
                viewRow.status !== "SETTLED" &&
                viewRow.status !== "CANCELLED" &&
                viewRow.claimType === "CASHLESS_CLAIM" && (
                  <Button
                    className="bg-emerald-600 hover:bg-emerald-700 text-white"
                    onClick={() => void handleVingsSync(viewRow)}
                  >
                    <Zap className="w-4 h-4 mr-1.5" />
                    Sync Vidal (VINGS) Settlement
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

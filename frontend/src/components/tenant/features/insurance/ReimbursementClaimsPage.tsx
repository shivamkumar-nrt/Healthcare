"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Ban,
  CheckCircle2,
  Edit,
  Eye,
  FileCheck2,
  Loader2,
  MoreHorizontal,
  Plus,
  Save,
  SendHorizonal,
  Trash2,
  Wallet,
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
import { ConfirmDeleteDialog } from "@/components/tenant/dashboard/components/ConfirmDeleteDialog";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { displayRef } from "@/lib/display-ref";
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
  type ReimbursementClaimStatusFilter,
  type PatientInsuranceLinkItem,
  type ReimbursementClaimHistoryEntry,
} from "@/services/insurance-masters.service";

const MANAGE_PERMISSION = "tenant:insurance.reimbursement-claim:update";
const CREATE_PERMISSION = "tenant:insurance.reimbursement-claim:create";

type ClaimStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "APPROVED"
  | "PARTIALLY_APPROVED"
  | "REJECTED"
  | "SETTLED"
  | "CANCELLED";

const STATUS_LABELS: Record<ClaimStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  APPROVED: "Approved",
  PARTIALLY_APPROVED: "Partially Approved",
  REJECTED: "Rejected",
  SETTLED: "Settled",
  CANCELLED: "Cancelled",
};

const STATUS_CLASSES: Record<ClaimStatus, string> = {
  DRAFT: "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700",
  SUBMITTED: "bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900",
  APPROVED: "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900",
  PARTIALLY_APPROVED:
    "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900",
  REJECTED: "bg-red-500/10 text-red-600 border-red-200 dark:border-red-900",
  SETTLED: "bg-emerald-500/10 text-emerald-600 border-emerald-200 dark:border-emerald-900",
  CANCELLED: "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700",
};

type ClaimRow = {
  id: string;
  branchName: string;
  patientInsuranceLinkId: string;
  patientName: string;
  patientNumber: string;
  insurerName: string;
  tpaName: string;
  memberId: string;
  claimNumber: string;
  diagnosis: string;
  treatmentDate: string;
  billReference: string;
  billAmount: number;
  claimedAmount: number;
  approvedAmount: number | null;
  settledAmount: number | null;
  settlementReference: string | null;
  status: ClaimStatus;
  remarks: string | null;
  submittedAt: string | null;
  decisionAt: string | null;
  settledAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const createFormSchema = z.object({
  patientInsuranceLinkId: z.string().trim().min(1, "Patient insurance link is required"),
  diagnosis: z.string().trim().min(1, "Diagnosis / treatment is required").max(2000),
  treatmentDate: z.string().trim().min(1, "Treatment date is required"),
  billReference: z.string().trim().min(1, "Bill reference is required").max(100),
  billAmount: z
    .string()
    .trim()
    .min(1, "Bill amount is required")
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, "Must be 0 or more"),
  claimedAmount: z
    .string()
    .trim()
    .min(1, "Claimed amount is required")
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, "Must be 0 or more"),
});
type CreateFormValues = z.infer<typeof createFormSchema>;
const emptyCreateValues: CreateFormValues = {
  patientInsuranceLinkId: "",
  diagnosis: "",
  treatmentDate: "",
  billReference: "",
  billAmount: "",
  claimedAmount: "",
};

const decideFormSchema = z.object({
  status: z.enum(["APPROVED", "PARTIALLY_APPROVED", "REJECTED"]),
  approvedAmount: z.string().trim().optional().or(z.literal("")),
  remarks: z.string().trim().max(2000).optional().or(z.literal("")),
});
type DecideFormValues = z.infer<typeof decideFormSchema>;

const settleFormSchema = z.object({
  settledAmount: z
    .string()
    .trim()
    .min(1, "Settled amount is required")
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, "Must be 0 or more"),
  settlementReference: z.string().trim().min(1, "Settlement reference is required").max(100),
  remarks: z.string().trim().max(2000).optional().or(z.literal("")),
});
type SettleFormValues = z.infer<typeof settleFormSchema>;

function mapRow(item: {
  id: string;
  branchName?: string | null;
  patientInsuranceLinkId: string;
  patientName?: string | null;
  patientNumber?: string | null;
  insurerName?: string | null;
  tpaName?: string | null;
  memberId?: string | null;
  claimNumber: string;
  diagnosis: string;
  treatmentDate: string;
  billReference: string;
  billAmount: number;
  claimedAmount: number;
  approvedAmount?: number | null;
  settledAmount?: number | null;
  settlementReference?: string | null;
  status: string;
  remarks?: string | null;
  submittedAt?: string | null;
  decisionAt?: string | null;
  settledAt?: string | null;
  createdAt: string;
  updatedAt: string;
}): ClaimRow {
  return {
    id: item.id,
    branchName: item.branchName ?? "—",
    patientInsuranceLinkId: item.patientInsuranceLinkId,
    patientName: item.patientName ?? "—",
    patientNumber: item.patientNumber ?? "—",
    insurerName: item.insurerName ?? "—",
    tpaName: item.tpaName ?? "—",
    memberId: item.memberId ?? "—",
    claimNumber: item.claimNumber,
    diagnosis: item.diagnosis,
    treatmentDate: item.treatmentDate,
    billReference: item.billReference,
    billAmount: item.billAmount,
    claimedAmount: item.claimedAmount,
    approvedAmount: item.approvedAmount ?? null,
    settledAmount: item.settledAmount ?? null,
    settlementReference: item.settlementReference ?? null,
    status: (item.status as ClaimStatus) ?? "DRAFT",
    remarks: item.remarks ?? null,
    submittedAt: item.submittedAt ?? null,
    decisionAt: item.decisionAt ?? null,
    settledAt: item.settledAt ?? null,
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function formatCurrency(value: number | null) {
  return value !== null ? `₹${value.toLocaleString("en-IN")}` : "—";
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

const ACTION_LABELS: Record<string, string> = {
  CREATE: "Created",
  UPDATE: "Updated",
  DELETE: "Deleted",
};

/** A short, human line for what an activity-log entry actually changed —
 * status moved, an amount changed, or a remark was added — since showing
 * the raw oldData/newData JSON would mean nothing to hospital staff. */
function summarizeHistoryEntry(entry: ReimbursementClaimHistoryEntry): string {
  const oldStatus = entry.oldData?.status as string | undefined;
  const newStatus = entry.newData?.status as string | undefined;
  if (oldStatus && newStatus && oldStatus !== newStatus) {
    return `Status changed: ${STATUS_LABELS[oldStatus as ClaimStatus] ?? oldStatus} → ${STATUS_LABELS[newStatus as ClaimStatus] ?? newStatus}`;
  }
  const oldApproved = entry.oldData?.approvedAmount;
  const newApproved = entry.newData?.approvedAmount;
  if (newApproved !== undefined && oldApproved !== newApproved) {
    return `Approved amount set to ${formatCurrency(Number(newApproved) || null)}`;
  }
  const oldSettled = entry.oldData?.settledAmount;
  const newSettled = entry.newData?.settledAmount;
  if (newSettled !== undefined && oldSettled !== newSettled) {
    return `Settled amount recorded: ${formatCurrency(Number(newSettled) || null)}`;
  }
  return ACTION_LABELS[entry.action] ?? entry.action;
}

export function ReimbursementClaimsPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);

  const [links, setLinks] = useState<PatientInsuranceLinkItem[]>([]);

  const [rows, setRows] = useState<ClaimRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<ReimbursementClaimStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<ClaimRow | null>(null);
  const [viewRow, setViewRow] = useState<ClaimRow | null>(null);
  const [historyEntries, setHistoryEntries] = useState<ReimbursementClaimHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [decideRow, setDecideRow] = useState<ClaimRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ClaimRow | null>(null);
  const [settleRow, setSettleRow] = useState<ClaimRow | null>(null);

  const createForm = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: emptyCreateValues,
  });
  const decideForm = useForm<DecideFormValues>({
    resolver: zodResolver(decideFormSchema),
    defaultValues: { status: "APPROVED", approvedAmount: "", remarks: "" },
  });
  const decideStatus = decideForm.watch("status");
  const settleForm = useForm<SettleFormValues>({
    resolver: zodResolver(settleFormSchema),
    defaultValues: { settledAmount: "", settlementReference: "", remarks: "" },
  });

  useEffect(() => {
    void insuranceMastersService
      .lookupActivePatientInsuranceLinks(200)
      .then(setLinks)
      .catch(() => toast.error("Failed to load patient insurance links"));
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listReimbursementClaims({
        status: statusFilter,
        page: currentPage,
        pageSize,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load reimbursement claims",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, statusFilter]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  useEffect(() => {
    if (!viewRow) {
      setHistoryEntries([]);
      return;
    }
    setHistoryLoading(true);
    void insuranceMastersService
      .getReimbursementClaimHistory(viewRow.id)
      .then(setHistoryEntries)
      .catch(() => setHistoryEntries([]))
      .finally(() => setHistoryLoading(false));
  }, [viewRow]);

  const openCreate = () => {
    setEditingRow(null);
    createForm.reset(emptyCreateValues);
    setIsCreateOpen(true);
  };

  const openEdit = useCallback(
    (row: ClaimRow) => {
      if (!canManage || row.status !== "DRAFT") return;
      setEditingRow(row);
      createForm.reset({
        patientInsuranceLinkId: row.patientInsuranceLinkId,
        diagnosis: row.diagnosis,
        treatmentDate: row.treatmentDate,
        billReference: row.billReference,
        billAmount: String(row.billAmount),
        claimedAmount: String(row.claimedAmount),
      });
      setIsCreateOpen(true);
    },
    [canManage, createForm],
  );

  const handleCreateOrUpdate = async (values: CreateFormValues) => {
    const payload = {
      branchId:
        links.find((link) => link.id === values.patientInsuranceLinkId)?.branchId ?? "",
      patientInsuranceLinkId: values.patientInsuranceLinkId,
      diagnosis: values.diagnosis.trim(),
      treatmentDate: values.treatmentDate,
      billReference: values.billReference.trim(),
      billAmount: Number(values.billAmount),
      claimedAmount: Number(values.claimedAmount),
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating claim..." : "Creating claim...",
    );
    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updateReimbursementClaim(editingRow.id, payload);
      } else {
        await insuranceMastersService.createReimbursementClaim(payload);
      }
      toast.success(
        editingRow ? "Claim updated successfully" : "Claim created successfully",
        { id: loadingToast },
      );
      setIsCreateOpen(false);
      setEditingRow(null);
      createForm.reset(emptyCreateValues);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save claim",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = useCallback(async () => {
    if (!canManage || !pendingDelete || pendingDelete.status !== "DRAFT") return;
    const row = pendingDelete;
    const loadingToast = toast.loading("Deleting claim...");
    try {
      await insuranceMastersService.deleteReimbursementClaim(row.id);
      toast.success("Claim deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      setPendingDelete(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete claim",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, pendingDelete, viewRow?.id]);

  const handleSubmitClaim = useCallback(
    async (row: ClaimRow) => {
      if (!canManage) return;
      const loadingToast = toast.loading("Submitting claim...");
      try {
        await insuranceMastersService.submitReimbursementClaim(row.id);
        toast.success("Claim submitted to insurer/TPA", { id: loadingToast });
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to submit claim",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows],
  );

  const handleCancelClaim = useCallback(
    async (row: ClaimRow) => {
      if (!canManage) return;
      const confirmed = await confirmAction({
        title: `Cancel claim ${row.claimNumber}?`,
        description: "The reimbursement claim is cancelled and can no longer be processed. This cannot be undone.",
        confirmLabel: "Cancel Claim",
        cancelLabel: "Keep Claim",
      });
      if (!confirmed) return;
      const loadingToast = toast.loading("Cancelling claim...");
      try {
        await insuranceMastersService.cancelReimbursementClaim(row.id);
        toast.success("Claim cancelled", { id: loadingToast });
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to cancel claim",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows],
  );

  const openDecide = useCallback(
    (row: ClaimRow) => {
      if (!canManage || row.status !== "SUBMITTED") return;
      setDecideRow(row);
      decideForm.reset({ status: "APPROVED", approvedAmount: String(row.claimedAmount), remarks: "" });
    },
    [canManage, decideForm],
  );

  const handleDecide = async (values: DecideFormValues) => {
    if (!decideRow) return;
    const payload = {
      status: values.status,
      approvedAmount:
        values.status === "REJECTED"
          ? undefined
          : values.approvedAmount
            ? Number(values.approvedAmount)
            : undefined,
      remarks: values.remarks?.trim() || undefined,
    };
    const loadingToast = toast.loading("Recording decision...");
    try {
      setSaving(true);
      await insuranceMastersService.decideReimbursementClaim(decideRow.id, payload);
      toast.success("Decision recorded", { id: loadingToast });
      setDecideRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record decision",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const openSettle = useCallback(
    (row: ClaimRow) => {
      if (!canManage || (row.status !== "APPROVED" && row.status !== "PARTIALLY_APPROVED"))
        return;
      setSettleRow(row);
      settleForm.reset({
        settledAmount: String(row.approvedAmount ?? row.claimedAmount),
        settlementReference: "",
        remarks: "",
      });
    },
    [canManage, settleForm],
  );

  const handleSettle = async (values: SettleFormValues) => {
    if (!settleRow) return;
    const payload = {
      settledAmount: Number(values.settledAmount),
      settlementReference: values.settlementReference.trim(),
      remarks: values.remarks?.trim() || undefined,
    };
    const loadingToast = toast.loading("Recording payout...");
    try {
      setSaving(true);
      await insuranceMastersService.settleReimbursementClaim(settleRow.id, payload);
      toast.success("Claim settled successfully", { id: loadingToast });
      setSettleRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record payout",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<ClaimRow>[] = useMemo(
    () => [
      {
        accessorKey: "claimNumber",
        header: "Claim",
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {row.original.claimNumber}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.patientName} · {row.original.patientNumber}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "insurerName",
        header: "Insurer",
        enableSorting: false,
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {row.original.insurerName}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {displayRef(row.original.memberId)}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "billAmount",
        header: "Bill Paid",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {formatCurrency(row.original.billAmount)}
          </span>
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
        header: "Reimbursed",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {formatCurrency(row.original.settledAmount)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 ${STATUS_CLASSES[row.original.status]}`}
          >
            {STATUS_LABELS[row.original.status]}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const claim = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={() => setViewRow(claim)}>
                  <Eye className="w-4 h-4 mr-2" />
                  View Details
                </DropdownMenuItem>
                {canManage && claim.status === "DRAFT" && (
                  <DropdownMenuItem onClick={() => openEdit(claim)}>
                    <Edit className="w-4 h-4 mr-2" />
                    Edit
                  </DropdownMenuItem>
                )}
                {canManage && claim.status === "DRAFT" && (
                  <DropdownMenuItem onClick={() => void handleSubmitClaim(claim)}>
                    <SendHorizonal className="w-4 h-4 mr-2" />
                    Submit to Insurer/TPA
                  </DropdownMenuItem>
                )}
                {canManage && claim.status === "SUBMITTED" && (
                  <DropdownMenuItem onClick={() => openDecide(claim)}>
                    <FileCheck2 className="w-4 h-4 mr-2" />
                    Record Decision
                  </DropdownMenuItem>
                )}
                {canManage &&
                  (claim.status === "APPROVED" || claim.status === "PARTIALLY_APPROVED") && (
                    <DropdownMenuItem onClick={() => openSettle(claim)}>
                      <Wallet className="w-4 h-4 mr-2" />
                      Record Payout
                    </DropdownMenuItem>
                  )}
                {canManage &&
                  !["SETTLED", "CANCELLED"].includes(claim.status) && (
                    <DropdownMenuItem
                      className="text-amber-600 dark:text-amber-400"
                      onClick={() => void handleCancelClaim(claim)}
                    >
                      <Ban className="w-4 h-4 mr-2" />
                      Cancel
                    </DropdownMenuItem>
                  )}
                {canManage && claim.status === "DRAFT" && (
                  <DropdownMenuItem
                    className="text-red-600 dark:text-red-400"
                    onClick={() => setPendingDelete(claim)}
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
    [canManage, handleCancelClaim, handleSubmitClaim, openDecide, openEdit, openSettle],
  );

  return (
    <>
      <PageHeader
        title="Reimbursement Claims"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "Reimbursement Claims" }]}
        actions={
          canCreate
            ? [
                {
                  label: "New Claim",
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
                  setStatusFilter(value as ReimbursementClaimStatusFilter)
                }
              >
                <SelectTrigger className="h-9 text-sm w-full lg:w-[200px]">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  {(Object.keys(STATUS_LABELS) as ClaimStatus[]).map((status) => (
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
          loadingText="Refreshing claims..."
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
              <CheckCircle2 className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No reimbursement claims found</p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} claims
            </div>
          }
        />
      </div>

      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setIsCreateOpen(false)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                {editingRow ? "Edit Claim" : "New Reimbursement Claim"}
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
            <form onSubmit={createForm.handleSubmit(handleCreateOrUpdate)}>
              <div className="px-6 py-4 space-y-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Patient Insurance Link *
                  </Label>
                  <Controller
                    control={createForm.control}
                    name="patientInsuranceLinkId"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={Boolean(editingRow)}
                      >
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select patient + insurance card" />
                        </SelectTrigger>
                        <SelectContent>
                          {links.map((link) => (
                            <SelectItem key={link.id} value={link.id}>
                              {link.patientName} · {link.insurerName} ({displayRef(link.memberId)})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {createForm.formState.errors.patientInsuranceLinkId?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.patientInsuranceLinkId.message}
                    </p>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Diagnosis / Treatment *
                  </Label>
                  <Textarea
                    {...createForm.register("diagnosis")}
                    className="text-sm min-h-[80px]"
                    placeholder="e.g. Acute gastroenteritis - outpatient treatment"
                  />
                  {createForm.formState.errors.diagnosis?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.diagnosis.message}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Treatment Date *
                    </Label>
                    <Input
                      type="date"
                      {...createForm.register("treatmentDate")}
                      className="h-9 text-sm"
                    />
                    {createForm.formState.errors.treatmentDate?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {createForm.formState.errors.treatmentDate.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Bill Reference *
                    </Label>
                    <Input
                      {...createForm.register("billReference")}
                      className="h-9 text-sm"
                      placeholder="INV-00123456"
                    />
                    {createForm.formState.errors.billReference?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {createForm.formState.errors.billReference.message}
                      </p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Bill Amount Paid *
                    </Label>
                    <Input
                      type="number"
                      {...createForm.register("billAmount")}
                      className="h-9 text-sm"
                      placeholder="42000"
                    />
                    {createForm.formState.errors.billAmount?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {createForm.formState.errors.billAmount.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Claimed Amount *
                    </Label>
                    <Input
                      type="number"
                      {...createForm.register("claimedAmount")}
                      className="h-9 text-sm"
                      placeholder="42000"
                    />
                    {createForm.formState.errors.claimedAmount?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {createForm.formState.errors.claimedAmount.message}
                      </p>
                    )}
                  </div>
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
                  {editingRow ? "Update" : "Save Draft"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {decideRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setDecideRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Record Insurer/TPA Decision
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setDecideRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={decideForm.handleSubmit(handleDecide)}>
              <div className="px-6 py-4 space-y-4">
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {decideRow.claimNumber} · Claimed {formatCurrency(decideRow.claimedAmount)}
                </p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Decision *
                  </Label>
                  <Controller
                    control={decideForm.control}
                    name="status"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="APPROVED">Approved (in full)</SelectItem>
                          <SelectItem value="PARTIALLY_APPROVED">Partially Approved</SelectItem>
                          <SelectItem value="REJECTED">Rejected</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                {decideStatus !== "REJECTED" && (
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Approved Amount *
                    </Label>
                    <Input
                      type="number"
                      {...decideForm.register("approvedAmount")}
                      className="h-9 text-sm"
                    />
                  </div>
                )}
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Remarks
                  </Label>
                  <Textarea
                    {...decideForm.register("remarks")}
                    className="text-sm min-h-[70px]"
                    placeholder="Optional notes from the insurer/TPA..."
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setDecideRow(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  Save Decision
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
                Record Payout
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
                  {settleRow.claimNumber} · Approved {formatCurrency(settleRow.approvedAmount)}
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
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Settlement Reference *
                  </Label>
                  <Input
                    {...settleForm.register("settlementReference")}
                    className="h-9 text-sm"
                    placeholder="e.g. NEFT-REF-00981234"
                  />
                  {settleForm.formState.errors.settlementReference?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {settleForm.formState.errors.settlementReference.message}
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
                  Confirm Payout
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setViewRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-xl mx-4 shadow-xl max-h-[90vh] flex flex-col">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="min-w-0">
                <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                  {viewRow.claimNumber}
                </h2>
                <span className="text-xs text-white/85">
                  {viewRow.patientName} · {viewRow.patientNumber}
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
            <div className="px-6 py-4 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: "Branch", value: viewRow.branchName },
                  { label: "Status", value: STATUS_LABELS[viewRow.status] },
                  { label: "Insurer", value: viewRow.insurerName },
                  { label: "TPA", value: viewRow.tpaName },
                  { label: "Treatment Date", value: viewRow.treatmentDate },
                  { label: "Bill Reference", value: viewRow.billReference },
                  { label: "Bill Paid", value: formatCurrency(viewRow.billAmount) },
                  { label: "Claimed", value: formatCurrency(viewRow.claimedAmount) },
                  { label: "Approved", value: formatCurrency(viewRow.approvedAmount) },
                  { label: "Reimbursed", value: formatCurrency(viewRow.settledAmount) },
                  { label: "Settlement Ref", value: viewRow.settlementReference ?? "—" },
                  { label: "Submitted", value: formatDateTime(viewRow.submittedAt) },
                  { label: "Decided", value: formatDateTime(viewRow.decisionAt) },
                  { label: "Settled", value: formatDateTime(viewRow.settledAt) },
                  { label: "Created", value: viewRow.createdAt },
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
              <div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                  Diagnosis / Treatment
                </span>
                <p className="text-sm text-gray-700 dark:text-zinc-300">{viewRow.diagnosis}</p>
              </div>
              {viewRow.remarks && (
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Remarks
                  </span>
                  <p className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">{viewRow.remarks}</p>
                </div>
              )}
              <div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-2" style={{ fontWeight: 500 }}>
                  History
                </span>
                {historyLoading ? (
                  <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-zinc-400">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Loading history...
                  </div>
                ) : historyEntries.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-zinc-400">
                    No recorded activity yet.
                  </p>
                ) : (
                  <ol className="space-y-3 border-l border-gray-200 dark:border-zinc-800 pl-4">
                    {historyEntries.map((entry) => (
                      <li key={entry.id} className="relative">
                        <span className="absolute -left-[1.1rem] top-1 w-2 h-2 rounded-full bg-gray-300 dark:bg-zinc-700" />
                        <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                          {summarizeHistoryEntry(entry)}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-zinc-400">
                          {entry.actorName} · {formatDateTime(entry.createdAt)}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              <Button variant="outline" onClick={() => setViewRow(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title="Delete Reimbursement Claim"
        description={`Are you sure you want to delete Claim ${pendingDelete?.claimNumber} for ${pendingDelete?.patientName}? This action cannot be undone and the claim will be permanently removed.`}
        confirmLabel="Delete Reimbursement Claim"
        onClose={() => setPendingDelete(null)}
        onConfirm={handleDelete}
      />
    </>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Ban,
  CheckCircle2,
  CircleDollarSign,
  Edit,
  Eye,
  FileCheck2,
  Loader2,
  MoreHorizontal,
  Plus,
  Receipt,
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
  type CashlessClaimStatusFilter,
  type PatientInsuranceLinkItem,
  type PreAuthorizationItem,
  type HbpPackageItem,
  type CashlessClaimHistoryEntry,
} from "@/services/insurance-masters.service";

const MANAGE_PERMISSION = "tenant:insurance.cashless-claim:update";
const CREATE_PERMISSION = "tenant:insurance.cashless-claim:create";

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
  preAuthorizationId: string;
  preAuthNumber: string;
  dischargeAuthNumber: string;
  patientName: string;
  patientNumber: string;
  insurerName: string;
  tpaName: string;
  memberId: string;
  claimNumber: string;
  diagnosis: string;
  requestedAmount: number;
  approvedAmount: number | null;
  settledAmount: number | null;
  settlementReference: string | null;
  packageCode: string | null;
  packageName: string | null;
  hbpPackageId: string | null;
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
  preAuthorizationId: z.string().trim().optional().or(z.literal("")),
  diagnosis: z.string().trim().min(1, "Diagnosis / treatment is required").max(2000),
  requestedAmount: z
    .string()
    .trim()
    .min(1, "Requested amount is required")
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, "Must be 0 or more"),
  packageCode: z.string().trim().max(60).optional().or(z.literal("")),
  packageName: z.string().trim().max(200).optional().or(z.literal("")),
  hbpPackageId: z.string().optional().or(z.literal("")),
});
type CreateFormValues = z.infer<typeof createFormSchema>;
const emptyCreateValues: CreateFormValues = {
  patientInsuranceLinkId: "",
  preAuthorizationId: "",
  diagnosis: "",
  requestedAmount: "",
  packageCode: "",
  packageName: "",
  hbpPackageId: "",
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
  preAuthorizationId?: string | null;
  preAuthNumber?: string | null;
  patientName?: string | null;
  patientNumber?: string | null;
  insurerName?: string | null;
  tpaName?: string | null;
  memberId?: string | null;
  claimNumber: string;
  diagnosis: string;
  requestedAmount: number;
  approvedAmount?: number | null;
  settledAmount?: number | null;
  settlementReference?: string | null;
  packageCode?: string | null;
  packageName?: string | null;
  hbpPackageId?: string | null;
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
    preAuthorizationId: item.preAuthorizationId ?? "",
    preAuthNumber: item.preAuthNumber ?? "—",
    dischargeAuthNumber: (item as any).dischargeAuthNumber ?? "—",
    patientName: item.patientName ?? "—",
    patientNumber: item.patientNumber ?? "—",
    insurerName: item.insurerName ?? "—",
    tpaName: item.tpaName ?? "—",
    memberId: item.memberId ?? "—",
    claimNumber: item.claimNumber,
    diagnosis: item.diagnosis,
    requestedAmount: item.requestedAmount,
    approvedAmount: item.approvedAmount ?? null,
    settledAmount: item.settledAmount ?? null,
    settlementReference: item.settlementReference ?? null,
    packageCode: item.packageCode ?? null,
    packageName: item.packageName ?? null,
    hbpPackageId: item.hbpPackageId ?? null,
    status: (item.status as ClaimStatus) ?? "DRAFT",
    remarks: item.remarks ?? null,
    submittedAt: item.submittedAt ?? null,
    decisionAt: item.decisionAt ?? null,
    settledAt: item.settledAt ?? null,
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function formatCurrency(value: number | null) {
  return value !== null ? `₹${value.toLocaleString("en-IN")}` : "—";
}

const ACTION_LABELS: Record<string, string> = {
  CREATE: "Created",
  UPDATE: "Updated",
  DELETE: "Deleted",
};

/** A short, human line for what an activity-log entry actually changed —
 * status moved, an amount changed, or a remark was added — since showing
 * the raw oldData/newData JSON would mean nothing to hospital staff. */
function summarizeHistoryEntry(entry: CashlessClaimHistoryEntry): string {
  const oldStatus = entry.oldData?.status as string | undefined;
  const newStatus = entry.newData?.status as string | undefined;
  if (oldStatus && newStatus && oldStatus !== newStatus) {
    return `Status changed: ${STATUS_LABELS[oldStatus as ClaimStatus] ?? oldStatus} → ${STATUS_LABELS[newStatus as ClaimStatus] ?? newStatus}`;
  }
  const oldSettled = entry.oldData?.settledAmount;
  const newSettled = entry.newData?.settledAmount;
  if (newSettled !== undefined && oldSettled !== newSettled) {
    return `Settled amount set to ${formatCurrency(Number(newSettled) || null)}`;
  }
  const oldAmount = entry.oldData?.approvedAmount;
  const newAmount = entry.newData?.approvedAmount;
  if (newAmount !== undefined && oldAmount !== newAmount) {
    return `Approved amount set to ${formatCurrency(Number(newAmount) || null)}`;
  }
  return ACTION_LABELS[entry.action] ?? entry.action;
}

export function CashlessClaimsPage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);

  const [links, setLinks] = useState<PatientInsuranceLinkItem[]>([]);
  const [preAuths, setPreAuths] = useState<PreAuthorizationItem[]>([]);

  const [rows, setRows] = useState<ClaimRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<CashlessClaimStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<ClaimRow | null>(null);
  const [viewRow, setViewRow] = useState<ClaimRow | null>(null);
  const [historyEntries, setHistoryEntries] = useState<CashlessClaimHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [decideRow, setDecideRow] = useState<ClaimRow | null>(null);
  const [settleRow, setSettleRow] = useState<ClaimRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ClaimRow | null>(null);

  const createForm = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: emptyCreateValues,
  });
  const selectedLinkId = createForm.watch("patientInsuranceLinkId");
  const isGovernmentSchemeLink =
    links.find((link) => link.id === selectedLinkId)?.insurerProviderTypeCode ===
    "GOVERNMENT_SCHEME";
  const selectedHbpPackageId = createForm.watch("hbpPackageId");
  const selectedPreAuthId = createForm.watch("preAuthorizationId");
  const watchedRequestedAmount = createForm.watch("requestedAmount");
  const selectedLinkBranchId = links.find((link) => link.id === selectedLinkId)?.branchId;
  const preAuthHbpPackageId = selectedPreAuthId
    ? ((preAuths.find((item) => item.id === selectedPreAuthId) as
        | { hbpPackageId?: string | null }
        | undefined)?.hbpPackageId ?? null)
    : null;
  const hbpLockedByPreAuth = Boolean(preAuthHbpPackageId);
  const [hbpPackages, setHbpPackages] = useState<HbpPackageItem[]>([]);
  const [hbpSearch, setHbpSearch] = useState("");
  const selectedHbpPackage = hbpPackages.find((pkg) => pkg.id === selectedHbpPackageId);
  const filteredHbpPackages = useMemo(() => {
    const term = hbpSearch.trim().toLowerCase();
    if (!term) return hbpPackages;
    return hbpPackages.filter(
      (pkg) =>
        pkg.id === selectedHbpPackageId ||
        pkg.packageCode.toLowerCase().includes(term) ||
        pkg.packageName.toLowerCase().includes(term) ||
        (pkg.specialty ?? "").toLowerCase().includes(term),
    );
  }, [hbpPackages, hbpSearch, selectedHbpPackageId]);
  const requestedAmountNumber = Number(watchedRequestedAmount);
  const exceedsHbpRate =
    Boolean(selectedHbpPackage) &&
    !Number.isNaN(requestedAmountNumber) &&
    requestedAmountNumber > (selectedHbpPackage?.rate ?? 0);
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
    if (!isGovernmentSchemeLink || !selectedLinkBranchId) {
      setHbpPackages([]);
      return;
    }
    let cancelled = false;
    void insuranceMastersService
      .listHbpPackages(
        { status: "Active", page: 1, pageSize: 100 },
        { branchId: selectedLinkBranchId },
      )
      .then((response) => {
        if (!cancelled) setHbpPackages(response.data);
      })
      .catch(() => {
        if (!cancelled) setHbpPackages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isGovernmentSchemeLink, selectedLinkBranchId]);

  useEffect(() => {
    void insuranceMastersService
      .lookupApprovedPreAuthorizations(200)
      .then(setPreAuths)
      .catch(() => toast.error("Failed to load pre-authorizations"));
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listCashlessClaims({
        status: statusFilter,
        page: currentPage,
        pageSize,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load cashless claims",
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
      .getCashlessClaimHistory(viewRow.id)
      .then(setHistoryEntries)
      .catch(() => setHistoryEntries([]))
      .finally(() => setHistoryLoading(false));
  }, [viewRow]);

  const openCreate = () => {
    setEditingRow(null);
    createForm.reset(emptyCreateValues);
    setHbpSearch("");
    setIsCreateOpen(true);
  };

  const openEdit = useCallback(
    (row: ClaimRow) => {
      if (!canManage || row.status !== "DRAFT") return;
      setEditingRow(row);
      createForm.reset({
        patientInsuranceLinkId: row.patientInsuranceLinkId,
        preAuthorizationId: row.preAuthorizationId,
        diagnosis: row.diagnosis,
        requestedAmount: String(row.requestedAmount),
        packageCode: row.packageCode ?? "",
        packageName: row.packageName ?? "",
        hbpPackageId: row.hbpPackageId ?? "",
      });
      setHbpSearch("");
      setIsCreateOpen(true);
    },
    [canManage, createForm],
  );

  const handleCreateOrUpdate = async (values: CreateFormValues) => {
    const payload = {
      branchId:
        links.find((link) => link.id === values.patientInsuranceLinkId)?.branchId ?? "",
      patientInsuranceLinkId: values.patientInsuranceLinkId,
      preAuthorizationId: values.preAuthorizationId?.trim() || undefined,
      diagnosis: values.diagnosis.trim(),
      requestedAmount: Number(values.requestedAmount),
      packageCode: values.packageCode?.trim() || undefined,
      packageName: values.packageName?.trim() || undefined,
      hbpPackageId: values.hbpPackageId || undefined,
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating claim..." : "Creating claim...",
    );
    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updateCashlessClaim(editingRow.id, payload);
      } else {
        await insuranceMastersService.createCashlessClaim(payload);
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
      await insuranceMastersService.deleteCashlessClaim(row.id);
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
      const isVidal = row.tpaName?.toLowerCase().includes("vidal");
      const loadingToast = toast.loading(
        isVidal
          ? "Submitting cashless claim to Vidal VINGS gateway..."
          : "Submitting claim..."
      );
      try {
        await insuranceMastersService.submitCashlessClaim(row.id);
        toast.success(
          isVidal
            ? "Claim submitted & approved by Vidal Health VINGS!"
            : "Claim submitted to insurer/TPA",
          { id: loadingToast },
        );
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
        description: "The cashless claim is cancelled and can no longer be processed. This cannot be undone.",
        confirmLabel: "Cancel Claim",
        cancelLabel: "Keep Claim",
      });
      if (!confirmed) return;
      const loadingToast = toast.loading("Cancelling claim...");
      try {
        await insuranceMastersService.cancelCashlessClaim(row.id);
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
      decideForm.reset({ status: "APPROVED", approvedAmount: String(row.requestedAmount), remarks: "" });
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
      await insuranceMastersService.decideCashlessClaim(decideRow.id, payload);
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
        settledAmount: String(row.approvedAmount ?? row.requestedAmount),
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
    const loadingToast = toast.loading("Recording settlement...");
    try {
      setSaving(true);
      await insuranceMastersService.settleCashlessClaim(settleRow.id, payload);
      toast.success("Claim settled successfully", { id: loadingToast });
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

  const handleVingsSyncSettlement = useCallback(
    async (claim: ClaimRow) => {
      const loadingToast = toast.loading("Syncing settlement remittance from Vidal VINGS gateway...");
      try {
        const result = await insuranceMastersService.syncVingsSettlementFromClaim("CASHLESS_CLAIM", claim.id);
        toast.success(
          `Settlement synced! UTR ${result.paymentReference || "confirmed"} credited via ${result.paymentMode || "NEFT"}.`,
          { id: loadingToast },
        );
        await loadRows();
        if (viewRow?.id === claim.id) {
          setViewRow(null);
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to sync VINGS settlement",
          { id: loadingToast },
        );
      }
    },
    [loadRows, viewRow],
  );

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
        accessorKey: "requestedAmount",
        header: "Requested",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {formatCurrency(row.original.requestedAmount)}
          </span>
        ),
      },
      {
        accessorKey: "approvedAmount",
        header: "Approved",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {formatCurrency(row.original.approvedAmount)}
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
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const isVings =
            row.original.settlementReference?.startsWith("VINGS-") ||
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
                    {claim.tpaName?.toLowerCase().includes("vidal")
                      ? "Submit to Vidal (VINGS)"
                      : "Submit to Insurer/TPA"}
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
                    <>
                      {(claim.tpaName?.toLowerCase().includes("vidal") ||
                        claim.settlementReference?.startsWith("VINGS-")) && (
                        <DropdownMenuItem
                          className="text-emerald-600 dark:text-emerald-400 font-medium"
                          onClick={() => void handleVingsSyncSettlement(claim)}
                        >
                          <CircleDollarSign className="w-4 h-4 mr-2" />
                          Sync Vidal (VINGS) Settlement
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => openSettle(claim)}>
                        <Wallet className="w-4 h-4 mr-2" />
                        Record Settlement
                      </DropdownMenuItem>
                    </>
                  )}
                {claim.status === "SETTLED" && (
                  <DropdownMenuItem onClick={() => router.push("/insurance/settlements")}>
                    <Receipt className="w-4 h-4 mr-2" />
                    View in Settlements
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
    [canManage, handleCancelClaim, handleSubmitClaim, handleVingsSyncSettlement, openDecide, openEdit, openSettle, router],
  );

  return (
    <>
      <PageHeader
        title="Cashless Claims"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "Cashless Claims" }]}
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
                  setStatusFilter(value as CashlessClaimStatusFilter)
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
              <p className="text-gray-600 dark:text-zinc-400">No cashless claims found</p>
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
                {editingRow ? "Edit Claim" : "New Cashless Claim"}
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
                    Approved Pre-Authorization
                  </Label>
                  <Controller
                    control={createForm.control}
                    name="preAuthorizationId"
                    render={({ field }) => (
                      <Select
                        value={field.value || "none"}
                        onValueChange={(value) => {
                          const nextId = value === "none" ? "" : value;
                          field.onChange(nextId);
                          const nextHbpId =
                            (preAuths.find((item) => item.id === nextId) as
                              | { hbpPackageId?: string | null }
                              | undefined)?.hbpPackageId ?? null;
                          if (nextHbpId) {
                            createForm.setValue("hbpPackageId", nextHbpId);
                            const pkg = hbpPackages.find((item) => item.id === nextHbpId);
                            if (pkg) {
                              createForm.setValue("packageCode", pkg.packageCode);
                              createForm.setValue("packageName", pkg.packageName);
                            }
                          } else if (preAuthHbpPackageId) {
                            createForm.setValue("hbpPackageId", "");
                          }
                        }}
                      >
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="None" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {preAuths.map((preAuth) => (
                            <SelectItem key={preAuth.id} value={preAuth.id}>
                              {preAuth.preAuthNumber} · {preAuth.patientName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                    Optional — link this claim to an already-approved authorization request.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Diagnosis / Treatment *
                  </Label>
                  <Textarea
                    {...createForm.register("diagnosis")}
                    className="text-sm min-h-[80px]"
                    placeholder="e.g. Appendectomy under general anaesthesia"
                  />
                  {createForm.formState.errors.diagnosis?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.diagnosis.message}
                    </p>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Requested Amount *
                  </Label>
                  <Input
                    type="number"
                    {...createForm.register("requestedAmount")}
                    className="h-9 text-sm"
                    placeholder="85000"
                  />
                  {createForm.formState.errors.requestedAmount?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.requestedAmount.message}
                    </p>
                  )}
                </div>
                {isGovernmentSchemeLink && (
                  <div className="space-y-3">
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        HBP Package
                      </Label>
                      <Input
                        value={hbpSearch}
                        onChange={(event) => setHbpSearch(event.target.value)}
                        disabled={hbpLockedByPreAuth}
                        className="h-9 text-sm mb-2"
                        placeholder="Search packages by code, name or specialty..."
                      />
                      <Select
                        value={selectedHbpPackageId || "none"}
                        disabled={hbpLockedByPreAuth}
                        onValueChange={(value) => {
                          if (value === "none") {
                            createForm.setValue("hbpPackageId", "");
                            return;
                          }
                          const pkg = hbpPackages.find((item) => item.id === value);
                          if (!pkg) return;
                          createForm.setValue("hbpPackageId", pkg.id);
                          createForm.setValue("packageCode", pkg.packageCode);
                          createForm.setValue("packageName", pkg.packageName);
                        }}
                      >
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select HBP package" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None (enter package manually)</SelectItem>
                          {filteredHbpPackages.map((pkg) => (
                            <SelectItem key={pkg.id} value={pkg.id}>
                              {pkg.packageCode} · {pkg.packageName} ({formatCurrency(pkg.rate)})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {hbpLockedByPreAuth && (
                        <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                          Package is taken from the linked pre-authorization.
                        </p>
                      )}
                      {selectedHbpPackage && (
                        <p className="mt-1 text-xs text-gray-600 dark:text-zinc-400">
                          Package rate: {formatCurrency(selectedHbpPackage.rate)}
                          {selectedHbpPackage.specialty ? ` · ${selectedHbpPackage.specialty}` : ""}
                        </p>
                      )}
                      {exceedsHbpRate && selectedHbpPackage && (
                        <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                          Claimed amount exceeds the HBP package rate of{" "}
                          {formatCurrency(selectedHbpPackage.rate)}. The claim will be rejected.
                        </p>
                      )}
                    </div>
                    {!selectedHbpPackageId && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Package Code
                          </Label>
                          <Input
                            {...createForm.register("packageCode")}
                            className="h-9 text-sm"
                            placeholder="e.g. HBP-2.0-ORTH-001"
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Package Name
                          </Label>
                          <Input
                            {...createForm.register("packageName")}
                            className="h-9 text-sm"
                            placeholder="e.g. Total Knee Replacement"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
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
                  {decideRow.claimNumber} · Requested {formatCurrency(decideRow.requestedAmount)}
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
                  Confirm Settlement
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
                  { label: "Requested", value: formatCurrency(viewRow.requestedAmount) },
                  { label: "Approved", value: formatCurrency(viewRow.approvedAmount) },
                  { label: "Settled", value: formatCurrency(viewRow.settledAmount) },
                  { label: "Settlement Ref", value: viewRow.settlementReference ?? "—" },
                  { label: "Package Code", value: viewRow.packageCode ?? "—" },
                  { label: "Package Name", value: viewRow.packageName ?? "—" },
                  { label: "Pre-Authorization", value: viewRow.preAuthNumber },
                  { label: "Discharge Auth", value: viewRow.dischargeAuthNumber },
                  { label: "Submitted", value: formatDateTime(viewRow.submittedAt) },
                  { label: "Decided", value: formatDateTime(viewRow.decisionAt) },
                  { label: "Settled At", value: formatDateTime(viewRow.settledAt) },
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
                  <p className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">
                    {viewRow.remarks}
                  </p>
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
            <div className="flex items-center justify-between gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                {canManage &&
                  (viewRow.status === "APPROVED" || viewRow.status === "PARTIALLY_APPROVED") &&
                  (viewRow.tpaName?.toLowerCase().includes("vidal") ||
                    viewRow.settlementReference?.startsWith("VINGS-")) && (
                    <Button
                      size="sm"
                      className="bg-emerald-600 hover:bg-emerald-700 text-white"
                      onClick={() => void handleVingsSyncSettlement(viewRow)}
                    >
                      <CircleDollarSign className="w-4 h-4 mr-1.5" />
                      Sync Vidal (VINGS) Settlement
                    </Button>
                  )}
                {viewRow.status === "SETTLED" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-200"
                    onClick={() => router.push("/insurance/settlements")}
                  >
                    <Receipt className="w-4 h-4 mr-1.5" />
                    View in Settlements
                  </Button>
                )}
              </div>
              <Button variant="outline" onClick={() => setViewRow(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title="Delete Cashless Claim"
        description={`Are you sure you want to delete Claim ${pendingDelete?.claimNumber} for ${pendingDelete?.patientName}? This action cannot be undone and the claim will be permanently removed.`}
        confirmLabel="Delete Cashless Claim"
        onClose={() => setPendingDelete(null)}
        onConfirm={handleDelete}
      />
    </>
  );
}

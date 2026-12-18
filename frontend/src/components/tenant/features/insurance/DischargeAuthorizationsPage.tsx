"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Ban,
  Edit,
  Eye,
  FileCheck2,
  FileText,
  Loader2,
  LogOut,
  MessageSquareReply,
  MoreHorizontal,
  Plus,
  Save,
  Search,
  SendHorizonal,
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
  type DischargeAuthorizationStatusFilter,
  type DischargeAuthorizationHistoryEntry,
  type PreAuthorizationItem,
} from "@/services/insurance-masters.service";

const MANAGE_PERMISSION = "tenant:insurance.discharge-authorization:update";
const CREATE_PERMISSION = "tenant:insurance.discharge-authorization:create";

type DischargeAuthStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "QUERY"
  | "APPROVED"
  | "PARTIALLY_APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED";

const STATUS_LABELS: Record<DischargeAuthStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under Review",
  QUERY: "Query Raised",
  APPROVED: "Approved",
  PARTIALLY_APPROVED: "Partially Approved",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

const STATUS_CLASSES: Record<DischargeAuthStatus, string> = {
  DRAFT: "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700",
  SUBMITTED: "bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900",
  UNDER_REVIEW: "bg-indigo-500/10 text-indigo-600 border-indigo-200 dark:border-indigo-900",
  QUERY: "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900",
  APPROVED: "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900",
  PARTIALLY_APPROVED: "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900",
  REJECTED: "bg-red-500/10 text-red-600 border-red-200 dark:border-red-900",
  CANCELLED: "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700",
  EXPIRED: "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700",
};

type DischargeAuthRow = {
  id: string;
  branchName: string;
  patientInsuranceLinkId: string;
  patientName: string;
  patientNumber: string;
  insurerName: string;
  tpaName: string;
  memberId: string;
  preAuthorizationId: string;
  preAuthNumber: string;
  dischargeAuthNumber: string;
  billReference: string | null;
  surgeryDetails: string | null;
  dischargeSummary: string | null;
  requestedAmount: number;
  approvedAmount: number | null;
  patientPayableAmount: number | null;
  externalReference: string | null;
  status: DischargeAuthStatus;
  remarks: string | null;
  submittedAt: string | null;
  decisionAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const createFormSchema = z.object({
  preAuthorizationId: z.string().trim().min(1, "Approved pre-authorization is required"),
  billReference: z.string().trim().max(100).optional().or(z.literal("")),
  surgeryDetails: z.string().trim().max(4000).optional().or(z.literal("")),
  dischargeSummary: z.string().trim().max(4000).optional().or(z.literal("")),
  requestedAmount: z
    .string()
    .trim()
    .min(1, "Final bill amount is required")
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) >= 0, "Must be 0 or more"),
});
type CreateFormValues = z.infer<typeof createFormSchema>;
const emptyCreateValues: CreateFormValues = {
  preAuthorizationId: "",
  billReference: "",
  surgeryDetails: "",
  dischargeSummary: "",
  requestedAmount: "",
};

const decideFormSchema = z.object({
  status: z.enum(["APPROVED", "PARTIALLY_APPROVED", "REJECTED", "QUERY"]),
  approvedAmount: z.string().trim().optional().or(z.literal("")),
  externalReference: z.string().trim().max(100).optional().or(z.literal("")),
  remarks: z.string().trim().max(2000).optional().or(z.literal("")),
});
type DecideFormValues = z.infer<typeof decideFormSchema>;

const respondFormSchema = z.object({
  response: z.string().trim().min(1, "Response is required").max(2000),
});
type RespondFormValues = z.infer<typeof respondFormSchema>;

function mapRow(item: {
  id: string;
  branchName?: string | null;
  patientInsuranceLinkId: string;
  patientName?: string | null;
  patientNumber?: string | null;
  insurerName?: string | null;
  tpaName?: string | null;
  memberId?: string | null;
  preAuthorizationId: string;
  preAuthNumber?: string | null;
  dischargeAuthNumber: string;
  billReference?: string | null;
  surgeryDetails?: string | null;
  dischargeSummary?: string | null;
  requestedAmount: number;
  approvedAmount?: number | null;
  patientPayableAmount?: number | null;
  externalReference?: string | null;
  status: string;
  remarks?: string | null;
  submittedAt?: string | null;
  decisionAt?: string | null;
  createdAt: string;
  updatedAt: string;
}): DischargeAuthRow {
  return {
    id: item.id,
    branchName: item.branchName ?? "—",
    patientInsuranceLinkId: item.patientInsuranceLinkId,
    patientName: item.patientName ?? "—",
    patientNumber: item.patientNumber ?? "—",
    insurerName: item.insurerName ?? "—",
    tpaName: item.tpaName ?? "—",
    memberId: item.memberId ?? "—",
    preAuthorizationId: item.preAuthorizationId,
    preAuthNumber: item.preAuthNumber ?? "—",
    dischargeAuthNumber: item.dischargeAuthNumber,
    billReference: item.billReference ?? null,
    surgeryDetails: item.surgeryDetails ?? null,
    dischargeSummary: item.dischargeSummary ?? null,
    requestedAmount: item.requestedAmount,
    approvedAmount: item.approvedAmount ?? null,
    patientPayableAmount: item.patientPayableAmount ?? null,
    externalReference: item.externalReference ?? null,
    status: (item.status as DischargeAuthStatus) ?? "DRAFT",
    remarks: item.remarks ?? null,
    submittedAt: item.submittedAt ?? null,
    decisionAt: item.decisionAt ?? null,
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
function summarizeHistoryEntry(entry: DischargeAuthorizationHistoryEntry): string {
  const oldStatus = entry.oldData?.status as string | undefined;
  const newStatus = entry.newData?.status as string | undefined;
  if (oldStatus && newStatus && oldStatus !== newStatus) {
    return `Status changed: ${STATUS_LABELS[oldStatus as DischargeAuthStatus] ?? oldStatus} → ${STATUS_LABELS[newStatus as DischargeAuthStatus] ?? newStatus}`;
  }
  const oldAmount = entry.oldData?.approvedAmount;
  const newAmount = entry.newData?.approvedAmount;
  if (newAmount !== undefined && oldAmount !== newAmount) {
    return `Approved amount set to ${formatCurrency(Number(newAmount) || null)}`;
  }
  return ACTION_LABELS[entry.action] ?? entry.action;
}

export function DischargeAuthorizationsPage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);

  const [preAuths, setPreAuths] = useState<PreAuthorizationItem[]>([]);

  const [rows, setRows] = useState<DischargeAuthRow[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<DischargeAuthorizationStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<DischargeAuthRow | null>(null);
  const [viewRow, setViewRow] = useState<DischargeAuthRow | null>(null);
  const [historyEntries, setHistoryEntries] = useState<DischargeAuthorizationHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [decideRow, setDecideRow] = useState<DischargeAuthRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DischargeAuthRow | null>(null);
  const [respondRow, setRespondRow] = useState<DischargeAuthRow | null>(null);

  const createForm = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: emptyCreateValues,
  });
  const decideForm = useForm<DecideFormValues>({
    resolver: zodResolver(decideFormSchema),
    defaultValues: { status: "APPROVED", approvedAmount: "", externalReference: "", remarks: "" },
  });
  const decideStatus = decideForm.watch("status");
  const respondForm = useForm<RespondFormValues>({
    resolver: zodResolver(respondFormSchema),
    defaultValues: { response: "" },
  });

  const [invoices, setInvoices] = useState<
    { id: string; invoiceNumber: string; total: number; status: string }[]
  >([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const selectedPreAuthId = createForm.watch("preAuthorizationId");

  useEffect(() => {
    void insuranceMastersService
      .lookupApprovedPreAuthorizations(200)
      .then(setPreAuths)
      .catch(() => toast.error("Failed to load approved pre-authorizations"));
  }, []);

  useEffect(() => {
    const preAuth = preAuths.find((p) => p.id === selectedPreAuthId);
    if (!preAuth) {
      setInvoices([]);
      return;
    }
    setLoadingInvoices(true);
    void insuranceMastersService
      .lookupDischargeAuthorizationInvoices(preAuth.patientInsuranceLinkId)
      .then(setInvoices)
      .catch(() => {
        toast.error("Failed to load patient invoices");
        setInvoices([]);
      })
      .finally(() => setLoadingInvoices(false));
  }, [preAuths, selectedPreAuthId]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, debouncedSearch, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listDischargeAuthorizations({
        search: debouncedSearch,
        status: statusFilter,
        page: currentPage,
        pageSize,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load discharge authorizations",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, pageSize, statusFilter]);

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
      .getDischargeAuthorizationHistory(viewRow.id)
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
    (row: DischargeAuthRow) => {
      if (!canManage || row.status !== "DRAFT") return;
      setEditingRow(row);
      createForm.reset({
        preAuthorizationId: row.preAuthorizationId,
        billReference: row.billReference ?? "",
        surgeryDetails: row.surgeryDetails ?? "",
        dischargeSummary: row.dischargeSummary ?? "",
        requestedAmount: String(row.requestedAmount),
      });
      setIsCreateOpen(true);
    },
    [canManage, createForm],
  );

  const handleCreateOrUpdate = async (values: CreateFormValues) => {
    const selectedPreAuth = preAuths.find((p) => p.id === values.preAuthorizationId);
    const payload = {
      branchId: selectedPreAuth?.branchId ?? "",
      patientInsuranceLinkId: selectedPreAuth?.patientInsuranceLinkId ?? "",
      preAuthorizationId: values.preAuthorizationId,
      billReference: values.billReference?.trim() || undefined,
      surgeryDetails: values.surgeryDetails?.trim() || undefined,
      dischargeSummary: values.dischargeSummary?.trim() || undefined,
      requestedAmount: Number(values.requestedAmount),
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating discharge authorization..." : "Creating discharge authorization...",
    );
    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updateDischargeAuthorization(editingRow.id, payload);
      } else {
        await insuranceMastersService.createDischargeAuthorization(payload);
      }
      toast.success(
        editingRow
          ? "Discharge authorization updated successfully"
          : "Discharge authorization created successfully",
        { id: loadingToast },
      );
      setIsCreateOpen(false);
      setEditingRow(null);
      createForm.reset(emptyCreateValues);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save discharge authorization",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = useCallback(async () => {
    if (!canManage || !pendingDelete || pendingDelete.status !== "DRAFT") return;
    const row = pendingDelete;
    const loadingToast = toast.loading("Deleting discharge authorization...");
    try {
      await insuranceMastersService.deleteDischargeAuthorization(row.id);
      toast.success("Discharge authorization deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      setPendingDelete(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete discharge authorization",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, pendingDelete, viewRow?.id]);

  const handleSubmitDischargeAuth = useCallback(
    async (row: DischargeAuthRow) => {
      if (!canManage) return;
      const isVidal =
        row.tpaName?.toLowerCase().includes("vidal") ||
        row.externalReference?.startsWith("VINGS-");
      const loadingToast = toast.loading(
        isVidal
          ? "Submitting discharge authorization to Vidal VINGS gateway..."
          : "Submitting to insurer/TPA...",
      );
      try {
        const res = await insuranceMastersService.submitDischargeAuthorization(row.id);
        if (res.status === "APPROVED") {
          toast.success(
            isVidal
              ? `Vidal VINGS Discharge Authorized! Approved cashless: ₹${Number(res.approvedAmount || 0).toLocaleString("en-IN")}`
              : "Discharge authorization approved",
            { id: loadingToast },
          );
        } else {
          toast.success("Discharge authorization submitted", { id: loadingToast });
        }
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to submit",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows],
  );

  const handleGenerateCashlessClaim = useCallback(
    async (row: DischargeAuthRow) => {
      if (!canManage) return;
      const isVidal =
        row.tpaName?.toLowerCase().includes("vidal") ||
        row.externalReference?.startsWith("VINGS-");
      const loadingToast = toast.loading(
        isVidal
          ? "Generating Final Cashless Claim & Syncing with Vidal VINGS..."
          : "Generating Final Cashless Claim from Discharge Authorization...",
      );
      try {
        const res = await insuranceMastersService.createCashlessClaimFromDischargeAuth(row.id);
        toast.success(
          `Cashless Claim ${res.claimNumber} generated (${res.status})! ${
            res.approvedAmount ? `Approved: ₹${Number(res.approvedAmount).toLocaleString("en-IN")}` : ""
          }`,
          { id: loadingToast },
        );
        router.push("/insurance/cashless-claims");
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Failed to generate cashless claim from discharge authorization",
          { id: loadingToast },
        );
      }
    },
    [canManage, router],
  );

  const handleCancelDischargeAuth = useCallback(
    async (row: DischargeAuthRow) => {
      if (!canManage) return;
      const confirmed = await confirmAction({
        title: `Cancel discharge authorization ${row.dischargeAuthNumber}?`,
        description: "The discharge authorization is cancelled and can no longer be processed. This cannot be undone.",
        confirmLabel: "Cancel Authorization",
        cancelLabel: "Keep Authorization",
      });
      if (!confirmed) return;
      const loadingToast = toast.loading("Cancelling...");
      try {
        await insuranceMastersService.cancelDischargeAuthorization(row.id);
        toast.success("Discharge authorization cancelled", { id: loadingToast });
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to cancel",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows],
  );

  const openDecide = useCallback(
    (row: DischargeAuthRow) => {
      if (!canManage || (row.status !== "SUBMITTED" && row.status !== "UNDER_REVIEW")) return;
      setDecideRow(row);
      decideForm.reset({
        status: "APPROVED",
        approvedAmount: String(row.requestedAmount),
        externalReference: row.externalReference ?? "",
        remarks: "",
      });
    },
    [canManage, decideForm],
  );

  const handleDecide = async (values: DecideFormValues) => {
    if (!decideRow) return;
    const payload = {
      status: values.status,
      approvedAmount:
        values.status === "REJECTED" || values.status === "QUERY"
          ? undefined
          : values.approvedAmount
            ? Number(values.approvedAmount)
            : undefined,
      externalReference: values.externalReference?.trim() || undefined,
      remarks: values.remarks?.trim() || undefined,
    };
    const loadingToast = toast.loading("Recording decision...");
    try {
      setSaving(true);
      await insuranceMastersService.decideDischargeAuthorization(decideRow.id, payload);
      toast.success(
        values.status === "QUERY" ? "Query raised" : "Decision recorded",
        { id: loadingToast },
      );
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

  const openRespond = useCallback(
    (row: DischargeAuthRow) => {
      if (!canManage || row.status !== "QUERY") return;
      setRespondRow(row);
      respondForm.reset({ response: "" });
    },
    [canManage, respondForm],
  );

  const handleRespond = async (values: RespondFormValues) => {
    if (!respondRow) return;
    const loadingToast = toast.loading("Sending response...");
    try {
      setSaving(true);
      await insuranceMastersService.respondDischargeAuthorizationQuery(respondRow.id, {
        response: values.response.trim(),
      });
      toast.success("Query response recorded", { id: loadingToast });
      setRespondRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to respond",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<DischargeAuthRow>[] = useMemo(
    () => [
      {
        accessorKey: "dischargeAuthNumber",
        header: "Discharge Auth",
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {row.original.dischargeAuthNumber}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.patientName} · {row.original.patientNumber}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "preAuthNumber",
        header: "Pre-Auth",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.preAuthNumber}
          </span>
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
        header: "Final Bill",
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
        accessorKey: "patientPayableAmount",
        header: "Patient Payable",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {formatCurrency(row.original.patientPayableAmount)}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <div className="flex flex-col gap-1 items-start">
            <Badge
              variant="outline"
              className={`text-[0.625rem] px-1.5 py-0 ${STATUS_CLASSES[row.original.status]}`}
            >
              {STATUS_LABELS[row.original.status]}
            </Badge>
            {row.original.externalReference?.startsWith("VINGS-") && (
              <Badge
                variant="outline"
                className="text-[0.625rem] px-1 py-0 bg-emerald-500/10 text-emerald-600 border-emerald-300 dark:border-emerald-800"
              >
                VINGS
              </Badge>
            )}
          </div>
        ),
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
                {canManage && item.status === "DRAFT" && (
                  <DropdownMenuItem onClick={() => openEdit(item)}>
                    <Edit className="w-4 h-4 mr-2" />
                    Edit
                  </DropdownMenuItem>
                )}
                {canManage && item.status === "DRAFT" && (
                  <DropdownMenuItem onClick={() => void handleSubmitDischargeAuth(item)}>
                    <SendHorizonal className="w-4 h-4 mr-2" />
                    {item.tpaName?.toLowerCase().includes("vidal")
                      ? "Submit to Vidal (VINGS)"
                      : "Submit to Insurer/TPA"}
                  </DropdownMenuItem>
                )}
                {canManage &&
                  (item.status === "APPROVED" || item.status === "PARTIALLY_APPROVED") && (
                    <DropdownMenuItem
                      className="text-emerald-600 dark:text-emerald-400 font-medium"
                      onClick={() => void handleGenerateCashlessClaim(item)}
                    >
                      <FileText className="w-4 h-4 mr-2" />
                      Generate Cashless Claim
                    </DropdownMenuItem>
                  )}
                {canManage &&
                  (item.status === "SUBMITTED" || item.status === "UNDER_REVIEW") && (
                    <DropdownMenuItem onClick={() => openDecide(item)}>
                      <FileCheck2 className="w-4 h-4 mr-2" />
                      Record Decision
                    </DropdownMenuItem>
                  )}
                {canManage && item.status === "QUERY" && (
                  <DropdownMenuItem onClick={() => openRespond(item)}>
                    <MessageSquareReply className="w-4 h-4 mr-2" />
                    Respond to Query
                  </DropdownMenuItem>
                )}
                {canManage &&
                  ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "QUERY"].includes(item.status) && (
                    <DropdownMenuItem
                      className="text-amber-600 dark:text-amber-400"
                      onClick={() => void handleCancelDischargeAuth(item)}
                    >
                      <Ban className="w-4 h-4 mr-2" />
                      Cancel
                    </DropdownMenuItem>
                  )}
                {canManage && item.status === "DRAFT" && (
                  <DropdownMenuItem
                    className="text-red-600 dark:text-red-400"
                    onClick={() => setPendingDelete(item)}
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
    [
      canManage,
      handleCancelDischargeAuth,
      handleGenerateCashlessClaim,
      handleSubmitDischargeAuth,
      openDecide,
      openEdit,
      openRespond,
    ],
  );

  return (
    <>
      <PageHeader
        title="Discharge Authorizations"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "Discharge Authorizations" }]}
        actions={
          canCreate
            ? [
              {
                label: "New Request",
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
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 md:col-span-8 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search by discharge auth #, patient, insurer..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm w-full"
                />
              </div>
              <div className="col-span-12 md:col-span-4">
                <Select
                  value={statusFilter}
                  onValueChange={(value) =>
                    setStatusFilter(value as DischargeAuthorizationStatusFilter)
                  }
                >
                  <SelectTrigger className="h-9 text-sm w-full">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    {(Object.keys(STATUS_LABELS) as DischargeAuthStatus[]).map((status) => (
                      <SelectItem key={status} value={status}>
                        {STATUS_LABELS[status]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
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
          loadingText="Refreshing discharge authorizations..."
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
              <LogOut className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No discharge authorizations found</p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} requests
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
                {editingRow ? "Edit Discharge Authorization" : "New Discharge Authorization"}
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
                    Approved Pre-Authorization *
                  </Label>
                  <Controller
                    control={createForm.control}
                    name="preAuthorizationId"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={Boolean(editingRow)}
                      >
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select an approved pre-authorization" />
                        </SelectTrigger>
                        <SelectContent>
                          {preAuths.map((preAuth) => (
                            <SelectItem key={preAuth.id} value={preAuth.id}>
                              {preAuth.preAuthNumber} · {preAuth.patientName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {createForm.formState.errors.preAuthorizationId?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.preAuthorizationId.message}
                    </p>
                  )}
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                    Only approved or partially approved pre-authorizations are shown.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Bill Reference
                  </Label>
                  <Controller
                    control={createForm.control}
                    name="billReference"
                    render={({ field }) => (
                      <Select
                        value={field.value || "none"}
                        onValueChange={(value) =>
                          field.onChange(value === "none" ? "" : value)
                        }
                        disabled={!selectedPreAuthId || loadingInvoices}
                      >
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue
                            placeholder={
                              !selectedPreAuthId
                                ? "Select a pre-authorization first"
                                : loadingInvoices
                                  ? "Loading invoices..."
                                  : "None"
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {invoices.map((invoice) => (
                            <SelectItem key={invoice.id} value={invoice.invoiceNumber}>
                              {invoice.invoiceNumber} · {formatCurrency(invoice.total)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                    {selectedPreAuthId && !loadingInvoices && invoices.length === 0
                      ? "No invoices found for this patient yet."
                      : "Picked from the patient's real invoices — can no longer be typed."}
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Surgery / Procedure Details
                  </Label>
                  <Textarea
                    {...createForm.register("surgeryDetails")}
                    className="text-sm min-h-[70px]"
                    placeholder="e.g. Laparoscopic appendectomy performed under GA; no intra-operative complications."
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Discharge Summary
                  </Label>
                  <Textarea
                    {...createForm.register("dischargeSummary")}
                    className="text-sm min-h-[70px]"
                    placeholder="e.g. Patient stable at discharge; advised wound care and follow-up in 7 days."
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Final Bill Amount *
                  </Label>
                  <Input
                    type="number"
                    {...createForm.register("requestedAmount")}
                    className="h-9 text-sm"
                    placeholder="92000"
                  />
                  {createForm.formState.errors.requestedAmount?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.requestedAmount.message}
                    </p>
                  )}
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
                  {decideRow.dischargeAuthNumber} · Final bill {formatCurrency(decideRow.requestedAmount)}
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
                          <SelectItem value="QUERY">Raise a Query</SelectItem>
                          <SelectItem value="REJECTED">Rejected</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                {(decideStatus === "APPROVED" || decideStatus === "PARTIALLY_APPROVED") && (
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
                    TPA Case Reference
                  </Label>
                  <Input
                    {...decideForm.register("externalReference")}
                    className="h-9 text-sm"
                    placeholder="e.g. TPA-DA-887766"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    {decideStatus === "QUERY" ? "Query Text *" : "Remarks"}
                  </Label>
                  <Textarea
                    {...decideForm.register("remarks")}
                    className="text-sm min-h-[70px]"
                    placeholder={
                      decideStatus === "QUERY"
                        ? "e.g. Please share the final pharmacy bill."
                        : "Optional notes..."
                    }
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

      {respondRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setRespondRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Respond to Query
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setRespondRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={respondForm.handleSubmit(handleRespond)}>
              <div className="px-6 py-4 space-y-4">
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Query from insurer/TPA
                  </span>
                  <p className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">
                    {respondRow.remarks}
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Your Response *
                  </Label>
                  <Textarea
                    {...respondForm.register("response")}
                    className="text-sm min-h-[90px]"
                    placeholder="e.g. Final pharmacy bill attached."
                  />
                  {respondForm.formState.errors.response?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {respondForm.formState.errors.response.message}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setRespondRow(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  Send Response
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
                  {viewRow.dischargeAuthNumber}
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
                  { label: "Pre-Authorization", value: viewRow.preAuthNumber },
                  { label: "Insurer", value: viewRow.insurerName },
                  { label: "TPA", value: viewRow.tpaName },
                  { label: "Bill Reference", value: viewRow.billReference ?? "—" },
                  { label: "Final Bill", value: formatCurrency(viewRow.requestedAmount) },
                  { label: "Approved", value: formatCurrency(viewRow.approvedAmount) },
                  { label: "Patient Payable", value: formatCurrency(viewRow.patientPayableAmount) },
                  { label: "TPA Reference", value: viewRow.externalReference ?? "—" },
                  { label: "Submitted", value: formatDateTime(viewRow.submittedAt) },
                  { label: "Decided", value: formatDateTime(viewRow.decisionAt) },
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
              {viewRow.surgeryDetails && (
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Surgery / Procedure Details
                  </span>
                  <p className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">
                    {viewRow.surgeryDetails}
                  </p>
                </div>
              )}
              {viewRow.dischargeSummary && (
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Discharge Summary
                  </span>
                  <p className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">
                    {viewRow.dischargeSummary}
                  </p>
                </div>
              )}
              {viewRow.remarks && (
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Remarks / Query Thread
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
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              <Button variant="outline" onClick={() => setViewRow(null)}>
                Close
              </Button>
              {canManage && viewRow.status === "DRAFT" && (
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => {
                    const rowToSubmit = viewRow;
                    setViewRow(null);
                    void handleSubmitDischargeAuth(rowToSubmit);
                  }}
                >
                  <SendHorizonal className="w-4 h-4 mr-2" />
                  {viewRow.tpaName?.toLowerCase().includes("vidal")
                    ? "Submit to Vidal (VINGS)"
                    : "Submit to Insurer/TPA"}
                </Button>
              )}
              {canManage && (viewRow.status === "APPROVED" || viewRow.status === "PARTIALLY_APPROVED") && (
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => {
                    const rowToClaim = viewRow;
                    setViewRow(null);
                    void handleGenerateCashlessClaim(rowToClaim);
                  }}
                >
                  <FileText className="w-4 h-4 mr-2" />
                  Generate Cashless Claim
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title="Delete Discharge Authorization"
        description={`Are you sure you want to delete ${pendingDelete?.dischargeAuthNumber} for ${pendingDelete?.patientName}? This action cannot be undone and the discharge authorization will be permanently removed.`}
        confirmLabel="Delete Discharge Authorization"
        onClose={() => setPendingDelete(null)}
        onConfirm={handleDelete}
      />
    </>
  );
}

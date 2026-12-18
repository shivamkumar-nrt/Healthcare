"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { HbpPackageItem } from "@/services/insurance-masters.service";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Ban,
  Edit,
  Eye,
  FileCheck2,
  Loader2,
  MessageSquareReply,
  MoreHorizontal,
  Plus,
  Save,
  Search,
  SendHorizonal,
  ShieldCheck,
  Trash2,
  TrendingUp,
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
  type PreAuthorizationStatusFilter,
  type PatientInsuranceLinkItem,
  type PreAuthorizationHistoryEntry,
} from "@/services/insurance-masters.service";

const MANAGE_PERMISSION = "tenant:insurance.pre-authorization:update";
const CREATE_PERMISSION = "tenant:insurance.pre-authorization:create";

type PreAuthStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "QUERY"
  | "APPROVED"
  | "PARTIALLY_APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED";

const STATUS_LABELS: Record<PreAuthStatus, string> = {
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

const STATUS_CLASSES: Record<PreAuthStatus, string> = {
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

type PreAuthRow = {
  id: string;
  branchName: string;
  patientInsuranceLinkId: string;
  patientName: string;
  patientNumber: string;
  insurerName: string;
  tpaName: string;
  memberId: string;
  preAuthNumber: string;
  diagnosis: string;
  procedure: string;
  requestedAmount: number;
  approvedAmount: number | null;
  externalReference: string | null;
  hbpPackageId: string | null;
  packageCode: string | null;
  packageName: string | null;
  status: PreAuthStatus;
  remarks: string | null;
  submittedAt: string | null;
  decisionAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const createFormSchema = z.object({
  patientInsuranceLinkId: z.string().trim().min(1, "Patient insurance link is required"),
  diagnosis: z.string().trim().min(1, "Diagnosis is required").max(2000),
  procedure: z.string().trim().min(1, "Procedure is required").max(500),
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
  diagnosis: "",
  procedure: "",
  requestedAmount: "",
  packageCode: "",
  packageName: "",
  hbpPackageId: "",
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

const enhanceFormSchema = z.object({
  additionalAmount: z
    .string()
    .trim()
    .min(1, "Additional amount is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Must be greater than 0"),
  reason: z.string().trim().min(3, "Please provide clinical reason/justification").max(2000),
  clinicalNotes: z.string().trim().max(2000).optional().or(z.literal("")),
});
type EnhanceFormValues = z.infer<typeof enhanceFormSchema>;

function mapRow(item: {
  id: string;
  branchName?: string | null;
  patientInsuranceLinkId: string;
  patientName?: string | null;
  patientNumber?: string | null;
  insurerName?: string | null;
  tpaName?: string | null;
  memberId?: string | null;
  preAuthNumber: string;
  diagnosis: string;
  procedure: string;
  requestedAmount: number;
  approvedAmount?: number | null;
  externalReference?: string | null;
  hbpPackageId?: string | null;
  packageCode?: string | null;
  packageName?: string | null;
  status: string;
  remarks?: string | null;
  submittedAt?: string | null;
  decisionAt?: string | null;
  createdAt: string;
  updatedAt: string;
}): PreAuthRow {
  return {
    id: item.id,
    branchName: item.branchName ?? "—",
    patientInsuranceLinkId: item.patientInsuranceLinkId,
    patientName: item.patientName ?? "—",
    patientNumber: item.patientNumber ?? "—",
    insurerName: item.insurerName ?? "—",
    tpaName: item.tpaName ?? "—",
    memberId: item.memberId ?? "—",
    preAuthNumber: item.preAuthNumber,
    diagnosis: item.diagnosis,
    procedure: item.procedure,
    requestedAmount: item.requestedAmount,
    approvedAmount: item.approvedAmount ?? null,
    externalReference: item.externalReference ?? null,
    hbpPackageId: item.hbpPackageId ?? null,
    packageCode: item.packageCode ?? null,
    packageName: item.packageName ?? null,
    status: (item.status as PreAuthStatus) ?? "DRAFT",
    remarks: item.remarks ?? null,
    submittedAt: item.submittedAt ?? null,
    decisionAt: item.decisionAt ?? null,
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
function summarizeHistoryEntry(entry: PreAuthorizationHistoryEntry): string {
  const oldStatus = entry.oldData?.status as string | undefined;
  const newStatus = entry.newData?.status as string | undefined;
  if (oldStatus && newStatus && oldStatus !== newStatus) {
    return `Status changed: ${STATUS_LABELS[oldStatus as PreAuthStatus] ?? oldStatus} → ${STATUS_LABELS[newStatus as PreAuthStatus] ?? newStatus}`;
  }
  const oldAmount = entry.oldData?.approvedAmount;
  const newAmount = entry.newData?.approvedAmount;
  if (newAmount !== undefined && oldAmount !== newAmount) {
    return `Approved amount set to ${formatCurrency(Number(newAmount) || null)}`;
  }
  return ACTION_LABELS[entry.action] ?? entry.action;
}

export function PreAuthorizationsPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);

  const [links, setLinks] = useState<PatientInsuranceLinkItem[]>([]);

  const [rows, setRows] = useState<PreAuthRow[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<PreAuthorizationStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<PreAuthRow | null>(null);
  const [viewRow, setViewRow] = useState<PreAuthRow | null>(null);
  const [historyEntries, setHistoryEntries] = useState<PreAuthorizationHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [decideRow, setDecideRow] = useState<PreAuthRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PreAuthRow | null>(null);
  const [respondRow, setRespondRow] = useState<PreAuthRow | null>(null);
  const [enhanceRow, setEnhanceRow] = useState<PreAuthRow | null>(null);

  const createForm = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: emptyCreateValues,
  });
  const decideForm = useForm<DecideFormValues>({
    resolver: zodResolver(decideFormSchema),
    defaultValues: { status: "APPROVED", approvedAmount: "", externalReference: "", remarks: "" },
  });
  const decideStatus = decideForm.watch("status");
  const selectedLinkId = createForm.watch("patientInsuranceLinkId");
  const isGovernmentSchemeLink =
    links.find((link) => link.id === selectedLinkId)?.insurerProviderTypeCode ===
    "GOVERNMENT_SCHEME";
  const selectedHbpPackageId = createForm.watch("hbpPackageId");
  const watchedRequestedAmount = createForm.watch("requestedAmount");
  const selectedLinkBranchId = links.find((link) => link.id === selectedLinkId)?.branchId;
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
  const respondForm = useForm<RespondFormValues>({
    resolver: zodResolver(respondFormSchema),
    defaultValues: { response: "" },
  });
  const enhanceForm = useForm<EnhanceFormValues>({
    resolver: zodResolver(enhanceFormSchema),
    defaultValues: { additionalAmount: "", reason: "", clinicalNotes: "" },
  });
  const enhanceAdditional = enhanceForm.watch("additionalAmount");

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
      .lookupActivePatientInsuranceLinks(200)
      .then(setLinks)
      .catch(() => toast.error("Failed to load patient insurance links"));
  }, []);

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
      const response = await insuranceMastersService.listPreAuthorizations({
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
        error instanceof Error ? error.message : "Failed to load pre-authorizations",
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
      .getPreAuthorizationHistory(viewRow.id)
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
    (row: PreAuthRow) => {
      if (!canManage || row.status !== "DRAFT") return;
      setEditingRow(row);
      createForm.reset({
        patientInsuranceLinkId: row.patientInsuranceLinkId,
        diagnosis: row.diagnosis,
        procedure: row.procedure,
        requestedAmount: String(row.requestedAmount),
        packageCode: row.packageCode ?? "",
        packageName: row.packageName ?? "",
        hbpPackageId: row.hbpPackageId ?? "",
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
      procedure: values.procedure.trim(),
      requestedAmount: Number(values.requestedAmount),
      packageCode: values.packageCode?.trim() || undefined,
      packageName: values.packageName?.trim() || undefined,
      hbpPackageId: values.hbpPackageId || undefined,
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating pre-authorization..." : "Creating pre-authorization...",
    );
    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updatePreAuthorization(editingRow.id, payload);
      } else {
        await insuranceMastersService.createPreAuthorization(payload);
      }
      toast.success(
        editingRow
          ? "Pre-authorization updated successfully"
          : "Pre-authorization created successfully",
        { id: loadingToast },
      );
      setIsCreateOpen(false);
      setEditingRow(null);
      createForm.reset(emptyCreateValues);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save pre-authorization",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = useCallback(async () => {
    if (!canManage || !pendingDelete || pendingDelete.status !== "DRAFT") return;
    const row = pendingDelete;
    const loadingToast = toast.loading("Deleting pre-authorization...");
    try {
      await insuranceMastersService.deletePreAuthorization(row.id);
      toast.success("Pre-authorization deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      setPendingDelete(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete pre-authorization",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, pendingDelete, viewRow?.id]);

  const handleSubmitPreAuth = useCallback(
    async (row: PreAuthRow) => {
      if (!canManage) return;
      const isVidal = row.tpaName?.toLowerCase().includes("vidal");
      const loadingToast = toast.loading(
        isVidal
          ? "Submitting pre-authorization to Vidal VINGS gateway..."
          : "Submitting to insurer/TPA...",
      );
      try {
        const result = await insuranceMastersService.submitPreAuthorization(row.id);
        if (result.status === "APPROVED") {
          toast.success(
            `Pre-authorization approved via VINGS! Approved: ₹${(result.approvedAmount ?? 0).toLocaleString("en-IN")}`,
            { id: loadingToast },
          );
        } else {
          toast.success("Authorization request submitted successfully", { id: loadingToast });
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

  const handleCancelPreAuth = useCallback(
    async (row: PreAuthRow) => {
      if (!canManage) return;
      const isApproved = row.status === "APPROVED" || row.status === "PARTIALLY_APPROVED";
      let reason: string | undefined;
      if (isApproved) {
        const input = window.prompt(
          `This pre-authorization is ${row.status.replace("_", " ")} (INR ${row.approvedAmount || row.requestedAmount}).\nCancelling will notify the TPA gateway to unblock the member sum-insured.\n\nPlease enter the reason for cancellation:`,
          "Procedure/surgery cancelled or postponed",
        );
        if (input === null) return;
        reason = input.trim() || "Procedure cancelled by patient/hospital";
      } else {
        const confirmed = await confirmAction({
          title: `Cancel pre-authorization ${row.preAuthNumber}?`,
          description: "The pre-authorization is cancelled and can no longer be processed. This cannot be undone.",
          confirmLabel: "Cancel Pre-Authorization",
          cancelLabel: "Keep Pre-Authorization",
        });
        if (!confirmed) return;
      }

      const loadingToast = toast.loading("Cancelling pre-authorization...");
      try {
        await insuranceMastersService.cancelPreAuthorization(row.id, reason ? { reason } : undefined);
        toast.success("Pre-authorization cancelled", { id: loadingToast });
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
    (row: PreAuthRow) => {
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
      await insuranceMastersService.decidePreAuthorization(decideRow.id, payload);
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
    (row: PreAuthRow) => {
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
      await insuranceMastersService.respondPreAuthorizationQuery(respondRow.id, {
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

  const openEnhance = useCallback(
    (row: PreAuthRow) => {
      if (!canManage || (row.status !== "APPROVED" && row.status !== "PARTIALLY_APPROVED")) return;
      setEnhanceRow(row);
      enhanceForm.reset({ additionalAmount: "", reason: "", clinicalNotes: "" });
    },
    [canManage, enhanceForm],
  );

  const handleEnhance = async (values: EnhanceFormValues) => {
    if (!enhanceRow) return;
    const isVidal = enhanceRow.tpaName?.toLowerCase().includes("vidal");
    const loadingToast = toast.loading(
      isVidal
        ? "Submitting enhancement to Vidal VINGS gateway..."
        : "Submitting enhancement request...",
    );
    try {
      setSaving(true);
      await insuranceMastersService.enhancePreAuthorization(enhanceRow.id, {
        additionalAmount: Number(values.additionalAmount),
        reason: values.reason.trim(),
        clinicalNotes: values.clinicalNotes?.trim() || undefined,
      });
      toast.success(
        isVidal
          ? "Pre-authorization enhanced via VINGS! New approved amount updated."
          : "Pre-authorization enhancement submitted successfully",
        { id: loadingToast },
      );
      setEnhanceRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to enhance pre-authorization",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<PreAuthRow>[] = useMemo(
    () => [
      {
        accessorKey: "preAuthNumber",
        header: "Pre-Auth",
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {row.original.preAuthNumber}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.patientName} · {row.original.patientNumber}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "insurerName",
        header: "Insurer / TPA",
        enableSorting: false,
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {row.original.insurerName}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.tpaName ? `${row.original.tpaName} · ` : ""}{row.original.memberId}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "procedure",
        header: "Procedure",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300 truncate block max-w-[220px]">
            {row.original.procedure}
          </span>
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
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5 flex-wrap">
            <Badge
              variant="outline"
              className={`text-[0.625rem] px-1.5 py-0 ${STATUS_CLASSES[row.original.status]}`}
            >
              {STATUS_LABELS[row.original.status]}
            </Badge>
            {row.original.externalReference?.startsWith("VINGS-") && (
              <Badge
                variant="outline"
                className="text-[0.625rem] px-1.5 py-0 border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20"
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
          const preAuth = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={() => setViewRow(preAuth)}>
                  <Eye className="w-4 h-4 mr-2" />
                  View Details
                </DropdownMenuItem>
                {canManage && preAuth.status === "DRAFT" && (
                  <DropdownMenuItem onClick={() => openEdit(preAuth)}>
                    <Edit className="w-4 h-4 mr-2" />
                    Edit
                  </DropdownMenuItem>
                )}
                {canManage && preAuth.status === "DRAFT" && (
                  <DropdownMenuItem onClick={() => void handleSubmitPreAuth(preAuth)}>
                    <SendHorizonal className="w-4 h-4 mr-2" />
                    {preAuth.tpaName?.toLowerCase().includes("vidal")
                      ? "Submit to Vidal (VINGS)"
                      : "Submit to Insurer/TPA"}
                  </DropdownMenuItem>
                )}
                {canManage &&
                  (preAuth.status === "SUBMITTED" || preAuth.status === "UNDER_REVIEW") && (
                    <DropdownMenuItem onClick={() => openDecide(preAuth)}>
                      <FileCheck2 className="w-4 h-4 mr-2" />
                      Record Decision
                    </DropdownMenuItem>
                  )}
                {canManage && preAuth.status === "QUERY" && (
                  <DropdownMenuItem onClick={() => openRespond(preAuth)}>
                    <MessageSquareReply className="w-4 h-4 mr-2" />
                    Respond to Query
                  </DropdownMenuItem>
                )}
                {canManage &&
                  (preAuth.status === "APPROVED" || preAuth.status === "PARTIALLY_APPROVED") && (
                    <DropdownMenuItem onClick={() => openEnhance(preAuth)}>
                      <TrendingUp className="w-4 h-4 mr-2 text-blue-500" />
                      Enhance Pre-Auth
                    </DropdownMenuItem>
                  )}
                {canManage &&
                  ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "QUERY", "APPROVED", "PARTIALLY_APPROVED"].includes(preAuth.status) && (
                    <DropdownMenuItem
                      className="text-amber-600 dark:text-amber-400"
                      onClick={() => void handleCancelPreAuth(preAuth)}
                    >
                      <Ban className="w-4 h-4 mr-2" />
                      Cancel
                    </DropdownMenuItem>
                  )}
                {canManage && preAuth.status === "DRAFT" && (
                  <DropdownMenuItem
                    className="text-red-600 dark:text-red-400"
                    onClick={() => setPendingDelete(preAuth)}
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
    [canManage, handleCancelPreAuth, handleSubmitPreAuth, openDecide, openEdit, openEnhance, openRespond],
  );

  return (
    <>
      <PageHeader
        title="Pre-Authorizations"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "Pre-Authorizations" }]}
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
                  placeholder="Search by pre-auth #, patient, insurer..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm w-full"
                />
              </div>
              <div className="col-span-12 md:col-span-4">
                <Select
                  value={statusFilter}
                  onValueChange={(value) =>
                    setStatusFilter(value as PreAuthorizationStatusFilter)
                  }
                >
                  <SelectTrigger className="h-9 text-sm w-full">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    {(Object.keys(STATUS_LABELS) as PreAuthStatus[]).map((status) => (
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
          loadingText="Refreshing pre-authorizations..."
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
              <ShieldCheck className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No pre-authorizations found</p>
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
                {editingRow ? "Edit Pre-Authorization" : "New Authorization Request"}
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
                    Diagnosis *
                  </Label>
                  <Textarea
                    {...createForm.register("diagnosis")}
                    className="text-sm min-h-[70px]"
                    placeholder="e.g. Suspected acute appendicitis"
                  />
                  {createForm.formState.errors.diagnosis?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.diagnosis.message}
                    </p>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Procedure / Treatment *
                  </Label>
                  <Input
                    {...createForm.register("procedure")}
                    className="h-9 text-sm"
                    placeholder="e.g. Laparoscopic appendectomy"
                  />
                  {createForm.formState.errors.procedure?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.procedure.message}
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
                        className="h-9 text-sm mb-2"
                        placeholder="Search packages by code, name or specialty..."
                      />
                      <Select
                        value={selectedHbpPackageId || "none"}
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
                      {selectedHbpPackage && (
                        <p className="mt-1 text-xs text-gray-600 dark:text-zinc-400">
                          Package rate: {formatCurrency(selectedHbpPackage.rate)}
                          {selectedHbpPackage.specialty ? ` · ${selectedHbpPackage.specialty}` : ""}
                        </p>
                      )}
                      {exceedsHbpRate && selectedHbpPackage && (
                        <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                          Requested amount exceeds the HBP package rate of{" "}
                          {formatCurrency(selectedHbpPackage.rate)}. The request will be rejected.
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
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Requested Amount (Estimate) *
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
                  {decideRow.preAuthNumber} · Requested {formatCurrency(decideRow.requestedAmount)}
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
                    placeholder="e.g. TPA-CASE-887766"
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
                        ? "e.g. Please share the latest lab reports to proceed."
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
                    placeholder="e.g. Lab reports attached; CBC and CRP within range."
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

      {enhanceRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setEnhanceRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="flex items-center gap-2">
                <TrendingUp className="w-5 h-5" />
                <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                  Enhance Pre-Authorization
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setEnhanceRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={enhanceForm.handleSubmit(handleEnhance)}>
              <div className="px-6 py-4 space-y-4">
                <div className="p-3 rounded-md bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-gray-500 dark:text-zinc-400">Pre-Auth #:</span>
                    <span className="text-gray-900 dark:text-white font-medium">{enhanceRow.preAuthNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500 dark:text-zinc-400">Patient:</span>
                    <span className="text-gray-900 dark:text-white font-medium">{enhanceRow.patientName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500 dark:text-zinc-400">Current Approved:</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{formatCurrency(enhanceRow.approvedAmount)}</span>
                  </div>
                  {enhanceAdditional && !isNaN(Number(enhanceAdditional)) && Number(enhanceAdditional) > 0 && (
                    <div className="flex justify-between pt-1 border-t border-gray-200 dark:border-zinc-800">
                      <span className="text-gray-500 dark:text-zinc-400">New Estimated Total:</span>
                      <span className="text-blue-600 dark:text-blue-400 font-semibold">
                        ₹{(Number(enhanceRow.requestedAmount) + Number(enhanceAdditional)).toLocaleString("en-IN")}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Additional Amount Requested (₹) *
                  </Label>
                  <Input
                    type="number"
                    {...enhanceForm.register("additionalAmount")}
                    className="text-sm"
                    placeholder="e.g. 25000"
                  />
                  {enhanceForm.formState.errors.additionalAmount?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {enhanceForm.formState.errors.additionalAmount.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Reason / Justification for Enhancement *
                  </Label>
                  <Textarea
                    {...enhanceForm.register("reason")}
                    className="text-sm min-h-[75px]"
                    placeholder="e.g. Extended ICU stay and high-end antibiotics required."
                  />
                  {enhanceForm.formState.errors.reason?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {enhanceForm.formState.errors.reason.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Clinical Notes (Optional)
                  </Label>
                  <Textarea
                    {...enhanceForm.register("clinicalNotes")}
                    className="text-sm min-h-[60px]"
                    placeholder="e.g. Patient developed post-operative respiratory distress."
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setEnhanceRow(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  {enhanceRow.tpaName?.toLowerCase().includes("vidal")
                    ? "Submit to Vidal (VINGS)"
                    : "Submit Enhancement"}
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
                  {viewRow.preAuthNumber}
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
                  { label: "Package Code", value: viewRow.packageCode ?? "—" },
                  { label: "Package Name", value: viewRow.packageName ?? "—" },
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
              <div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                  Diagnosis
                </span>
                <p className="text-sm text-gray-700 dark:text-zinc-300">{viewRow.diagnosis}</p>
              </div>
              <div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                  Procedure
                </span>
                <p className="text-sm text-gray-700 dark:text-zinc-300">{viewRow.procedure}</p>
              </div>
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
              {canManage && viewRow.status === "DRAFT" && (
                <Button
                  onClick={async () => {
                    const row = viewRow;
                    setViewRow(null);
                    await handleSubmitPreAuth(row);
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <SendHorizonal className="w-4 h-4 mr-2" />
                  {viewRow.tpaName?.toLowerCase().includes("vidal")
                    ? "Submit to Vidal (VINGS)"
                    : "Submit to Insurer/TPA"}
                </Button>
              )}
              {canManage &&
                (viewRow.status === "APPROVED" || viewRow.status === "PARTIALLY_APPROVED") && (
                  <Button
                    onClick={() => {
                      const row = viewRow;
                      setViewRow(null);
                      openEnhance(row);
                    }}
                    className="bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <TrendingUp className="w-4 h-4 mr-2" />
                    Enhance Pre-Auth
                  </Button>
                )}
              <Button variant="outline" onClick={() => setViewRow(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title="Delete Pre-Authorization"
        description={`Are you sure you want to delete ${pendingDelete?.preAuthNumber} for ${pendingDelete?.patientName}? This action cannot be undone and the pre-authorization will be permanently removed.`}
        confirmLabel="Delete Pre-Authorization"
        onClose={() => setPendingDelete(null)}
        onConfirm={handleDelete}
      />
    </>
  );
}

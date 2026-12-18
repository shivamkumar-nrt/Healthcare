"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Check,
  CheckCircle2,
  ChevronsUpDown,
  Download,
  Eye,
  FileText,
  Loader2,
  MoreHorizontal,
  Plus,
  Trash2,
  Upload,
  X,
  XCircle,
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
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/components/ui/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { insuranceMastersService } from "@/services/insurance-masters.service";

const MANAGE_PERMISSION = "tenant:insurance.document:update";
const CREATE_PERMISSION = "tenant:insurance.document:create";
const DELETE_PERMISSION = "tenant:insurance.document:delete";

const ENTITY_TYPES = [
  "PATIENT_INSURANCE_LINK",
  "PRE_AUTHORIZATION",
  "DISCHARGE_AUTHORIZATION",
  "CASHLESS_CLAIM",
  "REIMBURSEMENT_CLAIM",
] as const;

const ENTITY_TYPE_LABELS: Record<(typeof ENTITY_TYPES)[number], string> = {
  PATIENT_INSURANCE_LINK: "Patient Insurance",
  PRE_AUTHORIZATION: "Pre-Authorization",
  DISCHARGE_AUTHORIZATION: "Discharge Authorization",
  CASHLESS_CLAIM: "Cashless Claim",
  REIMBURSEMENT_CLAIM: "Reimbursement Claim",
};

const DOCUMENT_TYPES = [
  "INSURANCE_CARD",
  "MEDICAL_REPORT",
  "PRESCRIPTION",
  "INVESTIGATION_REPORT",
  "DISCHARGE_SUMMARY",
  "BILL",
  "OTHER",
] as const;

const DOCUMENT_TYPE_LABELS: Record<(typeof DOCUMENT_TYPES)[number], string> = {
  INSURANCE_CARD: "Insurance Card",
  MEDICAL_REPORT: "Medical Report",
  PRESCRIPTION: "Prescription",
  INVESTIGATION_REPORT: "Investigation Report",
  DISCHARGE_SUMMARY: "Discharge Summary",
  BILL: "Bill",
  OTHER: "Other",
};

type VerificationStatus = "PENDING" | "VERIFIED" | "REJECTED";

const STATUS_LABELS: Record<VerificationStatus, string> = {
  PENDING: "Pending",
  VERIFIED: "Verified",
  REJECTED: "Rejected",
};

const STATUS_CLASSES: Record<VerificationStatus, string> = {
  PENDING: "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900",
  VERIFIED: "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900",
  REJECTED: "bg-red-500/10 text-red-600 border-red-200 dark:border-red-900",
};

type DocumentRow = {
  id: string;
  branchName: string;
  entityType: (typeof ENTITY_TYPES)[number];
  entityId: string;
  entityReference: string | null;
  documentType: (typeof DOCUMENT_TYPES)[number];
  fileName: string;
  mimeType: string;
  fileSize: number;
  verificationStatus: VerificationStatus;
  verifiedAt: string | null;
  rejectionReason: string | null;
  vingsDocumentId: string | null;
  vingsSyncStatus: string;
  vingsSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

const uploadFormSchema = z.object({
  entityType: z.enum(ENTITY_TYPES),
  entityId: z.string().trim().min(1, "Linked record id is required"),
  documentType: z.enum(DOCUMENT_TYPES),
});
type UploadFormValues = z.infer<typeof uploadFormSchema>;
const emptyUploadValues: UploadFormValues = {
  entityType: "PRE_AUTHORIZATION",
  entityId: "",
  documentType: "MEDICAL_REPORT",
};

const verifyFormSchema = z.object({
  status: z.enum(["VERIFIED", "REJECTED"]),
  rejectionReason: z.string().trim().max(2000).optional().or(z.literal("")),
});
type VerifyFormValues = z.infer<typeof verifyFormSchema>;

function mapRow(item: {
  id: string;
  branchName?: string | null;
  entityType: string;
  entityId: string;
  entityReference?: string | null;
  documentType: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  verificationStatus: string;
  verifiedAt?: string | null;
  rejectionReason?: string | null;
  vingsDocumentId?: string | null;
  vingsSyncStatus?: string | null;
  vingsSyncedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}): DocumentRow {
  return {
    id: item.id,
    branchName: item.branchName ?? "—",
    entityType: item.entityType as (typeof ENTITY_TYPES)[number],
    entityId: item.entityId,
    entityReference: item.entityReference ?? null,
    documentType: item.documentType as (typeof DOCUMENT_TYPES)[number],
    fileName: item.fileName,
    mimeType: item.mimeType,
    fileSize: item.fileSize,
    verificationStatus: (item.verificationStatus as VerificationStatus) ?? "PENDING",
    verifiedAt: item.verifiedAt ?? null,
    rejectionReason: item.rejectionReason ?? null,
    vingsDocumentId: item.vingsDocumentId ?? null,
    vingsSyncStatus: item.vingsSyncStatus ?? "NOT_APPLICABLE",
    vingsSyncedAt: item.vingsSyncedAt ? new Date(item.vingsSyncedAt).toISOString().slice(0, 10) : null,
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type LinkedRecordOption = { id: string; label: string };

/** One fetcher per entity type the Documents tab can attach to — each list
 * endpoint already returns the patient's name, so the picker can search by
 * patient instead of making staff paste a raw record id. */
const LINKED_RECORD_FETCHERS: Record<
  (typeof ENTITY_TYPES)[number],
  (search: string) => Promise<LinkedRecordOption[]>
> = {
  PATIENT_INSURANCE_LINK: async (search) => {
    const response = await insuranceMastersService.listPatientInsuranceLinks({
      search: search || undefined,
      pageSize: 20,
    });
    return response.data.map((item) => ({
      id: item.id,
      label: `${item.patientName} (${item.patientNumber}) · ${item.memberId}`,
    }));
  },
  PRE_AUTHORIZATION: async (search) => {
    const response = await insuranceMastersService.listPreAuthorizations({
      search: search || undefined,
      pageSize: 20,
    });
    return response.data.map((item) => ({
      id: item.id,
      label: `${item.preAuthNumber} · ${item.patientName}`,
    }));
  },
  DISCHARGE_AUTHORIZATION: async (search) => {
    const response = await insuranceMastersService.listDischargeAuthorizations({
      search: search || undefined,
      pageSize: 20,
    });
    return response.data.map((item) => ({
      id: item.id,
      label: `${item.dischargeAuthNumber} · ${item.patientName}`,
    }));
  },
  CASHLESS_CLAIM: async (search) => {
    const response = await insuranceMastersService.listCashlessClaims({
      search: search || undefined,
      pageSize: 20,
    });
    return response.data.map((item) => ({
      id: item.id,
      label: `${item.claimNumber} · ${item.patientName}`,
    }));
  },
  REIMBURSEMENT_CLAIM: async (search) => {
    const response = await insuranceMastersService.listReimbursementClaims({
      search: search || undefined,
      pageSize: 20,
    });
    return response.data.map((item) => ({
      id: item.id,
      label: `${item.claimNumber} · ${item.patientName}`,
    }));
  },
};

function LinkedRecordPicker({
  entityType,
  value,
  label,
  onChange,
}: {
  entityType: (typeof ENTITY_TYPES)[number];
  value: string;
  label: string;
  onChange: (picked: LinkedRecordOption) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<LinkedRecordOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [triggerWidth, setTriggerWidth] = useState<number>();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    if (triggerRef.current) setTriggerWidth(triggerRef.current.offsetWidth);
    const mySeq = ++seq.current;
    setLoading(true);
    const timer = setTimeout(() => {
      LINKED_RECORD_FETCHERS[entityType](search.trim())
        .then((list) => {
          if (seq.current !== mySeq) return;
          setResults(list);
          setError(null);
          setLoading(false);
        })
        .catch(() => {
          if (seq.current !== mySeq) return;
          setResults([]);
          setError("Couldn't load records — try again.");
          setLoading(false);
        });
    }, 250);
    return () => clearTimeout(timer);
  }, [open, search, entityType]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setSearch("");
          setResults([]);
          setLoading(false);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3 text-left text-sm"
        >
          <span className={cn("truncate", !value && "text-gray-400 dark:text-zinc-500")}>
            {value ? label || value : "Search by patient name..."}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="p-0 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800"
        style={triggerWidth ? { width: triggerWidth } : undefined}
        align="start"
      >
        <Command shouldFilter={false} className="bg-white dark:bg-zinc-950 text-gray-900 dark:text-white">
          <CommandInput
            placeholder="Search by patient name or number..."
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            {loading ? (
              <div className="py-6 text-center text-sm text-gray-500 dark:text-zinc-400">
                Searching...
              </div>
            ) : error ? (
              <div className="py-6 text-center text-sm text-red-500">{error}</div>
            ) : (
              <CommandGroup>
                {results.map((option) => (
                  <CommandItem
                    key={option.id}
                    value={option.id}
                    onSelect={() => {
                      onChange(option);
                      setOpen(false);
                    }}
                  >
                    <Check
                      className={cn(
                        "mr-2 h-4 w-4",
                        value === option.id ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span className="flex-1 truncate">{option.label}</span>
                  </CommandItem>
                ))}
                {results.length === 0 ? (
                  <div className="py-4 text-center text-xs text-gray-500 dark:text-zinc-400">
                    {search.trim()
                      ? "No matching records."
                      : "Type a patient name or number to search."}
                  </div>
                ) : null}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function InsuranceDocumentsPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);
  const canDelete =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, DELETE_PERMISSION);

  const [rows, setRows] = useState<DocumentRow[]>([]);
  const [entityTypeFilter, setEntityTypeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [viewRow, setViewRow] = useState<DocumentRow | null>(null);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [linkedRecordLabel, setLinkedRecordLabel] = useState("");
  const [verifyRow, setVerifyRow] = useState<DocumentRow | null>(null);

  const uploadForm = useForm<UploadFormValues>({
    resolver: zodResolver(uploadFormSchema),
    defaultValues: emptyUploadValues,
  });
  const verifyForm = useForm<VerifyFormValues>({
    resolver: zodResolver(verifyFormSchema),
    defaultValues: { status: "VERIFIED", rejectionReason: "" },
  });
  const verifyStatus = verifyForm.watch("status");

  useEffect(() => {
    setCurrentPage(1);
  }, [entityTypeFilter, statusFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listInsuranceDocuments({
        entityType: entityTypeFilter !== "all" ? entityTypeFilter : undefined,
        verificationStatus: statusFilter !== "all" ? statusFilter : undefined,
        page: currentPage,
        pageSize,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load documents",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, entityTypeFilter, pageSize, statusFilter]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openUpload = () => {
    uploadForm.reset(emptyUploadValues);
    setSelectedFile(null);
    setLinkedRecordLabel("");
    setIsUploadOpen(true);
  };

  const handleUpload = async (values: UploadFormValues) => {
    if (!activeBranch?.id) {
      toast.error("Select an active branch before uploading a document.");
      return;
    }
    if (!selectedFile) {
      toast.error("Choose a file to upload.");
      return;
    }
    const loadingToast = toast.loading("Uploading document...");
    try {
      setSaving(true);
      await insuranceMastersService.uploadInsuranceDocument({
        branchId: activeBranch.id,
        entityType: values.entityType,
        entityId: values.entityId.trim(),
        documentType: values.documentType,
        file: selectedFile,
      });
      toast.success("Document uploaded successfully", { id: loadingToast });
      setIsUploadOpen(false);
      setSelectedFile(null);
      uploadForm.reset(emptyUploadValues);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to upload document",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = useCallback((row: DocumentRow) => {
    const url = insuranceMastersService.getInsuranceDocumentDownloadUrl(row.id);
    window.open(url, "_blank", "noopener,noreferrer");
  }, []);

  const handleDelete = useCallback(async (row: DocumentRow) => {
    if (!canDelete) return;
    const confirmed = await confirmAction({
      title: `Delete document ${row.fileName}?`,
      description:
        "This action cannot be undone and the document will be permanently removed.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting document...");
    try {
      await insuranceMastersService.deleteInsuranceDocument(row.id);
      toast.success("Document deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete document",
        { id: loadingToast },
      );
    }
  }, [canDelete, loadRows, viewRow?.id]);

  const openVerify = useCallback(
    (row: DocumentRow) => {
      if (!canManage || row.verificationStatus !== "PENDING") return;
      setVerifyRow(row);
      verifyForm.reset({ status: "VERIFIED", rejectionReason: "" });
    },
    [canManage, verifyForm],
  );

  const handleVerify = async (values: VerifyFormValues) => {
    if (!verifyRow) return;
    if (values.status === "REJECTED" && !values.rejectionReason?.trim()) {
      verifyForm.setError("rejectionReason", {
        type: "manual",
        message: "A reason is required when rejecting.",
      });
      return;
    }
    const loadingToast = toast.loading("Recording verification...");
    try {
      setSaving(true);
      await insuranceMastersService.verifyInsuranceDocument(verifyRow.id, {
        status: values.status,
        rejectionReason: values.rejectionReason?.trim() || undefined,
      });
      toast.success(
        values.status === "VERIFIED" ? "Document verified" : "Document rejected",
        { id: loadingToast },
      );
      setVerifyRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record verification",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const [syncingVingsId, setSyncingVingsId] = useState<string | null>(null);

  const handleSyncVings = useCallback(
    async (row: DocumentRow) => {
      if (!canManage) return;
      setSyncingVingsId(row.id);
      const loadingToast = toast.loading(`Uploading "${row.fileName}" to Vidal Health VINGS gateway...`);
      try {
        const response = await insuranceMastersService.syncInsuranceDocumentToVings(row.id);
        toast.success(
          `Document uploaded to Vidal VINGS successfully (ID: ${response.vingsDocumentId || "SYNCED"}).`,
          { id: loadingToast },
        );
        await loadRows();
        if (viewRow?.id === row.id) {
          setViewRow((prev) =>
            prev
              ? {
                ...prev,
                vingsDocumentId: response.vingsDocumentId ?? null,
                vingsSyncStatus: response.vingsSyncStatus ?? "SYNCED",
                vingsSyncedAt: response.vingsSyncedAt
                  ? new Date(response.vingsSyncedAt).toISOString().slice(0, 10)
                  : null,
              }
              : null,
          );
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to sync document to Vidal VINGS",
          { id: loadingToast },
        );
      } finally {
        setSyncingVingsId(null);
      }
    },
    [canManage, loadRows, viewRow?.id],
  );

  const columns: ColumnDef<DocumentRow>[] = useMemo(
    () => [
      {
        accessorKey: "fileName",
        header: "Document",
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-gray-400 shrink-0" />
            <div>
              <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                {row.original.fileName}
              </span>
              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                {DOCUMENT_TYPE_LABELS[row.original.documentType]} · {formatFileSize(row.original.fileSize)}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "entityType",
        header: "Linked Record",
        enableSorting: false,
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {ENTITY_TYPE_LABELS[row.original.entityType]}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.entityReference ?? row.original.entityId.slice(0, 8)}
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
        accessorKey: "verificationStatus",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 ${STATUS_CLASSES[row.original.verificationStatus]}`}
          >
            {STATUS_LABELS[row.original.verificationStatus]}
          </Badge>
        ),
      },
      {
        accessorKey: "vingsSyncStatus",
        header: "VINGS Gateway",
        enableSorting: false,
        cell: ({ row }) => {
          const status = row.original.vingsSyncStatus;
          if (status === "SYNCED") {
            return (
              <Badge
                variant="outline"
                className="text-[0.625rem] px-1.5 py-0 bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900"
              >
                VINGS Synced
              </Badge>
            );
          }
          if (status === "FAILED") {
            return (
              <Badge
                variant="outline"
                className="text-[0.625rem] px-1.5 py-0 bg-red-500/10 text-red-600 border-red-200 dark:border-red-900"
              >
                Sync Failed
              </Badge>
            );
          }
          return (
            <span className="text-xs text-gray-400 dark:text-zinc-500">
              —
            </span>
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
                <DropdownMenuItem onClick={() => handleDownload(item)}>
                  <Download className="w-4 h-4 mr-2" />
                  Download
                </DropdownMenuItem>
                {canManage && (
                  <DropdownMenuItem
                    onClick={() => void handleSyncVings(item)}
                    disabled={syncingVingsId === item.id}
                  >
                    <Upload className="w-4 h-4 mr-2 text-blue-500" />
                    {item.vingsSyncStatus === "SYNCED" ? "Re-sync to VINGS" : "Sync to Vidal VINGS"}
                  </DropdownMenuItem>
                )}
                {canManage && item.verificationStatus === "PENDING" && (
                  <DropdownMenuItem onClick={() => openVerify(item)}>
                    <CheckCircle2 className="w-4 h-4 mr-2" />
                    Verify / Reject
                  </DropdownMenuItem>
                )}
                {canDelete && (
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
    [canDelete, canManage, handleDelete, handleDownload, handleSyncVings, openVerify, syncingVingsId],
  );

  return (
    <>
      <PageHeader
        title="Documents"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "Documents" }]}
        actions={
          canCreate
            ? [
              {
                label: "Upload Document",
                icon: Plus,
                onClick: openUpload,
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
              <Select value={entityTypeFilter} onValueChange={setEntityTypeFilter}>
                <SelectTrigger className="h-9 text-sm w-full lg:w-[200px]">
                  <SelectValue placeholder="All Record Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Record Types</SelectItem>
                  {ENTITY_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {ENTITY_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 text-sm w-full lg:w-[180px]">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  {(Object.keys(STATUS_LABELS) as VerificationStatus[]).map((status) => (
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
          loadingText="Refreshing documents..."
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
              <FileText className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No documents found</p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} documents
            </div>
          }
        />
      </div>

      {isUploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setIsUploadOpen(false)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Upload Document
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setIsUploadOpen(false)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={uploadForm.handleSubmit(handleUpload)}>
              <div className="px-6 py-4 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Linked Record Type *
                    </Label>
                    <Controller
                      control={uploadForm.control}
                      name="entityType"
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={(next) => {
                            field.onChange(next);
                            uploadForm.setValue("entityId", "");
                            setLinkedRecordLabel("");
                          }}
                        >
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {ENTITY_TYPES.map((type) => (
                              <SelectItem key={type} value={type}>
                                {ENTITY_TYPE_LABELS[type]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Document Type *
                    </Label>
                    <Controller
                      control={uploadForm.control}
                      name="documentType"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {DOCUMENT_TYPES.map((type) => (
                              <SelectItem key={type} value={type}>
                                {DOCUMENT_TYPE_LABELS[type]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Linked Record *
                  </Label>
                  <Controller
                    control={uploadForm.control}
                    name="entityId"
                    render={({ field }) => (
                      <LinkedRecordPicker
                        entityType={uploadForm.watch("entityType")}
                        value={field.value}
                        label={linkedRecordLabel}
                        onChange={(picked) => {
                          field.onChange(picked.id);
                          setLinkedRecordLabel(picked.label);
                        }}
                      />
                    )}
                  />
                  {uploadForm.formState.errors.entityId?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {uploadForm.formState.errors.entityId.message}
                    </p>
                  )}
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                    Search by patient name or number — pick the exact record this file belongs to.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    File *
                  </Label>
                  <div className="flex items-center gap-2">
                    <label className="flex-1 flex items-center gap-2 h-9 px-3 text-sm rounded-md border border-gray-200 dark:border-zinc-800 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900">
                      <Upload className="w-4 h-4 text-gray-400 shrink-0" />
                      <span className="truncate text-gray-700 dark:text-zinc-300">
                        {selectedFile ? selectedFile.name : "Choose a file..."}
                      </span>
                      <input
                        type="file"
                        className="hidden"
                        accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt"
                        onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                    Images, PDF, Word/Excel documents up to 10MB.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setIsUploadOpen(false)}>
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
                    <Upload className="w-4 h-4 mr-1.5" />
                  )}
                  Upload
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {verifyRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setVerifyRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Verify Document
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setVerifyRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={verifyForm.handleSubmit(handleVerify)}>
              <div className="px-6 py-4 space-y-4">
                <p className="text-xs text-gray-500 dark:text-zinc-400">{verifyRow.fileName}</p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Decision *
                  </Label>
                  <Controller
                    control={verifyForm.control}
                    name="status"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="VERIFIED">
                            <span className="flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                              Verified
                            </span>
                          </SelectItem>
                          <SelectItem value="REJECTED">
                            <span className="flex items-center gap-1.5">
                              <XCircle className="w-3.5 h-3.5 text-red-600" />
                              Rejected
                            </span>
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                {verifyStatus === "REJECTED" && (
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Rejection Reason *
                    </Label>
                    <Textarea
                      {...verifyForm.register("rejectionReason")}
                      className="text-sm min-h-[70px]"
                      placeholder="e.g. Image is blurry; please re-upload."
                    />
                    {verifyForm.formState.errors.rejectionReason?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {verifyForm.formState.errors.rejectionReason.message}
                      </p>
                    )}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setVerifyRow(null)}>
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
                  {viewRow.fileName}
                </h2>
                <span className="text-xs text-white/85">
                  {DOCUMENT_TYPE_LABELS[viewRow.documentType]}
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
                  { label: "Status", value: STATUS_LABELS[viewRow.verificationStatus] },
                  { label: "Linked Record", value: ENTITY_TYPE_LABELS[viewRow.entityType] },
                  { label: "Reference", value: viewRow.entityReference ?? viewRow.entityId },
                  { label: "File Size", value: formatFileSize(viewRow.fileSize) },
                  { label: "Uploaded", value: viewRow.createdAt },
                  { label: "Verified At", value: viewRow.verifiedAt ? new Date(viewRow.verifiedAt).toISOString().slice(0, 10) : "—" },
                  { label: "VINGS Gateway", value: viewRow.vingsSyncStatus === "SYNCED" ? "Synced to VINGS" : viewRow.vingsSyncStatus === "FAILED" ? "Sync Failed" : "Not Synced" },
                  { label: "VINGS Document ID", value: viewRow.vingsDocumentId ?? "—" },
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
              {viewRow.rejectionReason && (
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Rejection Reason
                  </span>
                  <p className="text-sm text-gray-700 dark:text-zinc-300">{viewRow.rejectionReason}</p>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canManage && (
                <Button
                  variant="outline"
                  onClick={() => void handleSyncVings(viewRow)}
                  disabled={syncingVingsId === viewRow.id}
                  className="border-blue-200 text-blue-600 hover:bg-blue-50 dark:border-blue-900 dark:text-blue-400"
                >
                  <Upload className="w-4 h-4 mr-1.5" />
                  {viewRow.vingsSyncStatus === "SYNCED" ? "Re-sync to Vidal VINGS" : "Sync to Vidal VINGS"}
                </Button>
              )}
              <Button variant="outline" onClick={() => handleDownload(viewRow)}>
                <Download className="w-4 h-4 mr-1.5" />
                Download
              </Button>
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

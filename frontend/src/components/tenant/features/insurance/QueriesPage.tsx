"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Ban,
  Check,
  CheckCircle2,
  ChevronsUpDown,
  Edit,
  Eye,
  HelpCircle,
  Loader2,
  MessageSquareReply,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  UserPlus,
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
import {
  insuranceMastersService,
  type InsuranceQueryStatusFilter,
} from "@/services/insurance-masters.service";

const MANAGE_PERMISSION = "tenant:insurance.query:update";
const CREATE_PERMISSION = "tenant:insurance.query:create";

const ENTITY_TYPES = [
  "PRE_AUTHORIZATION",
  "CASHLESS_CLAIM",
  "REIMBURSEMENT_CLAIM",
] as const;

const ENTITY_TYPE_LABELS: Record<(typeof ENTITY_TYPES)[number], string> = {
  PRE_AUTHORIZATION: "Pre-Authorization",
  CASHLESS_CLAIM: "Cashless Claim",
  REIMBURSEMENT_CLAIM: "Reimbursement Claim",
};

const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;

type QueryStatus =
  | "OPEN"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "RESPONDED"
  | "UNDER_REVIEW"
  | "RESOLVED"
  | "CLOSED";

const STATUS_LABELS: Record<QueryStatus, string> = {
  OPEN: "Open",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In Progress",
  RESPONDED: "Responded",
  UNDER_REVIEW: "Under Review",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

const STATUS_CLASSES: Record<QueryStatus, string> = {
  OPEN: "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900",
  ASSIGNED: "bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900",
  IN_PROGRESS: "bg-indigo-500/10 text-indigo-600 border-indigo-200 dark:border-indigo-900",
  RESPONDED: "bg-cyan-500/10 text-cyan-600 border-cyan-200 dark:border-cyan-900",
  UNDER_REVIEW: "bg-purple-500/10 text-purple-600 border-purple-200 dark:border-purple-900",
  RESOLVED: "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900",
  CLOSED: "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700",
};

const PRIORITY_CLASSES: Record<(typeof PRIORITIES)[number], string> = {
  LOW: "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700",
  MEDIUM: "bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900",
  HIGH: "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900",
  URGENT: "bg-red-500/10 text-red-600 border-red-200 dark:border-red-900",
};

type QueryRow = {
  id: string;
  branchName: string;
  queryNumber: string;
  entityType: (typeof ENTITY_TYPES)[number];
  entityId: string;
  entityReference: string | null;
  queryText: string;
  priority: (typeof PRIORITIES)[number];
  dueDate: string | null;
  assignedToName: string | null;
  response: string | null;
  remarks: string | null;
  status: QueryStatus;
  vingsQueryId: string | null;
  source: string;
  createdAt: string;
  updatedAt: string;
};

const createFormSchema = z.object({
  entityType: z.enum(ENTITY_TYPES),
  entityId: z.string().trim().min(1, "Linked record id is required"),
  queryText: z.string().trim().min(1, "Query text is required").max(2000),
  priority: z.enum(PRIORITIES),
  dueDate: z.string().trim().optional().or(z.literal("")),
});
type CreateFormValues = z.infer<typeof createFormSchema>;
const emptyCreateValues: CreateFormValues = {
  entityType: "PRE_AUTHORIZATION",
  entityId: "",
  queryText: "",
  priority: "MEDIUM",
  dueDate: "",
};

const assignFormSchema = z.object({
  assignedToName: z.string().trim().min(1, "Assignee name is required").max(160),
});
type AssignFormValues = z.infer<typeof assignFormSchema>;

const respondFormSchema = z.object({
  response: z.string().trim().min(1, "Response is required").max(2000),
});
type RespondFormValues = z.infer<typeof respondFormSchema>;

const resolveFormSchema = z.object({
  remarks: z.string().trim().max(2000).optional().or(z.literal("")),
});
type ResolveFormValues = z.infer<typeof resolveFormSchema>;

function mapRow(item: {
  id: string;
  branchName?: string | null;
  queryNumber: string;
  entityType: string;
  entityId: string;
  entityReference?: string | null;
  queryText: string;
  priority: string;
  dueDate?: string | null;
  assignedToName?: string | null;
  response?: string | null;
  remarks?: string | null;
  status: string;
  vingsQueryId?: string | null;
  source?: string | null;
  createdAt: string;
  updatedAt: string;
}): QueryRow {
  return {
    id: item.id,
    branchName: item.branchName ?? "—",
    queryNumber: item.queryNumber,
    entityType: item.entityType as (typeof ENTITY_TYPES)[number],
    entityId: item.entityId,
    entityReference: item.entityReference ?? null,
    queryText: item.queryText,
    priority: item.priority as (typeof PRIORITIES)[number],
    dueDate: item.dueDate ?? null,
    assignedToName: item.assignedToName ?? null,
    response: item.response ?? null,
    remarks: item.remarks ?? null,
    status: (item.status as QueryStatus) ?? "OPEN",
    vingsQueryId: item.vingsQueryId ?? null,
    source: item.source ?? "MANUAL",
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

type LinkedRecordOption = { id: string; label: string };

/** One fetcher per entity type a query can be raised against — each list
 * endpoint already returns the patient's name, so the picker can search by
 * patient instead of making staff paste a raw record id. */
const LINKED_RECORD_FETCHERS: Record<
  (typeof ENTITY_TYPES)[number],
  (search: string) => Promise<LinkedRecordOption[]>
> = {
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
  disabled,
  onChange,
}: {
  entityType: (typeof ENTITY_TYPES)[number];
  value: string;
  label: string;
  disabled?: boolean;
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
        if (disabled) return;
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
          disabled={disabled}
          className="flex h-9 w-full items-center justify-between gap-2 rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3 text-left text-sm disabled:opacity-60 disabled:cursor-not-allowed"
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

export function QueriesPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);

  const [rows, setRows] = useState<QueryRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<InsuranceQueryStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [syncingVings, setSyncingVings] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<QueryRow | null>(null);
  const [viewRow, setViewRow] = useState<QueryRow | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [linkedRecordLabel, setLinkedRecordLabel] = useState("");
  const [assignRow, setAssignRow] = useState<QueryRow | null>(null);
  const [respondRow, setRespondRow] = useState<QueryRow | null>(null);
  const [resolveRow, setResolveRow] = useState<QueryRow | null>(null);

  const createForm = useForm<CreateFormValues>({
    resolver: zodResolver(createFormSchema),
    defaultValues: emptyCreateValues,
  });
  const assignForm = useForm<AssignFormValues>({
    resolver: zodResolver(assignFormSchema),
    defaultValues: { assignedToName: "" },
  });
  const respondForm = useForm<RespondFormValues>({
    resolver: zodResolver(respondFormSchema),
    defaultValues: { response: "" },
  });
  const resolveForm = useForm<ResolveFormValues>({
    resolver: zodResolver(resolveFormSchema),
    defaultValues: { remarks: "" },
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listInsuranceQueries({
        status: statusFilter,
        page: currentPage,
        pageSize,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load queries",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, statusFilter]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openCreate = () => {
    setEditingRow(null);
    createForm.reset(emptyCreateValues);
    setLinkedRecordLabel("");
    setIsCreateOpen(true);
  };

  const openEdit = useCallback(
    (row: QueryRow) => {
      if (!canManage || row.status !== "OPEN") return;
      setEditingRow(row);
      createForm.reset({
        entityType: row.entityType,
        entityId: row.entityId,
        queryText: row.queryText,
        priority: row.priority,
        dueDate: row.dueDate ?? "",
      });
      setLinkedRecordLabel(row.entityReference ?? row.entityId);
      setIsCreateOpen(true);
    },
    [canManage, createForm],
  );

  const handleCreateOrUpdate = async (values: CreateFormValues) => {
    if (!activeBranch?.id) {
      toast.error("Select an active branch before raising a query.");
      return;
    }
    const payload = {
      branchId: activeBranch.id,
      entityType: values.entityType,
      entityId: values.entityId.trim(),
      queryText: values.queryText.trim(),
      priority: values.priority,
      dueDate: values.dueDate?.trim() || undefined,
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating query..." : "Raising query...",
    );
    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updateInsuranceQuery(editingRow.id, payload);
      } else {
        await insuranceMastersService.createInsuranceQuery(payload);
      }
      toast.success(
        editingRow ? "Query updated successfully" : "Query raised successfully",
        { id: loadingToast },
      );
      setIsCreateOpen(false);
      setEditingRow(null);
      createForm.reset(emptyCreateValues);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save query",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = useCallback(async (row: QueryRow) => {
    if (!canManage || row.status !== "OPEN") return;
    const confirmed = await confirmAction({
      title: `Delete query ${row.queryNumber}?`,
      description: "The query is permanently removed. This cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting query...");
    try {
      await insuranceMastersService.deleteInsuranceQuery(row.id);
      toast.success("Query deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete query",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, viewRow?.id]);

  const handleStartProgress = useCallback(
    async (row: QueryRow) => {
      if (!canManage) return;
      const loadingToast = toast.loading("Updating query...");
      try {
        await insuranceMastersService.startInsuranceQueryProgress(row.id);
        toast.success("Query marked in progress", { id: loadingToast });
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to update query",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows],
  );

  const handleReview = useCallback(
    async (row: QueryRow) => {
      if (!canManage) return;
      const loadingToast = toast.loading("Sending for review...");
      try {
        await insuranceMastersService.reviewInsuranceQuery(row.id);
        toast.success("Query sent for review", { id: loadingToast });
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to update query",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows],
  );

  const handleClose = useCallback(
    async (row: QueryRow) => {
      if (!canManage) return;
      const loadingToast = toast.loading("Closing query...");
      try {
        await insuranceMastersService.closeInsuranceQuery(row.id);
        toast.success("Query closed", { id: loadingToast });
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to close query",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows],
  );

  const openAssign = useCallback(
    (row: QueryRow) => {
      if (!canManage || row.status !== "OPEN") return;
      setAssignRow(row);
      assignForm.reset({ assignedToName: "" });
    },
    [canManage, assignForm],
  );

  const handleAssign = async (values: AssignFormValues) => {
    if (!assignRow) return;
    const loadingToast = toast.loading("Assigning query...");
    try {
      setSaving(true);
      await insuranceMastersService.assignInsuranceQuery(assignRow.id, values);
      toast.success("Query assigned", { id: loadingToast });
      setAssignRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to assign query",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const openRespond = useCallback(
    (row: QueryRow) => {
      if (!canManage || (row.status !== "ASSIGNED" && row.status !== "IN_PROGRESS")) return;
      setRespondRow(row);
      respondForm.reset({ response: "" });
    },
    [canManage, respondForm],
  );

  const handleRespond = async (values: RespondFormValues) => {
    if (!respondRow) return;
    const loadingToast = toast.loading("Recording response...");
    try {
      setSaving(true);
      await insuranceMastersService.respondInsuranceQuery(respondRow.id, values);
      toast.success("Response recorded", { id: loadingToast });
      setRespondRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record response",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const openResolve = useCallback(
    (row: QueryRow) => {
      if (!canManage || (row.status !== "RESPONDED" && row.status !== "UNDER_REVIEW")) return;
      setResolveRow(row);
      resolveForm.reset({ remarks: "" });
    },
    [canManage, resolveForm],
  );

  const handleResolve = async (values: ResolveFormValues) => {
    if (!resolveRow) return;
    const loadingToast = toast.loading("Resolving query...");
    try {
      setSaving(true);
      await insuranceMastersService.resolveInsuranceQuery(resolveRow.id, {
        remarks: values.remarks?.trim() || undefined,
      });
      toast.success("Query resolved", { id: loadingToast });
      setResolveRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to resolve query",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSyncVings = useCallback(async () => {
    if (!canCreate || syncingVings) return;
    setSyncingVings(true);
    const loadingToast = toast.loading("Fetching inbound queries from Vidal VINGS portal...");
    try {
      const result = await insuranceMastersService.syncVingsQueries({
        branchId: activeBranch?.id || undefined,
      });
      toast.success(result.remarks, { id: loadingToast });
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to sync inbound VINGS queries",
        { id: loadingToast },
      );
    } finally {
      setSyncingVings(false);
    }
  }, [activeBranch?.id, canCreate, loadRows, syncingVings]);

  const columns: ColumnDef<QueryRow>[] = useMemo(
    () => [
      {
        accessorKey: "queryNumber",
        header: "Query",
        cell: ({ row }) => (
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                {row.original.queryNumber}
              </span>
              {(row.original.vingsQueryId || row.original.source === "VINGS") && (
                <Badge
                  variant="outline"
                  className="text-[0.625rem] px-1.5 py-0 border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20"
                >
                  VINGS
                </Badge>
              )}
            </div>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {ENTITY_TYPE_LABELS[row.original.entityType]} ·{" "}
              {row.original.entityReference ?? row.original.entityId.slice(0, 8)}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "priority",
        header: "Priority",
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 ${PRIORITY_CLASSES[row.original.priority]}`}
          >
            {row.original.priority}
          </Badge>
        ),
      },
      {
        accessorKey: "assignedToName",
        header: "Assigned To",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.assignedToName ?? "—"}
          </span>
        ),
      },
      {
        accessorKey: "dueDate",
        header: "Due",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.dueDate ?? "—"}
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
                {canManage && item.status === "OPEN" && (
                  <DropdownMenuItem onClick={() => openEdit(item)}>
                    <Edit className="w-4 h-4 mr-2" />
                    Edit
                  </DropdownMenuItem>
                )}
                {canManage && item.status === "OPEN" && (
                  <DropdownMenuItem onClick={() => openAssign(item)}>
                    <UserPlus className="w-4 h-4 mr-2" />
                    Assign
                  </DropdownMenuItem>
                )}
                {canManage && item.status === "ASSIGNED" && (
                  <DropdownMenuItem onClick={() => void handleStartProgress(item)}>
                    <CheckCircle2 className="w-4 h-4 mr-2" />
                    Start Progress
                  </DropdownMenuItem>
                )}
                {canManage &&
                  (item.status === "ASSIGNED" || item.status === "IN_PROGRESS") && (
                    <DropdownMenuItem onClick={() => openRespond(item)}>
                      <MessageSquareReply className="w-4 h-4 mr-2" />
                      Record Response
                    </DropdownMenuItem>
                  )}
                {canManage && item.status === "RESPONDED" && (
                  <DropdownMenuItem onClick={() => void handleReview(item)}>
                    <HelpCircle className="w-4 h-4 mr-2" />
                    Send for Review
                  </DropdownMenuItem>
                )}
                {canManage &&
                  (item.status === "RESPONDED" || item.status === "UNDER_REVIEW") && (
                    <DropdownMenuItem onClick={() => openResolve(item)}>
                      <CheckCircle2 className="w-4 h-4 mr-2" />
                      Resolve
                    </DropdownMenuItem>
                  )}
                {canManage && item.status !== "CLOSED" && (
                  <DropdownMenuItem
                    className="text-amber-600 dark:text-amber-400"
                    onClick={() => void handleClose(item)}
                  >
                    <Ban className="w-4 h-4 mr-2" />
                    Close
                  </DropdownMenuItem>
                )}
                {canManage && item.status === "OPEN" && (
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
    [
      canManage,
      handleClose,
      handleDelete,
      handleReview,
      handleStartProgress,
      openAssign,
      openEdit,
      openRespond,
      openResolve,
    ],
  );

  return (
    <>
      <PageHeader
        title="Queries"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "Queries" }]}
        actions={
          canCreate
            ? [
                {
                  label: syncingVings ? "Syncing VINGS..." : "Sync from VINGS",
                  icon: RefreshCw,
                  onClick: () => void handleSyncVings(),
                  variant: "outline" as const,
                  disabled: syncingVings,
                },
                {
                  label: "Raise Query",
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
                  setStatusFilter(value as InsuranceQueryStatusFilter)
                }
              >
                <SelectTrigger className="h-9 text-sm w-full lg:w-[200px]">
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Statuses</SelectItem>
                  {(Object.keys(STATUS_LABELS) as QueryStatus[]).map((status) => (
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
          loadingText="Refreshing queries..."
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
              <HelpCircle className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No queries found</p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} queries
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
                {editingRow ? "Edit Query" : "Raise Query"}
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
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Linked Record Type *
                    </Label>
                    <Controller
                      control={createForm.control}
                      name="entityType"
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={(next) => {
                            field.onChange(next);
                            if (!editingRow) {
                              createForm.setValue("entityId", "");
                              setLinkedRecordLabel("");
                            }
                          }}
                          disabled={Boolean(editingRow)}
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
                      Priority *
                    </Label>
                    <Controller
                      control={createForm.control}
                      name="priority"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PRIORITIES.map((priority) => (
                              <SelectItem key={priority} value={priority}>
                                {priority}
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
                    control={createForm.control}
                    name="entityId"
                    render={({ field }) => (
                      <LinkedRecordPicker
                        entityType={createForm.watch("entityType")}
                        value={field.value}
                        label={linkedRecordLabel}
                        disabled={Boolean(editingRow)}
                        onChange={(picked) => {
                          field.onChange(picked.id);
                          setLinkedRecordLabel(picked.label);
                        }}
                      />
                    )}
                  />
                  {createForm.formState.errors.entityId?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.entityId.message}
                    </p>
                  )}
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                    {editingRow
                      ? "Linked record can't be changed after a query is raised."
                      : "Search by patient name or number — pick the exact pre-auth or claim this query is about."}
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Query Text *
                  </Label>
                  <Textarea
                    {...createForm.register("queryText")}
                    className="text-sm min-h-[80px]"
                    placeholder="e.g. Please share the latest lab reports to proceed."
                  />
                  {createForm.formState.errors.queryText?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {createForm.formState.errors.queryText.message}
                    </p>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Due Date
                  </Label>
                  <input
                    type="date"
                    {...createForm.register("dueDate")}
                    className="h-9 w-full text-sm rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3"
                  />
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
                  {editingRow ? "Update" : "Raise Query"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {assignRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setAssignRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Assign Query
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setAssignRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={assignForm.handleSubmit(handleAssign)}>
              <div className="px-6 py-4 space-y-4">
                <p className="text-xs text-gray-500 dark:text-zinc-400">{assignRow.queryNumber}</p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Assign To *
                  </Label>
                  <Input
                    {...assignForm.register("assignedToName")}
                    className="h-9 text-sm"
                    placeholder="Staff member name"
                  />
                  {assignForm.formState.errors.assignedToName?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {assignForm.formState.errors.assignedToName.message}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setAssignRow(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  Assign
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
                Record Response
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
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {respondRow.queryNumber} · {respondRow.queryText}
                </p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Response *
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
                  Save Response
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resolveRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setResolveRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-md mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                Resolve Query
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setResolveRow(null)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={resolveForm.handleSubmit(handleResolve)}>
              <div className="px-6 py-4 space-y-4">
                <p className="text-xs text-gray-500 dark:text-zinc-400">{resolveRow.queryNumber}</p>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Remarks
                  </Label>
                  <Textarea
                    {...resolveForm.register("remarks")}
                    className="text-sm min-h-[70px]"
                    placeholder="Optional closing notes..."
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setResolveRow(null)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  Resolve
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
                  {viewRow.queryNumber}
                </h2>
                <span className="text-xs text-white/85">
                  {ENTITY_TYPE_LABELS[viewRow.entityType]} ·{" "}
                  {viewRow.entityReference ?? viewRow.entityId}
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
                  { label: "Priority", value: viewRow.priority },
                  { label: "Assigned To", value: viewRow.assignedToName ?? "—" },
                  { label: "Due Date", value: viewRow.dueDate ?? "—" },
                  {
                    label: "Source",
                    value: viewRow.source === "VINGS" ? "Vidal VINGS Portal" : "Manual (EMR)",
                  },
                  ...(viewRow.vingsQueryId
                    ? [{ label: "VINGS Query ID", value: viewRow.vingsQueryId }]
                    : []),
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
                  Query Text
                </span>
                <p className="text-sm text-gray-700 dark:text-zinc-300">{viewRow.queryText}</p>
              </div>
              {viewRow.response && (
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Response
                  </span>
                  <p className="text-sm text-gray-700 dark:text-zinc-300">{viewRow.response}</p>
                </div>
              )}
              {viewRow.remarks && (
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Remarks
                  </span>
                  <p className="text-sm text-gray-700 dark:text-zinc-300">{viewRow.remarks}</p>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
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

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  CheckSquare,
  Edit,
  Eye,
  Loader2,
  MoreHorizontal,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { ConfirmDeleteDialog } from "@/components/tenant/dashboard/components/ConfirmDeleteDialog";
import { SimpleImportDialog } from "@/components/tenant/features/imports/SimpleImportDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
  mapDiagnosisSortingToApi,
  type DiagnosisSourceFilter,
  type MedicalMasterStatusFilter,
} from "./medical-masters.helpers";
import {
  medicalMastersService,
  type DefaultDiagnosisImportPreview,
  type DiagnosisMasterItem,
} from "@/services/medical-masters.service";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";

type DiagnosisStatus = "Active" | "Inactive";

type DiagnosisRow = {
  id: string;
  code: string;
  description: string;
  source: "system" | "custom";
  status: DiagnosisStatus;
  createdAt: string;
  updatedAt: string;
};

const diagnosisFormSchema = z.object({
  code: z.string().trim().min(1, "Diagnosis code is required").max(20),
  description: z
    .string()
    .trim()
    .min(2, "Diagnosis description is required")
    .max(255),
  status: z.enum(["Active", "Inactive"]),
});

type DiagnosisFormValues = z.infer<typeof diagnosisFormSchema>;

const emptyFormValues: DiagnosisFormValues = {
  code: "",
  description: "",
  status: "Active",
};

function mapDiagnosisToRow(item: DiagnosisMasterItem): DiagnosisRow {
  return {
    id: item.id,
    code: item.code,
    description: item.description,
    source: item.source,
    status: item.isActive ? "Active" : "Inactive",
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(item: DiagnosisRow): DiagnosisFormValues {
  return {
    code: item.code,
    description: item.description,
    status: item.status,
  };
}

export function DiagnosisMastersPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  // Each control follows its own route's permission (create / update /
  // delete / import) so nobody clicks a button just to get "Permission denied".
  const canCreate =
    !permissionsLoading &&
    hasPermissionSlug(
      permissionSlugs,
      "tenant:medical-masters.diagnoses:create",
    );
  const canUpdate =
    !permissionsLoading &&
    hasPermissionSlug(
      permissionSlugs,
      "tenant:medical-masters.diagnoses:update",
    );
  const canDelete =
    !permissionsLoading &&
    hasPermissionSlug(
      permissionSlugs,
      "tenant:medical-masters.diagnoses:delete",
    );
  const canImportDefaults =
    !permissionsLoading &&
    hasPermissionSlug(
      permissionSlugs,
      "tenant:medical-masters.diagnoses:import",
    );

  const [rows, setRows] = useState<DiagnosisRow[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<MedicalMasterStatusFilter>("all");
  const [sourceFilter, setSourceFilter] =
    useState<DiagnosisSourceFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [isDefaultImportDialogOpen, setIsDefaultImportDialogOpen] =
    useState(false);
  const [editingRow, setEditingRow] = useState<DiagnosisRow | null>(null);
  const [viewRow, setViewRow] = useState<DiagnosisRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DiagnosisRow | null>(
    null,
  );
  const [defaultImportPreview, setDefaultImportPreview] =
    useState<DefaultDiagnosisImportPreview | null>(null);
  const [loadingDefaultPreview, setLoadingDefaultPreview] = useState(false);
  const [selectedDefaultIcds, setSelectedDefaultIcds] = useState<Set<string>>(
    () => new Set(),
  );
  const [importingDefaultIcds, setImportingDefaultIcds] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<DiagnosisFormValues>({
    resolver: zodResolver(diagnosisFormSchema),
    defaultValues: emptyFormValues,
  });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, sourceFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await medicalMastersService.listDiagnoses({
        search: debouncedSearch,
        status: statusFilter,
        source: sourceFilter,
        page: currentPage,
        pageSize,
        sort: mapDiagnosisSortingToApi(sorting),
      });
      setRows(response.data.map(mapDiagnosisToRow));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load diagnoses",
      );
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    debouncedSearch,
    pageSize,
    sorting,
    sourceFilter,
    statusFilter,
  ]);

  const loadDefaultImportPreview = useCallback(async () => {
    if (!canImportDefaults) {
      setDefaultImportPreview(null);
      setSelectedDefaultIcds(new Set());
      return;
    }

    try {
      setLoadingDefaultPreview(true);
      const response =
        await medicalMastersService.getDefaultDiagnosisImportPreview();
      setDefaultImportPreview(response);
      setSelectedDefaultIcds(new Set(response.items.map((item) => item.id)));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load default ICDs",
      );
    } finally {
      setLoadingDefaultPreview(false);
    }
  }, [canImportDefaults]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  useEffect(() => {
    void loadDefaultImportPreview();
  }, [loadDefaultImportPreview]);

  const openAdd = () => {
    if (!canCreate) {
      return;
    }
    setEditingRow(null);
    reset(emptyFormValues);
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: DiagnosisRow) => {
      if (row.source !== "custom" || !canUpdate) {
        return;
      }
      setEditingRow(row);
      reset(mapRowToFormValues(row));
      setIsDialogOpen(true);
    },
    [canUpdate, reset],
  );

  const handleDelete = useCallback(
    async (row: DiagnosisRow) => {
      if (row.source !== "custom" || !canDelete) {
        return;
      }

      const loadingToast = toast.loading("Deleting diagnosis...");
      try {
        await medicalMastersService.deleteDiagnosis(row.id);
        toast.success("Diagnosis deleted successfully", { id: loadingToast });
        if (viewRow?.id === row.id) {
          setViewRow(null);
        }
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to delete diagnosis",
          { id: loadingToast },
        );
      }
    },
    [canDelete, loadRows, viewRow?.id],
  );

  const handleSave = async (values: DiagnosisFormValues) => {
    const payload = {
      code: values.code.trim(),
      description: values.description.trim(),
      isActive: values.status === "Active",
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating diagnosis..." : "Creating diagnosis...",
    );
    try {
      setSaving(true);
      if (editingRow) {
        await medicalMastersService.updateDiagnosis(editingRow.id, payload);
      } else {
        await medicalMastersService.createDiagnosis(payload);
      }
      toast.success(
        editingRow
          ? "Diagnosis updated successfully"
          : "Diagnosis created successfully",
        { id: loadingToast },
      );
      setIsDialogOpen(false);
      setEditingRow(null);
      reset(emptyFormValues);
      await loadRows();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save diagnosis";
      if (message.toLowerCase().includes("code")) {
        setError("code", { type: "server", message });
      } else if (message.toLowerCase().includes("description")) {
        setError("description", { type: "server", message });
      }
      toast.error(message, { id: loadingToast });
    } finally {
      setSaving(false);
    }
  };

  const toggleDefaultIcd = (id: string, checked: boolean) => {
    setSelectedDefaultIcds((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const toggleAllDefaultIcds = (checked: boolean) => {
    setSelectedDefaultIcds(
      checked
        ? new Set(defaultImportPreview?.items.map((item) => item.id) ?? [])
        : new Set(),
    );
  };

  const handleDefaultIcdImport = async () => {
    const selectedIds = Array.from(selectedDefaultIcds);
    if (selectedIds.length === 0) {
      toast.error("Select at least one ICD to import");
      return;
    }

    const loadingToast = toast.loading("Importing default ICDs...");
    try {
      setImportingDefaultIcds(true);
      const result =
        await medicalMastersService.importDefaultDiagnoses(selectedIds);
      toast.success(
        `Imported ${result.importedCount} ICD${result.importedCount === 1 ? "" : "s"}`,
        { id: loadingToast },
      );
      setIsDefaultImportDialogOpen(false);
      await Promise.all([loadRows(), loadDefaultImportPreview()]);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to import ICDs",
        { id: loadingToast },
      );
    } finally {
      setImportingDefaultIcds(false);
    }
  };

  const shouldShowDefaultImportButton =
    canImportDefaults &&
    !loadingDefaultPreview &&
    (defaultImportPreview?.missingCount ?? 0) > 0;
  const allDefaultIcdsSelected =
    defaultImportPreview?.items.length
      ? selectedDefaultIcds.size === defaultImportPreview.items.length
      : false;

  const columns: ColumnDef<DiagnosisRow>[] = useMemo(
    () => [
      {
        accessorKey: "code",
        header: "Code",
        enableSorting: true,
        cell: ({ row }) => (
          <span
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {row.original.code}
          </span>
        ),
      },
      {
        accessorKey: "description",
        header: "Diagnosis",
        enableSorting: true,
        cell: ({ row }) => (
          <div className="max-w-[380px]">
            <p className="text-sm text-gray-700 dark:text-zinc-300 truncate">
              {row.original.description}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "source",
        header: "Source",
        enableSorting: true,
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 ${
              row.original.source === "system"
                ? "bg-sky-500/10 text-sky-600 border-sky-200 dark:border-sky-900"
                : "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900"
            }`}
          >
            {row.original.source === "system" ? "System ICD" : "Custom"}
          </Badge>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        enableSorting: true,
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
        accessorKey: "updatedAt",
        header: "Updated",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.updatedAt}
          </span>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-gray-400"
                onClick={(event) => event.stopPropagation()}
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => setViewRow(row.original)}>
                <Eye className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {row.original.source === "custom" && canUpdate && (
                <DropdownMenuItem onClick={() => openEdit(row.original)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {row.original.source === "custom" && canDelete && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => setPendingDelete(row.original)}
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
    [canDelete, canUpdate, openEdit],
  );

  return (
    <>
      <PageHeader
        title="Diagnosis Masters"
        breadcrumbs={[{ label: "Medical Masters" }, { label: "Diagnosis" }]}
        actions={[
          ...(canImportDefaults
            ? [
                {
                  label: "Import",
                  icon: Upload,
                  onClick: () => setIsImportDialogOpen(true),
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(canCreate
            ? [
                {
                  label: "Add Diagnosis",
                  icon: Plus,
                  onClick: openAdd,
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col lg:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search diagnosis code or description..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <Select
                value={sourceFilter}
                onValueChange={(value) =>
                  setSourceFilter(value as DiagnosisSourceFilter)
                }
              >
                <SelectTrigger className="h-9 text-sm w-full lg:w-[170px]">
                  <SelectValue placeholder="All Sources" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sources</SelectItem>
                  <SelectItem value="system">System ICD</SelectItem>
                  <SelectItem value="custom">Custom</SelectItem>
                </SelectContent>
              </Select>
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

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3 flex flex-col gap-3 md:flex-row md:items-start">
          <div className="w-10 h-10 rounded-lg bg-sky-500/10 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-sky-600" />
          </div>
          <div className="min-w-0 flex-1">
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              Shared ICD catalog plus tenant custom diagnoses
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
              System ICD rows are read-only. Only custom diagnosis rows can be
              created, edited, or deleted.
            </p>
          </div>
          {shouldShowDefaultImportButton && (
            <Button
              type="button"
              variant="outline"
              className="h-9 shrink-0"
              onClick={() => setIsDefaultImportDialogOpen(true)}
            >
              <CheckSquare className="w-4 h-4 mr-1.5" />
              Add Default ICDs
            </Button>
          )}
        </div>

        <DataTable
          columns={columns}
          data={rows}
          onRowClick={(row) => setViewRow(row)}
          loading={loading}
          loadingText="Refreshing diagnosis masters..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} diagnosis records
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
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight">
                {editingRow ? "Edit Diagnosis" : "Add Diagnosis"}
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
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      ICD Code *
                    </Label>
                    <Input
                      {...register("code")}
                      className="h-9 text-sm"
                      placeholder="e.g. I10-CUSTOM"
                    />
                    {errors.code?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.code.message}
                      </p>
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
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                        >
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
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Diagnosis Description *
                  </Label>
                  <Textarea
                    {...register("description")}
                    className="text-sm min-h-[100px]"
                    placeholder="Describe the diagnosis shown in consultation autocomplete..."
                  />
                  {errors.description?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.description.message}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsDialogOpen(false)}
                >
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
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setViewRow(null)}
          />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="min-w-0">
                <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                  {viewRow.description}
                </h2>
                <span className="text-xs text-white/85">
                  {viewRow.code} ·{" "}
                  {viewRow.source === "system" ? "System ICD" : "Custom"}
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
                  { label: "Code", value: viewRow.code },
                  {
                    label: "Source",
                    value:
                      viewRow.source === "system" ? "System ICD" : "Custom",
                  },
                  { label: "Status", value: viewRow.status },
                  { label: "Created", value: viewRow.createdAt },
                  { label: "Updated", value: viewRow.updatedAt },
                ].map((item) => (
                  <div key={item.label}>
                    <span
                      className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1"
                      style={{ fontWeight: 500 }}
                    >
                      {item.label}
                    </span>
                    <span
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {viewRow.source === "custom" && canUpdate && (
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

      {isDefaultImportDialogOpen && defaultImportPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setIsDefaultImportDialogOpen(false)}
          />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-2xl mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div>
                <h2 className="text-lg leading-tight font-semibold tracking-tight">
                  Add Default ICDs
                </h2>
                <span className="text-xs text-white/85">
                  {defaultImportPreview.missingCount} available ·{" "}
                  {defaultImportPreview.tenantAddedCount} already added
                </span>
              </div>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setIsDefaultImportDialogOpen(false)}
              >
                <X />
              </button>
            </div>
            <div className="px-6 py-4">
              <div className="flex items-center justify-between rounded-md border border-gray-200 dark:border-zinc-800 px-3 py-2 mb-3">
                <label className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
                  <Checkbox
                    checked={allDefaultIcdsSelected}
                    onCheckedChange={(checked) =>
                      toggleAllDefaultIcds(checked === true)
                    }
                  />
                  Select all ICDs
                </label>
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  {selectedDefaultIcds.size} selected
                </span>
              </div>
              <div className="max-h-[360px] overflow-y-auto rounded-md border border-gray-200 dark:border-zinc-800">
                {defaultImportPreview.items.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-start gap-3 px-3 py-3 border-b border-gray-100 dark:border-zinc-900 last:border-b-0"
                  >
                    <Checkbox
                      checked={selectedDefaultIcds.has(item.id)}
                      onCheckedChange={(checked) =>
                        toggleDefaultIcd(item.id, checked === true)
                      }
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span
                        className="block text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {item.code}
                      </span>
                      <span className="block text-sm text-gray-600 dark:text-zinc-400">
                        {item.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsDefaultImportDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={importingDefaultIcds || selectedDefaultIcds.size === 0}
                style={{ backgroundColor: "var(--brand-primary)" }}
                className="text-white hover:opacity-90"
                onClick={() => void handleDefaultIcdImport()}
              >
                {importingDefaultIcds ? (
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4 mr-1.5" />
                )}
                Import Selected
              </Button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title="Delete Diagnosis"
        description={
          pendingDelete
            ? `Are you sure you want to delete "${pendingDelete.code} - ${pendingDelete.description}"? This action cannot be undone.`
            : "Are you sure you want to delete this diagnosis?"
        }
        onClose={() => setPendingDelete(null)}
        onConfirm={() =>
          pendingDelete ? handleDelete(pendingDelete) : undefined
        }
      />

      <SimpleImportDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
        title="Import Diagnosis Masters"
        description="Upload custom diagnosis master data from a CSV or XLSX file."
        importLabel="Import diagnoses"
        onDownloadTemplate={(format) =>
          medicalMastersService.downloadImportTemplate("diagnoses", format)
        }
        onImport={(file) => medicalMastersService.importMasters("diagnoses", file)}
        onImported={() => void loadRows()}
      />
    </>
  );
}

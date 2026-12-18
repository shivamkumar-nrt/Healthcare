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
  Search,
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
  mapNamedMedicalMasterSortingToApi,
  type MedicalMasterStatusFilter,
} from "./medical-masters.helpers";
import {
  medicalMastersService,
  type NamedMedicalMasterItem,
} from "@/services/medical-masters.service";
import { joinRefs } from "@/lib/display-ref";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";

type StatusValue = "Active" | "Inactive";
type Endpoint =
  | "chief-complaints"
  | "symptoms"
  | "symptom-locations"
  | "symptom-durations"
  | "allergies"
  | "pre-op-checklists"
  | "post-op-instructions";

type NamedRow = {
  id: string;
  name: string;
  description: string;
  status: StatusValue;
  updatedAt: string;
  createdAt: string;
};

type NamedMedicalMasterRowItem = Omit<NamedMedicalMasterItem, "description"> & {
  description: string | null;
};

const formSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(255),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  status: z.enum(["Active", "Inactive"]),
});

type FormValues = z.infer<typeof formSchema>;

const emptyValues: FormValues = {
  name: "",
  description: "",
  status: "Active",
};

/**
 * The permission feature each endpoint's routes are guarded by; the action
 * (create / update / delete / import) is appended per control.
 */
const PERMISSION_FEATURE_BY_ENDPOINT: Record<Endpoint, string> = {
  "chief-complaints": "tenant:medical-masters.chief-complaints",
  symptoms: "tenant:medical-masters.symptoms",
  "symptom-locations": "tenant:medical-masters.symptoms",
  "symptom-durations": "tenant:medical-masters.symptoms",
  allergies: "tenant:medical-masters.allergies",
  "pre-op-checklists": "tenant:medical-masters.pre-op-checklists",
  "post-op-instructions": "tenant:medical-masters.post-op-instructions",
};

function normalizeNamedMedicalMasterRowItem(
  item: NamedMedicalMasterItem,
): NamedMedicalMasterRowItem {
  return {
    ...item,
    description:
      typeof item.description === "string" ? item.description : null,
  };
}

function mapItemToRow(item: NamedMedicalMasterRowItem): NamedRow {
  return {
    id: item.id,
    name: item.name,
    description: item.description ?? "—",
    status: item.isActive ? "Active" : "Inactive",
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(row: NamedRow): FormValues {
  return {
    name: row.name,
    description: row.description === "—" ? "" : row.description,
    status: row.status,
  };
}

export function NamedMedicalMastersPage({
  title,
  tabLabel,
  endpoint,
  singularLabel,
}: {
  title: string;
  tabLabel: string;
  endpoint: Endpoint;
  singularLabel: string;
}) {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  // Each control follows its own route's permission so nobody clicks a
  // button just to get "Permission denied".
  const permissionFeature = PERMISSION_FEATURE_BY_ENDPOINT[endpoint];
  const hasAction = (action: string) =>
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, `${permissionFeature}:${action}`);
  const canCreate = hasAction("create");
  const canUpdate = hasAction("update");
  const canDelete = hasAction("delete");
  const canImport = hasAction("import");

  const [rows, setRows] = useState<NamedRow[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<MedicalMasterStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<NamedRow | null>(null);
  const [viewRow, setViewRow] = useState<NamedRow | null>(null);
  const [pendingDelete, setPendingDelete] = useState<NamedRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: emptyValues,
  });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await medicalMastersService.listNamedMaster(endpoint, {
        search: debouncedSearch,
        status: statusFilter,
        page: currentPage,
        pageSize,
        sort: mapNamedMedicalMasterSortingToApi(sorting),
      });
      setRows(
        response.data.map((item) =>
          mapItemToRow(normalizeNamedMedicalMasterRowItem(item)),
        ),
      );
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : `Failed to load ${tabLabel.toLowerCase()}`,
      );
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    debouncedSearch,
    endpoint,
    pageSize,
    sorting,
    statusFilter,
    tabLabel,
  ]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openAdd = () => {
    if (!canCreate) {
      return;
    }
    setEditingRow(null);
    reset(emptyValues);
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: NamedRow) => {
      if (!canUpdate) {
        return;
      }
      setEditingRow(row);
      reset(mapRowToFormValues(row));
      setIsDialogOpen(true);
    },
    [canUpdate, reset],
  );

  const handleDelete = useCallback(
    async (row: NamedRow) => {
      if (!canDelete) {
        return;
      }

      const loadingToast = toast.loading(
        `Deleting ${singularLabel.toLowerCase()}...`,
      );
      try {
        await medicalMastersService.deleteNamedMaster(endpoint, row.id);
        toast.success(`${singularLabel} deleted successfully`, {
          id: loadingToast,
        });
        if (viewRow?.id === row.id) {
          setViewRow(null);
        }
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : `Failed to delete ${singularLabel.toLowerCase()}`,
          { id: loadingToast },
        );
      }
    },
    [canDelete, endpoint, loadRows, singularLabel, viewRow?.id],
  );

  const handleSave = async (values: FormValues) => {
    const payload = {
      name: values.name.trim(),
      description: values.description?.trim() || undefined,
      isActive: values.status === "Active",
    };

    const loadingToast = toast.loading(
      editingRow
        ? `Updating ${singularLabel.toLowerCase()}...`
        : `Creating ${singularLabel.toLowerCase()}...`,
    );

    try {
      setSaving(true);
      if (editingRow) {
        await medicalMastersService.updateNamedMaster(
          endpoint,
          editingRow.id,
          payload,
        );
      } else {
        await medicalMastersService.createNamedMaster(endpoint, payload);
      }
      toast.success(
        editingRow
          ? `${singularLabel} updated successfully`
          : `${singularLabel} created successfully`,
        { id: loadingToast },
      );
      setIsDialogOpen(false);
      setEditingRow(null);
      reset(emptyValues);
      await loadRows();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : `Failed to save ${singularLabel.toLowerCase()}`;
      if (message.toLowerCase().includes("name")) {
        setError("name", { type: "server", message });
      }
      toast.error(message, { id: loadingToast });
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<NamedRow>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        enableSorting: true,
        cell: ({ row }) => (
          <span
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {row.original.name}
          </span>
        ),
      },
      {
        accessorKey: "description",
        header: "Description",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="max-w-[420px]">
            <p className="text-sm text-gray-700 dark:text-zinc-300 truncate">
              {row.original.description}
            </p>
          </div>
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
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => setViewRow(row.original)}>
                <Eye className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canUpdate && (
                <DropdownMenuItem onClick={() => openEdit(row.original)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {canDelete && (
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
        title={title}
        breadcrumbs={[{ label: "Medical Masters" }, { label: tabLabel }]}
        actions={[
          ...(canImport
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
                  label: `Add ${singularLabel}`,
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
                  placeholder={`Search ${tabLabel.toLowerCase()}...`}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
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
          loadingText={`Refreshing ${tabLabel.toLowerCase()}...`}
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
              Showing {rows.length} of {totalRows} {tabLabel.toLowerCase()}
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
                {editingRow ? `Edit ${singularLabel}` : `Add ${singularLabel}`}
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
                    {singularLabel} Name *
                  </Label>
                  <Input
                    {...register("name")}
                    className="h-9 text-sm"
                    placeholder={`Enter ${singularLabel.toLowerCase()} name`}
                  />
                  {errors.name?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.name.message}
                    </p>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Description
                  </Label>
                  <Textarea
                    {...register("description")}
                    className="text-sm min-h-[100px]"
                    placeholder={`Optional notes about this ${singularLabel.toLowerCase()}...`}
                  />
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
                  {viewRow.name}
                </h2>
                <span className="text-xs text-white/85">
                  {joinRefs([singularLabel, viewRow.id])}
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
              <div>
                <span
                  className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1"
                  style={{ fontWeight: 500 }}
                >
                  Description
                </span>
                <p className="text-sm text-gray-700 dark:text-zinc-300 wrap-anywhere whitespace-pre-line">
                  {viewRow.description}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canUpdate && (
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

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title={`Delete ${singularLabel}`}
        description={
          pendingDelete
            ? `Are you sure you want to delete "${pendingDelete.name}"? This action cannot be undone.`
            : `Are you sure you want to delete this ${singularLabel.toLowerCase()}?`
        }
        onClose={() => setPendingDelete(null)}
        onConfirm={() =>
          pendingDelete ? handleDelete(pendingDelete) : undefined
        }
      />

      <SimpleImportDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
        title={`Import ${tabLabel}`}
        description={`Upload ${tabLabel.toLowerCase()} master data from a CSV or XLSX file.`}
        importLabel={`Import ${tabLabel.toLowerCase()}`}
        onDownloadTemplate={(format) =>
          medicalMastersService.downloadImportTemplate(endpoint, format)
        }
        onImport={(file) => medicalMastersService.importMasters(endpoint, file)}
        onImported={() => void loadRows()}
      />
    </>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { Controller, useForm } from "react-hook-form";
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
import { SimpleImportDialog } from "@/components/tenant/features/imports/SimpleImportDialog";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { HospitalInfrastructureSubNav } from "@/components/tenant/features/procedures/HospitalInfrastructureSubNav";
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  procedureRoomMastersService,
  type ProcedureRoomMasterCategory,
  type ProcedureRoomMasterOption,
} from "@/services/procedure-room-masters.service";
import { joinRefs } from "@/lib/display-ref";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";

type StatusValue = "Active" | "Inactive";

type Row = {
  id: string;
  name: string;
  description: string;
  status: StatusValue;
  sortOrder: number;
  updatedAt: string;
  createdAt: string;
};

const formSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  status: z.enum(["Active", "Inactive"]),
  sortOrder: z
    .string()
    .trim()
    .min(1, "Sort order is required")
    .refine((value) => Number.isInteger(Number(value)) && Number(value) >= 0, {
      message: "Sort order must be 0 or more",
    }),
});

type FormValues = z.infer<typeof formSchema>;

const emptyValues: FormValues = {
  name: "",
  description: "",
  status: "Active",
  sortOrder: "0",
};

function mapItemToRow(item: ProcedureRoomMasterOption): Row {
  const description =
    typeof item.description === "string" && item.description.trim()
      ? item.description
      : "-";

  return {
    id: item.id,
    name: item.name,
    description,
    status: item.isActive ? "Active" : "Inactive",
    sortOrder: item.sortOrder,
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(row: Row): FormValues {
  return {
    name: row.name,
    description: row.description === "-" ? "" : row.description,
    status: row.status,
    sortOrder: String(row.sortOrder),
  };
}

function mapSortingToApi(sorting: SortingState) {
  const [primary] = sorting;
  if (!primary) {
    return undefined;
  }
  const fieldMap: Record<
    string,
    "name" | "sortOrder" | "isActive" | "createdAt" | "updatedAt" | undefined
  > = {
    name: "name",
    status: "isActive",
    sortOrder: "sortOrder",
    updatedAt: "updatedAt",
    createdAt: "createdAt",
  };
  const field = fieldMap[primary.id];
  return field
    ? { field, direction: primary.desc ? ("DESC" as const) : ("ASC" as const) }
    : undefined;
}

export function ProcedureRoomMastersPage({
  title,
  tabLabel,
  category,
  singularLabel,
}: {
  title: string;
  tabLabel: string;
  category: ProcedureRoomMasterCategory;
  singularLabel: string;
}) {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  // The same masters screens serve Procedure Master's Room Masters tab and
  // Hospital Infrastructure; each keeps its own side menu and breadcrumbs.
  const { permissionSlugs, permissionsLoading, can } = useAuth();
  const canManage =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:procedure.room-masters:update");
  const canCreate = can("procedure.room-masters", "create");
  const canDelete = can("procedure.room-masters", "delete");
  const canImport = can("procedure.room-masters", "import");

  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | StatusValue>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<Row | null>(null);
  const [viewRow, setViewRow] = useState<Row | null>(null);
  const [pendingDeleteRow, setPendingDeleteRow] = useState<Row | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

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
      const response = await procedureRoomMastersService.listOptions(category, {
        search: debouncedSearch,
        status: statusFilter,
        page: currentPage,
        pageSize,
        sort: mapSortingToApi(sorting),
      });
      setRows(response.data.map(mapItemToRow));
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
    category,
    currentPage,
    debouncedSearch,
    pageSize,
    sorting,
    statusFilter,
    tabLabel,
  ]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openAdd = () => {
    setEditingRow(null);
    reset(emptyValues);
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: Row) => {
      if (!canManage) {
        return;
      }
      setEditingRow(row);
      reset(mapRowToFormValues(row));
      setIsDialogOpen(true);
    },
    [canManage, reset],
  );

  const handleDelete = useCallback(
    async (row: Row) => {
      if (!canDelete) {
        return;
      }
      const loadingToast = toast.loading(
        `Deleting ${singularLabel.toLowerCase()}...`,
      );
      try {
        setDeleting(true);
        await procedureRoomMastersService.deleteOption(category, row.id);
        toast.success(`${singularLabel} deleted successfully`, {
          id: loadingToast,
        });
        setPendingDeleteRow(null);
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
      } finally {
        setDeleting(false);
      }
    },
    [canDelete, category, loadRows, singularLabel, viewRow?.id],
  );

  const handleSave = async (values: FormValues) => {
    const payload = {
      name: values.name.trim(),
      description: values.description?.trim() || undefined,
      isActive: values.status === "Active",
      sortOrder: Number(values.sortOrder),
    };
    const loadingToast = toast.loading(
      editingRow
        ? `Updating ${singularLabel.toLowerCase()}...`
        : `Creating ${singularLabel.toLowerCase()}...`,
    );

    try {
      setSaving(true);
      if (editingRow) {
        await procedureRoomMastersService.updateOption(
          category,
          editingRow.id,
          payload,
        );
      } else {
        await procedureRoomMastersService.createOption(category, payload);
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

  const columns: ColumnDef<Row>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        enableSorting: true,
        cell: ({ row }) => (
          <span
            className="block max-w-[240px] truncate text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
            title={row.original.name}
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
          <p
            className="max-w-[420px] text-sm text-gray-700 dark:text-zinc-300 truncate"
            title={
              row.original.description === "-"
                ? undefined
                : row.original.description
            }
          >
            {row.original.description}
          </p>
        ),
      },
      {
        accessorKey: "sortOrder",
        header: "Sort",
        enableSorting: true,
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
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => setViewRow(row.original)}>
                <Eye className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canManage ? (
                <DropdownMenuItem onClick={() => openEdit(row.original)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              ) : null}
              {canDelete ? (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => setPendingDeleteRow(row.original)}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [canManage, canDelete, openEdit],
  );

  return (
    <>
      <PageHeader
        title={title}
        breadcrumbs={[{ label: "Hospital Infrastructure" }, { label: tabLabel }]}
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
                  setStatusFilter(value as "all" | StatusValue)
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
        <div className="flex flex-col gap-4 lg:flex-row">
          <HospitalInfrastructureSubNav />
          <div className="min-w-0 flex-1">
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
        </div>
      </div>

      {isDialogOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setIsDialogOpen(false)}
          />
          <div className="relative flex max-h-[90vh] w-full max-w-lg flex-col mx-4 rounded-lg border border-gray-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950">
            <div className={`m-5 mb-0 shrink-0 ${MODAL_HEADER_BAND_CLASS}`}>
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
            <form
              onSubmit={handleSubmit(handleSave)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
                <div>
                  <Label className="mb-2 block">
                    {singularLabel} Name *
                  </Label>
                  <Input {...register("name")} className="h-9 text-sm" />
                  {errors.name?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.name.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="mb-2 block">
                    Description
                  </Label>
                  <Textarea
                    {...register("description")}
                    className="text-sm min-h-[100px] max-h-[40vh] overflow-y-auto break-words"
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label className="mb-2 block">
                      Sort Order
                    </Label>
                    <Input
                      type="number"
                      min="0"
                      {...register("sortOrder")}
                      className="h-9 text-sm"
                    />
                    {errors.sortOrder?.message ? (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.sortOrder.message}
                      </p>
                    ) : null}
                  </div>
                  <div>
                    <Label className="mb-2 block">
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
              </div>
              <div className="flex shrink-0 justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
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
      ) : null}

      {viewRow ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setViewRow(null)}
          />
          <div className="relative flex max-h-[90vh] w-full max-w-lg flex-col mx-4 rounded-lg border border-gray-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950">
            <div className={`m-5 mb-0 shrink-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="min-w-0">
                <h2 className="text-lg leading-tight font-semibold tracking-tight break-words">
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
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: "Status", value: viewRow.status },
                  { label: "Sort", value: String(viewRow.sortOrder) },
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
                <p className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {viewRow.description}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canManage ? (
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
              ) : null}
              <Button variant="outline" onClick={() => setViewRow(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <AlertDialog
        open={pendingDeleteRow !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setPendingDeleteRow(null);
          }
        }}
      >
        <AlertDialogContent className="dark:bg-zinc-950 dark:border-zinc-800">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {singularLabel}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteRow
                ? `Are you sure you want to delete "${pendingDeleteRow.name}"? This action cannot be undone.`
                : `Are you sure you want to delete this ${singularLabel.toLowerCase()}?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600"
              disabled={deleting || pendingDeleteRow === null}
              onClick={(event) => {
                event.preventDefault();
                if (pendingDeleteRow) {
                  void handleDelete(pendingDeleteRow);
                }
              }}
            >
              {deleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  Deleting...
                </>
              ) : (
                "Delete"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SimpleImportDialog
        open={isImportDialogOpen}
        onOpenChange={setIsImportDialogOpen}
        title={`Import ${tabLabel}`}
        description={`Upload ${tabLabel.toLowerCase()} options from a CSV or XLSX file.`}
        importLabel={`Import ${tabLabel.toLowerCase()}`}
        onDownloadTemplate={(format) =>
          procedureRoomMastersService.downloadImportTemplate(category, format)
        }
        onImport={(file) => procedureRoomMastersService.importOptions(category, file)}
        onImported={() => void loadRows()}
      />
    </>
  );
}

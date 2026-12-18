"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { useForm, Controller, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Edit,
  Loader2,
  MoreHorizontal,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import { confirmAction } from "@/components/ui/confirm-dialog";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { HospitalInfrastructureSubNav } from "./HospitalInfrastructureSubNav";
import {
  hospitalInfrastructureService,
  type HospitalBuildingItem,
} from "@/services/procedure-rooms.service";
import { branchesService, type BranchOption } from "@/services/branches.service";
import {
  MAX_BATCH_ROWS,
  createSequentially,
  findDuplicateRowIndexes,
  summarizeBatch,
} from "./hospital-infrastructure.helpers";

const MANAGE_PERMISSION = "tenant:procedure.room-masters:update";
const CREATE_PERMISSION = "tenant:procedure.room-masters:create";
const DELETE_PERMISSION = "tenant:procedure.room-masters:delete";

type StatusValue = "Active" | "Inactive";

type Row = {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  code: string;
  status: StatusValue;
  updatedAt: string;
};

const itemSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(160),
  code: z.string().trim().max(20).optional().or(z.literal("")),
  status: z.enum(["Active", "Inactive"]),
});

// One dialog adds several buildings; editing uses the same form with one row.
const formSchema = z
  .object({
    branchId: z.string().min(1, "Branch is required"),
    items: z.array(itemSchema).min(1).max(MAX_BATCH_ROWS),
  })
  .superRefine((values, ctx) => {
    for (const index of findDuplicateRowIndexes(values.items, (item) => item.name)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items", index, "name"],
        message: "Same name as another row",
      });
    }
  });

type FormValues = z.infer<typeof formSchema>;
type ItemValues = z.infer<typeof itemSchema>;

const emptyItem: ItemValues = { name: "", code: "", status: "Active" };

const emptyValues: FormValues = {
  branchId: "",
  items: [emptyItem],
};

const SORT_FIELD_MAP: Record<string, string> = {
  name: "name",
  code: "code",
  status: "isActive",
  updatedAt: "updatedAt",
};

function mapSortingToApi(sorting: SortingState) {
  const active = sorting[0];
  if (!active) {
    return { sortField: "name", sortDirection: "ASC" as const };
  }
  return {
    sortField: SORT_FIELD_MAP[active.id] ?? "name",
    sortDirection: active.desc ? ("DESC" as const) : ("ASC" as const),
  };
}

function mapItemToRow(item: HospitalBuildingItem, branches: BranchOption[]): Row {
  const branch = branches.find((b) => b.id === item.branchId);
  return {
    id: item.id,
    branchId: item.branchId,
    branchName: branch?.name ?? "—",
    name: item.name,
    code: item.code ?? "—",
    status: item.isActive ? "Active" : "Inactive",
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

export function HospitalBuildingsPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage = !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate = !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);
  const canDelete = !permissionsLoading && hasPermissionSlug(permissionSlugs, DELETE_PERMISSION);

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | StatusValue>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<Row | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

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
  const { fields, append, remove } = useFieldArray({ control, name: "items" });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, sorting]);

  useEffect(() => {
    void branchesService
      .listBranches({}, { page: 1, pageSize: 500 })
      .then((response) => setBranches(response.data));
  }, []);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const { sortField, sortDirection } = mapSortingToApi(sorting);
      const response = await hospitalInfrastructureService.listBuildings({
        search: debouncedSearch,
        status: statusFilter,
        page: currentPage,
        pageSize,
        sortField,
        sortDirection,
      });
      setRows(response.data.map((item) => mapItemToRow(item, branches)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load buildings");
    } finally {
      setLoading(false);
    }
  }, [
    activeBranch?.id,
    branches,
    currentPage,
    debouncedSearch,
    pageSize,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openAdd = () => {
    setEditingRow(null);
    reset({ branchId: activeBranch?.id ?? "", items: [{ ...emptyItem }] });
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: Row) => {
      if (!canManage) return;
      setEditingRow(row);
      // A building's branch is fixed at creation (see the read-only label in
      // the dialog below) — editing never moves it to whichever branch
      // happens to be active right now.
      reset({
        branchId: row.branchId,
        items: [{ name: row.name, code: row.code === "—" ? "" : row.code, status: row.status }],
      });
      setIsDialogOpen(true);
    },
    [canManage, reset],
  );

  const handleDelete = useCallback(
    async (row: Row) => {
      if (!canDelete) return;
      const confirmed = await confirmAction({
        title: `Delete building ${row.name}?`,
        description: "The building is removed from Hospital Infrastructure. This cannot be undone.",
        confirmLabel: "Delete",
      });
      if (!confirmed) return;
      const loadingToast = toast.loading("Deleting building...");
      try {
        await hospitalInfrastructureService.deleteBuilding(row.id);
        toast.success("Building deleted successfully", { id: loadingToast });
        await loadRows();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to delete building", {
          id: loadingToast,
        });
      }
    },
    [canDelete, loadRows],
  );

  const toPayload = (branchId: string, item: ItemValues) => ({
    branchId,
    name: item.name.trim(),
    code: item.code?.trim() || undefined,
    isActive: item.status === "Active",
  });

  const appendRow = () => {
    if (fields.length >= MAX_BATCH_ROWS) return;
    append({ ...emptyItem });
  };

  const handleSave = async (values: FormValues) => {
    if (editingRow) {
      const loadingToast = toast.loading("Updating building...");
      try {
        setSaving(true);
        await hospitalInfrastructureService.updateBuilding(editingRow.id, toPayload(values.branchId, values.items[0]));
        toast.success("Building updated successfully", { id: loadingToast });
        setIsDialogOpen(false);
        setEditingRow(null);
        reset(emptyValues);
        await loadRows();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to save building";
        if (message.toLowerCase().includes("name")) {
          setError("items.0.name", { type: "server", message });
        }
        toast.error(message, { id: loadingToast });
      } finally {
        setSaving(false);
      }
      return;
    }

    const loadingToast = toast.loading(
      values.items.length > 1 ? `Creating ${values.items.length} buildings...` : "Creating building...",
    );
    setSaving(true);
    const result = await createSequentially(values.items, (item) =>
      hospitalInfrastructureService.createBuilding(toPayload(values.branchId, item)),
    );
    setSaving(false);
    const summary = summarizeBatch(result, "building", "buildings");

    if (result.failures.length === 0) {
      toast.success(summary, { id: loadingToast });
      setIsDialogOpen(false);
      reset(emptyValues);
    } else {
      // Keep only the rows that failed, each with its own server message.
      reset({ branchId: values.branchId, items: result.failures.map((failure) => values.items[failure.index]) });
      result.failures.forEach((failure, index) => {
        setError(`items.${index}.name`, { type: "server", message: failure.message });
      });
      toast.error(summary, { id: loadingToast });
    }
    if (result.createdCount > 0) {
      await loadRows();
    }
  };

  const columns: ColumnDef<Row>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {row.original.name}
          </span>
        ),
      },
      { accessorKey: "code", header: "Code", enableSorting: true },
      {
        accessorKey: "branchName",
        header: "Branch",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">{row.original.branchName}</span>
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
      { accessorKey: "updatedAt", header: "Updated", enableSorting: true },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {canManage && (
                <DropdownMenuItem onClick={() => openEdit(row.original)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {canDelete && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => void handleDelete(row.original)}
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
    [canManage, canDelete, handleDelete, openEdit],
  );

  return (
    <>
      <PageHeader
        title="Buildings"
        breadcrumbs={[
          { label: "Hospital Infrastructure" },
          { label: "Buildings" },
        ]}
        actions={canCreate ? [{ label: "Add Building", icon: Plus, onClick: openAdd, variant: "primary" as const }] : []}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col lg:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search buildings..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as "all" | StatusValue)}>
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
              loading={loading}
              loadingText="Refreshing buildings..."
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
                  Showing {rows.length} of {totalRows} buildings
                </div>
              }
            />
          </div>
        </div>
      </div>

      {isDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setIsDialogOpen(false)} />
          <div
            className={`relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full mx-4 shadow-xl ${
              editingRow ? "max-w-lg" : "max-w-3xl"
            }`}
          >
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight">
                {editingRow ? "Edit Building" : "Add Buildings"}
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
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Branch</Label>
                  <div className="h-9 flex items-center text-sm text-gray-700 dark:text-zinc-300 px-3 rounded-md border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                    {editingRow ? editingRow.branchName : activeBranch?.name ?? "—"}
                  </div>
                  <p className="mt-1 text-xs text-gray-400 dark:text-zinc-500">
                    {editingRow
                      ? "A building's branch can't be changed after it's created."
                      : "New buildings are created in your currently selected branch."}
                  </p>
                  {errors.branchId?.message && (
                    <p className="mt-1 text-xs text-red-500">{errors.branchId.message}</p>
                  )}
                </div>
                <div>
                  <div className="hidden md:grid md:grid-cols-[1.5rem_1fr_9rem_8rem_2rem] gap-2 mb-1.5 text-xs font-medium text-gray-900 dark:text-white">
                    <span />
                    <span>Building Name *</span>
                    <span>Code</span>
                    <span>Status</span>
                    <span />
                  </div>
                  <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
                    {fields.map((field, index) => {
                      const rowErrors = errors.items?.[index];
                      return (
                        <div
                          key={field.id}
                          className="grid grid-cols-1 md:grid-cols-[1.5rem_1fr_9rem_8rem_2rem] gap-2 items-start"
                        >
                          <span className="hidden md:flex h-9 items-center text-xs text-gray-400 dark:text-zinc-500">
                            {index + 1}
                          </span>
                          <div>
                            <Input
                              {...register(`items.${index}.name`)}
                              className="h-9 text-sm"
                              placeholder="Building name"
                              aria-label={`Building ${index + 1} name`}
                            />
                            {rowErrors?.name?.message && (
                              <p className="mt-1 text-xs text-red-500">{rowErrors.name.message}</p>
                            )}
                          </div>
                          <Input
                            {...register(`items.${index}.code`)}
                            className="h-9 text-sm"
                            placeholder="Code"
                            aria-label={`Building ${index + 1} code`}
                          />
                          <Controller
                            control={control}
                            name={`items.${index}.status`}
                            render={({ field: statusField }) => (
                              <Select value={statusField.value} onValueChange={statusField.onChange}>
                                <SelectTrigger className="h-9 text-sm" aria-label={`Building ${index + 1} status`}>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="Active">Active</SelectItem>
                                  <SelectItem value="Inactive">Inactive</SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                          />
                          {!editingRow && fields.length > 1 ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-9 w-8 text-gray-400 hover:text-red-500"
                              onClick={() => remove(index)}
                              aria-label={`Remove building ${index + 1}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          ) : (
                            <span className="hidden md:block" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {!editingRow && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="mt-3 border-dashed"
                      onClick={appendRow}
                      disabled={fields.length >= MAX_BATCH_ROWS}
                    >
                      <Plus className="w-4 h-4 mr-1.5" />
                      Add another building
                    </Button>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Save className="w-4 h-4 mr-1.5" />}
                  {editingRow ? "Update" : fields.length > 1 ? `Create ${fields.length} buildings` : "Create"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { useForm, Controller, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { Edit, Loader2, MoreHorizontal, Plus, Save, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
  type HospitalWardItem,
} from "@/services/procedure-rooms.service";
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
// `label` adds the building, because floor names ("Ground Floor") repeat across buildings.
type FloorOption = { id: string; name: string; label: string };

type Row = {
  id: string;
  floorId: string;
  floorName: string;
  name: string;
  code: string;
  wardType: string;
  ratePerDay: number;
  status: StatusValue;
  updatedAt: string;
};

const itemSchema = z.object({
  floorId: z.string().min(1, "Floor is required"),
  name: z.string().trim().min(2, "Name is required").max(160),
  code: z.string().trim().max(20).optional().or(z.literal("")),
  wardType: z.string().trim().max(40).optional().or(z.literal("")),
  ratePerDay: z
    .string()
    .trim()
    .refine((value) => value === "" || (/^\d+(\.\d{1,2})?$/.test(value) && Number(value) <= 9999999), {
      message: "Enter a daily rate, e.g. 1500",
    }),
  status: z.enum(["Active", "Inactive"]),
});

// One dialog adds several wards (each row picks its floor); editing uses one row.
const formSchema = z
  .object({ items: z.array(itemSchema).min(1).max(MAX_BATCH_ROWS) })
  .superRefine((values, ctx) => {
    for (const index of findDuplicateRowIndexes(values.items, (item) => `${item.floorId}|${item.name.trim()}`)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items", index, "name"],
        message: "Same floor and name as another row",
      });
    }
  });

type FormValues = z.infer<typeof formSchema>;
type ItemValues = z.infer<typeof itemSchema>;

const emptyItem: ItemValues = { floorId: "", name: "", code: "", wardType: "", ratePerDay: "", status: "Active" };

const emptyValues: FormValues = { items: [emptyItem] };

const SORT_FIELD_MAP: Record<string, string> = {
  name: "name",
  code: "code",
  wardType: "wardType",
  ratePerDay: "ratePerDay",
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

function mapItemToRow(item: HospitalWardItem, floors: FloorOption[]): Row {
  const floor = floors.find((f) => f.id === item.floorId);
  return {
    id: item.id,
    floorId: item.floorId,
    floorName: floor?.name ?? "—",
    name: item.name,
    code: item.code ?? "—",
    wardType: item.wardType ?? "—",
    ratePerDay: Number(item.ratePerDay ?? 0),
    status: item.isActive ? "Active" : "Inactive",
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

export function HospitalWardsPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage = !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canCreate = !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);
  const canDelete = !permissionsLoading && hasPermissionSlug(permissionSlugs, DELETE_PERMISSION);

  const [floors, setFloors] = useState<FloorOption[]>([]);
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
    getValues,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: emptyValues });
  const { fields, append, remove } = useFieldArray({ control, name: "items" });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, sorting]);

  useEffect(() => {
    void Promise.all([
      hospitalInfrastructureService.listFloors({ status: "Active", page: 1, pageSize: 500 }),
      hospitalInfrastructureService.listBuildings({ status: "Active", page: 1, pageSize: 500 }),
    ]).then(([floorsResponse, buildingsResponse]) => {
      const buildingNames = new Map(buildingsResponse.data.map((b) => [b.id, b.name]));
      setFloors(
        floorsResponse.data.map((f) => {
          const buildingName = buildingNames.get(f.buildingId);
          return { id: f.id, name: f.name, label: buildingName ? `${f.name} — ${buildingName}` : f.name };
        }),
      );
    });
  }, [activeBranch?.id]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const { sortField, sortDirection } = mapSortingToApi(sorting);
      const response = await hospitalInfrastructureService.listWards({
        search: debouncedSearch,
        status: statusFilter,
        page: currentPage,
        pageSize,
        sortField,
        sortDirection,
      });
      setRows(response.data.map((item) => mapItemToRow(item, floors)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load wards");
    } finally {
      setLoading(false);
    }
  }, [
    activeBranch?.id,
    currentPage,
    debouncedSearch,
    floors,
    pageSize,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openAdd = () => {
    setEditingRow(null);
    // With a single floor there is nothing to choose — pre-select it.
    reset({ items: [{ ...emptyItem, floorId: floors.length === 1 ? floors[0].id : "" }] });
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: Row) => {
      if (!canManage) return;
      setEditingRow(row);
      reset({
        items: [
          {
            floorId: row.floorId,
            name: row.name,
            code: row.code === "—" ? "" : row.code,
            wardType: row.wardType === "—" ? "" : row.wardType,
            ratePerDay: row.ratePerDay ? String(row.ratePerDay) : "",
            status: row.status,
          },
        ],
      });
      setIsDialogOpen(true);
    },
    [canManage, reset],
  );

  const handleDelete = useCallback(
    async (row: Row) => {
      if (!canDelete) return;
      const confirmed = await confirmAction({
        title: `Delete ward ${row.name}?`,
        description: "The ward is removed from Hospital Infrastructure. This cannot be undone.",
        confirmLabel: "Delete",
      });
      if (!confirmed) return;
      const loadingToast = toast.loading("Deleting ward...");
      try {
        await hospitalInfrastructureService.deleteWard(row.id);
        toast.success("Ward deleted successfully", { id: loadingToast });
        await loadRows();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to delete ward", { id: loadingToast });
      }
    },
    [canDelete, loadRows],
  );

  const toPayload = (item: ItemValues) => ({
    floorId: item.floorId,
    name: item.name.trim(),
    code: item.code?.trim() || undefined,
    wardType: item.wardType?.trim() || undefined,
    ratePerDay: item.ratePerDay.trim() === "" ? 0 : Number(item.ratePerDay),
    isActive: item.status === "Active",
  });

  // A new row repeats the previous row's floor, ward type and status.
  const appendRow = () => {
    if (fields.length >= MAX_BATCH_ROWS) return;
    const previous = getValues(`items.${fields.length - 1}`);
    append({
      ...emptyItem,
      floorId: previous?.floorId ?? "",
      wardType: previous?.wardType ?? "",
      ratePerDay: previous?.ratePerDay ?? "",
      status: previous?.status ?? "Active",
    });
  };

  const fieldForMessage = (message: string): "floorId" | "name" =>
    message.toLowerCase().includes("floor") && !message.toLowerCase().includes("name") ? "floorId" : "name";

  const handleSave = async (values: FormValues) => {
    if (editingRow) {
      const loadingToast = toast.loading("Updating ward...");
      try {
        setSaving(true);
        await hospitalInfrastructureService.updateWard(editingRow.id, toPayload(values.items[0]));
        toast.success("Ward updated successfully", { id: loadingToast });
        setIsDialogOpen(false);
        setEditingRow(null);
        reset(emptyValues);
        await loadRows();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to save ward";
        setError(`items.0.${fieldForMessage(message)}`, { type: "server", message });
        toast.error(message, { id: loadingToast });
      } finally {
        setSaving(false);
      }
      return;
    }

    const loadingToast = toast.loading(
      values.items.length > 1 ? `Creating ${values.items.length} wards...` : "Creating ward...",
    );
    setSaving(true);
    const result = await createSequentially(values.items, (item) =>
      hospitalInfrastructureService.createWard(toPayload(item)),
    );
    setSaving(false);
    const summary = summarizeBatch(result, "ward", "wards");

    if (result.failures.length === 0) {
      toast.success(summary, { id: loadingToast });
      setIsDialogOpen(false);
      reset(emptyValues);
    } else {
      // Keep only the rows that failed, each with its own server message.
      reset({ items: result.failures.map((failure) => values.items[failure.index]) });
      result.failures.forEach((failure, index) => {
        setError(`items.${index}.${fieldForMessage(failure.message)}`, { type: "server", message: failure.message });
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
      { accessorKey: "wardType", header: "Type", enableSorting: true },
      {
        accessorKey: "ratePerDay",
        header: "Rate / day",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.ratePerDay ? `₹${row.original.ratePerDay.toLocaleString("en-IN")}` : "—"}
          </span>
        ),
      },
      {
        accessorKey: "floorName",
        header: "Floor",
        enableSorting: false,
        cell: ({ row }) => <span className="text-sm text-gray-700 dark:text-zinc-300">{row.original.floorName}</span>,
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
                <DropdownMenuItem className="text-red-600 dark:text-red-400" onClick={() => void handleDelete(row.original)}>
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
        title="Wards"
        breadcrumbs={[
          { label: "Hospital Infrastructure" },
          { label: "Wards" },
        ]}
        actions={canCreate ? [{ label: "Add Ward", icon: Plus, onClick: openAdd, variant: "primary" as const }] : []}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col lg:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input placeholder="Search wards..." value={search} onChange={(event) => setSearch(event.target.value)} className="pl-9 h-9 text-sm" />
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
              loadingText="Refreshing wards..."
              manualPagination
              manualSorting
              pageIndex={currentPage - 1}
              pageSize={pageSize}
              pageCount={totalPages}
              totalRows={totalRows}
              onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
              onPageSizeChange={(size) => setPageSize(size)}
              onSortingChange={setSorting}
              footerContent={<div className="text-sm text-gray-600 dark:text-zinc-400">Showing {rows.length} of {totalRows} wards</div>}
            />
          </div>
        </div>
      </div>

      {isDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setIsDialogOpen(false)} />
          <div
            className={`relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full mx-4 shadow-xl ${
              editingRow ? "max-w-lg" : "max-w-5xl"
            }`}
          >
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight">
                {editingRow ? "Edit Ward" : "Add Wards"}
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
              <div className="px-6 py-4">
                <div className="hidden md:grid md:grid-cols-[1.5rem_13rem_1fr_6rem_8rem_7rem_7rem_2rem] gap-2 mb-1.5 text-xs font-medium text-gray-900 dark:text-white">
                  <span />
                  <span>Floor *</span>
                  <span>Ward Name *</span>
                  <span>Code</span>
                  <span>Ward Type</span>
                  <span>Rate / day (₹)</span>
                  <span>Status</span>
                  <span />
                </div>
                <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
                  {fields.map((field, index) => {
                    const rowErrors = errors.items?.[index];
                    return (
                      <div
                        key={field.id}
                        className="grid grid-cols-1 md:grid-cols-[1.5rem_13rem_1fr_6rem_8rem_7rem_7rem_2rem] gap-2 items-start"
                      >
                        <span className="hidden md:flex h-9 items-center text-xs text-gray-400 dark:text-zinc-500">
                          {index + 1}
                        </span>
                        <div>
                          <Controller
                            control={control}
                            name={`items.${index}.floorId`}
                            render={({ field: floorField }) => (
                              <Select value={floorField.value || undefined} onValueChange={floorField.onChange}>
                                <SelectTrigger className="h-9 text-sm" aria-label={`Ward ${index + 1} floor`}>
                                  <SelectValue placeholder="Select floor" />
                                </SelectTrigger>
                                <SelectContent>
                                  {floors.map((floor) => (
                                    <SelectItem key={floor.id} value={floor.id}>
                                      {floor.label}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          />
                          {rowErrors?.floorId?.message && (
                            <p className="mt-1 text-xs text-red-500">{rowErrors.floorId.message}</p>
                          )}
                        </div>
                        <div>
                          <Input
                            {...register(`items.${index}.name`)}
                            className="h-9 text-sm"
                            placeholder="e.g. General Medicine Ward"
                            aria-label={`Ward ${index + 1} name`}
                          />
                          {rowErrors?.name?.message && (
                            <p className="mt-1 text-xs text-red-500">{rowErrors.name.message}</p>
                          )}
                        </div>
                        <Input
                          {...register(`items.${index}.code`)}
                          className="h-9 text-sm"
                          placeholder="Code"
                          aria-label={`Ward ${index + 1} code`}
                        />
                        <Input
                          {...register(`items.${index}.wardType`)}
                          className="h-9 text-sm"
                          placeholder="General, ICU…"
                          aria-label={`Ward ${index + 1} type`}
                        />
                        <div>
                          <Input
                            {...register(`items.${index}.ratePerDay`)}
                            className="h-9 text-sm"
                            inputMode="decimal"
                            placeholder="e.g. 1500"
                            aria-label={`Ward ${index + 1} rate per day`}
                          />
                          {rowErrors?.ratePerDay?.message && (
                            <p className="mt-1 text-xs text-red-500">{rowErrors.ratePerDay.message}</p>
                          )}
                        </div>
                        <Controller
                          control={control}
                          name={`items.${index}.status`}
                          render={({ field: statusField }) => (
                            <Select value={statusField.value} onValueChange={statusField.onChange}>
                              <SelectTrigger className="h-9 text-sm" aria-label={`Ward ${index + 1} status`}>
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
                            aria-label={`Remove ward ${index + 1}`}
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
                    Add another ward
                  </Button>
                )}
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saving} style={{ backgroundColor: "var(--brand-primary)" }} className="text-white hover:opacity-90">
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Save className="w-4 h-4 mr-1.5" />}
                  {editingRow ? "Update" : fields.length > 1 ? `Create ${fields.length} wards` : "Create"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

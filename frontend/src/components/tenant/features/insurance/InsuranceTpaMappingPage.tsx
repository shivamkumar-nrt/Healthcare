"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Edit,
  Eye,
  Link2,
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
import type { MedicalMasterStatusFilter } from "@/components/tenant/features/medical-masters/medical-masters.helpers";
import {
  insuranceMastersService,
  type InsuranceProviderItem,
  type TpaItem,
} from "@/services/insurance-masters.service";
import { branchesService, type BranchItem } from "@/services/branches.service";

const MANAGE_PERMISSION = "tenant:insurance.tpa-mapping:update";

type StatusValue = "Active" | "Inactive";

type MappingRow = {
  id: string;
  branchId: string;
  branchName: string;
  insurerId: string;
  insurerName: string;
  tpaId: string;
  tpaName: string;
  effectiveFrom: string;
  effectiveTo: string;
  cashlessSupport: boolean;
  status: StatusValue;
  createdAt: string;
  updatedAt: string;
};

const formSchema = z.object({
  branchId: z.string().trim().min(1, "Branch is required"),
  insurerId: z.string().trim().min(1, "Insurer is required"),
  tpaId: z.string().trim().min(1, "TPA is required"),
  effectiveFrom: z.string().trim().optional().or(z.literal("")),
  effectiveTo: z.string().trim().optional().or(z.literal("")),
  cashlessSupport: z.boolean(),
  status: z.enum(["Active", "Inactive"]),
});

type FormValues = z.infer<typeof formSchema>;

const emptyValues: FormValues = {
  branchId: "",
  insurerId: "",
  tpaId: "",
  effectiveFrom: "",
  effectiveTo: "",
  cashlessSupport: true,
  status: "Active",
};

function mapRow(item: {
  id: string;
  branchId: string;
  branchName?: string | null;
  insurerId: string;
  insurerName?: string | null;
  tpaId: string;
  tpaName?: string | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  cashlessSupport: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}): MappingRow {
  return {
    id: item.id,
    branchId: item.branchId,
    branchName: item.branchName ?? "—",
    insurerId: item.insurerId,
    insurerName: item.insurerName ?? "—",
    tpaId: item.tpaId,
    tpaName: item.tpaName ?? "—",
    effectiveFrom: item.effectiveFrom ?? "—",
    effectiveTo: item.effectiveTo ?? "—",
    cashlessSupport: item.cashlessSupport,
    status: item.isActive ? "Active" : "Inactive",
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(row: MappingRow): FormValues {
  return {
    branchId: row.branchId,
    insurerId: row.insurerId,
    tpaId: row.tpaId,
    effectiveFrom: row.effectiveFrom === "—" ? "" : row.effectiveFrom,
    effectiveTo: row.effectiveTo === "—" ? "" : row.effectiveTo,
    cashlessSupport: row.cashlessSupport,
    status: row.status,
  };
}

export function InsuranceTpaMappingPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const clinicBranches = useMemo(
    () =>
      branches.filter(
        (branch) =>
          branch.isActive &&
          (branch.type === "clinic" || branch.type === "branch"),
      ),
    [branches],
  );
  const [insurers, setInsurers] = useState<InsuranceProviderItem[]>([]);
  const activeInsurers = useMemo(
    () => insurers.filter((item) => item.isActive),
    [insurers],
  );
  const [tpas, setTpas] = useState<TpaItem[]>([]);
  const activeTpas = useMemo(() => tpas.filter((item) => item.isActive), [tpas]);

  const [rows, setRows] = useState<MappingRow[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<MedicalMasterStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<MappingRow | null>(null);
  const [viewRow, setViewRow] = useState<MappingRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const filteredRows = useMemo(() => {
    if (!search.trim()) return rows;
    const term = search.trim().toLowerCase();
    return rows.filter((r) => {
      const insurer = (r.insurerName || "").toLowerCase();
      const tpa = (r.tpaName || "").toLowerCase();
      const branch = (r.branchName || "").toLowerCase();
      const status = (r.status || "").toLowerCase();
      return (
        insurer.includes(term) ||
        tpa.includes(term) ||
        branch.includes(term) ||
        status.includes(term)
      );
    });
  }, [rows, search]);

  const router = useRouter();
  const searchParams = useSearchParams();
  const insurerFilterId = searchParams.get("insurerId") ?? "";
  const tpaFilterId = searchParams.get("tpaId") ?? "";
  const insurerFilterName = insurers.find(
    (insurer) => insurer.id === insurerFilterId,
  )?.name;
  const tpaFilterName = tpas.find((tpa) => tpa.id === tpaFilterId)?.name;
  const clearConnectionFilter = () => router.push("/insurance/tpa-mapping");

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: emptyValues,
  });
  const selectedBranchId = watch("branchId");

  useEffect(() => {
    void branchesService
      .listBranches({}, { page: 1, pageSize: 500 })
      .then((response) => setBranches(response.data))
      .catch(() => toast.error("Failed to load branches"));
  }, []);

  useEffect(() => {
    void insuranceMastersService
      .lookupActiveInsuranceProviders(200)
      .then(setInsurers)
      .catch(() => toast.error("Failed to load insurance providers"));
  }, []);

  useEffect(() => {
    void insuranceMastersService
      .lookupActiveTpas(200)
      .then(setTpas)
      .catch(() => toast.error("Failed to load TPAs"));
  }, []);

  useEffect(() => {
    if (isDialogOpen && editingRow === null && !selectedBranchId && activeBranch?.id) {
      const match = clinicBranches.find((branch) => branch.id === activeBranch.id);
      if (match) {
        setValue("branchId", match.id, { shouldValidate: true });
      }
    }
  }, [activeBranch?.id, clinicBranches, editingRow, isDialogOpen, selectedBranchId, setValue]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
    }, 400);
    return () => clearTimeout(handler);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, sorting, insurerFilterId, tpaFilterId]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listInsuranceTpaMappings({
        search: debouncedSearch.trim() || undefined,
        status: statusFilter,
        page: currentPage,
        pageSize,
        insurerId: insurerFilterId || undefined,
        tpaId: tpaFilterId || undefined,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load mappings",
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, currentPage, pageSize, statusFilter, insurerFilterId, tpaFilterId]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openAdd = () => {
    setEditingRow(null);
    reset(emptyValues);
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: MappingRow) => {
      if (!canManage) return;
      setEditingRow(row);
      reset(mapRowToFormValues(row));
      setIsDialogOpen(true);
    },
    [canManage, reset],
  );

  const handleDelete = useCallback(async (row: MappingRow) => {
    if (!canManage) return;
    const confirmed = await confirmAction({
      title: `Delete insurance-TPA mapping ${row.insurerName} · ${row.tpaName}?`,
      description:
        "This action cannot be undone and the mapping will be permanently removed.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting mapping...");
    try {
      await insuranceMastersService.deleteInsuranceTpaMapping(row.id);
      toast.success("Mapping deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete mapping",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, viewRow?.id]);

  const handleSave = async (values: FormValues) => {
    const payload = {
      branchId: values.branchId,
      insurerId: values.insurerId,
      tpaId: values.tpaId,
      effectiveFrom: values.effectiveFrom?.trim() || undefined,
      effectiveTo: values.effectiveTo?.trim() || undefined,
      cashlessSupport: values.cashlessSupport,
      isActive: values.status === "Active",
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating mapping..." : "Creating mapping...",
    );

    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updateInsuranceTpaMapping(
          editingRow.id,
          payload,
        );
      } else {
        await insuranceMastersService.createInsuranceTpaMapping(payload);
      }
      toast.success(
        editingRow ? "Mapping updated successfully" : "Mapping created successfully",
        { id: loadingToast },
      );
      setIsDialogOpen(false);
      setEditingRow(null);
      reset(emptyValues);
      await loadRows();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save mapping";
      if (message.toLowerCase().includes("tpa")) {
        setError("tpaId", { type: "server", message });
      } else if (message.toLowerCase().includes("insur")) {
        setError("insurerId", { type: "server", message });
      }
      toast.error(message, { id: loadingToast });
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<MappingRow>[] = useMemo(
    () => [
      {
        accessorKey: "insurerName",
        header: "Insurer",
        cell: ({ row }) => (
          <span
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {row.original.insurerName}
          </span>
        ),
      },
      {
        accessorKey: "tpaName",
        header: "TPA",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.tpaName}
          </span>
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
        accessorKey: "cashlessSupport",
        header: "Cashless",
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 ${row.original.cashlessSupport
              ? "bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900"
              : "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700"
              }`}
          >
            {row.original.cashlessSupport ? "Supported" : "Not Supported"}
          </Badge>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 ${row.original.status === "Active"
              ? "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900"
              : "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700"
              }`}
          >
            {row.original.status}
          </Badge>
        ),
      },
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
              <DropdownMenuItem onClick={() => setViewRow(row.original)}>
                <Eye className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canManage && (
                <DropdownMenuItem onClick={() => openEdit(row.original)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {canManage && (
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
    [canManage, handleDelete, openEdit],
  );

  return (
    <>
      <PageHeader
        title="Insurance-TPA Mapping"
        breadcrumbs={[
          { label: "Insurance & TPA" },
          { label: "Insurance-TPA Mapping" },
        ]}
        actions={
          canManage
            ? [
              {
                label: "Add Mapping",
                icon: Plus,
                onClick: openAdd,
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
                  placeholder="Search Insurance-TPA Mapping..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 pr-9 h-9 text-sm w-full"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="col-span-12 md:col-span-4">
                <Select
                  value={statusFilter}
                  onValueChange={(value) =>
                    setStatusFilter(value as MedicalMasterStatusFilter)
                  }
                >
                  <SelectTrigger className="h-9 text-sm w-full">
                    <SelectValue placeholder="All Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {(insurerFilterId || tpaFilterId) && (
              <div className="mt-3 flex items-center gap-2">
                <Badge variant="outline" className="text-xs flex items-center gap-1.5">
                  Filtered by {insurerFilterId ? "insurer" : "TPA"}:{" "}
                  {insurerFilterId ? insurerFilterName ?? "..." : tpaFilterName ?? "..."}
                  <button
                    type="button"
                    onClick={clearConnectionFilter}
                    className="hover:text-red-500"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </Badge>
              </div>
            )}
          </Card>
        }
      />

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={filteredRows}
          onRowClick={(row) => setViewRow(row)}
          loading={loading}
          loadingText="Refreshing mappings..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={search.trim() ? filteredRows.length : totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          emptyState={
            <div className="text-center py-12">
              <Link2 className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">
                {search.trim()
                  ? `No mappings matching "${search}"`
                  : "No mappings found"}
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {filteredRows.length} of {search.trim() ? filteredRows.length : totalRows} mappings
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
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                {editingRow ? "Edit Mapping" : "Add Mapping"}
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
                    Branch *
                  </Label>
                  <Controller
                    control={control}
                    name="branchId"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select branch" />
                        </SelectTrigger>
                        <SelectContent>
                          {clinicBranches.map((branch) => (
                            <SelectItem key={branch.id} value={branch.id}>
                              {branch.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.branchId?.message && (
                    <p className="mt-1 text-xs text-red-500">{errors.branchId.message}</p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Insurer *
                    </Label>
                    <Controller
                      control={control}
                      name="insurerId"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue placeholder="Select insurer" />
                          </SelectTrigger>
                          <SelectContent>
                            {activeInsurers.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {errors.insurerId?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.insurerId.message}</p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      TPA *
                    </Label>
                    <Controller
                      control={control}
                      name="tpaId"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue placeholder="Select TPA" />
                          </SelectTrigger>
                          <SelectContent>
                            {activeTpas.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {errors.tpaId?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.tpaId.message}</p>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Effective From
                    </Label>
                    <input
                      type="date"
                      {...register("effectiveFrom")}
                      className="h-9 w-full text-sm rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Effective To
                    </Label>
                    <input
                      type="date"
                      {...register("effectiveTo")}
                      className="h-9 w-full text-sm rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Cashless Support
                    </Label>
                    <Controller
                      control={control}
                      name="cashlessSupport"
                      render={({ field }) => (
                        <Select
                          value={field.value ? "yes" : "no"}
                          onValueChange={(value) => field.onChange(value === "yes")}
                        >
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="yes">Supported</SelectItem>
                            <SelectItem value="no">Not Supported</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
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
                        <Select value={field.value} onValueChange={field.onChange}>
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
          <div className="fixed inset-0 bg-black/50" onClick={() => setViewRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="min-w-0">
                <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                  {viewRow.insurerName} · {viewRow.tpaName}
                </h2>
                <span className="text-xs text-white/85">
                  Insurance-TPA Mapping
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
                  { label: "Status", value: viewRow.status },
                  {
                    label: "Cashless",
                    value: viewRow.cashlessSupport ? "Supported" : "Not Supported",
                  },
                  { label: "Effective From", value: viewRow.effectiveFrom },
                  { label: "Effective To", value: viewRow.effectiveTo },
                  { label: "Updated", value: viewRow.updatedAt },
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
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canManage && (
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
    </>
  );
}

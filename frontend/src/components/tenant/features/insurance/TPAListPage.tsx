"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  Building2,
  Edit,
  Eye,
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
import { insuranceMastersService } from "@/services/insurance-masters.service";
import { branchesService, type BranchItem } from "@/services/branches.service";

const MANAGE_PERMISSION = "tenant:insurance.tpa:update";

type StatusValue = "Active" | "Inactive";

type TpaRow = {
  id: string;
  branchId: string;
  branchName: string;
  code: string;
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  status: StatusValue;
  mappingCount: number;
  createdAt: string;
  updatedAt: string;
};

const formSchema = z.object({
  branchId: z.string().trim().min(1, "Branch is required"),
  code: z.string().trim().min(1, "Code is required").max(20),
  name: z.string().trim().min(1, "Name is required").max(160),
  contactPerson: z.string().trim().max(120).optional().or(z.literal("")),
  email: z
    .string()
    .trim()
    .max(160)
    .email("Enter a valid email")
    .optional()
    .or(z.literal("")),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  address: z.string().trim().max(1000).optional().or(z.literal("")),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  status: z.enum(["Active", "Inactive"]),
});

type FormValues = z.infer<typeof formSchema>;

const emptyValues: FormValues = {
  branchId: "",
  code: "",
  name: "",
  contactPerson: "",
  email: "",
  phone: "",
  address: "",
  city: "",
  status: "Active",
};

function mapRow(item: {
  id: string;
  branchId: string;
  branchName?: string | null;
  code: string;
  name: string;
  contactPerson?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  isActive: boolean;
  mappingCount?: number;
  createdAt: string;
  updatedAt: string;
}): TpaRow {
  return {
    id: item.id,
    branchId: item.branchId,
    branchName: item.branchName ?? "—",
    code: item.code,
    name: item.name,
    contactPerson: item.contactPerson ?? "—",
    email: item.email ?? "—",
    phone: item.phone ?? "—",
    address: item.address ?? "—",
    city: item.city ?? "—",
    status: item.isActive ? "Active" : "Inactive",
    mappingCount: item.mappingCount ?? 0,
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(row: TpaRow): FormValues {
  return {
    branchId: row.branchId,
    code: row.code,
    name: row.name,
    contactPerson: row.contactPerson === "—" ? "" : row.contactPerson,
    email: row.email === "—" ? "" : row.email,
    phone: row.phone === "—" ? "" : row.phone,
    address: row.address === "—" ? "" : row.address,
    city: row.city === "—" ? "" : row.city,
    status: row.status,
  };
}

export function TPAListPage() {
  const router = useRouter();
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
  const [rows, setRows] = useState<TpaRow[]>([]);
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
  const [editingRow, setEditingRow] = useState<TpaRow | null>(null);
  const [viewRow, setViewRow] = useState<TpaRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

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
    if (isDialogOpen && editingRow === null && !selectedBranchId && activeBranch?.id) {
      const match = clinicBranches.find((branch) => branch.id === activeBranch.id);
      if (match) {
        setValue("branchId", match.id, { shouldValidate: true });
      }
    }
  }, [activeBranch?.id, clinicBranches, editingRow, isDialogOpen, selectedBranchId, setValue]);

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
      const response = await insuranceMastersService.listTpas({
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
        error instanceof Error ? error.message : "Failed to load TPAs",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, pageSize, statusFilter]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openAdd = () => {
    setEditingRow(null);
    reset(emptyValues);
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: TpaRow) => {
      if (!canManage) return;
      setEditingRow(row);
      reset(mapRowToFormValues(row));
      setIsDialogOpen(true);
    },
    [canManage, reset],
  );

  const handleDelete = useCallback(async (row: TpaRow) => {
    if (!canManage) return;
    const confirmed = await confirmAction({
      title: `Delete TPA ${row.name}?`,
      description: "The TPA is permanently removed. This cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting TPA...");
    try {
      await insuranceMastersService.deleteTpa(row.id);
      toast.success("TPA deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete TPA",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, viewRow?.id]);

  const handleSave = async (values: FormValues) => {
    const payload = {
      branchId: values.branchId,
      code: values.code.trim(),
      name: values.name.trim(),
      contactPerson: values.contactPerson?.trim() || undefined,
      email: values.email?.trim() || undefined,
      phone: values.phone?.trim() || undefined,
      address: values.address?.trim() || undefined,
      city: values.city?.trim() || undefined,
      isActive: values.status === "Active",
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating TPA..." : "Creating TPA...",
    );

    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updateTpa(editingRow.id, payload);
      } else {
        await insuranceMastersService.createTpa(payload);
      }
      toast.success(
        editingRow ? "TPA updated successfully" : "TPA created successfully",
        { id: loadingToast },
      );
      setIsDialogOpen(false);
      setEditingRow(null);
      reset(emptyValues);
      await loadRows();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save TPA";
      if (message.toLowerCase().includes("code")) {
        setError("code", { type: "server", message });
      } else if (message.toLowerCase().includes("name")) {
        setError("name", { type: "server", message });
      }
      toast.error(message, { id: loadingToast });
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<TpaRow>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "TPA Name",
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
              {row.original.name}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">Code: {row.original.code}</p>
          </div>
        ),
      },
      {
        accessorKey: "branchName",
        header: "Branch",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">{row.original.branchName}</span>
        ),
      },
      {
        accessorKey: "contactPerson",
        header: "Contact",
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-900 dark:text-white">{row.original.contactPerson}</span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{row.original.phone}</p>
          </div>
        ),
      },
      {
        accessorKey: "email",
        header: "Email",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">{row.original.email}</span>
        ),
      },
      {
        accessorKey: "city",
        header: "City",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">{row.original.city}</span>
        ),
      },
      {
        accessorKey: "mappingCount",
        header: "Used By",
        enableSorting: false,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              router.push(`/insurance/tpa-mapping?tpaId=${row.original.id}`);
            }}
            className="disabled:cursor-default disabled:opacity-60"
            disabled={row.original.mappingCount === 0}
          >
            <Badge
              variant="outline"
              className={`text-[0.625rem] px-1.5 py-0 ${row.original.mappingCount > 0
                  ? "bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900 hover:bg-blue-500/20"
                  : "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700"
                }`}
            >
              {row.original.mappingCount} Mapping
              {row.original.mappingCount === 1 ? "" : "s"}
            </Badge>
          </button>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${row.original.status === "Active"
              ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
              : "bg-gray-500/10 text-gray-500 dark:text-zinc-400 border-gray-200 dark:border-zinc-700"
            }`}>
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-gray-400 dark:text-zinc-500"
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
              <DropdownMenuItem
                className="text-sm text-gray-700 dark:text-zinc-300"
                onClick={(e) => { e.stopPropagation(); setViewRow(row.original); }}
              >
                <Eye className="w-4 h-4 mr-2" /> View Details
              </DropdownMenuItem>
              {canManage && (
                <DropdownMenuItem
                  className="text-sm text-gray-700 dark:text-zinc-300"
                  onClick={(e) => { e.stopPropagation(); openEdit(row.original); }}
                >
                  <Edit className="w-4 h-4 mr-2" /> Edit
                </DropdownMenuItem>
              )}
              {canManage && (
                <DropdownMenuItem
                  className="text-sm text-red-600 dark:text-red-400"
                  onClick={(e) => { e.stopPropagation(); void handleDelete(row.original); }}
                >
                  <Trash2 className="w-4 h-4 mr-2" /> Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [canManage, handleDelete, openEdit, router],
  );

  const mobileCard = (tpa: TpaRow) => (
    <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
      <div className="flex items-start justify-between mb-2">
        <div>
          <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{tpa.name}</p>
          <p className="text-xs text-gray-500 dark:text-zinc-400">{tpa.contactPerson}</p>
        </div>
        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${tpa.status === "Active" ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800" : "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700"}`}>
          {tpa.status}
        </Badge>
      </div>
      <p className="text-xs text-gray-500 mt-2">{tpa.email} · {tpa.city}</p>
    </div>
  );

  return (
    <>
      <PageHeader
        title="TPA Management"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "TPA Management" }]}
        actions={
          canManage
            ? [{ label: "Add TPA", icon: Plus, onClick: openAdd, variant: "primary" as const }]
            : []
        }
        layout="breadcrumb-left"
        filterPanel={
          <Card className="p-4">
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 md:col-span-8 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search TPA..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 h-9 text-sm w-full"
                />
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
          </Card>
        }
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={rows}
          mobileCard={mobileCard}
          onRowClick={(row) => setViewRow(row)}
          loading={loading}
          loadingText="Refreshing TPAs..."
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
              <Building2 className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No TPA companies found</p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} TPAs
            </div>
          }
        />
      </div>

      {isDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setIsDialogOpen(false)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                {editingRow ? "Edit TPA" : "Add TPA"}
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
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Branch *</Label>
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
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Code *</Label>
                    <Input {...register("code")} className="h-9 text-sm" placeholder="e.g. MEDI" />
                    {errors.code?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.code.message}</p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Status</Label>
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
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">TPA Name *</Label>
                  <Input {...register("name")} className="h-9 text-sm" placeholder="e.g. Medi Assist" />
                  {errors.name?.message && (
                    <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Contact Person</Label>
                  <Input {...register("contactPerson")} className="h-9 text-sm" placeholder="e.g. Rajiv Khanna" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Email</Label>
                    <Input {...register("email")} className="h-9 text-sm" placeholder="claims@tpa.in" />
                    {errors.email?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.email.message}</p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Phone</Label>
                    <Input {...register("phone")} className="h-9 text-sm" placeholder="+91 80 4510 1010" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">City</Label>
                    <Input {...register("city")} className="h-9 text-sm" placeholder="e.g. Bengaluru" />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Address</Label>
                    <Input {...register("address")} className="h-9 text-sm" placeholder="Street address" />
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
                  {viewRow.name}
                </h2>
                <span className="text-xs text-white/85">
                  TPA · {viewRow.code}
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
                  { label: "Contact Person", value: viewRow.contactPerson },
                  { label: "Email", value: viewRow.email },
                  { label: "Phone", value: viewRow.phone },
                  { label: "City", value: viewRow.city },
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
                  Address
                </span>
                <p className="text-sm text-gray-700 dark:text-zinc-300">{viewRow.address}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canManage && (
                <Button variant="outline" onClick={() => { setViewRow(null); openEdit(viewRow); }}>
                  <Edit className="w-4 h-4 mr-1.5" /> Edit
                </Button>
              )}
              <Button variant="outline" onClick={() => setViewRow(null)}>Close</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

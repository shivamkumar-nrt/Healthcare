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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import type { MedicalMasterStatusFilter } from "@/components/tenant/features/medical-masters/medical-masters.helpers";
import {
  insuranceMastersService,
  type HbpPackageItem,
} from "@/services/insurance-masters.service";
import { branchesService, type BranchItem } from "@/services/branches.service";

const MANAGE_PERMISSION = "tenant:insurance.hbp-package:update";

type StatusValue = "Active" | "Inactive";

type HbpPackageRow = {
  id: string;
  branchId: string;
  branchName: string;
  packageCode: string;
  packageName: string;
  specialty: string;
  procedureCategory: string;
  rate: number;
  requiresPreAuth: boolean;
  expectedStayDays: number | null;
  description: string;
  status: StatusValue;
  createdAt: string;
  updatedAt: string;
};

const formSchema = z.object({
  branchId: z.string().trim().min(1, "Branch is required"),
  packageCode: z.string().trim().min(1, "Package code is required").max(60),
  packageName: z.string().trim().min(1, "Package name is required").max(200),
  specialty: z.string().trim().max(100).optional().or(z.literal("")),
  procedureCategory: z.string().trim().max(100).optional().or(z.literal("")),
  rate: z
    .string()
    .trim()
    .min(1, "Rate is required")
    .refine(
      (value) => !Number.isNaN(Number(value)) && Number(value) >= 0,
      "Must be 0 or more",
    ),
  requiresPreAuth: z.enum(["Yes", "No"]),
  expectedStayDays: z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" ||
        (Number.isInteger(Number(value)) &&
          Number(value) >= 0 &&
          Number(value) <= 365),
      "Must be a whole number between 0 and 365",
    )
    .optional(),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  status: z.enum(["Active", "Inactive"]),
});

type FormValues = z.infer<typeof formSchema>;

const emptyValues: FormValues = {
  branchId: "",
  packageCode: "",
  packageName: "",
  specialty: "",
  procedureCategory: "",
  rate: "",
  requiresPreAuth: "Yes",
  expectedStayDays: "",
  description: "",
  status: "Active",
};

function formatCurrency(value: number) {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function mapRow(item: HbpPackageItem): HbpPackageRow {
  return {
    id: item.id,
    branchId: item.branchId,
    branchName: item.branchName ?? "—",
    packageCode: item.packageCode,
    packageName: item.packageName,
    specialty: item.specialty ?? "—",
    procedureCategory: item.procedureCategory ?? "—",
    rate: Number(item.rate),
    requiresPreAuth: item.requiresPreAuth,
    expectedStayDays: item.expectedStayDays ?? null,
    description: item.description ?? "—",
    status: item.isActive ? "Active" : "Inactive",
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(row: HbpPackageRow): FormValues {
  return {
    branchId: row.branchId,
    packageCode: row.packageCode,
    packageName: row.packageName,
    specialty: row.specialty === "—" ? "" : row.specialty,
    procedureCategory: row.procedureCategory === "—" ? "" : row.procedureCategory,
    rate: String(row.rate),
    requiresPreAuth: row.requiresPreAuth ? "Yes" : "No",
    expectedStayDays:
      row.expectedStayDays === null ? "" : String(row.expectedStayDays),
    description: row.description === "—" ? "" : row.description,
    status: row.status,
  };
}

export function HbpPackagesPage() {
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
  const [rows, setRows] = useState<HbpPackageRow[]>([]);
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
  const [editingRow, setEditingRow] = useState<HbpPackageRow | null>(null);
  const [viewRow, setViewRow] = useState<HbpPackageRow | null>(null);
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
      const response = await insuranceMastersService.listHbpPackages({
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
        error instanceof Error ? error.message : "Failed to load HBP packages",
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
    (row: HbpPackageRow) => {
      if (!canManage) return;
      setEditingRow(row);
      reset(mapRowToFormValues(row));
      setIsDialogOpen(true);
    },
    [canManage, reset],
  );

  const handleDelete = useCallback(async (row: HbpPackageRow) => {
    if (!canManage) return;
    const confirmed = await confirmAction({
      title: `Delete HBP package ${row.packageName}?`,
      description:
        "This action cannot be undone and the HBP package will be permanently removed.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting HBP package...");
    try {
      await insuranceMastersService.deleteHbpPackage(row.id);
      toast.success("HBP package deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete HBP package",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, viewRow?.id]);

  const handleSave = async (values: FormValues) => {
    const stayDays = values.expectedStayDays?.trim();
    const payload = {
      branchId: values.branchId,
      packageCode: values.packageCode.trim(),
      packageName: values.packageName.trim(),
      specialty: values.specialty?.trim() || undefined,
      procedureCategory: values.procedureCategory?.trim() || undefined,
      rate: Number(values.rate),
      requiresPreAuth: values.requiresPreAuth === "Yes",
      expectedStayDays: stayDays ? Number(stayDays) : undefined,
      description: values.description?.trim() || undefined,
      isActive: values.status === "Active",
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating HBP package..." : "Creating HBP package...",
    );

    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updateHbpPackage(editingRow.id, payload);
      } else {
        await insuranceMastersService.createHbpPackage(payload);
      }
      toast.success(
        editingRow
          ? "HBP package updated successfully"
          : "HBP package created successfully",
        { id: loadingToast },
      );
      setIsDialogOpen(false);
      setEditingRow(null);
      reset(emptyValues);
      await loadRows();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save HBP package";
      if (message.toLowerCase().includes("code")) {
        setError("packageCode", { type: "server", message });
      }
      toast.error(message, { id: loadingToast });
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<HbpPackageRow>[] = useMemo(
    () => [
      {
        accessorKey: "packageCode",
        header: "Code",
        cell: ({ row }) => (
          <span
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {row.original.packageCode}
          </span>
        ),
      },
      {
        accessorKey: "packageName",
        header: "Package Name",
        cell: ({ row }) => (
          <div className="max-w-[320px]">
            <p className="text-sm text-gray-900 dark:text-white truncate">
              {row.original.packageName}
            </p>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.branchName}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "specialty",
        header: "Specialty",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.specialty}
          </span>
        ),
      },
      {
        accessorKey: "rate",
        header: "Rate",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
            {formatCurrency(row.original.rate)}
          </span>
        ),
      },
      {
        accessorKey: "requiresPreAuth",
        header: "Pre-Auth",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.requiresPreAuth ? "Required" : "Not required"}
          </span>
        ),
      },
      {
        accessorKey: "expectedStayDays",
        header: "Stay (days)",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.expectedStayDays ?? "—"}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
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
        title="HBP Packages"
        breadcrumbs={[
          { label: "Insurance & TPA" },
          { label: "HBP Packages" },
        ]}
        actions={
          canManage
            ? [
                {
                  label: "Add HBP Package",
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
                  placeholder="Search by code, name or specialty..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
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
      />

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={rows}
          onRowClick={(row) => setViewRow(row)}
          loading={loading}
          loadingText="Refreshing HBP packages..."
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
              Showing {rows.length} of {totalRows} HBP packages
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
                {editingRow ? "Edit HBP Package" : "Add HBP Package"}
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
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Package Code *
                    </Label>
                    <Input
                      {...register("packageCode")}
                      className="h-9 text-sm"
                      placeholder="e.g. SG039A"
                    />
                    {errors.packageCode?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.packageCode.message}</p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Rate (INR) *
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      {...register("rate")}
                      className="h-9 text-sm"
                      placeholder="10000"
                    />
                    {errors.rate?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.rate.message}</p>
                    )}
                  </div>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Package Name *
                  </Label>
                  <Input
                    {...register("packageName")}
                    className="h-9 text-sm"
                    placeholder="e.g. Cataract surgery with IOL"
                  />
                  {errors.packageName?.message && (
                    <p className="mt-1 text-xs text-red-500">{errors.packageName.message}</p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Specialty
                    </Label>
                    <Input
                      {...register("specialty")}
                      className="h-9 text-sm"
                      placeholder="e.g. Ophthalmology"
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Procedure Category
                    </Label>
                    <Input
                      {...register("procedureCategory")}
                      className="h-9 text-sm"
                      placeholder="e.g. Surgical"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Requires Pre-Authorization
                    </Label>
                    <Controller
                      control={control}
                      name="requiresPreAuth"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Yes">Yes</SelectItem>
                            <SelectItem value="No">No</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Expected Stay (days)
                    </Label>
                    <Input
                      type="number"
                      {...register("expectedStayDays")}
                      className="h-9 text-sm"
                      placeholder="e.g. 3"
                    />
                    {errors.expectedStayDays?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.expectedStayDays.message}
                      </p>
                    )}
                  </div>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Description
                  </Label>
                  <Textarea
                    {...register("description")}
                    className="text-sm min-h-[80px]"
                    placeholder="Optional notes about inclusions or conditions..."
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
                  {viewRow.packageName}
                </h2>
                <span className="text-xs text-white/85">
                  HBP Package · {viewRow.packageCode}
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
                  { label: "Rate", value: formatCurrency(viewRow.rate) },
                  {
                    label: "Pre-Authorization",
                    value: viewRow.requiresPreAuth ? "Required" : "Not required",
                  },
                  { label: "Specialty", value: viewRow.specialty },
                  { label: "Procedure Category", value: viewRow.procedureCategory },
                  {
                    label: "Expected Stay",
                    value:
                      viewRow.expectedStayDays === null
                        ? "—"
                        : `${viewRow.expectedStayDays} day(s)`,
                  },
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
              <div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                  Description
                </span>
                <p className="text-sm text-gray-700 dark:text-zinc-300">{viewRow.description}</p>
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

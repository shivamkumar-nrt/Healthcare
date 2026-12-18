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
  FileText,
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
} from "@/services/insurance-masters.service";
import { branchesService, type BranchItem } from "@/services/branches.service";

const MANAGE_PERMISSION = "tenant:insurance.policy:update";

type StatusValue = "Active" | "Inactive";

const POLICY_TYPES = ["INDIVIDUAL", "FAMILY", "GROUP", "CORPORATE"] as const;
const POLICY_TYPE_LABELS: Record<(typeof POLICY_TYPES)[number], string> = {
  INDIVIDUAL: "Individual",
  FAMILY: "Family",
  GROUP: "Group",
  CORPORATE: "Corporate",
};

type PolicyRow = {
  id: string;
  branchId: string;
  branchName: string;
  insurerId: string;
  insurerName: string;
  policyNumber: string;
  planName: string;
  policyType: (typeof POLICY_TYPES)[number];
  startDate: string;
  endDate: string;
  sumInsured: number;
  deductible: number | null;
  coPay: number | null;
  status: StatusValue;
  coverageCount: number;
  exclusionCount: number;
  createdAt: string;
  updatedAt: string;
};

const formSchema = z
  .object({
    branchId: z.string().trim().min(1, "Branch is required"),
    insurerId: z.string().trim().min(1, "Insurer is required"),
    policyNumber: z.string().trim().min(1, "Policy number is required").max(60),
    planName: z.string().trim().min(1, "Plan name is required").max(160),
    policyType: z.enum(POLICY_TYPES),
    startDate: z.string().trim().min(1, "Start date is required"),
    endDate: z.string().trim().min(1, "End date is required"),
    sumInsured: z
      .string()
      .trim()
      .min(1, "Sum insured is required")
      .refine(
        (value) => !Number.isNaN(Number(value)) && Number(value) >= 0,
        "Sum insured must be 0 or more",
      ),
    deductible: z.string().trim().optional().or(z.literal("")),
    coPay: z.string().trim().optional().or(z.literal("")),
    status: z.enum(["Active", "Inactive"]),
  })
  .refine((data) => new Date(data.startDate) < new Date(data.endDate), {
    message: "End date must be after start date",
    path: ["endDate"],
  });

type FormValues = z.infer<typeof formSchema>;

const emptyValues: FormValues = {
  branchId: "",
  insurerId: "",
  policyNumber: "",
  planName: "",
  policyType: "INDIVIDUAL",
  startDate: "",
  endDate: "",
  sumInsured: "",
  deductible: "",
  coPay: "",
  status: "Active",
};

function mapRow(item: {
  id: string;
  branchId: string;
  branchName?: string | null;
  insurerId: string;
  insurerName?: string | null;
  policyNumber: string;
  planName: string;
  policyType: string;
  startDate: string;
  endDate: string;
  sumInsured: number;
  deductible?: number | null;
  coPay?: number | null;
  isActive: boolean;
  coverageCount?: number;
  exclusionCount?: number;
  createdAt: string;
  updatedAt: string;
}): PolicyRow {
  return {
    id: item.id,
    branchId: item.branchId,
    branchName: item.branchName ?? "—",
    insurerId: item.insurerId,
    insurerName: item.insurerName ?? "—",
    policyNumber: item.policyNumber,
    planName: item.planName,
    policyType: (item.policyType as PolicyRow["policyType"]) ?? "INDIVIDUAL",
    startDate: item.startDate,
    endDate: item.endDate,
    sumInsured: item.sumInsured,
    deductible: item.deductible ?? null,
    coPay: item.coPay ?? null,
    status: item.isActive ? "Active" : "Inactive",
    coverageCount: item.coverageCount ?? 0,
    exclusionCount: item.exclusionCount ?? 0,
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(row: PolicyRow): FormValues {
  return {
    branchId: row.branchId,
    insurerId: row.insurerId,
    policyNumber: row.policyNumber,
    planName: row.planName,
    policyType: row.policyType,
    startDate: row.startDate,
    endDate: row.endDate,
    sumInsured: String(row.sumInsured),
    deductible: row.deductible !== null ? String(row.deductible) : "",
    coPay: row.coPay !== null ? String(row.coPay) : "",
    status: row.status,
  };
}

export function PolicyPage() {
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

  const [rows, setRows] = useState<PolicyRow[]>([]);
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
  const [editingRow, setEditingRow] = useState<PolicyRow | null>(null);
  const [viewRow, setViewRow] = useState<PolicyRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const router = useRouter();
  const searchParams = useSearchParams();
  const insurerFilterId = searchParams.get("insurerId") ?? "";
  const insurerFilterName = insurers.find(
    (insurer) => insurer.id === insurerFilterId,
  )?.name;
  const clearInsurerFilter = () => router.push("/insurance/policies");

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
  }, [debouncedSearch, statusFilter, sorting, insurerFilterId]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listPolicies({
        search: debouncedSearch,
        status: statusFilter,
        page: currentPage,
        pageSize,
        insurerId: insurerFilterId || undefined,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load policies",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, pageSize, statusFilter, insurerFilterId]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openAdd = () => {
    setEditingRow(null);
    reset(emptyValues);
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: PolicyRow) => {
      if (!canManage) return;
      setEditingRow(row);
      reset(mapRowToFormValues(row));
      setIsDialogOpen(true);
    },
    [canManage, reset],
  );

  const handleDelete = useCallback(async (row: PolicyRow) => {
    if (!canManage) return;
    const confirmed = await confirmAction({
      title: `Delete policy ${row.policyNumber} (${row.planName})?`,
      description: "The policy is permanently removed. This cannot be undone.",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting policy...");
    try {
      await insuranceMastersService.deletePolicy(row.id);
      toast.success("Policy deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete policy",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, viewRow?.id]);

  const handleSave = async (values: FormValues) => {
    const payload = {
      branchId: values.branchId,
      insurerId: values.insurerId,
      policyNumber: values.policyNumber.trim(),
      planName: values.planName.trim(),
      policyType: values.policyType,
      startDate: values.startDate,
      endDate: values.endDate,
      sumInsured: Number(values.sumInsured),
      deductible:
        values.deductible === "" || values.deductible === undefined
          ? undefined
          : Number(values.deductible),
      coPay:
        values.coPay === "" || values.coPay === undefined
          ? undefined
          : Number(values.coPay),
      isActive: values.status === "Active",
    };

    const loadingToast = toast.loading(
      editingRow ? "Updating policy..." : "Creating policy...",
    );

    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updatePolicy(editingRow.id, payload);
      } else {
        await insuranceMastersService.createPolicy(payload);
      }
      toast.success(
        editingRow ? "Policy updated successfully" : "Policy created successfully",
        { id: loadingToast },
      );
      setIsDialogOpen(false);
      setEditingRow(null);
      reset(emptyValues);
      await loadRows();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save policy";
      if (message.toLowerCase().includes("policy number")) {
        setError("policyNumber", { type: "server", message });
      } else if (message.toLowerCase().includes("end date")) {
        setError("endDate", { type: "server", message });
      }
      toast.error(message, { id: loadingToast });
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<PolicyRow>[] = useMemo(
    () => [
      {
        accessorKey: "planName",
        header: "Policy",
        cell: ({ row }) => (
          <div>
            <span
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {row.original.planName}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.policyNumber}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "insurerName",
        header: "Insurer",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.insurerName}
          </span>
        ),
      },
      {
        accessorKey: "policyType",
        header: "Type",
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className="text-[0.625rem] px-1.5 py-0 bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900"
          >
            {POLICY_TYPE_LABELS[row.original.policyType]}
          </Badge>
        ),
      },
      {
        accessorKey: "sumInsured",
        header: "Sum Insured",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            ₹{row.original.sumInsured.toLocaleString("en-IN")}
          </span>
        ),
      },
      {
        accessorKey: "endDate",
        header: "Valid Till",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.endDate}
          </span>
        ),
      },
      {
        accessorKey: "coverageCount",
        header: "Used By",
        enableSorting: false,
        cell: ({ row }) => {
          const connections: Array<{ label: string; count: number; href: string }> = [
            {
              label: "Coverage",
              count: row.original.coverageCount,
              href: `/insurance/policy-coverages?policyId=${row.original.id}`,
            },
            {
              label: "Exclusions",
              count: row.original.exclusionCount,
              href: `/insurance/policy-exclusions?policyId=${row.original.id}`,
            },
          ];
          return (
            <div className="flex flex-wrap gap-1">
              {connections.map((connection) => (
                <button
                  key={connection.label}
                  type="button"
                  onClick={() => router.push(connection.href)}
                  className="disabled:cursor-default disabled:opacity-60"
                  disabled={connection.count === 0}
                >
                  <Badge
                    variant="outline"
                    className={`text-[0.625rem] px-1.5 py-0 ${connection.count > 0
                      ? "bg-blue-500/10 text-blue-600 border-blue-200 dark:border-blue-900 hover:bg-blue-500/20"
                      : "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700"
                      }`}
                  >
                    {connection.count} {connection.label}
                  </Badge>
                </button>
              ))}
            </div>
          );
        },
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
    [canManage, handleDelete, openEdit, router],
  );

  return (
    <>
      <PageHeader
        title="Policies"
        breadcrumbs={[{ label: "Insurance & TPA" }, { label: "Policies" }]}
        actions={
          canManage
            ? [
              {
                label: "Add Policy",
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
                  placeholder="Search policies..."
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
            {insurerFilterId && (
              <div className="mt-3 flex items-center gap-2">
                <Badge variant="outline" className="text-xs flex items-center gap-1.5">
                  Filtered by insurer: {insurerFilterName ?? "..."}
                  <button
                    type="button"
                    onClick={clearInsurerFilter}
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
                  data={rows}
                  onRowClick={(row) => setViewRow(row)}
                  loading={loading}
                  loadingText="Refreshing policies..."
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
                      <p className="text-gray-600 dark:text-zinc-400">No policies found</p>
                    </div>
                  }
                  footerContent={
                    <div className="text-sm text-gray-600 dark:text-zinc-400">
                      Showing {rows.length} of {totalRows} policies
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
                        {editingRow ? "Edit Policy" : "Add Policy"}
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
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Policy Number *
                            </Label>
                            <Input
                              {...register("policyNumber")}
                              className="h-9 text-sm"
                              placeholder="e.g. STAR-GOLD-2026-00123"
                            />
                            {errors.policyNumber?.message && (
                              <p className="mt-1 text-xs text-red-500">{errors.policyNumber.message}</p>
                            )}
                          </div>
                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Policy Type *
                            </Label>
                            <Controller
                              control={control}
                              name="policyType"
                              render={({ field }) => (
                                <Select value={field.value} onValueChange={field.onChange}>
                                  <SelectTrigger className="h-9 text-sm">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {POLICY_TYPES.map((type) => (
                                      <SelectItem key={type} value={type}>
                                        {POLICY_TYPE_LABELS[type]}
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
                            Plan Name *
                          </Label>
                          <Input
                            {...register("planName")}
                            className="h-9 text-sm"
                            placeholder="e.g. Star Comprehensive - Gold Plan"
                          />
                          {errors.planName?.message && (
                            <p className="mt-1 text-xs text-red-500">{errors.planName.message}</p>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Start Date *
                            </Label>
                            <input
                              type="date"
                              {...register("startDate")}
                              className="h-9 w-full text-sm rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3"
                            />
                            {errors.startDate?.message && (
                              <p className="mt-1 text-xs text-red-500">{errors.startDate.message}</p>
                            )}
                          </div>
                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              End Date *
                            </Label>
                            <input
                              type="date"
                              {...register("endDate")}
                              className="h-9 w-full text-sm rounded-md border border-gray-200 dark:border-zinc-800 bg-transparent px-3"
                            />
                            {errors.endDate?.message && (
                              <p className="mt-1 text-xs text-red-500">{errors.endDate.message}</p>
                            )}
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-4">
                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Sum Insured *
                            </Label>
                            <Input
                              type="number"
                              {...register("sumInsured")}
                              className="h-9 text-sm"
                              placeholder="500000"
                            />
                            {errors.sumInsured?.message && (
                              <p className="mt-1 text-xs text-red-500">{errors.sumInsured.message}</p>
                            )}
                          </div>
                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Deductible
                            </Label>
                            <Input
                              type="number"
                              {...register("deductible")}
                              className="h-9 text-sm"
                              placeholder="0"
                            />
                          </div>
                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Co-Pay %
                            </Label>
                            <Input
                              type="number"
                              {...register("coPay")}
                              className="h-9 text-sm"
                              placeholder="0"
                            />
                          </div>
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
                          {viewRow.planName}
                        </h2>
                        <span className="text-xs text-white/85">
                          {viewRow.policyNumber}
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
                          { label: "Insurer", value: viewRow.insurerName },
                          { label: "Type", value: POLICY_TYPE_LABELS[viewRow.policyType] },
                          { label: "Status", value: viewRow.status },
                          { label: "Start Date", value: viewRow.startDate },
                          { label: "End Date", value: viewRow.endDate },
                          { label: "Sum Insured", value: `₹${viewRow.sumInsured.toLocaleString("en-IN")}` },
                          {
                            label: "Deductible",
                            value:
                              viewRow.deductible !== null
                                ? `₹${viewRow.deductible.toLocaleString("en-IN")}`
                                : "—",
                          },
                          {
                            label: "Co-Pay",
                            value: viewRow.coPay !== null ? `${viewRow.coPay}%` : "—",
                          },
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

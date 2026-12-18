"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Building2,
  Plus,
  Search,
  Edit,
  Trash2,
  Users,
  Stethoscope,
  X,
  Save,
  MoreHorizontal,
  Eye,
  Loader2,
  Upload,
} from "lucide-react";
import { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { SimpleImportDialog } from "@/components/tenant/features/imports/SimpleImportDialog";
import { Card } from "@/components/ui/card";
import {
  DepartmentItem,
  DepartmentsSummary,
  departmentsService,
  ListDepartmentsSort,
} from "@/services/departments.service";
import { joinRefs } from "@/lib/display-ref";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";

type DepartmentType = "Clinical" | "Non-Clinical" | "Support";
type DepartmentStatus = "Active" | "Inactive";

type DepartmentRow = {
  id: string;
  name: string;
  code: string;
  headDoctor: string;
  type: DepartmentType;
  floor: string;
  extension: string;
  staffCount: number;
  doctorCount: number;
  status: DepartmentStatus;
  description: string;
  createdDate: string;
};

const departmentFormSchema = z.object({
  name: z.string().trim().min(2, "Department name is required").max(120),
  code: z
    .string()
    .trim()
    .min(1, "Department code is required")
    .max(40, "Department code must be at most 40 characters"),
  headDoctor: z.string().trim().max(120).optional().or(z.literal("")),
  type: z.enum(["Clinical", "Non-Clinical", "Support"]),
  floor: z.string().trim().max(120).optional().or(z.literal("")),
  extension: z.string().trim().max(40).optional().or(z.literal("")),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  status: z.enum(["Active", "Inactive"]),
});

type DepartmentFormValues = z.infer<typeof departmentFormSchema>;

const emptyFormValues: DepartmentFormValues = {
  name: "",
  code: "",
  headDoctor: "",
  type: "Clinical",
  floor: "",
  extension: "",
  description: "",
  status: "Active",
};

function getTextValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function mapDepartmentToRow(department: DepartmentItem): DepartmentRow {
  return {
    id: department.id,
    name: department.name,
    code: getTextValue(department.code, ""),
    headDoctor: getTextValue(department.headDoctorName, "—"),
    type: department.type,
    floor: getTextValue(department.floor, "—"),
    extension: getTextValue(department.extension, "—"),
    staffCount: department.staffCount,
    doctorCount: department.doctorCount,
    status: department.isActive ? "Active" : "Inactive",
    description: getTextValue(department.description, "—"),
    createdDate: new Date(department.createdAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(department: DepartmentRow): DepartmentFormValues {
  return {
    name: department.name,
    code: department.code === "—" ? "" : department.code,
    headDoctor: department.headDoctor === "—" ? "" : department.headDoctor,
    type: department.type,
    floor: department.floor === "—" ? "" : department.floor,
    extension: department.extension === "—" ? "" : department.extension,
    description: department.description === "—" ? "" : department.description,
    status: department.status,
  };
}

function buildPayload(values: DepartmentFormValues) {
  return {
    name: values.name.trim(),
    code: values.code.trim(),
    headDoctorName: values.headDoctor?.trim() || undefined,
    type: values.type,
    floor: values.floor?.trim() || undefined,
    extension: values.extension?.trim() || undefined,
    description: values.description?.trim() || undefined,
    isActive: values.status === "Active",
  };
}

function mapApiValidationError(
  message: string,
  setError: ReturnType<typeof useForm<DepartmentFormValues>>["setError"],
) {
  const lowered = message.toLowerCase();
  if (lowered.includes("name")) {
    setError("name", { type: "server", message });
    return true;
  }
  if (lowered.includes("code")) {
    setError("code", { type: "server", message });
    return true;
  }
  return false;
}

export function DepartmentManagementPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { can } = useAuth();
  // Each control follows its own route's permission (create / update /
  // delete / import) so nobody clicks a button just to get "Permission denied".
  const canCreateDepartments = can("departments", "create");
  const canUpdateDepartments = can("departments", "update");
  const canDeleteDepartments = can("departments", "delete");
  const canImportDepartments = can("departments", "import");
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [summary, setSummary] = useState<DepartmentsSummary | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<DepartmentRow | null>(null);
  const [viewDept, setViewDept] = useState<DepartmentRow | null>(null);
  const [pendingDeleteDept, setPendingDeleteDept] = useState<DepartmentRow | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<DepartmentFormValues>({
    resolver: zodResolver(departmentFormSchema),
    defaultValues: emptyFormValues,
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, typeFilter, statusFilter, sorting]);

  const resolveSort = useCallback(
    (currentSorting: SortingState): ListDepartmentsSort | undefined => {
      const activeSort = currentSorting[0];
      if (!activeSort) {
        return { field: "name", direction: "ASC" };
      }

      const fieldMap: Record<string, ListDepartmentsSort["field"]> = {
        name: "name",
        headDoctor: "headDoctorName",
        type: "type",
        floor: "floor",
        status: "isActive",
      };

      const field = fieldMap[activeSort.id];
      if (!field) {
        return { field: "name", direction: "ASC" };
      }

      return {
        field,
        direction: activeSort.desc ? "DESC" : "ASC",
      };
    },
    [],
  );

  const loadSummary = useCallback(async () => {
    try {
      const data = await departmentsService.getSummary();
      setSummary(data);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load department summary",
      );
    }
  }, []);

  const loadDepartments = useCallback(async () => {
    try {
      setLoading(true);
      const response = await departmentsService.listDepartments(
        {
          search: debouncedSearch,
          type: typeFilter as "all" | "Clinical" | "Non-Clinical" | "Support",
          status: statusFilter as "all" | "Active" | "Inactive",
        },
        { page: currentPage, pageSize },
        resolveSort(sorting),
      );
      setDepartments(response.data.map(mapDepartmentToRow));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
      if (response.meta.currentPage && response.meta.currentPage !== currentPage) {
        setCurrentPage(response.meta.currentPage);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load departments",
      );
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    debouncedSearch,
    pageSize,
    resolveSort,
    sorting,
    statusFilter,
    typeFilter,
  ]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    void loadDepartments();
  }, [loadDepartments]);

  const openAdd = () => {
    if (!canCreateDepartments) {
      return;
    }
    setEditingDept(null);
    reset(emptyFormValues);
    setIsDialogOpen(true);
  };

  const openEdit = (department: DepartmentRow) => {
    if (!canUpdateDepartments) {
      return;
    }
    setEditingDept(department);
    reset(mapRowToFormValues(department));
    setIsDialogOpen(true);
  };

  const handleSave = async (values: DepartmentFormValues) => {
    if (editingDept ? !canUpdateDepartments : !canCreateDepartments) {
      return;
    }
    try {
      setSaving(true);
      if (editingDept) {
        await departmentsService.updateDepartment(
          editingDept.id,
          buildPayload(values),
        );
        toast.success(`Department "${values.name}" updated`);
      } else {
        await departmentsService.createDepartment(buildPayload(values));
        toast.success(`Department "${values.name}" created`);
      }

      await Promise.all([loadDepartments(), loadSummary()]);
      setIsDialogOpen(false);
      setEditingDept(null);
      reset(emptyFormValues);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save department";
      if (mapApiValidationError(message, setError)) {
        toast.error("Please fix the highlighted field and try again");
      } else {
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (department: DepartmentRow) => {
    if (!canDeleteDepartments) {
      return;
    }
    try {
      setDeleting(true);
      await departmentsService.deleteDepartment(department.id);
      toast.success(`Department "${department.name}" deleted`);
      await Promise.all([loadDepartments(), loadSummary()]);
      if (viewDept?.id === department.id) {
        setViewDept(null);
      }
      setPendingDeleteDept(null);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete department",
      );
    } finally {
      setDeleting(false);
    }
  };

  const columns: ColumnDef<DepartmentRow>[] = [
    {
      accessorKey: "name",
      header: "Department",
      enableSorting: true,
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4 text-[var(--brand-primary)]" />
          </div>
          <div>
            <span className="text-sm text-gray-900 dark:text-white block" style={{ fontWeight: 500 }}>
              {row.original.name}
            </span>
            <span className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.code || "—"}
            </span>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "headDoctor",
      header: "Head Doctor",
      enableSorting: true,
      cell: ({ row }) => (
        <span className="text-sm text-gray-700 dark:text-zinc-300">
          {row.original.headDoctor}
        </span>
      ),
    },
    {
      accessorKey: "type",
      header: "Type",
      enableSorting: true,
      cell: ({ row }) => (
        <Badge
          variant="outline"
          className={`text-[0.625rem] px-1.5 py-0 ${
            row.original.type === "Clinical"
              ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/30"
              : row.original.type === "Support"
                ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                : "bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-zinc-700"
          }`}
        >
          {row.original.type}
        </Badge>
      ),
    },
    {
      accessorKey: "floor",
      header: "Floor",
      enableSorting: true,
      cell: ({ row }) => (
        <span className="text-sm text-gray-700 dark:text-zinc-300">
          {row.original.floor}
        </span>
      ),
    },
    {
      accessorKey: "staffCount",
      header: "Staff",
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Users className="w-3.5 h-3.5 text-gray-400" />
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.staffCount}
          </span>
          <span className="text-xs text-gray-400 dark:text-zinc-500">
            ({row.original.doctorCount} docs)
          </span>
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
              ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
              : "bg-gray-500/10 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-zinc-700"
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
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-gray-400"
              onClick={(e) => e.stopPropagation()}
            >
              <MoreHorizontal className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44 dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
            <DropdownMenuItem
              className="text-sm text-gray-700 dark:text-zinc-300"
              onClick={(e) => {
                e.stopPropagation();
                setViewDept(row.original);
              }}
            >
              <Eye className="w-4 h-4 mr-2" />
              View Details
            </DropdownMenuItem>
            {canUpdateDepartments && (
              <DropdownMenuItem
                className="text-sm text-gray-700 dark:text-zinc-300"
                onClick={(e) => {
                  e.stopPropagation();
                  openEdit(row.original);
                }}
              >
                <Edit className="w-4 h-4 mr-2" />
                Edit
              </DropdownMenuItem>
            )}
            {canDeleteDepartments && (
              <>
                <DropdownMenuItem
                  className="text-sm text-red-600 dark:text-red-400"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPendingDeleteDept(row.original);
                  }}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Department Management"
        breadcrumbs={[{ label: "Administration" }, { label: "Departments" }]}
        actions={[
          ...(canImportDepartments
            ? [
                {
                  label: "Import",
                  icon: Upload,
                  onClick: () => setIsImportDialogOpen(true),
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(canCreateDepartments
            ? [
                {
                  label: "Add Department",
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
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input placeholder="Search departments..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-9 text-sm" />
              </div>
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="h-9 text-sm w-full md:w-[160px]"><SelectValue placeholder="All Types" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="Clinical">Clinical</SelectItem>
                  <SelectItem value="Non-Clinical">Non-Clinical</SelectItem>
                  <SelectItem value="Support">Support</SelectItem>
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 text-sm w-full md:w-[160px]"><SelectValue placeholder="All Status" /></SelectTrigger>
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
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Total Departments</span>
              <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center"><Building2 className="w-4 h-4 text-[var(--brand-primary)]" /></div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{summary?.totalDepartments ?? 0}</div>
            <span className="text-xs text-green-600 dark:text-green-400" style={{ fontWeight: 500 }}>{summary?.activeDepartments ?? 0} active</span>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Clinical Depts</span>
              <div className="w-8 h-8 rounded-lg bg-green-500/10 flex items-center justify-center"><Stethoscope className="w-4 h-4 text-green-500" /></div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{summary?.clinicalDepartments ?? 0}</div>
            <span className="text-xs text-gray-400 dark:text-zinc-500">patient-facing</span>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Total Staff</span>
              <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center"><Users className="w-4 h-4 text-purple-500" /></div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{summary?.totalStaff ?? 0}</div>
            <span className="text-xs text-gray-400 dark:text-zinc-500">across all departments</span>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Total Doctors</span>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center"><Stethoscope className="w-4 h-4 text-amber-500" /></div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{summary?.totalDoctors ?? 0}</div>
            <span className="text-xs text-gray-400 dark:text-zinc-500">all specialties</span>
          </div>
        </div>

        <DataTable
          columns={columns}
          data={departments}
          onRowClick={(row) => setViewDept(row)}
          loading={loading}
          loadingText="Refreshing departments..."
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
              Showing {departments.length} of {totalRows} departments
            </div>
          }
        />
      </div>

      {isDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50 cursor-pointer" onClick={() => setIsDialogOpen(false)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight">{editingDept ? "Edit Department" : "Add Department"}</h2>
              <button type="button" aria-label="Close" className={MODAL_HEADER_CLOSE_CLASS} onClick={() => setIsDialogOpen(false)}><X /></button>
            </div>
            <form onSubmit={handleSubmit(handleSave)}>
              <div className="px-6 py-4 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Department Name *</Label>
                    <Input {...register("name")} className="h-9 text-sm" placeholder="e.g. Cardiology" />
                    {errors.name?.message && <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Code *</Label>
                    <Input {...register("code")} className="h-9 text-sm" placeholder="e.g. CARD" />
                    {errors.code?.message && <p className="mt-1 text-xs text-red-500">{errors.code.message}</p>}
                  </div>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Head Doctor</Label>
                  <Input {...register("headDoctor")} className="h-9 text-sm" placeholder="e.g. Dr. Rajesh Kumar" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Type</Label>
                    <Controller control={control} name="type" render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Clinical">Clinical</SelectItem>
                          <SelectItem value="Non-Clinical">Non-Clinical</SelectItem>
                          <SelectItem value="Support">Support</SelectItem>
                        </SelectContent>
                      </Select>
                    )} />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Status</Label>
                    <Controller control={control} name="status" render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Active">Active</SelectItem>
                          <SelectItem value="Inactive">Inactive</SelectItem>
                        </SelectContent>
                      </Select>
                    )} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Floor</Label>
                    <Input {...register("floor")} className="h-9 text-sm" placeholder="e.g. 2nd Floor" />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Extension</Label>
                    <Input {...register("extension")} className="h-9 text-sm" placeholder="e.g. 201" />
                  </div>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Description</Label>
                  <Textarea {...register("description")} className="text-sm min-h-[80px]" placeholder="Brief description of the department..." />
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={saving} style={{ backgroundColor: "var(--brand-primary)" }} className="text-white hover:opacity-90">
                  {saving ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Save className="w-4 h-4 mr-1.5" />}
                  {editingDept ? "Update" : "Create"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewDept && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50 cursor-pointer" onClick={() => setViewDept(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-white/20 text-white ring-1 ring-white/30 flex items-center justify-center"><Building2 className="w-5 h-5" /></div>
                <div>
                  <h2 className="text-lg leading-tight font-semibold tracking-tight">{viewDept.name}</h2>
                  <span className="text-xs text-white/85">{joinRefs([viewDept.code || "—", viewDept.id])}</span>
                </div>
              </div>
              <button type="button" aria-label="Close" className={MODAL_HEADER_CLOSE_CLASS} onClick={() => setViewDept(null)}><X /></button>
            </div>
            <div className="px-6 py-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: "Head Doctor", value: viewDept.headDoctor },
                  { label: "Type", value: viewDept.type },
                  { label: "Floor", value: viewDept.floor },
                  { label: "Extension", value: viewDept.extension },
                  { label: "Total Staff", value: String(viewDept.staffCount) },
                  { label: "Doctors", value: String(viewDept.doctorCount) },
                  { label: "Status", value: viewDept.status },
                  { label: "Created", value: viewDept.createdDate },
                ].map((item) => (
                  <div key={item.label}>
                    <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>{item.label}</span>
                    <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{item.value}</span>
                  </div>
                ))}
              </div>
              <div>
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>Description</span>
                <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">{viewDept.description}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canUpdateDepartments && (
                <Button variant="outline" onClick={() => { setViewDept(null); openEdit(viewDept); }}><Edit className="w-4 h-4 mr-1.5" />Edit</Button>
              )}
              <Button variant="outline" onClick={() => setViewDept(null)}>Close</Button>
            </div>
          </div>
        </div>
      )}

      <AlertDialog
        open={pendingDeleteDept !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setPendingDeleteDept(null);
          }
        }}
      >
        <AlertDialogContent className="dark:bg-zinc-950 dark:border-zinc-800">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Department</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteDept
                ? `Are you sure you want to delete "${pendingDeleteDept.name}"? This action cannot be undone.`
                : "Are you sure you want to delete this department?"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-600"
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                if (!pendingDeleteDept) {
                  return;
                }
                void handleDelete(pendingDeleteDept);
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
        title="Import Departments"
        description="Upload department master data from a CSV or XLSX file."
        importLabel="Import departments"
        onDownloadTemplate={(format) =>
          departmentsService.downloadImportTemplate(format)
        }
        onImport={(file) => departmentsService.importDepartments(file)}
        onImported={() => void Promise.all([loadDepartments(), loadSummary()])}
      />
    </>
  );
}

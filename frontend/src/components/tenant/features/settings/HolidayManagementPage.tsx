"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { useForm, Controller, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  CalendarOff,
  Plus,
  Search,
  Edit,
  Trash2,
  AlertTriangle,
  X,
  Save,
  MoreHorizontal,
  Eye,
  Loader2,
  CalendarDays,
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
import { Checkbox } from "@/components/ui/checkbox";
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
import { Card } from "@/components/ui/card";
import { BranchOption, branchesService } from "@/services/branches.service";
import {
  ClinicHolidayItem,
  clinicHolidayTypeOptions,
  clinicHolidaysService,
  ListClinicHolidaysSort,
} from "@/services/clinic-holidays.service";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";

type HolidayType = (typeof clinicHolidayTypeOptions)[number];
type HolidayStatus = "Active" | "Inactive";

// Radix SelectItem throws on an empty string value, so the all-branches option
// carries a sentinel that buildPayload maps back to null.
const ALL_BRANCHES = "all";

type HolidayRow = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  holidayType: HolidayType;
  branchId: string | null;
  branchName: string;
  totalDays: number;
  repeatsAnnually: boolean;
  status: HolidayStatus;
  description: string;
  createdDate: string;
};

const holidayFormSchema = z
  .object({
    name: z.string().trim().min(2, "Holiday name is required").max(160),
    holidayType: z.enum(clinicHolidayTypeOptions),
    branchId: z.string().min(1, "Branch is required"),
    startDate: z.string().min(1, "Start date is required"),
    endDate: z.string().min(1, "End date is required"),
    repeatsAnnually: z.boolean(),
    description: z.string().trim().max(1000).optional().or(z.literal("")),
    status: z.enum(["Active", "Inactive"]),
  })
  // ISO YYYY-MM-DD strings order correctly under >=, so no parsing is needed.
  .refine((values) => values.endDate >= values.startDate, {
    message: "End date must be on or after the start date",
    path: ["endDate"],
  });

type HolidayFormValues = z.infer<typeof holidayFormSchema>;

const emptyFormValues: HolidayFormValues = {
  name: "",
  holidayType: "Public Holiday",
  branchId: ALL_BRANCHES,
  startDate: "",
  endDate: "",
  repeatsAnnually: false,
  description: "",
  status: "Active",
};

const HOLIDAY_TYPE_STYLES: Record<HolidayType, string> = {
  "Public Holiday": "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-[var(--brand-primary)]/30",
  Festival: "bg-purple-500/10 text-purple-600 border-purple-500/30",
  Maintenance: "bg-amber-500/10 text-amber-600 border-amber-500/30",
  "Emergency Closure": "bg-red-500/10 text-red-600 border-red-500/30",
  Other: "bg-gray-500/10 text-gray-600 border-gray-500/30",
};

function formatDateRange(startDate: string, endDate: string): string {
  const format = (value: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(`${value}T00:00:00`));

  return startDate === endDate
    ? format(startDate)
    : `${format(startDate)} – ${format(endDate)}`;
}

function mapHolidayToRow(holiday: ClinicHolidayItem): HolidayRow {
  return {
    id: holiday.id,
    name: holiday.name,
    startDate: holiday.startDate,
    endDate: holiday.endDate,
    holidayType: holiday.holidayType as HolidayType,
    branchId: holiday.branchId ?? null,
    branchName: holiday.branchName ?? "All branches",
    totalDays: holiday.totalDays,
    // Older rows predate the column and are one-off closures, which is exactly
    // what they meant before it existed.
    repeatsAnnually: holiday.repeatsAnnually ?? false,
    status: holiday.isActive ? "Active" : "Inactive",
    description: holiday.description ?? "—",
    createdDate: new Date(holiday.createdAt).toISOString().slice(0, 10),
  };
}

function mapRowToFormValues(holiday: HolidayRow): HolidayFormValues {
  return {
    name: holiday.name,
    holidayType: holiday.holidayType,
    branchId: holiday.branchId ?? ALL_BRANCHES,
    startDate: holiday.startDate,
    endDate: holiday.endDate,
    repeatsAnnually: holiday.repeatsAnnually,
    description: holiday.description === "—" ? "" : holiday.description,
    status: holiday.status,
  };
}

function buildPayload(values: HolidayFormValues) {
  return {
    name: values.name.trim(),
    startDate: values.startDate,
    endDate: values.endDate,
    holidayType: values.holidayType,
    repeatsAnnually: values.repeatsAnnually,
    branchId: values.branchId === ALL_BRANCHES ? null : values.branchId,
    description: values.description?.trim() || undefined,
    isActive: values.status === "Active",
  };
}

function mapApiValidationError(
  message: string,
  setError: ReturnType<typeof useForm<HolidayFormValues>>["setError"],
) {
  const lowered = message.toLowerCase();
  if (lowered.includes("end date")) {
    setError("endDate", { type: "server", message });
    return true;
  }
  if (lowered.includes("date")) {
    setError("startDate", { type: "server", message });
    return true;
  }
  if (lowered.includes("branch")) {
    setError("branchId", { type: "server", message });
    return true;
  }
  if (lowered.includes("name")) {
    setError("name", { type: "server", message });
    return true;
  }
  return false;
}

export function HolidayManagementPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { can } = useAuth();
  // Each control follows its own route's permission (create / update /
  // delete) so nobody clicks a button just to get "Permission denied".
  const canCreateHolidays = can("holidays", "create");
  const canUpdateHolidays = can("holidays", "update");
  const canDeleteHolidays = can("holidays", "delete");
  const [holidays, setHolidays] = useState<HolidayRow[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [branchFilter, setBranchFilter] = useState("all");
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingHoliday, setEditingHoliday] = useState<HolidayRow | null>(null);
  const [viewHoliday, setViewHoliday] = useState<HolidayRow | null>(null);
  const [pendingDeleteHoliday, setPendingDeleteHoliday] =
    useState<HolidayRow | null>(null);
  const [impactCount, setImpactCount] = useState<number | null>(null);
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
  } = useForm<HolidayFormValues>({
    resolver: zodResolver(holidayFormSchema),
    defaultValues: emptyFormValues,
  });

  const watchedStartDate = useWatch({ control, name: "startDate" });
  const watchedRepeatsAnnually = useWatch({
    control,
    name: "repeatsAnnually",
  });
  const watchedEndDate = useWatch({ control, name: "endDate" });
  const watchedBranchId = useWatch({ control, name: "branchId" });

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, typeFilter, statusFilter, branchFilter, sorting]);

  const resolveSort = useCallback(
    (currentSorting: SortingState): ListClinicHolidaysSort | undefined => {
      const activeSort = currentSorting[0];
      if (!activeSort) {
        return { field: "startDate", direction: "DESC" };
      }

      const fieldMap: Record<string, ListClinicHolidaysSort["field"]> = {
        name: "name",
        dateRange: "startDate",
        holidayType: "holidayType",
        status: "isActive",
      };

      const field = fieldMap[activeSort.id];
      if (!field) {
        return { field: "startDate", direction: "DESC" };
      }

      return { field, direction: activeSort.desc ? "DESC" : "ASC" };
    },
    [],
  );

  const loadBranches = useCallback(async () => {
    try {
      setBranches(await branchesService.getBranchOptions());
    } catch {
      // A missing branch list only costs the picker its options; the page still
      // lists closures, so this must not surface as an error toast.
      setBranches([]);
    }
  }, []);

  const loadHolidays = useCallback(async () => {
    try {
      setLoading(true);
      const response = await clinicHolidaysService.listHolidays(
        {
          search: debouncedSearch,
          holidayType: typeFilter as "all" | HolidayType,
          status: statusFilter as "all" | HolidayStatus,
          branchId: branchFilter,
        },
        { page: currentPage, pageSize },
        resolveSort(sorting),
      );
      setHolidays(response.data.map(mapHolidayToRow));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
      if (
        response.meta.currentPage &&
        response.meta.currentPage !== currentPage
      ) {
        setCurrentPage(response.meta.currentPage);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load holidays",
      );
    } finally {
      setLoading(false);
    }
  }, [
    branchFilter,
    currentPage,
    debouncedSearch,
    pageSize,
    resolveSort,
    sorting,
    statusFilter,
    typeFilter,
  ]);

  useEffect(() => {
    void loadBranches();
  }, [loadBranches]);

  useEffect(() => {
    void loadHolidays();
  }, [loadHolidays]);

  // Warn before the closure is committed, so staff can see what it will collide
  // with. Declaring a holiday never cancels these bookings.
  useEffect(() => {
    if (!isDialogOpen || !watchedStartDate || !watchedEndDate) {
      setImpactCount(null);
      return;
    }
    if (watchedEndDate < watchedStartDate) {
      setImpactCount(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      void clinicHolidaysService
        .getImpact({
          startDate: watchedStartDate,
          endDate: watchedEndDate,
          branchId: watchedBranchId === ALL_BRANCHES ? null : watchedBranchId,
          // A yearly closure also reaches bookings already made for next year,
          // so the warning must count those too or it understates the disruption.
          repeatsAnnually: watchedRepeatsAnnually,
        })
        .then((impact) => {
          if (!cancelled) {
            setImpactCount(impact.affectedAppointmentCount);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setImpactCount(null);
          }
        });
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isDialogOpen,
    watchedStartDate,
    watchedEndDate,
    watchedBranchId,
    watchedRepeatsAnnually,
  ]);

  const openAdd = () => {
    if (!canCreateHolidays) {
      return;
    }
    setEditingHoliday(null);
    setImpactCount(null);
    reset(emptyFormValues);
    setIsDialogOpen(true);
  };

  const openEdit = (holiday: HolidayRow) => {
    if (!canUpdateHolidays) {
      return;
    }
    setEditingHoliday(holiday);
    setImpactCount(null);
    reset(mapRowToFormValues(holiday));
    setIsDialogOpen(true);
  };

  const handleSave = async (values: HolidayFormValues) => {
    if (editingHoliday ? !canUpdateHolidays : !canCreateHolidays) {
      return;
    }
    try {
      setSaving(true);
      const saved = editingHoliday
        ? await clinicHolidaysService.updateHoliday(
            editingHoliday.id,
            buildPayload(values),
          )
        : await clinicHolidaysService.createHoliday(buildPayload(values));

      const action = editingHoliday ? "updated" : "created";
      if (saved.affectedAppointmentCount > 0) {
        toast.warning(
          `Holiday "${values.name}" ${action}. ${saved.affectedAppointmentCount} existing appointment(s) fall in this range — review them in the calendar.`,
        );
      } else {
        toast.success(`Holiday "${values.name}" ${action}`);
      }

      await loadHolidays();
      setIsDialogOpen(false);
      setEditingHoliday(null);
      reset(emptyFormValues);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save holiday";
      if (mapApiValidationError(message, setError)) {
        toast.error("Please fix the highlighted field and try again");
      } else {
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (holiday: HolidayRow) => {
    if (!canDeleteHolidays) {
      return;
    }
    try {
      setDeleting(true);
      await clinicHolidaysService.deleteHoliday(holiday.id);
      toast.success(`Holiday "${holiday.name}" deleted`);
      await loadHolidays();
      if (viewHoliday?.id === holiday.id) {
        setViewHoliday(null);
      }
      setPendingDeleteHoliday(null);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete holiday",
      );
    } finally {
      setDeleting(false);
    }
  };

  const columns: ColumnDef<HolidayRow>[] = [
    {
      accessorKey: "dateRange",
      header: "Date",
      enableSorting: true,
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
            <CalendarOff className="w-4 h-4 text-[var(--brand-primary)]" />
          </div>
          <div>
            <span
              className="text-sm text-gray-900 dark:text-white block"
              style={{ fontWeight: 500 }}
            >
              {formatDateRange(row.original.startDate, row.original.endDate)}
            </span>
            <span className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.totalDays} day
              {row.original.totalDays === 1 ? "" : "s"}
            </span>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "name",
      header: "Name",
      enableSorting: true,
      cell: ({ row }) => (
        <span className="text-sm text-gray-700 dark:text-zinc-300">
          {row.original.name}
        </span>
      ),
    },
    {
      accessorKey: "holidayType",
      header: "Type",
      enableSorting: true,
      cell: ({ row }) => (
        <Badge
          variant="outline"
          className={`text-[0.625rem] px-1.5 py-0 ${HOLIDAY_TYPE_STYLES[row.original.holidayType]}`}
        >
          {row.original.holidayType}
        </Badge>
      ),
    },
    {
      accessorKey: "branchName",
      header: "Branch",
      cell: ({ row }) => (
        <span className="text-sm text-gray-700 dark:text-zinc-300">
          {row.original.branchName}
        </span>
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
              ? "bg-green-500/10 text-green-600 border-green-500/30"
              : "bg-gray-500/10 text-gray-600 border-gray-500/30"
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
          <DropdownMenuContent
            align="end"
            className="w-44 dark:bg-zinc-950 border-gray-200 dark:border-zinc-800"
          >
            <DropdownMenuItem
              className="text-sm text-gray-700 dark:text-zinc-300"
              onClick={(e) => {
                e.stopPropagation();
                setViewHoliday(row.original);
              }}
            >
              <Eye className="w-4 h-4 mr-2" />
              View Details
            </DropdownMenuItem>
            {canUpdateHolidays && (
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
            {canDeleteHolidays && (
              <>
                <DropdownMenuItem
                  className="text-sm text-red-600 dark:text-red-400"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPendingDeleteHoliday(row.original);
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
        title="Holiday Management"
        breadcrumbs={[{ label: "Administration" }, { label: "Holidays" }]}
        actions={
          canCreateHolidays
            ? [
                {
                  label: "Add Holiday",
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
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search holidays..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="h-9 text-sm w-full md:w-[170px]">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  {clinicHolidayTypeOptions.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={branchFilter} onValueChange={setBranchFilter}>
                <SelectTrigger className="h-9 text-sm w-full md:w-[170px]">
                  <SelectValue placeholder="All Branches" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Branches</SelectItem>
                  {branches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-9 text-sm w-full md:w-[150px]">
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
        <DataTable
          columns={columns}
          data={holidays}
          onRowClick={(row) => setViewHoliday(row)}
          loading={loading}
          loadingText="Refreshing holidays..."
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
              Showing {holidays.length} of {totalRows} holidays
            </div>
          }
        />
      </div>

      {isDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="fixed inset-0 bg-black/50 cursor-pointer"
            onClick={() => setIsDialogOpen(false)}
          />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight">
                {editingHoliday ? "Edit Holiday" : "Add Holiday"}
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
                    Holiday Name *
                  </Label>
                  <Input
                    {...register("name")}
                    className="h-9 text-sm"
                    placeholder="e.g. Diwali"
                  />
                  {errors.name?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.name.message}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Start Date *
                    </Label>
                    <Input
                      type="date"
                      {...register("startDate")}
                      className="h-9 text-sm"
                    />
                    {errors.startDate?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.startDate.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      End Date *
                    </Label>
                    <Input
                      type="date"
                      {...register("endDate")}
                      className="h-9 text-sm"
                    />
                    {errors.endDate?.message && (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.endDate.message}
                      </p>
                    )}
                  </div>
                </div>
                <Controller
                  control={control}
                  name="repeatsAnnually"
                  render={({ field }) => (
                    <label className="flex items-start gap-2 cursor-pointer">
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={(checked) =>
                          field.onChange(checked === true)
                        }
                        className="mt-0.5"
                      />
                      <span className="text-xs text-gray-900 dark:text-white">
                        Repeats every year on this date
                        <span className="mt-1 block text-gray-500 dark:text-zinc-400">
                          For a single-day holiday, set both dates to the same
                          day.
                        </span>
                      </span>
                    </label>
                  )}
                />
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Type
                    </Label>
                    <Controller
                      control={control}
                      name="holidayType"
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                        >
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {clinicHolidayTypeOptions.map((option) => (
                              <SelectItem key={option} value={option}>
                                {option}
                              </SelectItem>
                            ))}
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
                    Branch
                  </Label>
                  <Controller
                    control={control}
                    name="branchId"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={ALL_BRANCHES}>
                            All branches
                          </SelectItem>
                          {branches.map((branch) => (
                            <SelectItem key={branch.id} value={branch.id}>
                              {branch.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.branchId?.message && (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.branchId.message}
                    </p>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Description
                  </Label>
                  <Textarea
                    {...register("description")}
                    className="text-sm min-h-[80px]"
                    placeholder="Why the clinic is closed..."
                  />
                </div>
                {impactCount !== null && impactCount > 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-700 dark:text-amber-400 leading-relaxed">
                      {impactCount} appointment{impactCount === 1 ? " is" : "s are"}{" "}
                      already booked in this range. Saving will not cancel{" "}
                      {impactCount === 1 ? "it" : "them"} — review{" "}
                      {impactCount === 1 ? "it" : "them"} in the calendar.
                    </p>
                  </div>
                )}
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
                  {editingHoliday ? "Update" : "Create"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewHoliday && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="fixed inset-0 bg-black/50 cursor-pointer"
            onClick={() => setViewHoliday(null)}
          />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-white/20 text-white ring-1 ring-white/30 flex items-center justify-center">
                  <CalendarDays className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg leading-tight font-semibold tracking-tight">
                    {viewHoliday.name}
                  </h2>
                  <span className="text-xs text-white/85">
                    {formatDateRange(
                      viewHoliday.startDate,
                      viewHoliday.endDate,
                    )}
                  </span>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setViewHoliday(null)}
              >
                <X />
              </button>
            </div>
            <div className="px-6 py-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: "Type", value: viewHoliday.holidayType },
                  { label: "Branch", value: viewHoliday.branchName },
                  { label: "Total Days", value: String(viewHoliday.totalDays) },
                  { label: "Status", value: viewHoliday.status },
                  { label: "Start Date", value: viewHoliday.startDate },
                  { label: "End Date", value: viewHoliday.endDate },
                  { label: "Created", value: viewHoliday.createdDate },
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
                <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {viewHoliday.description}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canUpdateHolidays && (
                <Button
                  variant="outline"
                  onClick={() => {
                    const holiday = viewHoliday;
                    setViewHoliday(null);
                    openEdit(holiday);
                  }}
                >
                  <Edit className="w-4 h-4 mr-1.5" />
                  Edit
                </Button>
              )}
              <Button variant="outline" onClick={() => setViewHoliday(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      <AlertDialog
        open={Boolean(pendingDeleteHoliday)}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteHoliday(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete holiday</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDeleteHoliday
                ? `"${pendingDeleteHoliday.name}" will be removed and ${
                    pendingDeleteHoliday.branchName === "All branches"
                      ? "every branch"
                      : pendingDeleteHoliday.branchName
                  } will accept bookings on those dates again.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(event) => {
                event.preventDefault();
                if (pendingDeleteHoliday) {
                  void handleDelete(pendingDeleteHoliday);
                }
              }}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {deleting ? (
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4 mr-1.5" />
              )}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

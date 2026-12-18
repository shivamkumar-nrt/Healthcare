"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { Edit, Eye, MoreHorizontal, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { ConfirmDeleteDialog } from "@/components/tenant/dashboard/components/ConfirmDeleteDialog";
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
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  mapNamedMedicalMasterSortingToApi,
  type MedicalMasterStatusFilter,
} from "./medical-masters.helpers";
import {
  ALL_DOCTORS_FILTER,
  prescriptionTemplateMastersService,
  type PrescriptionTemplate,
  type PrescriptionTemplateDoctor,
} from "@/services/prescription-templates.service";
import { PrescriptionTemplateFormDialog } from "./PrescriptionTemplateFormDialog";
import { PrescriptionTemplateViewDialog } from "./PrescriptionTemplateViewDialog";

const PERMISSION_FEATURE = "tenant:medical-masters.prescription-templates";
/** Doctor filter value for "every template". */
const ANY_DOCTOR = "any";

/**
 * Medical Masters → Prescription Templates (18-11-2026). Each template is a
 * medicine set for one doctor or for all doctors, suggested on the
 * consultation by diagnosis and selected there.
 */
export function PrescriptionTemplatesMasterPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { user, permissionSlugs, permissionsLoading } = useAuth();
  // Each control follows its own permission so nobody clicks a button just to
  // get "Permission denied".
  const hasAction = (action: string) =>
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, `${PERMISSION_FEATURE}:${action}`);
  const canCreate = hasAction("create");
  const canUpdate = hasAction("update");
  const canDelete = hasAction("delete");

  const [rows, setRows] = useState<PrescriptionTemplate[]>([]);
  const [doctors, setDoctors] = useState<PrescriptionTemplateDoctor[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<MedicalMasterStatusFilter>("all");
  const [doctorFilter, setDoctorFilter] = useState<string>(ANY_DOCTOR);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<PrescriptionTemplate | null>(null);
  const [viewing, setViewing] = useState<PrescriptionTemplate | null>(null);
  const [pendingDelete, setPendingDelete] =
    useState<PrescriptionTemplate | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, doctorFilter, sorting]);

  useEffect(() => {
    let active = true;
    prescriptionTemplateMastersService
      .listDoctors()
      .then((items) => {
        if (active) setDoctors(items);
      })
      .catch(() => {
        if (active) setDoctors([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await prescriptionTemplateMastersService.list({
        search: debouncedSearch,
        status: statusFilter,
        doctorId: doctorFilter === ANY_DOCTOR ? undefined : doctorFilter,
        page: currentPage,
        pageSize,
        sort: mapNamedMedicalMasterSortingToApi(sorting),
      });
      setRows(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load prescription templates",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, doctorFilter, pageSize, sorting, statusFilter]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  // A doctor adding a template adds it for themself; anyone else starts on
  // "All doctors" and picks.
  const defaultDoctorId =
    user?.id && doctors.some((doctor) => doctor.id === user.id) ? user.id : "";

  const openAdd = () => {
    if (!canCreate) return;
    setEditing(null);
    setIsFormOpen(true);
  };

  const openEdit = useCallback(
    (template: PrescriptionTemplate) => {
      if (!canUpdate) return;
      setViewing(null);
      setEditing(template);
      setIsFormOpen(true);
    },
    [canUpdate],
  );

  const handleDelete = async (template: PrescriptionTemplate) => {
    try {
      await prescriptionTemplateMastersService.remove(template.id);
      toast.success(`Template "${template.name}" deleted`);
      setPendingDelete(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete the template",
      );
    }
  };

  const columns: ColumnDef<PrescriptionTemplate>[] = useMemo(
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
        id: "doctor",
        header: "Doctor",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.doctorName ?? "All doctors"}
          </span>
        ),
      },
      {
        id: "diagnoses",
        header: "Diagnoses",
        enableSorting: false,
        cell: ({ row }) => (
          <p className="max-w-[320px] truncate text-sm text-gray-700 dark:text-zinc-300">
            {row.original.diagnoses.length > 0
              ? row.original.diagnoses
                  .map((diagnosis) => diagnosis.code || diagnosis.description)
                  .join(", ")
              : "—"}
          </p>
        ),
      },
      {
        id: "medicines",
        header: "Medicines",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.items.length}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        enableSorting: true,
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 ${
              row.original.isActive
                ? "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900"
                : "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700"
            }`}
          >
            {row.original.isActive ? "Active" : "Inactive"}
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
                aria-label={`Actions for ${row.original.name}`}
                className="h-7 w-7 text-gray-400"
                onClick={(event) => event.stopPropagation()}
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => setViewing(row.original)}>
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
        title="Prescription Templates"
        breadcrumbs={[
          { label: "Medical Masters" },
          { label: "Prescription Templates" },
        ]}
        actions={
          canCreate
            ? [
                {
                  label: "Add Prescription Template",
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
            <div className="flex flex-col lg:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search templates or diagnoses..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>
              <Select value={doctorFilter} onValueChange={setDoctorFilter}>
                <SelectTrigger
                  className="h-9 text-sm w-full lg:w-[220px]"
                  aria-label="Filter by doctor"
                >
                  <SelectValue placeholder="All templates" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY_DOCTOR}>Any doctor</SelectItem>
                  <SelectItem value={ALL_DOCTORS_FILTER}>
                    All doctors (shared)
                  </SelectItem>
                  {doctors.map((doctor) => (
                    <SelectItem key={doctor.id} value={doctor.id}>
                      {doctor.fullName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={statusFilter}
                onValueChange={(value) =>
                  setStatusFilter(value as MedicalMasterStatusFilter)
                }
              >
                <SelectTrigger
                  className="h-9 text-sm w-full lg:w-[160px]"
                  aria-label="Filter by status"
                >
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
          onRowClick={(row) => setViewing(row)}
          loading={loading}
          loadingText="Refreshing prescription templates..."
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
              Showing {rows.length} of {totalRows} prescription templates
            </div>
          }
        />
      </div>

      <PrescriptionTemplateFormDialog
        open={isFormOpen}
        template={editing}
        doctors={doctors}
        defaultDoctorId={defaultDoctorId}
        onClose={() => setIsFormOpen(false)}
        onSaved={() => {
          setIsFormOpen(false);
          setEditing(null);
          void loadRows();
        }}
      />

      <PrescriptionTemplateViewDialog
        template={viewing}
        canEdit={canUpdate}
        onEdit={openEdit}
        onClose={() => setViewing(null)}
      />

      <ConfirmDeleteDialog
        open={pendingDelete !== null}
        title="Delete Prescription Template"
        description={
          pendingDelete
            ? `Are you sure you want to delete "${pendingDelete.name}"? Doctors will no longer be able to select it.`
            : "Are you sure you want to delete this template?"
        }
        onClose={() => setPendingDelete(null)}
        onConfirm={() =>
          pendingDelete ? handleDelete(pendingDelete) : undefined
        }
      />
    </>
  );
}

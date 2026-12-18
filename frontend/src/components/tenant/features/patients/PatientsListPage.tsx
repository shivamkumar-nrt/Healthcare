"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  UserPlus,
  FileDown,
  MoreHorizontal,
  Edit,
  Trash2,
  Ban,
  CheckCircle,
  Eye,
  AlertTriangle,
  Droplets,
} from "lucide-react";
import { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { QuickViewPatient } from "@/components/tenant/features/patients/components/QuickViewPatient";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import { displayOptionalText } from "@/lib/display-value";
import { formatPatientAge } from "@/components/tenant/features/patients/patient-age";
import { formatPhoneForDisplay } from "@/lib/phone-format";
import {
  deletePatient,
  getPatientById,
  getPatients,
  type ListPatientsFilters,
  type ListPatientsSort,
  type PatientDetail,
  type PatientListItem,
  updatePatientStatus,
} from "@/services/patients.service";
import { usePatientDetailModal } from "./patient-detail-modal-context";
import { usePatientFormModal } from "./patient-form-modal-context";
import { AddPatientChooserDialog } from "./AddPatientChooserDialog";

/** The clinic's blank Patient Intake Form, served from `public/forms`. */
const INTAKE_FORM_URL = "/forms/patient-intake-form.pdf";

function downloadIntakeForm() {
  const link = document.createElement("a");
  link.href = INTAKE_FORM_URL;
  link.download = "Patient-Intake-Form.pdf";
  document.body.appendChild(link);
  link.click();
  link.remove();
}
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";

type PatientRow = PatientListItem;

const SORT_FIELD_MAP: Record<string, ListPatientsSort["field"]> = {
  patientNumber: "patientNumber",
  name: "fullName",
  phone: "phone",
  bloodGroup: "bloodGroup",
  lastVisit: "lastVisit",
  totalVisits: "totalVisits",
  status: "status",
};

export function PatientsListPage() {
  const phoneCurrency = useTenantPhoneCurrency();
  // Nothing on this screen navigates any more: add, edit and the record all
  // open over the list.
  const { isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();
  const { openPatientForm } = usePatientFormModal();
  // "Add Patient" first asks how: from a paper intake form, or by hand.
  const [addChooserOpen, setAddChooserOpen] = useState(false);
  const [patients, setPatients] = useState<PatientRow[]>([]);
  const [loading, setLoading] = useState(true);
  /*
   * Add Patient is offered only to those who may register one — the API
   * refuses everyone else — and a list the user may not read says so rather
   * than inviting them to add a "first" patient.
   */
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canCreatePatient =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:patient.registration:create");
  const [listDenied, setListDenied] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] =
    useState<ListPatientsFilters["status"]>("all");
  const [genderFilter, setGenderFilter] =
    useState<ListPatientsFilters["gender"]>("all");
  const [bloodGroupFilter, setBloodGroupFilter] = useState("all");
  const [quickViewPatient, setQuickViewPatient] = useState<PatientDetail | null>(
    null,
  );
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletingPatient, setDeletingPatient] = useState<PatientRow | null>(null);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [availableBloodGroups, setAvailableBloodGroups] = useState<string[]>([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 400);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchQuery, statusFilter, genderFilter, bloodGroupFilter, sorting]);

  const resolveSort = useCallback(
    (currentSorting: SortingState): ListPatientsSort | undefined => {
      const activeSort = currentSorting[0];
      if (!activeSort) {
        return { field: "createdAt", direction: "DESC" };
      }

      const field = SORT_FIELD_MAP[activeSort.id];
      if (!field) {
        return { field: "createdAt", direction: "DESC" };
      }

      return {
        field,
        direction: activeSort.desc ? "DESC" : "ASC",
      };
    },
    [],
  );

  const loadPatients = useCallback(async () => {
    try {
      setLoading(true);
      const response = await getPatients(
        {
          search: debouncedSearchQuery,
          status: statusFilter,
          gender: genderFilter,
          bloodGroup: bloodGroupFilter,
        },
        {
          page: currentPage,
          pageSize,
        },
        resolveSort(sorting),
      );
      setListDenied(false);

      setPatients(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
      if (
        response.meta.currentPage &&
        response.meta.currentPage !== currentPage
      ) {
        setCurrentPage(response.meta.currentPage);
      }

      const bloodResponse = await getPatients(
        {},
        { page: 1, pageSize: 100 },
        { field: "bloodGroup", direction: "ASC" },
      );
      setAvailableBloodGroups(
        [...new Set(bloodResponse.data.map((patient) => patient.bloodGroup).filter(Boolean))].sort(),
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to load patients";
      if (/permission denied|forbidden/i.test(message)) {
        setListDenied(true);
      } else {
        toast.error(message);
      }
    } finally {
      setLoading(false);
    }
  }, [
    bloodGroupFilter,
    currentPage,
    debouncedSearchQuery,
    genderFilter,
    pageSize,
    resolveSort,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void loadPatients();
  }, [loadPatients]);

  const handleQuickView = async (patient: PatientRow) => {
    try {
      const detail = await getPatientById(patient.id);
      setQuickViewPatient(detail);
      setIsQuickViewOpen(true);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load patient",
      );
    }
  };

  const handleViewFull = useCallback(
    (patientId: string) => {
      setIsQuickViewOpen(false);
      openPatientDetail(patientId);
    },
    [openPatientDetail],
  );

  const handleEdit = useCallback(
    (patientId: string) => {
      setIsQuickViewOpen(false);
      // Over the list rather than away from it: an edit started from page 3 of
      // a filtered list used to come back to an unfiltered page 1.
      openPatientForm({ patientId, onSaved: () => void loadPatients() });
    },
    [loadPatients, openPatientForm],
  );

  const handleDelete = (patient: PatientRow) => {
    setDeletingPatient(patient);
    setIsDeleteDialogOpen(true);
  };

  const confirmDelete = async () => {
    if (!deletingPatient) {
      return;
    }

    try {
      await deletePatient(deletingPatient.id);
      toast.success("Patient deleted successfully");
      setIsDeleteDialogOpen(false);
      setDeletingPatient(null);
      await loadPatients();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete patient",
      );
    }
  };

  const toggleStatus = useCallback(async (patient: PatientRow) => {
    const nextStatus = patient.status === "Active" ? "Inactive" : "Active";
    const action = nextStatus === "Active" ? "Activate" : "Deactivate";
    const confirmed = await confirmAction({
      title: `${action} patient ${patient.name}?`,
      description:
        nextStatus === "Active"
          ? "The patient can be booked and billed again."
          : "The patient is hidden from active lists and cannot be booked until reactivated.",
      confirmLabel: action,
    });
    if (!confirmed) return;
    try {
      await updatePatientStatus(patient.id, nextStatus);
      toast.success(`Patient ${action.toLowerCase()}d successfully`);
      await loadPatients();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update status",
      );
    }
  }, [loadPatients]);

  const columns: ColumnDef<PatientRow, unknown>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Patient",
        enableSorting: true,
        cell: ({ row }) => {
          const patient = row.original;
          const initials = patient.name
            .split(" ")
            .map((part) => part[0])
            .join("")
            .slice(0, 2);

          return (
            <div className="flex items-center gap-2.5">
              <Avatar className="h-8 w-8 shrink-0">
                {patient.avatarUrl ? (
                  <AvatarImage
                    src={patient.avatarUrl}
                    alt={patient.name}
                    className="object-cover"
                  />
                ) : null}
                <AvatarFallback
                  className="text-white text-[0.625rem]"
                  style={{
                    backgroundColor: "var(--brand-primary)",
                    fontWeight: 600,
                  }}
                >
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div
                  className="text-sm text-gray-900 dark:text-white whitespace-nowrap"
                  style={{ fontWeight: 500 }}
                >
                  {patient.name}
                </div>
                <div className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">
                  Patient #{displayOptionalText(patient.patientNumber)}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "phone",
        header: "Phone",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">
            {formatPhoneForDisplay(row.original.phone, phoneCurrency) || "N/A"}
          </span>
        ),
      },
      {
        accessorKey: "age",
        header: "Age / Gender",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {formatPatientAge(row.original.age, "—", {
                dateOfBirth: row.original.dateOfBirth,
              })}
            </span>
            <span className="text-sm text-gray-400 dark:text-zinc-500 mx-1">
              /
            </span>
            <span className="text-sm text-gray-500 dark:text-zinc-400">
              {row.original.gender.charAt(0) || "-"}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "bloodGroup",
        header: "Blood",
        enableSorting: true,
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className="text-[0.625rem] px-1.5 py-0 border-red-200 dark:border-red-800/50 text-red-600 dark:text-red-400 bg-red-500/5 whitespace-nowrap"
          >
            <Droplets className="w-3 h-3 mr-0.5" />
            {row.original.bloodGroup || "N/A"}
          </Badge>
        ),
      },
      {
        accessorKey: "lastVisit",
        header: "Last Visit",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">
            {row.original.lastVisit
              ? new Date(row.original.lastVisit).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })
              : "-"}
          </span>
        ),
      },
      {
        accessorKey: "totalVisits",
        header: "Visits",
        enableSorting: true,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">
            {row.original.totalVisits}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        enableSorting: true,
        cell: ({ row }) => {
          const status = row.original.status;

          return (
            <Badge
              variant="outline"
              className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${
                status === "Active"
                  ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                  : "bg-gray-500/10 text-gray-500 dark:text-zinc-400 border-gray-200 dark:border-zinc-700"
              }`}
            >
              {status === "Active" ? (
                <CheckCircle className="w-3 h-3 mr-0.5" />
              ) : (
                <Ban className="w-3 h-3 mr-0.5" />
              )}
              {status}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => {
          const patient = row.original;

          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-gray-400 dark:text-zinc-500"
                  onClick={(event) => event.stopPropagation()}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-44 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800"
              >
                <DropdownMenuItem
                  className="text-sm text-gray-700 dark:text-zinc-300"
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleQuickView(patient);
                  }}
                >
                  <Eye className="w-4 h-4 mr-2" />
                  Quick View
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-sm text-gray-700 dark:text-zinc-300"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleViewFull(patient.id);
                  }}
                >
                  <Eye className="w-4 h-4 mr-2" />
                  View Profile
                </DropdownMenuItem>
                {/* Edit, (de)activate and delete all need the permission the
                    API checks; without it they only answered "Permission denied". */}
                {canCreatePatient ? (
                  <>
                    <DropdownMenuItem
                      className="text-sm text-gray-700 dark:text-zinc-300"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleEdit(patient.id);
                      }}
                    >
                      <Edit className="w-4 h-4 mr-2" />
                      Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-sm text-gray-700 dark:text-zinc-300"
                      onClick={(event) => {
                        event.stopPropagation();
                        void toggleStatus(patient);
                      }}
                    >
                      {patient.status === "Active" ? (
                        <>
                          <Ban className="w-4 h-4 mr-2" />
                          Deactivate
                        </>
                      ) : (
                        <>
                          <CheckCircle className="w-4 h-4 mr-2" />
                          Activate
                        </>
                      )}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-sm text-red-600 dark:text-red-400"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleDelete(patient);
                      }}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      Delete
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canCreatePatient, handleEdit, handleViewFull, phoneCurrency, toggleStatus],
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search patients by name, patient ID, email, phone..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>

        <Select
          value={statusFilter}
          onValueChange={(value) =>
            setStatusFilter(value as NonNullable<ListPatientsFilters["status"]>)
          }
        >
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Active">Active</SelectItem>
            <SelectItem value="Inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={genderFilter}
          onValueChange={(value) =>
            setGenderFilter(value as NonNullable<ListPatientsFilters["gender"]>)
          }
        >
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Gender" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Gender</SelectItem>
            <SelectItem value="Male">Male</SelectItem>
            <SelectItem value="Female">Female</SelectItem>
            <SelectItem value="Other">Other</SelectItem>
          </SelectContent>
        </Select>

        <Select value={bloodGroupFilter} onValueChange={setBloodGroupFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Blood Group" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Blood</SelectItem>
            {availableBloodGroups.map((group) => (
              <SelectItem key={group} value={group}>
                {group}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Patients"
        breadcrumbs={[
          { label: "Patients", onClick: () => undefined },
          { label: "All Patients" },
        ]}
        actions={
          canCreatePatient
            ? [
                {
                  // The blank paper form, to print for walk-ins; once filled
                  // it comes back in through Add Patient → Via Intake Form.
                  label: "Export Intake Form",
                  icon: FileDown,
                  onClick: downloadIntakeForm,
                  variant: "outline",
                },
                {
                  label: "Add Patient",
                  icon: UserPlus,
                  onClick: () => setAddChooserOpen(true),
                  variant: "primary",
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        description={
          loading
            ? "Loading patients..."
            : `${totalRows} patient${totalRows !== 1 ? "s" : ""} found`
        }
      />

      <div className="p-4">
        <DataTable
          columns={columns}
          data={patients}
          // Clicking a row opens the full patient record, not the quick side
          // panel: that panel repeats the demographics already in the row and
          // stops short of the clinical history, which is what the row is being
          // clicked for. Quick View is still on the row menu for anyone who
          // wants only the contact details.
          onRowClick={(patient) => {
            openPatientDetail(patient.id, patient.name);
          }}
          getRowId={(row) => row.id}
          loading={loading}
          loadingText="Refreshing patients..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={(patient) => {
            const initials = patient.name
              .split(" ")
              .map((part) => part[0])
              .join("")
              .slice(0, 2);

            return (
              <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <Avatar className="h-9 w-9">
                      <AvatarFallback
                        className="text-white text-[0.625rem]"
                        style={{
                          backgroundColor: "var(--brand-primary)",
                          fontWeight: 600,
                        }}
                      >
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <div
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.name}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-zinc-400">
                        Patient #{displayOptionalText(patient.patientNumber)} &middot;{" "}
                        {formatPatientAge(patient.age, "—", {
                          dateOfBirth: patient.dateOfBirth,
                        })}{" "}
                        /{" "}
                        {displayOptionalText(patient.gender).charAt(0) || "N"} &middot;{" "}
                        {displayOptionalText(patient.bloodGroup)}
                      </div>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[0.5625rem] px-1.5 py-0 ${
                      patient.status === "Active"
                        ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                        : "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700"
                    }`}
                  >
                    {patient.status}
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-3 text-xs text-gray-500 dark:text-zinc-400">
                  <span>{patient.totalVisits} visits</span>
                  {patient.primaryDoctor ? (
                    <>
                      <span>&middot;</span>
                      <span>{displayOptionalText(patient.primaryDoctor)}</span>
                    </>
                  ) : null}
                </div>
              </div>
            );
          }}
          emptyState={
            <div className="flex flex-col items-center py-16">
              <UserPlus className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
              <h3 className="text-sm font-medium text-gray-900 dark:text-white mb-1">
                {listDenied
                  ? "You don't have access to the patient list"
                  : "No patients found"}
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-500 mb-4">
                {listDenied
                  ? "Ask your clinic administrator for patient access."
                  : searchQuery ||
                      statusFilter !== "all" ||
                      genderFilter !== "all" ||
                      bloodGroupFilter !== "all"
                    ? "Try adjusting your filters"
                    : canCreatePatient
                      ? "Add your first patient to get started"
                      : "Patients registered at the clinic will appear here."}
              </p>
              {canCreatePatient &&
              !listDenied &&
              !searchQuery &&

              statusFilter === "all" &&
              genderFilter === "all" &&
              bloodGroupFilter === "all" ? (
                <Button
                  size="sm"
                  onClick={() => setAddChooserOpen(true)}
                  className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
                >
                  <UserPlus className="w-4 h-4 mr-1.5" />
                  Add Patient
                </Button>
              ) : null}
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {patients.length} of {totalRows} patients
            </div>
          }
        />
      </div>

      <QuickViewPatient
        patient={quickViewPatient}
        open={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onViewFull={handleViewFull}
        onEdit={canCreatePatient ? handleEdit : undefined}
        onDelete={(patient) => {
          setIsQuickViewOpen(false);
          handleDelete(patient);
        }}
      />

      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-white" />
              Delete Patient
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span style={{ fontWeight: 600 }}>{deletingPatient?.name}</span>?
              This action cannot be undone and all patient records will be
              permanently removed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDeleteDialogOpen(false)}
              className="border-gray-200 dark:border-zinc-700"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmDelete()}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              Delete Patient
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AddPatientChooserDialog
        open={addChooserOpen}
        onOpenChange={setAddChooserOpen}
        onManual={() => openPatientForm({ onSaved: () => void loadPatients() })}
        onScanned={(intakeScan) =>
          openPatientForm({ intakeScan, onSaved: () => void loadPatients() })
        }
      />
    </>
  );
}

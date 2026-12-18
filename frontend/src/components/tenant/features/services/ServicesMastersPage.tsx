"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ArrowLeft,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Stethoscope,
  Syringe,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { branchesService, type BranchOption } from "@/services/branches.service";
import {
  departmentsService,
  type DepartmentOption,
} from "@/services/departments.service";
import { usersService } from "@/services/users.service";
import { consultationServicesService } from "@/services/consultation-services.service";
import {
  procedureCatalogService,
  type ProcedureCatalogDetail,
} from "@/services/procedure-catalog.service";
import {
  ServiceCatalogueEditor,
  type StaffOption,
} from "@/components/tenant/features/services/ServiceCatalogueEditor";
import {
  saveDraft,
  toDraft,
  validateDraft,
} from "@/components/tenant/features/services/service-catalogue.actions";
import {
  emptyServiceCatalogueSettings,
  formatDuration,
  formatRupees,
  resolveServiceColor,
  SERVICE_COLOR_PALETTE,
  summarizeServiceRow,
  toDurationMinutes,
  type ServiceCatalogueDraft,
  type ServiceKind,
} from "@/components/tenant/features/services/service-catalogue.helpers";
import {
  loadAllServiceRows,
  nextProcedureCode,
  type ServiceCatalogueHalf,
  type ServiceRow,
  type ServiceTypeFilter,
} from "@/components/tenant/features/services/services-master.helpers";

type StatusFilter = "all" | "Active" | "Inactive";

/**
 * Names the half of the catalogue that failed to load, so a partial list is
 * never presented as the whole one. Most often a role without
 * `tenant:procedure.catalog:read`.
 */
function unavailableHalvesMessage(halves: ServiceCatalogueHalf[]): string {
  const labels = halves.map((half) =>
    half === "procedure" ? "procedures" : "consultation services",
  );
  return `Could not load ${labels.join(" or ")}. This list is incomplete — you may not have access to that part of the catalogue.`;
}

/**
 * The Services Catalogue: the one place a clinic maintains what it sells.
 *
 * Master–detail rather than a table, because a service is not a row of six
 * values any more — it decides a calendar colour, who may perform it, what it
 * pays out, whether a patient may book it online and how it is taxed. Those are
 * read together, so the list stays on the left and the whole record opens
 * beside it.
 *
 * Consultation services and procedures are still separate stores. They are
 * merged here because reception picks from one list when booking, and the
 * editor drives both — a procedure's clinical half (consent, anesthesia,
 * equipment, sessions) stays behind the link to its full editor.
 */
export function ServicesMastersPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  // The header's branch: the catalogue lists what that branch offers and is
  // reloaded when the branch is switched.
  const activeBranchId = activeBranch?.id ?? null;
  const { permissionSlugs, permissionsLoading } = useAuth();

  const canManageServices =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:medical-masters.services:update");
  const canCreateServices =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:medical-masters.services:create");
  const canDeleteServices =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:medical-masters.services:delete");
  const canManageProcedures =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:procedure.catalog:update");
  // A new procedure is a POST /procedures/catalog, guarded by create.
  const canCreateProcedures =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:procedure.catalog:create");

  const [rows, setRows] = useState<ServiceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [truncated, setTruncated] = useState(false);
  const [unavailableHalves, setUnavailableHalves] = useState<
    ServiceCatalogueHalf[]
  >([]);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<ServiceTypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ServiceCatalogueDraft | null>(null);
  // The procedure exactly as loaded: its endpoint replaces the whole record, so
  // the clinical half this screen never shows is sent back untouched.
  const [procedureDetail, setProcedureDetail] =
    useState<ProcedureCatalogDetail | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ServiceRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const result = await loadAllServiceRows(activeBranchId);
      setRows(result.rows);
      setTruncated(result.truncated);
      setUnavailableHalves(result.unavailableHalves);
      return result.rows;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load services",
      );
      return [];
    } finally {
      setLoading(false);
    }
  }, [activeBranchId]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  // Branches, departments and staff feed the chips and pickers. Each is
  // swallowed on failure: a role that cannot list staff should still be able to
  // price a service rather than meet an error screen.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const [branchOptions, departmentOptions, staffOptions] =
        await Promise.all([
          branchesService.getBranchOptions().catch(() => [] as BranchOption[]),
          departmentsService
            .getDepartmentOptions()
            .catch(() => [] as DepartmentOption[]),
          usersService
            .getUsers({ status: "active" }, { pageSize: 200 })
            .then((response) =>
              response.data.map((user) => ({
                id: user.id,
                name:
                  [user.profile?.firstName, user.profile?.lastName]
                    .filter(Boolean)
                    .join(" ") || user.email,
                subtitle: user.role?.name ?? null,
              })),
            )
            .catch(() => [] as StaffOption[]),
        ]);

      if (cancelled) {
        return;
      }
      setBranches(branchOptions.filter((branch) => branch.isActive !== false));
      setDepartments(
        departmentOptions.filter((option) => option.isActive !== false),
      );
      setStaff(staffOptions);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (typeFilter !== "all" && row.type !== typeFilter) {
        return false;
      }
      if (statusFilter === "Active" && !row.isActive) {
        return false;
      }
      if (statusFilter === "Inactive" && row.isActive) {
        return false;
      }
      if (!term) {
        return true;
      }
      return (
        row.name.toLowerCase().includes(term) ||
        row.code.toLowerCase().includes(term) ||
        (row.subType ?? "").toLowerCase().includes(term) ||
        (row.departmentName ?? "").toLowerCase().includes(term)
      );
    });
  }, [rows, search, statusFilter, typeFilter]);

  const selectedRow = useMemo(
    () => rows.find((row) => row.id === selectedId) ?? null,
    [rows, selectedId],
  );

  // Computed once per load rather than per cell: three columns read from the
  // same summary, and branch names have to be resolved to produce it.
  const summaries = useMemo(() => {
    const byId: Record<string, ReturnType<typeof summarizeServiceRow>> = {};
    for (const row of rows) {
      byId[row.id] = summarizeServiceRow(row, branches);
    }
    return byId;
  }, [branches, rows]);

  const canEditRow = useCallback(
    (kind: ServiceKind) =>
      kind === "consultation" ? canManageServices : canManageProcedures,
    [canManageProcedures, canManageServices],
  );

  const isDirty = useMemo(() => {
    if (!draft) {
      return false;
    }
    // A service being created is "dirty" from the moment it is started: there
    // is nothing saved to compare it against.
    if (!selectedRow) {
      return true;
    }
    return JSON.stringify(draft) !== JSON.stringify(toDraft(selectedRow));
  }, [draft, selectedRow]);

  const selectRow = useCallback(
    async (row: ServiceRow) => {
      if (
        isDirty &&
        !window.confirm("Discard the unsaved changes on this service?")
      ) {
        return;
      }

      setSelectedId(row.id);
      setDraft(toDraft(row));
      setProcedureDetail(null);

      if (row.type === "procedure") {
        try {
          setProcedureDetail(
            await procedureCatalogService.getProcedureById(row.id),
          );
        } catch {
          // Left null; saving is blocked below rather than silently wiping the
          // clinical half of the record.
          setProcedureDetail(null);
        }
      }
    },
    [isDirty],
  );

  const closeEditor = useCallback(() => {
    if (
      isDirty &&
      !window.confirm("Discard the unsaved changes on this service?")
    ) {
      return;
    }
    setDraft(null);
    setSelectedId(null);
    setProcedureDetail(null);
  }, [isDirty]);

  const handleSave = useCallback(async () => {
    if (!draft) {
      return;
    }

    const invalid = validateDraft(draft);
    if (invalid) {
      toast.error(invalid.message);
      return;
    }

    if (draft.kind === "procedure" && draft.id && !procedureDetail) {
      toast.error(
        "This procedure's full record could not be loaded, so it cannot be saved from here.",
      );
      return;
    }

    setSaving(true);
    try {
      const saved = await saveDraft(draft, procedureDetail);
      toast.success(draft.id ? `${saved.name} saved` : `${saved.name} added`);
      const reloaded = await loadRows();
      const fresh = reloaded.find((row) => row.id === saved.id);
      if (fresh) {
        setSelectedId(fresh.id);
        setDraft(toDraft(fresh));
        setProcedureDetail(
          fresh.type === "procedure"
            ? await procedureCatalogService
                .getProcedureById(fresh.id)
                .catch(() => null)
            : null,
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save this service",
      );
    } finally {
      setSaving(false);
    }
  }, [draft, loadRows, procedureDetail]);

  /**
   * Starts a new service in the editor itself rather than in a cut-down dialog,
   * so a service is created through the same form it is later edited through —
   * colour, branches, staff, incentives and price are all set before the first
   * save instead of in a second pass.
   */
  const startNewService = useCallback(() => {
    if (
      isDirty &&
      !window.confirm("Discard the unsaved changes on this service?")
    ) {
      return;
    }

    const kind: ServiceKind = canCreateServices ? "consultation" : "procedure";

    setSelectedId(null);
    setProcedureDetail(null);
    setDraft({
      ...emptyServiceCatalogueSettings(),
      kind,
      id: null,
      // Consultation codes are allocated by the API; a procedure needs one up
      // front, so the next free PROC-### is suggested.
      code: kind === "procedure" ? nextProcedureCode(rows.map((r) => r.code)) : "",
      name: "",
      subType: kind === "procedure" ? "Minor" : "New Visit",
      departmentId: kind === "procedure" ? (departments[0]?.id ?? "") : "",
      description: "",
      durationValue: "30",
      durationUnit: "minutes",
      price: "0",
      gstPercent: "0",
      isActive: true,
      // Offered everywhere the clinic works unless told otherwise, which is
      // what a new service usually is.
      branchIds: branches.map((branch) => branch.id),
      calendarColor: SERVICE_COLOR_PALETTE[rows.length % SERVICE_COLOR_PALETTE.length],
      taxTreatment: "exempt",
    });
  }, [branches, canCreateServices, departments, isDirty, rows]);

  const handleDelete = useCallback(async () => {
    if (!pendingDelete) {
      return;
    }
    setDeleting(true);
    try {
      await consultationServicesService.deleteService(pendingDelete.id);
      toast.success(`${pendingDelete.name} removed`);
      if (selectedId === pendingDelete.id) {
        setSelectedId(null);
        setDraft(null);
      }
      setPendingDelete(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not remove the service",
      );
    } finally {
      setDeleting(false);
    }
  }, [loadRows, pendingDelete, selectedId]);

  const allowedKinds: ServiceKind[] = [
    ...(canCreateServices ? (["consultation"] as const) : []),
    ...(canCreateProcedures ? (["procedure"] as const) : []),
  ];

  /**
   * What the catalogue answers at a glance: what it is, how long it takes,
   * what the patient is billed, where it is offered and who can perform it.
   * Everything here is derived from fields the editor sets, so the list is the
   * shortest honest summary of the record rather than a name and a price.
   */
  const columns = useMemo<ColumnDef<ServiceRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Service",
        cell: ({ row }) => (
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className="mt-1 h-3.5 w-3.5 shrink-0 rounded-[5px]"
              style={{
                backgroundColor: resolveServiceColor(
                  row.original.calendarColor,
                  row.original.id,
                ),
              }}
              title="Calendar colour"
            />
            <div className="min-w-0">
              <p className="truncate text-sm text-gray-900 dark:text-white">
                {row.original.name}
              </p>
              <p className="truncate text-xs text-gray-500 dark:text-zinc-400">
                {row.original.code}
                {row.original.departmentName
                  ? ` · ${row.original.departmentName}`
                  : ""}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "type",
        header: "Category",
        cell: ({ row }) => (
          <div className="flex flex-col gap-1">
            {row.original.type === "consultation" ? (
              <Badge
                variant="outline"
                className="w-fit gap-1 text-[0.6875rem] border-sky-500/40 text-sky-600 dark:text-sky-400"
              >
                <Stethoscope className="h-3 w-3" />
                Consultation
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="w-fit gap-1 text-[0.6875rem] border-violet-500/40 text-violet-600 dark:text-violet-400"
              >
                <Syringe className="h-3 w-3" />
                Procedure
              </Badge>
            )}
            {row.original.subType ? (
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                {row.original.subType}
              </span>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "durationMinutes",
        header: "Duration",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-300">
            {formatDuration(row.original.durationMinutes)}
          </span>
        ),
      },
      {
        accessorKey: "price",
        header: "Price",
        cell: ({ row }) => {
          const summary = summaries[row.original.id];
          return (
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {formatRupees(row.original.price)}
              </p>
              {/* The billed total, where GST makes it differ from the price
                  that was typed in. */}
              {summary && summary.patientPays !== row.original.price ? (
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Patient pays {formatRupees(summary.patientPays)}
                </p>
              ) : null}
            </div>
          );
        },
      },
      {
        accessorKey: "gstPercent",
        header: "GST",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-600 dark:text-zinc-300">
              {summaries[row.original.id]?.gstLabel ??
                `${row.original.gstPercent}%`}
            </p>
            {row.original.sacCode ? (
              <p className="font-mono text-xs text-gray-400 dark:text-zinc-500">
                SAC {row.original.sacCode}
              </p>
            ) : row.original.taxTreatment === "taxable" ? (
              <p className="text-xs text-gray-400 dark:text-zinc-500">
                {row.original.priceIncludesGst ? "Incl. GST" : "+ GST"}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "availability",
        header: "Availability",
        cell: ({ row }) => (
          <div className="flex flex-col gap-1">
            <span className="flex items-center gap-1 text-xs text-gray-600 dark:text-zinc-300">
              <MapPin className="h-3 w-3 shrink-0 text-gray-400" />
              {summaries[row.original.id]?.availabilityLabel ?? "—"}
            </span>
            <Badge
              variant="outline"
              className={
                row.original.isOnlineBookable
                  ? "w-fit text-[0.6875rem] border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                  : "w-fit text-[0.6875rem] border-gray-400/40 text-gray-500 dark:text-zinc-400"
              }
            >
              {row.original.isOnlineBookable ? "Online" : "Clinic only"}
            </Badge>
          </div>
        ),
      },
      {
        id: "team",
        header: "Team",
        cell: ({ row }) => (
          <div>
            <span className="flex items-center gap-1 text-xs text-gray-600 dark:text-zinc-300">
              <Users className="h-3 w-3 shrink-0 text-gray-400" />
              {summaries[row.original.id]?.teamLabel ?? "—"}
            </span>
            {row.original.supervisionRequired ? (
              <span className="text-xs text-amber-600 dark:text-amber-400">
                Doctor supervised
              </span>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "isActive",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={
              row.original.isActive
                ? "text-[0.6875rem] border-green-500/40 text-green-600 dark:text-green-400"
                : "text-[0.6875rem] border-gray-400/40 text-gray-500 dark:text-zinc-400"
            }
          >
            {row.original.isActive ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            {canEditRow(row.original.type) ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-gray-400"
                title="Edit service"
                onClick={(event) => {
                  event.stopPropagation();
                  void selectRow(row.original);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
              </Button>
            ) : null}
            {row.original.type === "consultation" && canDeleteServices ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-gray-400 hover:text-red-600"
                title="Remove service"
                onClick={(event) => {
                  event.stopPropagation();
                  setPendingDelete(row.original);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    [canDeleteServices, canEditRow, selectRow, summaries],
  );

  return (
    <>
      <PageHeader
        title="Services Catalogue"
        breadcrumbs={[{ label: "Medical Masters" }, { label: "Services" }]}
        actions={[
          ...(allowedKinds.length > 0
            ? [
                {
                  label: "Add service",
                  icon: Plus,
                  onClick: startNewService,
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => {
          void loadRows();
        }}
        isReloading={loading}
      />

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <p className="mb-4 text-xs text-gray-500 dark:text-zinc-400">
          Master list of consultations and procedures — drives calendar colours,
          staff routing, incentives, online booking and GST billing.
        </p>

        {/* Two views on one screen: the catalogue, and the service being
            worked on. Never both at once — a service carries six sections of
            settings, and squeezing them beside the list left neither readable. */}
        {!draft ? (
          <>
            <div className="mb-4 flex flex-col gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 md:flex-row md:items-center dark:border-zinc-800 dark:bg-black">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search by service name, code or type..."
                  className="h-9 pl-9 text-sm"
                />
              </div>
              <Select
                value={typeFilter}
                onValueChange={(value) =>
                  setTypeFilter(value as ServiceTypeFilter)
                }
              >
                <SelectTrigger className="h-9 w-full text-sm md:w-[170px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All categories</SelectItem>
                  <SelectItem value="consultation">Consultation</SelectItem>
                  <SelectItem value="procedure">Procedure</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={statusFilter}
                onValueChange={(value) =>
                  setStatusFilter(value as StatusFilter)
                }
              >
                <SelectTrigger className="h-9 w-full text-sm md:w-[150px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All status</SelectItem>
                  <SelectItem value="Active">Active</SelectItem>
                  <SelectItem value="Inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <DataTable
              columns={columns}
              data={filteredRows}
              loading={loading}
              loadingText="Loading services..."
              onRowClick={(row) => void selectRow(row)}
              footerContent={
                <div className="text-sm text-gray-600 dark:text-zinc-400">
                  Showing {filteredRows.length} of {rows.length} services
                </div>
              }
            />

            {unavailableHalves.length > 0 ? (
              <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
                {unavailableHalvesMessage(unavailableHalves)}
              </p>
            ) : null}

            {truncated ? (
              <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
                Showing the first 500 procedures. Narrow the search to reach the
                rest.
              </p>
            ) : null}
          </>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={closeEditor}
              >
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                All services
              </Button>
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-[5px]"
                style={{
                  backgroundColor: resolveServiceColor(
                    draft.calendarColor,
                    draft.id ?? draft.name,
                  ),
                }}
              />
              <span
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {draft.id
                  ? draft.name || "Untitled service"
                  : "New service"}
              </span>
              {selectedRow?.type === "consultation" && canDeleteServices ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto h-8 text-xs text-red-600 hover:text-red-700"
                  onClick={() => setPendingDelete(selectedRow)}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  Remove service
                </Button>
              ) : null}
            </div>

            <ServiceCatalogueEditor
              draft={draft}
              onChange={(patch) =>
                setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
              }
              branches={branches}
              staff={staff}
              departments={departments}
              allowedKinds={allowedKinds}
              suggestProcedureCode={() =>
                nextProcedureCode(rows.map((row) => row.code))
              }
              canEdit={
                // A new service is a create; an existing one an update.
                selectedRow
                  ? canEditRow(draft.kind)
                  : allowedKinds.includes(draft.kind)
              }
              saving={saving}
              isDirty={isDirty}
              statusLabel={
                selectedRow
                  ? `${selectedRow.code} · ${formatDuration(
                      toDurationMinutes(draft.durationValue, draft.durationUnit),
                    )}`
                  : null
              }
              onSave={() => void handleSave()}
              onDiscard={() => {
                // Cancelling a new service closes the editor; discarding an
                // edit puts the saved values back.
                if (selectedRow) {
                  setDraft(toDraft(selectedRow));
                } else {
                  setDraft(null);
                }
              }}
              onClose={closeEditor}
              onOpenFullProcedureEditor={
                draft.kind === "procedure" && draft.id
                  ? () => navigateTo(`/procedures/catalog/${draft.id}/edit`)
                  : undefined
              }
            />
          </>
        )}
      </div>

      <AlertDialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDelete(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this service?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.name} will stop being offered when booking.
              Appointments that already carry it keep their own copy of the name
              and price.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
              disabled={deleting}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              {deleting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : null}
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

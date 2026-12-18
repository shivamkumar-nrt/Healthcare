"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  BedDouble,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  DoorClosed,
  ExternalLink,
  LayoutGrid,
  List,
  Loader2,
  LogOut,
  Search,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  User,
  UserPlus,
  Wrench,
  X,
} from "lucide-react";
import { IsolationBadges } from "./InfectionPanel";
import { PRECAUTION_GUIDANCE, isolationText, precautionClass } from "./infection.helpers";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { SHEET_BRAND_HEADER_CHIP_CLASS } from "@/components/ui/sheet-styles";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  calculateAdmissionStayDays,
  ipdAdmissionsService,
  type AdmissionResponseDto,
  type IpdBedBoardItem,
  type IpdBedStatus,
} from "@/services/ipd-admissions.service";
import { NewAdmissionModal } from "./NewAdmissionPage";
import { AdmissionSuccessDialog } from "./AdmissionSuccessDialog";
import {
  BED_STATUS_META,
  BED_STATUS_ORDER,
  countByStatus,
  distinct,
  filterBeds,
  formatRupees,
  groupBedsByLocation,
  occupancyPercent,
  sinceLabel,
  type StatusCounts,
} from "./beds/bed-board.helpers";
import { ReserveBedDialog } from "./beds/ReserveBedDialog";
import { TransferBedDialog, type TransferTarget } from "./beds/TransferBedDialog";
import {
  DischargeAdmissionDialog,
  type DischargeTarget,
} from "./beds/DischargeAdmissionDialog";
import { useCanOpenTenantPath } from "./SetupRequiredNotice";
import { IPD_SETUP_LINKS, setupFallbackText } from "./setup-links";

const REFRESH_MS = 60_000;
const VIEW_KEY = "ipd.beds.view";

type ViewMode = "board" | "list";

function readView(): ViewMode {
  try {
    return window.localStorage.getItem(VIEW_KEY) === "list" ? "list" : "board";
  } catch {
    return "board";
  }
}

export function BedManagementPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  const canSetUpBeds = useCanOpenTenantPath(IPD_SETUP_LINKS.hospitalInfrastructure.path);
  const { openPatientDetail } = usePatientDetailModal();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const can = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  const canAdmit = can("tenant:ipd.admission:create");
  const canAllocate = can("tenant:ipd.bed:allocation");
  const canHousekeep = can("tenant:ipd.bed:occupancy");
  const canTransfer = can("tenant:ipd.admission:transfer");
  const canDischarge = can("tenant:ipd.admission:discharge");

  const [beds, setBeds] = useState<IpdBedBoardItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [buildingId, setBuildingId] = useState<string>("");
  const [floorId, setFloorId] = useState<string>("all");
  const [wardId, setWardId] = useState<string>("all");
  const [category, setCategory] = useState<string | null>(null);
  const [status, setStatus] = useState<IpdBedStatus | null>(null);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<ViewMode>("board");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [admitBedId, setAdmitBedId] = useState<string | null>(null);
  const [admitted, setAdmitted] = useState<AdmissionResponseDto | null>(null);
  const [reserveBedId, setReserveBedId] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState<TransferTarget | null>(null);
  const [dischargeTarget, setDischargeTarget] = useState<DischargeTarget | null>(null);
  const [serviceBedId, setServiceBedId] = useState<string | null>(null);
  const [serviceReason, setServiceReason] = useState("");
  const [busyBedId, setBusyBedId] = useState<string | null>(null);

  useEffect(() => setView(readView()), []);
  const changeView = (next: ViewMode) => {
    setView(next);
    try {
      window.localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Remembering the view is only a convenience.
    }
  };

  const load = useCallback(
    async (mode: "initial" | "refresh" | "silent" = "initial") => {
      if (mode === "initial") setIsLoading(true);
      if (mode === "refresh") setIsRefreshing(true);
      try {
        const data = await ipdAdmissionsService.getBedBoard(
          activeBranch?.id ? { branchId: activeBranch.id } : {},
        );
        setBeds(data);
        setLoadError(null);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to load beds";
        setLoadError(message);
        if (mode !== "silent") toast.error(message);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [activeBranch?.id],
  );

  useEffect(() => {
    void load("initial");
  }, [load]);

  // Keep the board current while it is on screen.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void load("silent");
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  const buildings = useMemo(
    () =>
      distinct(beds, (bed) => bed.buildingId).map((id) => {
        const inBuilding = beds.filter((bed) => bed.buildingId === id);
        return { id, name: inBuilding[0].buildingName, counts: countByStatus(inBuilding) };
      }),
    [beds],
  );

  // Default to the first building; drop a building that no longer exists.
  useEffect(() => {
    if (buildings.length === 0) return;
    if (!buildings.some((b) => b.id === buildingId)) {
      setBuildingId(buildings[0].id);
      setFloorId("all");
      setWardId("all");
    }
  }, [buildings, buildingId]);

  const buildingBeds = useMemo(
    () => beds.filter((bed) => bed.buildingId === buildingId),
    [beds, buildingId],
  );
  const floorOptions = useMemo(() => groupBedsByLocation(buildingBeds), [buildingBeds]);
  const wardOptions = useMemo(
    () =>
      floorOptions
        .filter((floor) => floorId === "all" || floor.floorId === floorId)
        .flatMap((floor) => floor.wards.map((ward) => ({ ...ward, floorName: floor.floorName }))),
    [floorOptions, floorId],
  );
  const categories = useMemo(() => distinct(buildingBeds, (bed) => bed.category).sort(), [buildingBeds]);

  const visibleBeds = useMemo(
    () =>
      filterBeds(buildingBeds, {
        floorId: floorId === "all" ? null : floorId,
        wardId: wardId === "all" ? null : wardId,
        category,
        status,
        search,
      }),
    [buildingBeds, floorId, wardId, category, status, search],
  );
  // Counts follow location filters but not the status filter, so the status
  // cards still show the whole picture while one of them is picked.
  const scopeCounts = useMemo(
    () =>
      countByStatus(
        filterBeds(buildingBeds, {
          floorId: floorId === "all" ? null : floorId,
          wardId: wardId === "all" ? null : wardId,
          category,
          search,
        }),
      ),
    [buildingBeds, floorId, wardId, category, search],
  );
  const grouped = useMemo(() => groupBedsByLocation(visibleBeds), [visibleBeds]);

  const selected = beds.find((bed) => bed.id === selectedId) ?? null;
  const reserveBed = beds.find((bed) => bed.id === reserveBedId) ?? null;
  const serviceBed = beds.find((bed) => bed.id === serviceBedId) ?? null;
  const filtersActive =
    floorId !== "all" || wardId !== "all" || !!category || !!status || !!search.trim();

  const clearFilters = () => {
    setFloorId("all");
    setWardId("all");
    setCategory(null);
    setStatus(null);
    setSearch("");
  };

  const runBedAction = async (bedId: string, action: () => Promise<unknown>, success: string) => {
    setBusyBedId(bedId);
    try {
      await action();
      toast.success(success);
      await load("silent");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action failed");
    } finally {
      setBusyBedId(null);
    }
  };

  const cancelReservation = async (bed: IpdBedBoardItem) => {
    const confirmed = await confirmAction({
      title: `Cancel the reservation on bed ${bed.bedNumber}?`,
      description: `The bed is no longer held for ${bed.reservedForPatientName ?? "the patient"} and becomes available for other admissions.`,
      confirmLabel: "Cancel reservation",
      cancelLabel: "Keep reservation",
    });
    if (!confirmed) return;
    await runBedAction(
      bed.id,
      () => ipdAdmissionsService.cancelReservation(bed.id),
      `Reservation on ${bed.bedNumber} cancelled`,
    );
  };

  const openTransfer = (bed: IpdBedBoardItem) => {
    if (!bed.occupant) return;
    setTransferTarget({
      admissionId: bed.occupant.admissionId,
      admissionNumber: bed.occupant.admissionNumber,
      patientId: bed.occupant.patientId,
      patientName: bed.occupant.patientName,
      branchId: bed.branchId,
      bedId: bed.id,
      currentBedLabel: `${bed.wardName} / ${bed.bedNumber}`,
      currentRatePerDay: bed.ratePerDay,
    });
  };
  const openDischarge = (bed: IpdBedBoardItem) => {
    if (!bed.occupant) return;
    setDischargeTarget({
      admissionId: bed.occupant.admissionId,
      admissionNumber: bed.occupant.admissionNumber,
      patientName: bed.occupant.patientName,
      bedLabel: `${bed.wardName} / ${bed.bedNumber}`,
    });
  };

  return (
    <>
      <PageHeader
        title="Bed Management"
        breadcrumbs={[{ label: "IPD" }, { label: "Bed Management" }]}
        actions={
          canAdmit
            ? [
                {
                  label: "New Admission",
                  icon: UserPlus,
                  onClick: () => setAdmitBedId(""),
                  variant: "primary",
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => void load("refresh")}
        isReloading={isRefreshing}
        reloadTooltip="Refresh beds"
      />

      <div className={`space-y-4 px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-24 text-sm text-gray-500 dark:text-zinc-400">
            <Loader2 className="h-5 w-5 animate-spin" /> Loading beds...
          </div>
        ) : beds.length === 0 ? (
          <EmptyState
            error={loadError}
            onSetup={canSetUpBeds ? () => navigateTo(IPD_SETUP_LINKS.hospitalInfrastructure.path) : undefined}
          />
        ) : (
          <>
            {/* Buildings */}
            {buildings.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {buildings.map((building) => {
                  const active = building.id === buildingId;
                  return (
                    <button
                      key={building.id}
                      type="button"
                      onClick={() => {
                        setBuildingId(building.id);
                        setFloorId("all");
                        setWardId("all");
                      }}
                      className={`flex shrink-0 items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-all ${
                        active
                          ? "border-transparent text-white"
                          : "border-gray-200 bg-white hover:border-gray-400 dark:border-zinc-800 dark:bg-black"
                      }`}
                      style={active ? { backgroundColor: "var(--brand-primary)" } : undefined}
                    >
                      <Building2 className={`h-4 w-4 ${active ? "" : "text-gray-400"}`} />
                      <div>
                        <div className={`text-sm ${active ? "" : "text-gray-900 dark:text-white"}`} style={{ fontWeight: 600 }}>
                          {building.name}
                        </div>
                        <div className={`text-[0.6875rem] ${active ? "text-white/80" : "text-gray-500 dark:text-zinc-400"}`}>
                          {building.counts.Vacant} free of {building.counts.total} · {occupancyPercent(building.counts)}% occupied
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Status cards double as the status filter */}
            <StatusStrip counts={scopeCounts} active={status} onPick={setStatus} />

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-black">
              <div className="relative min-w-55 flex-1">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
                <Input
                  className="h-9 pl-8"
                  placeholder="Search bed, room, ward or patient"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <Select
                value={floorId}
                onValueChange={(value) => {
                  setFloorId(value);
                  setWardId("all");
                }}
              >
                <SelectTrigger className="h-9 w-40">
                  <SelectValue placeholder="Floor" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All floors</SelectItem>
                  {floorOptions.map((floor) => (
                    <SelectItem key={floor.floorId} value={floor.floorId}>
                      {floor.floorName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={wardId} onValueChange={setWardId}>
                <SelectTrigger className="h-9 w-50">
                  <SelectValue placeholder="Ward" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All wards</SelectItem>
                  {wardOptions.map((ward) => (
                    <SelectItem key={ward.wardId} value={ward.wardId}>
                      {ward.wardName} · {ward.floorName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {categories.length > 1 && (
                <Select value={category ?? "all"} onValueChange={(v) => setCategory(v === "all" ? null : v)}>
                  <SelectTrigger className="h-9 w-40">
                    <SelectValue placeholder="Bed type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All bed types</SelectItem>
                    {categories.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {filtersActive && (
                <Button variant="ghost" size="sm" onClick={clearFilters} className="h-9 text-xs">
                  <X className="mr-1 h-3.5 w-3.5" /> Clear
                </Button>
              )}
              <div className="ml-auto flex rounded-md border border-gray-200 p-0.5 dark:border-zinc-800">
                {(["board", "list"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => changeView(mode)}
                    className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs ${
                      view === mode
                        ? "bg-gray-100 text-gray-900 dark:bg-zinc-800 dark:text-white"
                        : "text-gray-500 dark:text-zinc-400"
                    }`}
                    style={view === mode ? { fontWeight: 600 } : undefined}
                  >
                    {mode === "board" ? <LayoutGrid className="h-3.5 w-3.5" /> : <List className="h-3.5 w-3.5" />}
                    {mode === "board" ? "Board" : "List"}
                  </button>
                ))}
              </div>
            </div>

            {visibleBeds.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-300 py-16 text-center text-sm text-gray-500 dark:border-zinc-700 dark:text-zinc-400">
                No beds match these filters.
                <button type="button" onClick={clearFilters} className="ml-1 underline">
                  Clear filters
                </button>
              </div>
            ) : view === "board" ? (
              <div className="space-y-6">
                {grouped.map((floor) => (
                  <section key={floor.floorId}>
                    <div className="mb-2 flex items-baseline gap-2">
                      <h2 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                        {floor.floorName}
                      </h2>
                      <span className="text-xs text-gray-500 dark:text-zinc-400">
                        {floor.counts.Vacant} free · {floor.counts.Occupied} occupied · {floor.counts.total} beds
                      </span>
                    </div>
                    <div className="grid gap-3 xl:grid-cols-2">
                      {floor.wards.map((ward) => (
                        <WardCard
                          key={ward.wardId}
                          ward={ward}
                          selectedId={selectedId}
                          onSelect={setSelectedId}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <BedList beds={visibleBeds} onSelect={setSelectedId} />
            )}
            <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
              Updates every minute. Beds, rooms, wards and rates are set up under{" "}
              {canSetUpBeds ? (
                <button
                  type="button"
                  className="underline"
                  onClick={() => navigateTo(IPD_SETUP_LINKS.hospitalInfrastructure.path)}
                >
                  Hospital Infrastructure
                </button>
              ) : (
                "Hospital Infrastructure"
              )}
              .
            </p>
          </>
        )}
      </div>

      {/* Bed details */}
      <Sheet open={!!selected} onOpenChange={(open) => !open && setSelectedId(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          {selected && (
            <BedDetails
              bed={selected}
              busy={busyBedId === selected.id}
              permissions={{ canAdmit, canAllocate, canHousekeep, canTransfer, canDischarge }}
              onAdmit={() => {
                setAdmitBedId(selected.id);
                setSelectedId(null);
              }}
              onReserve={() => setReserveBedId(selected.id)}
              onCancelReservation={() => void cancelReservation(selected)}
              onMarkCleaned={() =>
                runBedAction(
                  selected.id,
                  () => ipdAdmissionsService.updateBedStatus(selected.id, { status: "Vacant" }),
                  `${selected.bedNumber} is clean and available`,
                )
              }
              onOutOfService={() => {
                setServiceReason("");
                setServiceBedId(selected.id);
              }}
              onBackInService={() =>
                runBedAction(
                  selected.id,
                  () => ipdAdmissionsService.updateBedStatus(selected.id, { status: "Vacant" }),
                  `${selected.bedNumber} is back in service`,
                )
              }
              onTransfer={() => openTransfer(selected)}
              onDischarge={() => openDischarge(selected)}
              onViewAdmission={() =>
                selected.occupant && navigateTo(`/ipd/admissions/${selected.occupant.admissionId}`)
              }
              onViewPatient={() =>
                selected.occupant &&
                openPatientDetail(selected.occupant.patientId, selected.occupant.patientName)
              }
            />
          )}
        </SheetContent>
      </Sheet>

      {/* Admit (optionally onto a chosen bed) */}
      <Dialog open={admitBedId !== null} onOpenChange={(open) => !open && setAdmitBedId(null)}>
        <DialogContent
          showCloseButton={false}
          className="flex h-[92dvh] w-[min(1280px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
          // A half-filled admission is only closed through its own Cancel / X,
          // which asks before discarding.
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
        >
          <DialogTitle className="sr-only">New Admission</DialogTitle>
          <DialogDescription className="sr-only">
            Admit a patient and assign a bed.
          </DialogDescription>
          {admitBedId !== null ? (
            <NewAdmissionModal
              initialBedId={admitBedId || undefined}
              onClose={() => setAdmitBedId(null)}
              onAdmitted={(result) => {
                setAdmitBedId(null);
                setAdmitted(result);
                void load("silent");
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <AdmissionSuccessDialog admission={admitted} closeLabel="Done" onClose={() => setAdmitted(null)} />

      <ReserveBedDialog
        bed={reserveBed}
        onClose={() => setReserveBedId(null)}
        onReserved={() => {
          setReserveBedId(null);
          void load("silent");
        }}
      />
      <TransferBedDialog
        target={transferTarget}
        onClose={() => setTransferTarget(null)}
        onTransferred={(result) => {
          setTransferTarget(null);
          setSelectedId(result.bedId);
          void load("silent");
        }}
      />
      <DischargeAdmissionDialog
        target={dischargeTarget}
        onClose={() => setDischargeTarget(null)}
        onDischarged={() => {
          setDischargeTarget(null);
          void load("silent");
        }}
      />

      {/* Take out of service */}
      <Dialog open={!!serviceBed} onOpenChange={(open) => !open && setServiceBedId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Take bed {serviceBed?.bedNumber} out of service</DialogTitle>
            <DialogDescription>
              It can&apos;t be allotted until it is put back in service.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label className="mb-1.5 block text-xs">
              Reason <span className="text-red-500">*</span>
            </Label>
            <Textarea
              rows={2}
              maxLength={500}
              autoFocus
              value={serviceReason}
              onChange={(e) => setServiceReason(e.target.value)}
              placeholder="e.g. Broken side rail, oxygen point not working"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setServiceBedId(null)}>
              Cancel
            </Button>
            <Button
              disabled={serviceReason.trim().length < 3 || busyBedId === serviceBed?.id}
              style={{ backgroundColor: "var(--brand-primary)" }}
              className="text-white"
              onClick={() => {
                if (!serviceBed) return;
                const bed = serviceBed;
                setServiceBedId(null);
                void runBedAction(
                  bed.id,
                  () =>
                    ipdAdmissionsService.updateBedStatus(bed.id, {
                      status: "Out of Service",
                      note: serviceReason.trim(),
                    }),
                  `${bed.bedNumber} taken out of service`,
                );
              }}
            >
              Take out of service
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

function EmptyState({ error, onSetup }: { error: string | null; onSetup?: () => void }) {
  return (
    <div className="rounded-lg border border-dashed border-gray-300 px-6 py-16 text-center dark:border-zinc-700">
      <BedDouble className="mx-auto mb-3 h-10 w-10 text-gray-300 dark:text-zinc-600" />
      <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
        {error ? "Beds could not be loaded" : "No beds set up for this branch"}
      </h3>
      <p className="mx-auto mt-1 max-w-md text-xs text-gray-500 dark:text-zinc-400">
        {error ??
          "IPD uses the beds from Hospital Infrastructure. Add a building, its floors and wards (with a daily rate), then rooms and beds, and they appear here."}
      </p>
      {!error && onSetup ? (
        <Button className="mt-4 text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={onSetup}>
          Set up Hospital Infrastructure
        </Button>
      ) : null}
      {!error && !onSetup ? (
        <p className="mt-3 text-xs text-gray-500 dark:text-zinc-400">
          {setupFallbackText(IPD_SETUP_LINKS.hospitalInfrastructure)}
        </p>
      ) : null}
    </div>
  );
}

function StatusStrip({
  counts,
  active,
  onPick,
}: {
  counts: StatusCounts;
  active: IpdBedStatus | null;
  onPick: (status: IpdBedStatus | null) => void;
}) {
  const percent = occupancyPercent(counts);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-7">
      <button
        type="button"
        onClick={() => onPick(null)}
        className={`rounded-lg border bg-white px-3 py-2.5 text-left dark:bg-black ${
          active === null ? "border-gray-900 dark:border-zinc-300" : "border-gray-200 dark:border-zinc-800"
        }`}
      >
        <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">All beds</div>
        <div className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
          {counts.total}
        </div>
      </button>
      {BED_STATUS_ORDER.map((value) => {
        const meta = BED_STATUS_META[value];
        const isActive = active === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => onPick(isActive ? null : value)}
            className={`rounded-lg border bg-white px-3 py-2.5 text-left transition-colors dark:bg-black ${
              isActive ? "border-gray-900 dark:border-zinc-300" : "border-gray-200 hover:border-gray-400 dark:border-zinc-800"
            }`}
          >
            <div className="flex items-center gap-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
              <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
              {meta.label}
            </div>
            <div className={`text-xl ${meta.text}`} style={{ fontWeight: 700 }}>
              {counts[value]}
            </div>
          </button>
        );
      })}
      <div className="rounded-lg border border-gray-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-black">
        <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">Occupancy</div>
        <div className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
          {percent}%
        </div>
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-zinc-800">
          <div className="h-full rounded-full bg-rose-500" style={{ width: `${percent}%` }} />
        </div>
      </div>
    </div>
  );
}

function WardCard({
  ward,
  selectedId,
  onSelect,
}: {
  ward: ReturnType<typeof groupBedsByLocation<IpdBedBoardItem>>[number]["wards"][number];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const percent = occupancyPercent(ward.counts);
  return (
    <div className="rounded-xl border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-4 py-3 dark:border-zinc-900">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              {ward.wardName}
            </h3>
            {ward.wardType && (
              <span className="rounded bg-gray-100 px-1.5 py-px text-[0.625rem] text-gray-600 dark:bg-zinc-900 dark:text-zinc-400">
                {ward.wardType}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            {ward.counts.Vacant} free · {ward.counts.Occupied} occupied
            {ward.counts.Reserved ? ` · ${ward.counts.Reserved} reserved` : ""}
            {ward.counts["Under Cleaning"] ? ` · ${ward.counts["Under Cleaning"]} cleaning` : ""}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
            {formatRupees(ward.ratePerDay)}
            <span className="text-[0.6875rem] text-gray-500" style={{ fontWeight: 400 }}>/day</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5">
            <div className="h-1.5 w-20 overflow-hidden rounded-full bg-gray-100 dark:bg-zinc-800">
              <div className="h-full rounded-full bg-rose-500" style={{ width: `${percent}%` }} />
            </div>
            <span className="text-[0.625rem] text-gray-500">{percent}%</span>
          </div>
        </div>
      </div>
      <div className="space-y-3 p-3">
        {ward.rooms.map((room) => (
          <div key={room.roomId}>
            <div className="mb-1.5 flex items-center gap-1.5 text-[0.6875rem] text-gray-600 dark:text-zinc-400" style={{ fontWeight: 600 }}>
              <DoorClosed className="h-3.5 w-3.5" />
              {room.roomName}
              {room.isPrivate && (
                <span className="rounded bg-violet-500/10 px-1.5 py-px text-[0.5625rem] text-violet-700 dark:text-violet-300">
                  Private room
                </span>
              )}
            </div>
            <div className={`grid gap-2 ${room.isPrivate ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2 sm:grid-cols-3 md:grid-cols-4"}`}>
              {room.beds.map((bed) => (
                <BedTile key={bed.id} bed={bed} selected={bed.id === selectedId} onClick={() => onSelect(bed.id)} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function BedTile({
  bed,
  selected,
  onClick,
}: {
  bed: IpdBedBoardItem;
  selected: boolean;
  onClick: () => void;
}) {
  const meta = BED_STATUS_META[bed.status];
  const since = sinceLabel(bed.statusChangedAt);
  let detail: string | null = null;
  if (bed.status === "Occupied" && bed.occupant) {
    detail = `Day ${calculateAdmissionStayDays(bed.occupant.admittedOn)}`;
  } else if (bed.status === "Reserved") {
    detail = bed.reservedForPatientName ? `For ${bed.reservedForPatientName}` : "Reserved";
  } else if (bed.status === "Under Cleaning") {
    detail = since ? `Cleaning · ${since}` : "Cleaning";
  } else if (bed.status === "Out of Service") {
    detail = bed.statusNote ?? "Maintenance";
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-lg border p-2 text-left transition-all hover:shadow-sm ${meta.tile} ${
        selected ? "ring-2 ring-offset-1 dark:ring-offset-black" : ""
      }`}
      style={selected ? { ["--tw-ring-color" as string]: "var(--brand-primary)" } : undefined}
    >
      <div className="flex items-center justify-between gap-1">
        <span className={`flex items-center gap-1 text-xs ${meta.text}`} style={{ fontWeight: 700 }}>
          <BedDouble className="h-3.5 w-3.5" />
          {bed.bedNumber}
        </span>
        <span className={`text-[0.5625rem] ${meta.text}`} style={{ fontWeight: 600 }}>
          {meta.label}
        </span>
      </div>
      <div className="mt-1 truncate text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
        {bed.occupant?.patientName ?? bed.category}
      </div>
      <div className="truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">
        {detail ?? (bed.features.length ? bed.features.join(", ") : "Ready to allot")}
      </div>
      {bed.occupant?.isMlc || bed.occupant?.isolation?.length ? (
        <div className="mt-1 flex flex-wrap gap-0.5">
          {bed.occupant?.isMlc && (
            <span className="inline-block rounded bg-rose-600 px-1 text-[0.5625rem] text-white">MLC</span>
          )}
          {/* BRD 6.18: isolation precautions in force, so staff gown up before going in. */}
          {bed.occupant?.isolation?.map((p) => (
            <span
              key={p}
              title={`${p} precautions: ${PRECAUTION_GUIDANCE[p as keyof typeof PRECAUTION_GUIDANCE] ?? ""}`}
              className={`inline-block rounded border px-1 text-[0.5625rem] ${precautionClass(p)}`}
            >
              {p}
            </span>
          ))}
        </div>
      ) : null}
    </button>
  );
}

function BedList({ beds, onSelect }: { beds: IpdBedBoardItem[]; onSelect: (id: string) => void }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Bed</th>
            <th className="px-3 py-2 text-left font-medium">Room</th>
            <th className="px-3 py-2 text-left font-medium">Ward</th>
            <th className="px-3 py-2 text-left font-medium">Floor</th>
            <th className="px-3 py-2 text-left font-medium">Status</th>
            <th className="px-3 py-2 text-left font-medium">Patient / note</th>
            <th className="px-3 py-2 text-right font-medium">Rate/day</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-zinc-900">
          {beds.map((bed) => {
            const meta = BED_STATUS_META[bed.status];
            return (
              <tr
                key={bed.id}
                onClick={() => onSelect(bed.id)}
                className="cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900"
              >
                <td className="px-3 py-2 text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {bed.bedNumber}
                  <span className="ml-1.5 text-xs text-gray-500" style={{ fontWeight: 400 }}>{bed.category}</span>
                </td>
                <td className="px-3 py-2 text-gray-700 dark:text-zinc-300">{bed.roomName}</td>
                <td className="px-3 py-2 text-gray-700 dark:text-zinc-300">{bed.wardName}</td>
                <td className="px-3 py-2 text-gray-500 dark:text-zinc-400">{bed.floorName}</td>
                <td className="px-3 py-2">
                  <span className={`rounded-full border px-2 py-0.5 text-[0.6875rem] ${meta.badge}`}>{meta.label}</span>
                </td>
                <td className="max-w-60 truncate px-3 py-2 text-gray-700 dark:text-zinc-300">
                  {bed.occupant
                    ? `${bed.occupant.patientName} · ${bed.occupant.admissionNumber}${
                        isolationText(bed.occupant.isolation) ? ` · ${isolationText(bed.occupant.isolation)} isolation` : ""
                      }`
                    : bed.status === "Reserved"
                      ? `For ${bed.reservedForPatientName ?? "a patient"}`
                      : (bed.statusNote ?? "-")}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right text-gray-700 dark:text-zinc-300">
                  {formatRupees(bed.ratePerDay)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function BedDetails({
  bed,
  busy,
  permissions,
  onAdmit,
  onReserve,
  onCancelReservation,
  onMarkCleaned,
  onOutOfService,
  onBackInService,
  onTransfer,
  onDischarge,
  onViewAdmission,
  onViewPatient,
}: {
  bed: IpdBedBoardItem;
  busy: boolean;
  permissions: {
    canAdmit: boolean;
    canAllocate: boolean;
    canHousekeep: boolean;
    canTransfer: boolean;
    canDischarge: boolean;
  };
  onAdmit: () => void;
  onReserve: () => void;
  onCancelReservation: () => void;
  onMarkCleaned: () => void;
  onOutOfService: () => void;
  onBackInService: () => void;
  onTransfer: () => void;
  onDischarge: () => void;
  onViewAdmission: () => void;
  onViewPatient: () => void;
}) {
  const meta = BED_STATUS_META[bed.status];
  const occupant = bed.occupant;
  const since = sinceLabel(bed.statusChangedAt);
  const row = (label: string, value: React.ReactNode) => (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <span className="text-gray-500 dark:text-zinc-400">{label}</span>
      <span className="text-right text-gray-900 dark:text-white">{value}</span>
    </div>
  );
  const action = (
    label: string,
    icon: React.ElementType,
    onClick: () => void,
    primary = false,
  ) => {
    const Icon = icon;
    return (
      <Button
        key={label}
        variant={primary ? "default" : "outline"}
        disabled={busy}
        onClick={onClick}
        className={`w-full justify-start ${primary ? "text-white" : ""}`}
        style={primary ? { backgroundColor: "var(--brand-primary)" } : undefined}
      >
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Icon className="mr-2 h-4 w-4" />}
        {label}
      </Button>
    );
  };

  const actions: React.ReactNode[] = [];
  if (bed.status === "Vacant") {
    if (permissions.canAdmit) actions.push(action("Admit a patient here", UserPlus, onAdmit, true));
    if (permissions.canAllocate) actions.push(action("Reserve for a patient", CalendarClock, onReserve));
    if (permissions.canHousekeep) actions.push(action("Take out of service", Wrench, onOutOfService));
  } else if (bed.status === "Reserved") {
    if (permissions.canAdmit)
      actions.push(action(`Admit ${bed.reservedForPatientName ?? "the patient"} here`, UserPlus, onAdmit, true));
    if (permissions.canAllocate) actions.push(action("Cancel reservation", X, onCancelReservation));
  } else if (bed.status === "Occupied") {
    if (occupant) actions.push(action("Open admission", ExternalLink, onViewAdmission));
    if (occupant) actions.push(action("Patient record", User, onViewPatient));
    if (occupant && permissions.canTransfer) actions.push(action("Transfer to another bed", ArrowLeftRight, onTransfer));
    if (occupant && permissions.canDischarge) actions.push(action("Discharge", LogOut, onDischarge));
  } else if (bed.status === "Under Cleaning") {
    if (permissions.canHousekeep) actions.push(action("Mark cleaned & available", Sparkles, onMarkCleaned, true));
    if (permissions.canHousekeep) actions.push(action("Take out of service", Wrench, onOutOfService));
  } else if (bed.status === "Out of Service") {
    if (permissions.canHousekeep) actions.push(action("Put back in service", CheckCircle2, onBackInService, true));
  }

  return (
    <>
      <SheetHeader variant="brand">
        <div className="flex items-center gap-2">
          <SheetTitle className="flex items-center gap-2">
            <BedDouble className="h-5 w-5" /> Bed {bed.bedNumber}
          </SheetTitle>
          <span className={`rounded-full border px-2 py-0.5 text-[0.6875rem] ${meta.text} ${SHEET_BRAND_HEADER_CHIP_CLASS}`}>
            {meta.label}
          </span>
        </div>
        <SheetDescription>
          {bed.roomName} · {bed.wardName} · {bed.floorName} · {bed.buildingName}
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-5 px-4 pb-6">
        <div className="divide-y divide-gray-100 dark:divide-zinc-900">
          {row("Bed type", bed.category)}
          {row("Rate", `${formatRupees(bed.ratePerDay)} / day`)}
          {row("Room", bed.roomBedCount <= 1 ? `${bed.roomName} (private)` : `${bed.roomName} (${bed.roomBedCount} beds)`)}
          {bed.features.length > 0 && row("Features", bed.features.join(", "))}
          {since && bed.status !== "Vacant" && row("In this status for", since)}
        </div>

        {occupant && (
          <div className="rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                {occupant.patientName}
              </span>
              {occupant.isMlc && (
                <span className="flex items-center gap-1 rounded bg-rose-600 px-1.5 text-[0.625rem] text-white">
                  <ShieldAlert className="h-3 w-3" /> MLC
                </span>
              )}
            </div>
            {occupant.isolation?.length ? (
              <div className="mb-1">
                <IsolationBadges precautions={occupant.isolation} />
              </div>
            ) : null}
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {[occupant.patientUhid && `UHID ${occupant.patientUhid}`, occupant.patientGender, occupant.patientAge !== null && `${occupant.patientAge} yrs`]
                .filter(Boolean)
                .join(" · ")}
            </div>
            <div className="mt-2 divide-y divide-gray-100 dark:divide-zinc-900">
              {row("Admission", occupant.admissionNumber)}
              {row(
                "Admitted",
                `${new Date(occupant.admittedOn).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })} · day ${calculateAdmissionStayDays(occupant.admittedOn)}`,
              )}
              {row("Doctor", <span className="flex items-center gap-1"><Stethoscope className="h-3.5 w-3.5" />{occupant.doctorName}</span>)}
              {row("Diagnosis", occupant.provisionalDiagnosis)}
              {occupant.expectedDischarge &&
                row(
                  "Expected discharge",
                  new Date(occupant.expectedDischarge).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
                )}
            </div>
          </div>
        )}

        {bed.status === "Reserved" && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/30">
            <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300" style={{ fontWeight: 600 }}>
              <Clock className="h-4 w-4" /> Held for {bed.reservedForPatientName ?? "a patient"}
            </div>
            {bed.statusNote && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{bed.statusNote}</p>}
          </div>
        )}
        {bed.status === "Out of Service" && bed.statusNote && (
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>
              <Wrench className="h-4 w-4" /> Maintenance
            </div>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{bed.statusNote}</p>
          </div>
        )}
        {bed.status === "Under Cleaning" && (
          <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-300">
            The last patient has left. Mark the bed cleaned once housekeeping is done so it can be allotted again.
          </p>
        )}

        {actions.length > 0 ? (
          <div className="space-y-2">{actions}</div>
        ) : (
          <p className="text-xs text-gray-500 dark:text-zinc-400">You don&apos;t have permission to change this bed.</p>
        )}
      </div>
    </>
  );
}

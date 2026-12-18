"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BedDouble,
  CheckCircle2,
  Clock,
  Loader2,
  MoreHorizontal,
  Plus,
  Save,
  Sparkles,
  User,
  Wrench,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { confirmAction } from "@/components/ui/confirm-dialog";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { HospitalInfrastructureSubNav } from "./HospitalInfrastructureSubNav";
import { BulkAddBedsDialog } from "./BulkAddBedsDialog";
import {
  isAdmissibleLocation,
  WARDLESS_BED_TAG,
  WARDLESS_ROOM_BED_NOTE,
} from "./hospital-infrastructure.helpers";
import { procedureRoomMastersService } from "@/services/procedure-room-masters.service";
import {
  hospitalInfrastructureService,
  procedureRoomsService,
  type HospitalBedBoardItem,
  type HospitalBuildingItem,
  type HospitalFloorItem,
  type HospitalWardItem,
  type ProcedureRoomListItem,
} from "@/services/procedure-rooms.service";

const CREATE_PERMISSION = "tenant:procedure.rooms:create";
const MANAGE_PERMISSION = "tenant:procedure.rooms:update";
const DELETE_PERMISSION = "tenant:procedure.rooms:delete";

type BedStatus = HospitalBedBoardItem["status"];

const STATUS_ORDER: BedStatus[] = [
  "Vacant",
  "Occupied",
  "Reserved",
  "Under Cleaning",
  "Out of Service",
];

/** Set only from IPD: by admitting a patient or reserving the bed. */
const IPD_MANAGED_STATUSES: BedStatus[] = ["Occupied", "Reserved"];
const isIpdHeld = (status: BedStatus) => IPD_MANAGED_STATUSES.includes(status);

const STATUS_META: Record<
  BedStatus,
  { label: string; icon: LucideIcon; dot: string; cardBg: string; iconColor: string }
> = {
  Vacant: {
    label: "Available",
    icon: CheckCircle2,
    dot: "bg-green-500",
    cardBg: "bg-green-100 border-green-300 dark:bg-green-950/40 dark:border-green-800",
    iconColor: "text-green-600 dark:text-green-400",
  },
  Occupied: {
    label: "Occupied",
    icon: User,
    dot: "bg-rose-500",
    cardBg: "bg-rose-100 border-rose-300 dark:bg-rose-950/40 dark:border-rose-800",
    iconColor: "text-rose-600 dark:text-rose-400",
  },
  Reserved: {
    label: "Reserved",
    icon: Clock,
    dot: "bg-amber-500",
    cardBg: "bg-amber-100 border-amber-300 dark:bg-amber-950/40 dark:border-amber-800",
    iconColor: "text-amber-600 dark:text-amber-400",
  },
  "Under Cleaning": {
    label: "Housekeeping",
    icon: Sparkles,
    dot: "bg-orange-500",
    cardBg: "bg-orange-100 border-orange-300 dark:bg-orange-950/40 dark:border-orange-800",
    iconColor: "text-orange-600 dark:text-orange-400",
  },
  "Out of Service": {
    label: "Maintenance",
    icon: Wrench,
    dot: "bg-gray-400",
    cardBg: "bg-gray-200 border-gray-300 dark:bg-zinc-900 dark:border-zinc-700",
    iconColor: "text-gray-500 dark:text-zinc-400",
  },
};

const ALL_FILTER = "all";

type BedFormState = {
  roomId: string;
  bedNumber: string;
  category: string;
  features: string[];
  status: BedStatus;
  isActive: boolean;
};

const emptyForm: BedFormState = {
  roomId: "",
  bedNumber: "",
  category: "",
  features: [],
  status: "Vacant",
  isActive: true,
};

export function HospitalBedsPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canCreate = !permissionsLoading && hasPermissionSlug(permissionSlugs, CREATE_PERMISSION);
  const canManage = !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);
  const canDelete = !permissionsLoading && hasPermissionSlug(permissionSlugs, DELETE_PERMISSION);

  const [buildings, setBuildings] = useState<HospitalBuildingItem[]>([]);
  const [floors, setFloors] = useState<HospitalFloorItem[]>([]);
  const [wards, setWards] = useState<HospitalWardItem[]>([]);
  const [rooms, setRooms] = useState<ProcedureRoomListItem[]>([]);
  const [bedCategoryOptions, setBedCategoryOptions] = useState<string[]>([]);
  const [bedFeatureOptions, setBedFeatureOptions] = useState<string[]>([]);
  const [loadingHierarchy, setLoadingHierarchy] = useState(true);

  const [selectedBuildingId, setSelectedBuildingId] = useState("");
  const [selectedFloorId, setSelectedFloorId] = useState("");
  const [selectedWardId, setSelectedWardId] = useState("");
  const [selectedRoomId, setSelectedRoomId] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(ALL_FILTER);

  const [beds, setBeds] = useState<HospitalBedBoardItem[]>([]);
  const [loadingBeds, setLoadingBeds] = useState(false);

  const [isBulkAddOpen, setIsBulkAddOpen] = useState(false);
  // The single-bed dialog below is for editing; adding goes through BulkAddBedsDialog.
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingBed, setEditingBed] = useState<HospitalBedBoardItem | null>(null);
  const [form, setForm] = useState<BedFormState>(emptyForm);
  const [saving, setSaving] = useState(false);

  // Building → Floor → Ward → Room hierarchy, plus the bed masters, reload
  // whenever the active branch changes.
  useEffect(() => {
    setLoadingHierarchy(true);
    setSelectedBuildingId("");
    setSelectedFloorId("");
    setSelectedWardId("");
    setSelectedRoomId("");
    void Promise.all([
      hospitalInfrastructureService.listBuildings({ status: "Active", page: 1, pageSize: 500 }),
      hospitalInfrastructureService.listFloors({ status: "Active", page: 1, pageSize: 500 }),
      hospitalInfrastructureService.listWards({ status: "Active", page: 1, pageSize: 500 }),
      procedureRoomsService.listRooms({}, { page: 1, pageSize: 500 }),
      procedureRoomMastersService.getOptions(),
    ])
      .then(([buildingsRes, floorsRes, wardsRes, roomsRes, masterOptions]) => {
        setBuildings(buildingsRes.data);
        setFloors(floorsRes.data);
        setWards(wardsRes.data);
        setRooms(roomsRes.data);
        setBedCategoryOptions(masterOptions.bedCategories.map((option) => option.name));
        setBedFeatureOptions(masterOptions.bedFeatures.map((option) => option.name));
      })
      .catch((error) => {
        toast.error(error instanceof Error ? error.message : "Failed to load Hospital Infrastructure data");
      })
      .finally(() => setLoadingHierarchy(false));
  }, [activeBranch?.id]);

  // A building is mandatory to see anything — auto-pick the first one
  // whenever the list changes (initial load, or after a branch switch).
  useEffect(() => {
    if (buildings.length === 0) {
      return;
    }
    setSelectedBuildingId((current) =>
      current && buildings.some((building) => building.id === current)
        ? current
        : buildings[0].id,
    );
  }, [buildings]);

  const floorsInBuilding = useMemo(
    () => floors.filter((floor) => floor.buildingId === selectedBuildingId),
    [floors, selectedBuildingId],
  );
  const wardIdsInBuilding = useMemo(() => {
    const floorIds = new Set(floorsInBuilding.map((floor) => floor.id));
    return new Set(wards.filter((ward) => floorIds.has(ward.floorId)).map((ward) => ward.id));
  }, [floorsInBuilding, wards]);
  const wardsInScope = useMemo(() => {
    if (selectedFloorId) {
      return wards.filter((ward) => ward.floorId === selectedFloorId);
    }
    return wards.filter((ward) => wardIdsInBuilding.has(ward.id));
  }, [wards, selectedFloorId, wardIdsInBuilding]);
  /*
   * Rooms are narrowed by whatever is picked, down the hierarchy.
   *
   * The floor is the fallback, not the ward: every room sits on a floor now,
   * while a ward is only for in-patient rooms. Falling back to wards hid a bed
   * put in a recovery or day-care room that belongs to no ward.
   */
  const roomsInScope = useMemo(() => {
    if (selectedWardId) {
      return rooms.filter((room) => room.wardId === selectedWardId);
    }
    if (selectedFloorId) {
      return rooms.filter((room) => room.floorId === selectedFloorId);
    }
    const floorIds = new Set(floorsInBuilding.map((floor) => floor.id));
    return rooms.filter((room) => floorIds.has(room.floorId));
  }, [rooms, selectedWardId, selectedFloorId, floorsInBuilding]);

  const loadBeds = useCallback(async () => {
    if (!selectedBuildingId) {
      setBeds([]);
      return;
    }
    setLoadingBeds(true);
    try {
      const data = await hospitalInfrastructureService.listBedBoard({
        buildingId: selectedBuildingId,
        floorId: selectedFloorId || undefined,
        wardId: selectedWardId || undefined,
        roomId: selectedRoomId || undefined,
      });
      setBeds(data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load beds");
    } finally {
      setLoadingBeds(false);
    }
  }, [selectedBuildingId, selectedFloorId, selectedWardId, selectedRoomId]);

  useEffect(() => {
    void loadBeds();
  }, [loadBeds]);

  useEffect(() => {
    setCategoryFilter(ALL_FILTER);
  }, [selectedBuildingId, selectedFloorId, selectedWardId, selectedRoomId]);

  const stats = useMemo(() => {
    const counts: Record<BedStatus, number> = {
      Vacant: 0,
      Occupied: 0,
      Reserved: 0,
      "Under Cleaning": 0,
      "Out of Service": 0,
    };
    for (const bed of beds) {
      counts[bed.status] += 1;
    }
    return { total: beds.length, counts };
  }, [beds]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const bed of beds) {
      counts.set(bed.category, (counts.get(bed.category) ?? 0) + 1);
    }
    return counts;
  }, [beds]);

  const categoryPills = useMemo(() => {
    const names = new Set(bedCategoryOptions);
    for (const bed of beds) {
      names.add(bed.category);
    }
    return Array.from(names);
  }, [bedCategoryOptions, beds]);

  const filteredBeds = useMemo(
    () =>
      categoryFilter === ALL_FILTER
        ? beds
        : beds.filter((bed) => bed.category === categoryFilter),
    [beds, categoryFilter],
  );

  const openAddDialog = () => {
    setIsBulkAddOpen(true);
  };

  const openEditDialog = (bed: HospitalBedBoardItem) => {
    setEditingBed(bed);
    setForm({
      roomId: bed.roomId,
      bedNumber: bed.bedNumber,
      category: bed.category,
      features: bed.features ?? [],
      status: bed.status,
      isActive: bed.isActive,
    });
    setIsDialogOpen(true);
  };

  const toggleFormFeature = (feature: string) => {
    setForm((current) => ({
      ...current,
      features: current.features.includes(feature)
        ? current.features.filter((item) => item !== feature)
        : [...current.features, feature],
    }));
  };

  const handleSave = async () => {
    if (!editingBed) {
      return;
    }
    if (!form.bedNumber.trim()) {
      toast.error("Bed number is required.");
      return;
    }
    if (!form.category) {
      toast.error("Bed category is required.");
      return;
    }

    setSaving(true);
    try {
      await hospitalInfrastructureService.updateBed(editingBed.roomId, editingBed.id, {
        bedNumber: form.bedNumber.trim(),
        category: form.category,
        features: form.features,
        status: form.status,
        isActive: form.isActive,
      });
      toast.success(`Bed "${form.bedNumber.trim()}" updated.`);
      setIsDialogOpen(false);
      await loadBeds();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save bed");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (bed: HospitalBedBoardItem) => {
    const confirmed = await confirmAction({
      title: `Delete bed ${bed.bedNumber}?`,
      description: `The bed is removed from ${bed.roomName}. This cannot be undone.`,
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting bed...");
    try {
      await hospitalInfrastructureService.deleteBed(bed.roomId, bed.id);
      toast.success(`Bed "${bed.bedNumber}" deleted.`, { id: loadingToast });
      await loadBeds();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete bed", { id: loadingToast });
    }
  };

  return (
    <>
      <PageHeader
        title="Beds"
        breadcrumbs={[
          { label: "Hospital Infrastructure" },
          { label: "Beds" },
        ]}
        actions={
          canCreate
            ? [
                {
                  label: "Add Beds",
                  icon: Plus,
                  onClick: openAddDialog,
                  variant: "primary" as const,
                  disabled: !selectedBuildingId || roomsInScope.length === 0,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="flex flex-col gap-4 lg:flex-row">
          <HospitalInfrastructureSubNav />
          <div className="min-w-0 flex-1 space-y-4">
            <Card className="p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <div>
                  <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                    Building *
                  </Label>
                  <Select
                    value={selectedBuildingId || undefined}
                    onValueChange={(value) => {
                      setSelectedBuildingId(value);
                      setSelectedFloorId("");
                      setSelectedWardId("");
                      setSelectedRoomId("");
                    }}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder={loadingHierarchy ? "Loading…" : "No buildings yet"} />
                    </SelectTrigger>
                    <SelectContent>
                      {buildings.map((building) => (
                        <SelectItem key={building.id} value={building.id}>
                          {building.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                    Floor
                  </Label>
                  <Select
                    value={selectedFloorId || ALL_FILTER}
                    onValueChange={(value) => {
                      setSelectedFloorId(value === ALL_FILTER ? "" : value);
                      setSelectedWardId("");
                      setSelectedRoomId("");
                    }}
                    disabled={!selectedBuildingId}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="All floors" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_FILTER}>All Floors</SelectItem>
                      {floorsInBuilding.map((floor) => (
                        <SelectItem key={floor.id} value={floor.id}>
                          {floor.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                    Ward
                  </Label>
                  <Select
                    value={selectedWardId || ALL_FILTER}
                    onValueChange={(value) => {
                      setSelectedWardId(value === ALL_FILTER ? "" : value);
                      setSelectedRoomId("");
                    }}
                    disabled={!selectedBuildingId}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="All wards" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_FILTER}>All Wards</SelectItem>
                      {wardsInScope.map((ward) => (
                        <SelectItem key={ward.id} value={ward.id}>
                          {ward.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                    Room
                  </Label>
                  <Select
                    value={selectedRoomId || ALL_FILTER}
                    onValueChange={(value) => setSelectedRoomId(value === ALL_FILTER ? "" : value)}
                    disabled={!selectedBuildingId}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="All rooms" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_FILTER}>All Rooms</SelectItem>
                      {roomsInScope.map((room) => (
                        <SelectItem key={room.id} value={room.id}>
                          {room.name} ({room.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {loadingHierarchy ? (
                <p className="mt-3 text-xs text-gray-400 dark:text-zinc-500">
                  Loading buildings, floors, wards and rooms…
                </p>
              ) : buildings.length === 0 ? (
                <p className="mt-3 text-xs text-gray-400 dark:text-zinc-500">
                  No buildings yet — add one under Buildings first.
                </p>
              ) : null}
            </Card>

            {selectedBuildingId ? (
              <>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
                  <Card className="p-4">
                    <p className="text-xs text-gray-500 dark:text-zinc-400">Total Beds</p>
                    <p className="mt-1 text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                      {stats.total}
                    </p>
                  </Card>
                  {STATUS_ORDER.map((status) => {
                    const meta = STATUS_META[status];
                    return (
                      <Card key={status} className="p-4">
                        <p className="text-xs text-gray-500 dark:text-zinc-400">{meta.label}</p>
                        <p
                          className={`mt-1 text-2xl ${meta.iconColor}`}
                          style={{ fontWeight: 700 }}
                        >
                          {stats.counts[status]}
                        </p>
                      </Card>
                    );
                  })}
                </div>

                <Card className="p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCategoryFilter(ALL_FILTER)}
                      className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                        categoryFilter === ALL_FILTER
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                          : "border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-900"
                      }`}
                      style={categoryFilter === ALL_FILTER ? { fontWeight: 600 } : { fontWeight: 500 }}
                    >
                      All ({stats.total})
                    </button>
                    {categoryPills.map((category) => (
                      <button
                        key={category}
                        type="button"
                        onClick={() => setCategoryFilter(category)}
                        className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                          categoryFilter === category
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                            : "border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-900"
                        }`}
                        style={categoryFilter === category ? { fontWeight: 600 } : { fontWeight: 500 }}
                      >
                        {category} ({categoryCounts.get(category) ?? 0})
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-gray-100 dark:border-zinc-800 pt-3">
                    {STATUS_ORDER.map((status) => (
                      <span
                        key={status}
                        className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400"
                      >
                        <span className={`h-2 w-2 rounded-full ${STATUS_META[status].dot}`} />
                        {STATUS_META[status].label}
                      </span>
                    ))}
                  </div>
                </Card>

                <Card className="p-4">
                  {loadingBeds ? (
                    <div className="flex items-center justify-center py-10 text-gray-400 dark:text-zinc-500">
                      <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                      Loading beds…
                    </div>
                  ) : filteredBeds.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-10 text-center">
                      <BedDouble className="w-8 h-8 text-gray-300 dark:text-zinc-700 mb-2" />
                      <p className="text-sm text-gray-500 dark:text-zinc-400">
                        No beds in this scope yet.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
                      {filteredBeds.map((bed) => {
                        const meta = STATUS_META[bed.status];
                        const StatusIcon = meta.icon;
                        return (
                          <div
                            key={bed.id}
                            className={`relative rounded-xl border p-3.5 ${meta.cardBg}`}
                          >
                            {canManage || canDelete ? (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button
                                    type="button"
                                    className="absolute right-1.5 top-1.5 rounded-md p-1 text-gray-500 dark:text-zinc-400 opacity-70 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5"
                                  >
                                    <MoreHorizontal className="w-3.5 h-3.5" />
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-40">
                                  {canManage ? (
                                    <DropdownMenuItem onClick={() => openEditDialog(bed)}>
                                      Edit
                                    </DropdownMenuItem>
                                  ) : null}
                                  {canDelete ? (
                                    <DropdownMenuItem
                                      className="text-red-600 dark:text-red-400"
                                      onClick={() => void handleDelete(bed)}
                                    >
                                      Delete
                                    </DropdownMenuItem>
                                  ) : null}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            ) : null}
                            <div className="flex items-center justify-between pr-4">
                              <BedDouble className="w-4 h-4 text-gray-500 dark:text-zinc-400" />
                              <StatusIcon className={`w-4 h-4 ${meta.iconColor}`} />
                            </div>
                            <p
                              className="mt-2 text-sm text-gray-900 dark:text-white truncate"
                              style={{ fontWeight: 700 }}
                            >
                              {bed.roomCode}-{bed.bedNumber}
                            </p>
                            <p className="text-xs text-gray-700 dark:text-zinc-300 truncate">
                              {bed.roomName}
                            </p>
                            <p className="mt-0.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">
                              {bed.category} · {bed.floorName}
                            </p>
                            {!isAdmissibleLocation(bed) ? (
                              <p
                                className="mt-1 text-[0.6875rem] text-amber-600 dark:text-amber-400 truncate"
                                title={WARDLESS_ROOM_BED_NOTE}
                              >
                                {WARDLESS_BED_TAG}
                              </p>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              </>
            ) : null}
          </div>
        </div>
      </div>

      {isBulkAddOpen ? (
        <BulkAddBedsDialog
          rooms={roomsInScope}
          wards={wards}
          categories={bedCategoryOptions}
          features={bedFeatureOptions}
          initialRoomId={selectedRoomId || roomsInScope[0]?.id || ""}
          onClose={() => setIsBulkAddOpen(false)}
          onCreated={loadBeds}
        />
      ) : null}

      {isDialogOpen && editingBed ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setIsDialogOpen(false)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight">
                Edit Bed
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
            <div className="px-6 py-4 space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Room *
                </Label>
                <div className="h-9 flex items-center text-sm px-3 rounded-md border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                  {editingBed.roomName} ({editingBed.roomCode})
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Bed Number *
                  </Label>
                  <Input
                    value={form.bedNumber}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, bedNumber: event.target.value }))
                    }
                    placeholder="e.g. B1"
                    className="h-9 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Category *
                  </Label>
                  <Select
                    value={form.category || undefined}
                    onValueChange={(value) => setForm((current) => ({ ...current, category: value }))}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {bedCategoryOptions.map((category) => (
                        <SelectItem key={category} value={category}>
                          {category}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Features
                </Label>
                <div className="flex flex-wrap gap-2">
                  {bedFeatureOptions.map((feature) => {
                    const isSelected = form.features.includes(feature);
                    return (
                      <button
                        key={feature}
                        type="button"
                        onClick={() => toggleFormFeature(feature)}
                        className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                          isSelected
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                            : "border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-900"
                        }`}
                        style={isSelected ? { fontWeight: 500 } : {}}
                      >
                        {feature}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Status
                  </Label>
                  {editingBed && isIpdHeld(editingBed.status) ? (
                    <div className="rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-zinc-800">
                      <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                        {editingBed.status}
                      </span>
                      <p className="mt-0.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                        Managed from IPD Bed Management.
                      </p>
                    </div>
                  ) : (
                    <Select
                      value={form.status}
                      onValueChange={(value) =>
                        setForm((current) => ({ ...current, status: value as BedStatus }))
                      }
                    >
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_ORDER.filter((status) => !isIpdHeld(status)).map((status) => (
                          <SelectItem key={status} value={status}>
                            {status}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Active
                  </Label>
                  <Select
                    value={form.isActive ? "Active" : "Inactive"}
                    onValueChange={(value) =>
                      setForm((current) => ({ ...current, isActive: value === "Active" }))
                    }
                    disabled={!!editingBed && isIpdHeld(editingBed.status)}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                style={{ backgroundColor: "var(--brand-primary)" }}
                className="text-white hover:opacity-90"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                ) : (
                  <Save className="w-4 h-4 mr-1.5" />
                )}
                Update
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

"use client";

/* eslint-disable react/no-unescaped-entities */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Save, RotateCcw, Plus, Trash2, Copy } from "lucide-react";
import { useForm } from "react-hook-form";
import { useRoomsSection } from "./use-rooms-section";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { EquipmentSearchInput } from "@/components/tenant/features/procedures/components/EquipmentSearchInput";
import { procedureInventoryService } from "@/services/procedure-inventory.service";
import {
  procedureRoomMastersService,
  type ProcedureRoomMasterOptions,
} from "@/services/procedure-room-masters.service";
import {
  hospitalInfrastructureService,
  procedureRoomsService,
  type HospitalBedItem,
  type HospitalBuildingItem,
  type HospitalFloorItem,
  type HospitalWardItem,
} from "@/services/procedure-rooms.service";
import { createSequentially } from "./hospital-infrastructure.helpers";
import {
  PROCEDURE_ROOM_EQUIPMENT_STATUS_OPTIONS,
  PROCEDURE_ROOM_TYPE_OPTIONS,
  createEmptyProcedureRoomEquipmentRow,
  emptyProcedureRoomFormValues,
  mapProcedureRoomServerError,
  procedureRoomFormSchema,
  toProcedureRoomFormValues,
  toProcedureRoomPayload,
  type ProcedureRoomFormValues,
} from "./procedure-rooms.helpers";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import {
  otherBranchSaveNotice,
  withSavedBranchOption,
} from "./procedure-branch-options";

const emptyMasterOptions: ProcedureRoomMasterOptions = {
  roomTypes: [],
  roomFeatures: [],
  roomStatuses: [],
  equipmentStatuses: [],
  bedCategories: [],
  bedFeatures: [],
};

function optionNames(options: { name: string }[]) {
  return options.map((option) => option.name);
}

function withSelectedOptions(options: string[], selected: string[]) {
  const merged = new Map<string, string>();
  for (const option of options) {
    merged.set(option.trim().toLowerCase(), option);
  }
  for (const value of selected) {
    const normalized = value.trim();
    if (normalized) {
      merged.set(normalized.toLowerCase(), normalized);
    }
  }
  return Array.from(merged.values());
}

/**
 * Add, edit, or duplicate a room.
 *
 * One form for both places rooms are managed. In Procedure Master an OPD room
 * is placed by branch, floor and building, as it always was. In Hospital
 * Infrastructure a room sits in a ward and takes its branch, floor and
 * building from it; a room already in a ward is edited that way from either
 * place, since its location is managed in Hospital Infrastructure.
 *
 * Duplicating (`duplicateFromId`) opens the add form pre-filled from an existing
 * room: type, capacity, location, hours, turnaround, features, equipment types
 * and notes are copied. Name and code must be unique, so they start empty.
 * Things that describe that particular room's state - its current status,
 * cleaning and maintenance dates - are not copied. Its beds can optionally be
 * re-created.
 */
/*
 * Radix treats an empty string as "nothing selected", so "no ward" needs a
 * value of its own to be a choosable answer rather than a cleared field.
 */
const NO_WARD_VALUE = "__none__";

export function AddRoomPage({
  id,
  duplicateFromId,
}: {
  id?: string;
  duplicateFromId?: string;
}) {
  const {
    isHeaderPinned,
    setIsHeaderPinned,
    navigateTo,
    activeBranch,
    availableBranches,
  } = useTenantDashboardContext();

  const isEditing = Boolean(id);
  const isDuplicating = !isEditing && Boolean(duplicateFromId);
  const [duplicateSource, setDuplicateSource] = useState<{
    name: string;
    code: string;
  } | null>(null);
  const [sourceBeds, setSourceBeds] = useState<HospitalBedItem[]>([]);
  const [copyBeds, setCopyBeds] = useState(true);

  // Stay in the section the form was opened from.
  const {
    inHospitalInfrastructure,
    basePath: roomsBasePath,
    sectionLabel,
  } = useRoomsSection();
  const [loading, setLoading] = useState(true);
  const [initialValues, setInitialValues] = useState<ProcedureRoomFormValues>(
    emptyProcedureRoomFormValues,
  );
  // The room's saved branch, kept as an option even if it is no longer one
  // this user can pick (deactivated, or outside their branches).
  const [savedBranch, setSavedBranch] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [masterOptions, setMasterOptions] =
    useState<ProcedureRoomMasterOptions>(emptyMasterOptions);

  // Hospital Infrastructure hierarchy - Building/Floor are UI-only selection
  // state that narrow the Ward options; only wardId is submitted.
  const [buildings, setBuildings] = useState<HospitalBuildingItem[]>([]);
  const [floors, setFloors] = useState<HospitalFloorItem[]>([]);
  const [wards, setWards] = useState<HospitalWardItem[]>([]);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<ProcedureRoomFormValues>({
    resolver: zodResolver(procedureRoomFormSchema),
    defaultValues: emptyProcedureRoomFormValues,
  });

  const watchedType = watch("type");
  // Where the room is: one cascade, the same in both sections. The building
  // only narrows the floor list; the floor is what gets saved, and the ward is
  // optional because an OPD procedure room is on a floor without being in one.
  const watchedBuildingId = watch("buildingId");
  const watchedFloorId = watch("floorId");
  const watchedWardId = watch("wardId");
  const branchOptions = useMemo(
    () => withSavedBranchOption(availableBranches, savedBranch),
    [availableBranches, savedBranch],
  );
  // The branch a new record defaults to: the one selected in the header,
  // else the clinic's primary branch, else its only one. Without the
  // fallbacks a clinic-wide user with no branch selected opened the form
  // on an empty, required Branch.
  const activeBranchId =
    activeBranch?.id ??
    availableBranches.find((branch) => branch.isPrimary)?.id ??
    (availableBranches.length === 1 ? availableBranches[0].id : "");
  // Read by the load step: it resets the form, and a reset after the default
  // was applied (the load can run more than once) used to wipe the branch.
  const defaultBranchIdRef = useRef(activeBranchId);
  defaultBranchIdRef.current = activeBranchId;
  const watchedIsActive = watch("isActive");
  const selectedFeatures = watch("features");
  const equipment = watch("equipment");
  const roomTypeOptions = withSelectedOptions(
    optionNames(masterOptions.roomTypes),
    watchedType ? [watchedType] : [],
  );
  const floorsInBuilding = useMemo(
    () => floors.filter((floor) => floor.buildingId === watchedBuildingId),
    [floors, watchedBuildingId],
  );
  const wardsInFloor = useMemo(
    () => wards.filter((ward) => ward.floorId === watchedFloorId),
    [wards, watchedFloorId],
  );
  const roomFeatureOptions = withSelectedOptions(
    optionNames(masterOptions.roomFeatures),
    selectedFeatures,
  );
  const equipmentStatusOptions = withSelectedOptions(
    optionNames(masterOptions.equipmentStatuses),
    equipment.map((item) => item.status),
  );

  useEffect(() => {
    const loadRoom = async () => {
      try {
        setLoading(true);
        // The hierarchy is fail-soft: an OPD-only user may have no Hospital
        // Infrastructure access, and that must not stop the room form loading.
        const listActive = { status: "Active" as const, page: 1, pageSize: 500 };
        const [options, buildingsRes, floorsRes, wardsRes] = await Promise.all([
          procedureRoomMastersService.getOptions(),
          hospitalInfrastructureService
            .listBuildings(listActive)
            .catch(() => ({ data: [] as HospitalBuildingItem[] })),
          hospitalInfrastructureService
            .listFloors(listActive)
            .catch(() => ({ data: [] as HospitalFloorItem[] })),
          hospitalInfrastructureService
            .listWards(listActive)
            .catch(() => ({ data: [] as HospitalWardItem[] })),
        ]);
        setMasterOptions(options);
        setBuildings(buildingsRes.data);
        setFloors(floorsRes.data);
        setWards(wardsRes.data);
        const defaultValues: ProcedureRoomFormValues = {
          ...emptyProcedureRoomFormValues,
          type:
            options.roomTypes[0]?.name ?? PROCEDURE_ROOM_TYPE_OPTIONS[0] ?? "",
          status:
            options.roomStatuses[0]?.name ??
            emptyProcedureRoomFormValues.status,
        };

        const sourceId = id ?? duplicateFromId;
        if (!sourceId) {
          setInitialValues(defaultValues);
          reset(defaultValues);
          return;
        }

        const room = await procedureRoomsService.getRoomById(sourceId);
        setSavedBranch(
          room.branchId
            ? { id: room.branchId, name: room.branchName || "Saved branch" }
            : null,
        );
        // `buildingId` is not stored on the room; it is read back off the
        // room's floor so the cascade opens pre-filled.
        const roomFloor = floorsRes.data.find(
          (floor) => floor.id === room.floorId,
        );
        let formValues: ProcedureRoomFormValues = {
          ...toProcedureRoomFormValues({
            ...room,
            buildingId: room.buildingId ?? roomFloor?.buildingId ?? "",
          }),
        };

        if (!id) {
          // Duplicating: keep the configuration, start the unique and
          // room-specific fields fresh.
          const bedsRes = await hospitalInfrastructureService
            .listBeds(sourceId, { status: "all", page: 1, pageSize: 500 })
            .catch(() => ({ data: [] as HospitalBedItem[] }));
          setDuplicateSource({ name: room.name, code: room.code });
          setSourceBeds(bedsRes.data);
          formValues = {
            ...formValues,
            name: "",
            code: "",
            status: defaultValues.status,
            lastCleanedAt: "",
            nextMaintenanceDate: "",
            equipment: formValues.equipment.map((item) => ({
              ...item,
              lastMaintenance: "",
            })),
          };
        }

        setInitialValues(formValues);
        reset(formValues);

      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load room",
        );
        navigateTo(roomsBasePath, { replace: true });
      } finally {
        setLoading(false);
      }
    };

    void loadRoom();
  }, [
    id,
    duplicateFromId,
    inHospitalInfrastructure,
    navigateTo,
    reset,
    roomsBasePath,
  ]);

  /*
   * A new room opens on a building of the branch being worked in, when that
   * branch has exactly one. The branch is no longer a field - it follows the
   * building - so this is the nearest equivalent of the old default, and it
   * saves a pick in the common single-building case. Never over a building
   * already chosen, since the load can run more than once.
   */
  useEffect(() => {
    if (isEditing || loading || !activeBranchId || getValues("buildingId")) {
      return;
    }
    const inBranch = buildings.filter(
      (building) => building.branchId === activeBranchId,
    );
    if (inBranch.length !== 1) {
      return;
    }
    setValue("buildingId", inBranch[0].id);
    setInitialValues((current) => ({
      ...current,
      buildingId: inBranch[0].id,
    }));
  }, [activeBranchId, buildings, getValues, isEditing, loading, setValue]);

  const setFeatures = useCallback(
    (features: string[]) => {
      setValue("features", features, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    },
    [setValue],
  );

  const toggleFeature = useCallback(
    (feature: string) => {
      setFeatures(
        selectedFeatures.includes(feature)
          ? selectedFeatures.filter((item) => item !== feature)
          : [...selectedFeatures, feature],
      );
    },
    [selectedFeatures, setFeatures],
  );

  const setEquipment = useCallback(
    (items: ProcedureRoomFormValues["equipment"]) => {
      setValue("equipment", items, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    },
    [setValue],
  );

  const addEquipment = useCallback(() => {
    setEquipment([
      ...equipment,
      {
        ...createEmptyProcedureRoomEquipmentRow(),
        status:
          masterOptions.equipmentStatuses[0]?.name ??
          PROCEDURE_ROOM_EQUIPMENT_STATUS_OPTIONS[0],
      },
    ]);
  }, [equipment, masterOptions.equipmentStatuses, setEquipment]);

  const removeEquipment = useCallback(
    (equipmentIndex: number) => {
      setEquipment(equipment.filter((_, index) => index !== equipmentIndex));
    },
    [equipment, setEquipment],
  );

  const updateEquipment = useCallback(
    <TField extends keyof ProcedureRoomFormValues["equipment"][number]>(
      equipmentIndex: number,
      field: TField,
      value: ProcedureRoomFormValues["equipment"][number][TField],
    ) => {
      setEquipment(
        equipment.map((item, index) =>
          index === equipmentIndex ? { ...item, [field]: value } : item,
        ),
      );
    },
    [equipment, setEquipment],
  );

  const handleReset = useCallback(() => {
    reset(initialValues);
  }, [initialValues, reset]);

  const onSubmit = async (values: ProcedureRoomFormValues) => {
    try {
      const payload = toProcedureRoomPayload(values);
      // The room's branch is the branch of its building, so the notice is
      // about the building the chosen floor is in - not about a branch field,
      // which this form no longer has.
      const branchNotice = otherBranchSaveNotice(
        buildings.find((building) => building.id === values.buildingId)
          ?.branchId ?? "",
        activeBranch?.id,
        branchOptions,
      );
      if (isEditing && id) {
        const updated = await procedureRoomsService.updateRoom(id, payload);
        toast.success(`Room "${updated.name}" updated.`, {
          description: branchNotice ?? undefined,
        });
        navigateTo(`${roomsBasePath}/${updated.id}`, { replace: true });
        return;
      }

      const created = await procedureRoomsService.createRoom(payload);

      if (isDuplicating && copyBeds && sourceBeds.length > 0) {
        // New beds start Vacant: only the layout is copied, never occupancy.
        const result = await createSequentially(sourceBeds, (bed) =>
          hospitalInfrastructureService.createBed(created.id, {
            bedNumber: bed.bedNumber,
            category: bed.category,
            features: bed.features ?? [],
            isActive: bed.isActive,
          }),
        );
        if (result.failures.length === 0) {
          toast.success(
            `Room "${created.name}" created with ${result.createdCount} bed${result.createdCount === 1 ? "" : "s"}.`,
          );
        } else {
          toast.warning(
            `Room "${created.name}" created, but ${result.failures.length} of ${sourceBeds.length} beds could not be copied - add them from the Beds page.`,
          );
        }
      } else {
        toast.success(`Room "${created.name}" created.`, {
          description: branchNotice ?? undefined,
        });
      }
      navigateTo(`${roomsBasePath}/${created.id}`, { replace: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save room";
      mapProcedureRoomServerError(message, (field, issue) => {
        if (field === "root") {
          setError("root", issue);
          return;
        }
        setError(field, issue);
      });
      toast.error(message);
    }
  };

  if (loading) {
    return <ProcedurePageSkeleton variant="form" />;
  }

  return (
    <>
      <PageHeader
        title={isEditing ? "Edit Room" : isDuplicating ? "Duplicate Room" : "Add Room"}
        breadcrumbs={[
          {
            label: sectionLabel,
          },
          { label: "Rooms", onClick: () => navigateTo(roomsBasePath) },
          { label: isEditing ? "Edit" : isDuplicating ? "Duplicate" : "Add" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline" as const,
            disabled: isSubmitting,
          },
          {
            label: isEditing ? "Update Room" : "Save Room",
            icon: Save,
            onClick: () => {
              void handleSubmit(onSubmit)();
            },
            variant: "default" as const,
            disabled: isSubmitting,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="border border-gray-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950 divide-y divide-gray-200 dark:divide-zinc-800"
        >
          {errors.root?.message ? (
            <div className="px-5 py-3 text-sm text-red-600 border-b border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900/60">
              {errors.root.message}
            </div>
          ) : null}

          {isDuplicating && duplicateSource ? (
            <div className="px-5 py-4 bg-[var(--brand-primary)]/5 space-y-3">
              <div className="flex items-start gap-2.5">
                <Copy className="w-4 h-4 mt-0.5 text-[var(--brand-primary)] shrink-0" />
                <p className="text-sm text-gray-700 dark:text-zinc-300">
                  Copying the setup of{" "}
                  <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {duplicateSource.name}
                  </span>{" "}
                  ({duplicateSource.code}). Enter a new{" "}
                  <span style={{ fontWeight: 600 }}>room name and code</span> -
                  everything else is already filled in, change anything you need.
                  Status, cleaning and maintenance dates start fresh.
                </p>
              </div>
              {sourceBeds.length > 0 ? (
                <label className="flex items-center justify-between gap-3 p-3 rounded-lg bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800">
                  <span>
                    <span className="block text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                      Also create the same {sourceBeds.length} bed{sourceBeds.length === 1 ? "" : "s"}
                    </span>
                    <span className="block text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                      Same bed numbers, categories and features (
                      {sourceBeds.map((bed) => bed.bedNumber).slice(0, 6).join(", ")}
                      {sourceBeds.length > 6 ? ", ..." : ""}). New beds start as Vacant.
                    </span>
                  </span>
                  <Switch
                    checked={copyBeds}
                    onCheckedChange={setCopyBeds}
                    aria-label="Also create the same beds"
                  />
                </label>
              ) : null}
            </div>
          ) : null}

          <Section
            title="Basic Information"
            description="Room name, code, type and location."
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FieldError error={errors.name?.message}>
                <Label className="mb-1.5 block">
                  Room Name *
                </Label>
                <Input
                  {...register("name")}
                  placeholder={
                    duplicateSource
                      ? `New name (copied from ${duplicateSource.name})`
                      : "e.g. OT-3 (Minor)"
                  }
                  autoFocus={isDuplicating}
                />
              </FieldError>
              <FieldError error={errors.code?.message}>
                <Label className="mb-1.5 block">
                  Room Code *
                </Label>
                <Input
                  {...register("code")}
                  placeholder={
                    duplicateSource
                      ? `New code (copied from ${duplicateSource.code})`
                      : "e.g. OT-3"
                  }
                />
              </FieldError>
              <FieldError error={errors.type?.message}>
                <Label className="mb-1.5 block">
                  Room Type *
                </Label>
                <Select
                  value={watchedType}
                  onValueChange={(value) =>
                    setValue("type", value as ProcedureRoomFormValues["type"], {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    })
                  }
                >
                  <SelectTrigger className="w-full h-9 text-sm">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {roomTypeOptions.map((type) => (
                      <SelectItem key={type} value={type}>
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FieldError>
              <FieldError error={errors.capacity?.message}>
                <Label className="mb-1.5 block">
                  Capacity
                </Label>
                <Input type="number" min="1" {...register("capacity")} />
              </FieldError>
              <FieldError error={errors.buildingId?.message}>
                <Label className="mb-1.5 block">Building *</Label>
                <Select
                  value={watchedBuildingId || undefined}
                  onValueChange={(value) => {
                    setValue("buildingId", value, {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    });
                    // A floor belongs to one building and a ward to one floor,
                    // so changing the building invalidates both.
                    setValue("floorId", "", {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                    setValue("wardId", "", {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  }}
                >
                  <SelectTrigger className="w-full h-9 text-sm">
                    <SelectValue placeholder="Select building" />
                  </SelectTrigger>
                  <SelectContent>
                    {buildings.map((building) => (
                      <SelectItem key={building.id} value={building.id}>
                        {building.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FieldError>
              <FieldError error={errors.floorId?.message}>
                <Label className="mb-1.5 block">Floor *</Label>
                <Select
                  value={watchedFloorId || undefined}
                  onValueChange={(value) => {
                    setValue("floorId", value, {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    });
                    setValue("wardId", "", {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  }}
                  disabled={!watchedBuildingId}
                >
                  <SelectTrigger className="w-full h-9 text-sm">
                    <SelectValue
                      placeholder={
                        watchedBuildingId
                          ? "Select floor"
                          : "Select a building first"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {floorsInBuilding.map((floor) => (
                      <SelectItem key={floor.id} value={floor.id}>
                        {floor.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FieldError>
              <FieldError error={errors.wardId?.message}>
                <Label className="mb-1.5 block">Ward</Label>
                <Select
                  value={watchedWardId || NO_WARD_VALUE}
                  onValueChange={(value) =>
                    setValue(
                      "wardId",
                      value === NO_WARD_VALUE ? "" : value,
                      {
                        shouldDirty: true,
                        shouldTouch: true,
                        shouldValidate: true,
                      },
                    )
                  }
                  disabled={!watchedFloorId}
                >
                  <SelectTrigger className="w-full h-9 text-sm">
                    <SelectValue
                      placeholder={
                        watchedFloorId
                          ? "No ward (OPD room)"
                          : "Select a floor first"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {/* An OPD procedure room sits on a floor and in no ward,
                        so "no ward" is a real answer, not a missing one. */}
                    <SelectItem value={NO_WARD_VALUE}>
                      No ward (OPD room)
                    </SelectItem>
                    {wardsInFloor.map((ward) => (
                      <SelectItem key={ward.id} value={ward.id}>
                        {ward.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FieldError>
            </div>
          </Section>

          <Section
            title="Operating Hours"
            description="Set availability hours and turnaround time."
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FieldError error={errors.operatingHours?.start?.message}>
                <Label className="mb-1.5 block">
                  Start Time
                </Label>
                <Input type="time" {...register("operatingHours.start")} />
              </FieldError>
              <FieldError error={errors.operatingHours?.end?.message}>
                <Label className="mb-1.5 block">
                  End Time
                </Label>
                <Input type="time" {...register("operatingHours.end")} />
              </FieldError>
              <FieldError error={errors.turnaroundTime?.message}>
                <Label className="mb-1.5 block">
                  Turnaround Time (min)
                </Label>
                <Input
                  type="number"
                  min="0"
                  {...register("turnaroundTime")}
                  placeholder="30"
                />
              </FieldError>
            </div>
            {typeof errors.operatingHours?.message === "string" ? (
              <p className="mt-2 text-xs text-red-500">
                {errors.operatingHours.message}
              </p>
            ) : null}
          </Section>

          <Section
            title="Room Features"
            description="Select amenities and infrastructure available."
          >
            <div className="flex flex-wrap gap-2">
              {roomFeatureOptions.map((feature) => {
                const isSelected = selectedFeatures.includes(feature);
                return (
                  <button
                    key={feature}
                    type="button"
                    onClick={() => toggleFeature(feature)}
                    className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                      isSelected
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                        : "border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400 hover:border-gray-300 dark:hover:border-zinc-600"
                    }`}
                    style={isSelected ? { fontWeight: 500 } : {}}
                  >
                    {feature}
                  </button>
                );
              })}
            </div>
          </Section>

          <Section
            title="Equipment"
            description="List of equipment assigned to this room."
          >
            {equipment.length === 0 ? (
              <p className="text-sm text-gray-400 dark:text-zinc-500">
                No equipment added yet.
              </p>
            ) : (
              <div className="space-y-3">
                {equipment.map((item, index) => (
                  <div
                    key={`room-equipment-${index}-${item.id || "new"}`}
                    className="flex items-start gap-3 p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800"
                  >
                    <div className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="md:col-span-1">
                        <Label className="mb-1.5 block">
                          Equipment Name
                        </Label>
                        <EquipmentSearchInput
                          value={item.name ?? ""}
                          onChange={(nextValue) => {
                            const next = [...equipment];
                            next[index] = {
                              ...next[index],
                              id: "",
                              name: nextValue,
                            };
                            setEquipment(next);
                          }}
                          onSelect={(selected) => {
                            const next = [...equipment];
                            next[index] = {
                              ...next[index],
                              id: selected.id ?? "",
                              name: selected.label,
                            };
                            setEquipment(next);
                          }}
                          loadSuggestions={async (query) => {
                            const options =
                              await procedureInventoryService.lookupEquipment(
                                query,
                                10,
                              );
                            return options.map((entry) => ({
                              id:
                                typeof entry.equipmentId === "string"
                                  ? entry.equipmentId
                                  : undefined,
                              label: entry.label,
                            }));
                          }}
                          requireSelection
                          selectedId={item.id ?? ""}
                          placeholder="e.g. Anesthesia Machine"
                        />
                      </div>
                      <div>
                        <Label className="mb-1.5 block">
                          Status
                        </Label>
                        <Select
                          value={item.status}
                          onValueChange={(value) =>
                            updateEquipment(
                              index,
                              "status",
                              value as ProcedureRoomFormValues["equipment"][number]["status"],
                            )
                          }
                        >
                          <SelectTrigger className="w-full h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {equipmentStatusOptions.map((status) => (
                              <SelectItem key={status} value={status}>
                                {status}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className="mb-1.5 block">
                          Last Maintenance
                        </Label>
                        <Input
                          type="date"
                          value={item.lastMaintenance ?? ""}
                          onChange={(event) =>
                            updateEquipment(
                              index,
                              "lastMaintenance",
                              event.target.value,
                            )
                          }
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeEquipment(index)}
                      className="mt-6 w-8 h-8 rounded-lg flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <Button
              type="button"
              variant="outline"
              className="mt-3 border-dashed border-gray-300 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
              onClick={addEquipment}
            >
              <Plus className="w-4 h-4 mr-1.5" />
              Add Equipment
            </Button>
          </Section>

          <Section title="Additional" description="Notes and active status.">
            <div className="space-y-4">
              <FieldError error={errors.notes?.message}>
                <Label className="mb-1.5 block">
                  Notes
                </Label>
                <Textarea
                  {...register("notes")}
                  placeholder="Special instructions, maintenance notes, etc."
                  rows={3}
                />
              </FieldError>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FieldError error={errors.lastCleanedAt?.message}>
                  <Label className="mb-1.5 block">
                    Last Cleaned
                  </Label>
                  <Input type="date" {...register("lastCleanedAt")} />
                </FieldError>
                <FieldError error={errors.nextMaintenanceDate?.message}>
                  <Label className="mb-1.5 block">
                    Next Maintenance
                  </Label>
                  <Input type="date" {...register("nextMaintenanceDate")} />
                </FieldError>
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                <div>
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 500 }}
                  >
                    Active
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                    Inactive rooms won't appear in scheduling dropdowns.
                  </p>
                </div>
                <Switch
                  checked={watchedIsActive}
                  onCheckedChange={(checked) =>
                    setValue("isActive", checked, {
                      shouldDirty: true,
                      shouldTouch: true,
                      shouldValidate: true,
                    })
                  }
                />
              </div>
            </div>
          </Section>
        </form>
      </div>
    </>
  );
}

function FieldError({
  error,
  children,
}: {
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      {children}
      {error ? <p className="mt-1 text-xs text-red-500">{error}</p> : null}
    </div>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="p-5">
      <div className="mb-4">
        <h3
          className="text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {title}
        </h3>
        <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
          {description}
        </p>
      </div>
      {children}
    </div>
  );
}

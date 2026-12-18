"use client";

import { useEffect, useMemo, useState } from "react";
import { BedDouble, Check, DoorClosed, Loader2 } from "lucide-react";
import type { IpdBedResponseDto } from "@/services/ipd-admissions.service";
import {
  BED_STATUS_META,
  BED_STATUS_ORDER,
  distinct,
  formatRupees,
  groupBedsByLocation,
  isBedFreeFor,
} from "./bed-board.helpers";
import { SetupRequiredNotice } from "../SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "../setup-links";

export interface BedPickerProps {
  beds: IpdBedResponseDto[];
  isLoading?: boolean;
  value: string;
  onChange: (bed: IpdBedResponseDto) => void;
  /** Lets this patient pick a bed reserved for them. */
  patientId?: string | null;
  /** A bed shown but never pickable, e.g. the one being transferred from. */
  currentBedId?: string | null;
}

/**
 * Pick a bed the way the hospital is laid out: building, then floor, then a
 * ward (with its free beds and daily rate), then a bed in one of its rooms.
 * Only beds free for this patient can be picked; the rest stay visible so the
 * counts match the ward.
 */
export function BedPicker({
  beds,
  isLoading,
  value,
  onChange,
  patientId,
  currentBedId,
}: BedPickerProps) {
  const selected = beds.find((bed) => bed.id === value) ?? null;
  const buildings = useMemo(
    () =>
      distinct(beds, (bed) => bed.buildingId).map((id) => {
        const bed = beds.find((b) => b.buildingId === id)!;
        return { id, name: bed.buildingName };
      }),
    [beds],
  );
  const [buildingId, setBuildingId] = useState<string>("");
  const [floorId, setFloorId] = useState<string>("");
  const [wardId, setWardId] = useState<string>("");

  // Open on the selected bed's place, else the first building.
  useEffect(() => {
    if (selected) {
      setBuildingId(selected.buildingId);
      setFloorId(selected.floorId);
      setWardId(selected.wardId);
    } else if (!buildingId && buildings.length > 0) {
      setBuildingId(buildings[0].id);
    }
    // Only when the bed list or the outside selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beds, selected?.id]);

  const freeFor = (bed: IpdBedResponseDto) =>
    bed.id !== currentBedId && isBedFreeFor(bed, patientId);

  const buildingBeds = beds.filter((bed) => bed.buildingId === buildingId);
  const floors = groupBedsByLocation(buildingBeds);
  const floorBeds = floorId
    ? buildingBeds.filter((bed) => bed.floorId === floorId)
    : buildingBeds;
  const wards = groupBedsByLocation(floorBeds).flatMap((floor) =>
    floor.wards.map((ward) => ({ ...ward, floorName: floor.floorName })),
  );
  const ward = wards.find((w) => w.wardId === wardId) ?? null;

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-gray-200 p-4 text-xs text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading beds...
      </div>
    );
  }
  if (beds.length === 0) {
    return (
      <SetupRequiredNotice
        message="No admissible beds in this branch yet. IPD admits to beds in a ward room: add a building, its floors and wards (with a daily rate), then rooms and beds."
        link={IPD_SETUP_LINKS.hospitalInfrastructure}
      />
    );
  }

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-xs transition-colors ${
      active
        ? "border-transparent text-white"
        : "border-gray-200 text-gray-600 hover:bg-gray-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
    }`;
  const chipStyle = (active: boolean) =>
    active ? { backgroundColor: "var(--brand-primary)", fontWeight: 600 } : { fontWeight: 500 };

  const levelLabel = "mb-1.5 text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400";

  return (
    <div className="space-y-4 rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
      {/* 1. Building */}
      <div>
        <div className={levelLabel} style={{ fontWeight: 600 }}>
          1 · Building
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {buildings.map((building) => (
            <button
              key={building.id}
              type="button"
              className={chip(building.id === buildingId)}
              style={chipStyle(building.id === buildingId)}
              onClick={() => {
                setBuildingId(building.id);
                setFloorId("");
                setWardId("");
              }}
            >
              {building.name}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Floor */}
      <div>
        <div className={levelLabel} style={{ fontWeight: 600 }}>
          2 · Floor
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className={chip(!floorId)}
            style={chipStyle(!floorId)}
            onClick={() => {
              setFloorId("");
              setWardId("");
            }}
          >
            All floors
          </button>
          {floors.map((floor) => (
            <button
              key={floor.floorId}
              type="button"
              className={chip(floor.floorId === floorId)}
              style={chipStyle(floor.floorId === floorId)}
              onClick={() => {
                setFloorId(floor.floorId);
                setWardId("");
              }}
            >
              {floor.floorName}
            </button>
          ))}
        </div>
      </div>

      {/* 3. Ward */}
      <div className="border-t border-gray-100 pt-3 dark:border-zinc-800">
        <div className={levelLabel} style={{ fontWeight: 600 }}>
          3 · Ward or room type
        </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {wards.map((w) => {
          const free = w.rooms.flatMap((room) => room.beds).filter(freeFor).length;
          const active = w.wardId === wardId;
          return (
            <button
              key={w.wardId}
              type="button"
              onClick={() => setWardId(w.wardId)}
              className={`rounded-lg border p-2.5 text-left transition-all ${
                active
                  ? "ring-2 ring-offset-1 dark:ring-offset-black"
                  : "border-gray-200 hover:border-gray-400 dark:border-zinc-800 dark:hover:border-zinc-600"
              }`}
              style={active ? { borderColor: "var(--brand-primary)", ["--tw-ring-color" as string]: "var(--brand-primary)" } : undefined}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {w.wardName}
                  </div>
                  <div className="truncate text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {w.floorName}
                    {w.wardType ? ` · ${w.wardType}` : ""}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {formatRupees(w.ratePerDay)}
                  </div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">per day</div>
                </div>
              </div>
              <div className={`mt-1.5 text-[0.6875rem] ${free > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`} style={{ fontWeight: 500 }}>
                {free > 0 ? `${free} of ${w.counts.total} beds free` : `Full · ${w.counts.total} beds`}
              </div>
            </button>
          );
        })}
      </div>
      </div>

      {/* 4. Rooms and beds of the chosen ward, room by room */}
      {ward ? (
        <div className="space-y-2.5 border-t border-gray-100 pt-3 dark:border-zinc-800">
          <div className={levelLabel} style={{ fontWeight: 600 }}>
            4 · {ward.rooms.every((room) => room.isPrivate) ? "Private rooms" : "Rooms and beds"} in {ward.wardName}
          </div>
          <div className="flex flex-wrap gap-3">
            {BED_STATUS_ORDER.map((status) => (
              <span key={status} className="flex items-center gap-1.5 text-[0.625rem] text-gray-500 dark:text-zinc-400">
                <span className={`h-2.5 w-2.5 rounded-sm ${BED_STATUS_META[status].dot}`} />
                {BED_STATUS_META[status].label}
              </span>
            ))}
          </div>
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
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
                {room.beds.map((bed) => {
                  const pickable = freeFor(bed);
                  const isSelected = bed.id === value;
                  const meta = BED_STATUS_META[bed.status];
                  const heldForPatient = bed.status === "Reserved" && pickable;
                  return (
                    <button
                      key={bed.id}
                      type="button"
                      disabled={!pickable}
                      onClick={() => onChange(bed)}
                      title={
                        bed.id === currentBedId
                          ? "Current bed"
                          : pickable
                            ? `Pick bed ${bed.bedNumber}`
                            : `${meta.label}${bed.reservedForPatientName ? ` for ${bed.reservedForPatientName}` : ""}`
                      }
                      className={`relative rounded-lg border p-2 text-left transition-all ${meta.tile} ${
                        pickable ? "cursor-pointer" : "cursor-not-allowed opacity-55"
                      } ${isSelected ? "ring-2 ring-offset-1 dark:ring-offset-black" : ""}`}
                      style={isSelected ? { ["--tw-ring-color" as string]: "var(--brand-primary)" } : undefined}
                    >
                      <div className={`flex items-center gap-1 ${meta.text}`}>
                        <BedDouble className="h-3.5 w-3.5" />
                        <span className="text-xs" style={{ fontWeight: 600 }}>{room.isPrivate ? "Room" : bed.bedNumber}</span>
                      </div>
                      <div className="mt-0.5 truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">
                        {bed.id === currentBedId ? "Current bed" : heldForPatient ? "Held for this patient" : meta.label}
                      </div>
                      <div className="truncate text-[0.5625rem] text-gray-400 dark:text-zinc-500">{bed.category}</div>
                      {isSelected && (
                        <span
                          className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full text-white"
                          style={{ backgroundColor: "var(--brand-primary)" }}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="border-t border-gray-100 pt-3 text-center text-xs text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
          {wards.length > 0 ? "Choose a ward above to see its rooms and beds." : "No wards with beds on this floor."}
        </p>
      )}
    </div>
  );
}

/** One line describing a picked bed: "B2 · General Ward Room 1 · General Ward". */
export function describeBed(bed: IpdBedResponseDto): string {
  return [bed.bedNumber, bed.roomName, bed.wardName, bed.floorName, bed.buildingName]
    .filter(Boolean)
    .join(" · ");
}

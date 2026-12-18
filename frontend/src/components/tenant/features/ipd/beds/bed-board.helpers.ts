import type {
  IpdBedResponseDto,
  IpdBedStatus,
} from "@/services/ipd-admissions.service";

/**
 * How each stored bed status reads on screen. The API keeps Hospital
 * Infrastructure's names; the ward desk knows them by these.
 */
export const BED_STATUS_META: Record<
  IpdBedStatus,
  { label: string; dot: string; tile: string; text: string; badge: string }
> = {
  Vacant: {
    label: "Available",
    dot: "bg-emerald-500",
    tile: "border-emerald-300 bg-emerald-50 hover:border-emerald-500 dark:border-emerald-900 dark:bg-emerald-950/40",
    text: "text-emerald-700 dark:text-emerald-400",
    badge: "border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  },
  Occupied: {
    label: "Occupied",
    dot: "bg-rose-500",
    tile: "border-rose-300 bg-rose-50 hover:border-rose-500 dark:border-rose-900 dark:bg-rose-950/40",
    text: "text-rose-700 dark:text-rose-400",
    badge: "border-rose-200 bg-rose-500/10 text-rose-700 dark:border-rose-900 dark:text-rose-400",
  },
  Reserved: {
    label: "Reserved",
    dot: "bg-amber-500",
    tile: "border-amber-300 bg-amber-50 hover:border-amber-500 dark:border-amber-900 dark:bg-amber-950/40",
    text: "text-amber-700 dark:text-amber-400",
    badge: "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-900 dark:text-amber-400",
  },
  "Under Cleaning": {
    label: "Housekeeping",
    dot: "bg-sky-500",
    tile: "border-sky-300 bg-sky-50 hover:border-sky-500 dark:border-sky-900 dark:bg-sky-950/40",
    text: "text-sky-700 dark:text-sky-400",
    badge: "border-sky-200 bg-sky-500/10 text-sky-700 dark:border-sky-900 dark:text-sky-400",
  },
  "Out of Service": {
    label: "Maintenance",
    dot: "bg-zinc-400",
    tile: "border-zinc-300 bg-zinc-100 hover:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900",
    text: "text-zinc-600 dark:text-zinc-400",
    badge: "border-zinc-200 bg-zinc-500/10 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400",
  },
};

/** Display order: what the desk acts on most comes first. */
export const BED_STATUS_ORDER: IpdBedStatus[] = [
  "Vacant",
  "Occupied",
  "Reserved",
  "Under Cleaning",
  "Out of Service",
];

export function bedStatusLabel(status: IpdBedStatus): string {
  return BED_STATUS_META[status]?.label ?? status;
}

/** Whether a patient can be put on this bed: free, or held for that patient. */
export function isBedFreeFor(
  bed: Pick<IpdBedResponseDto, "status" | "reservedForPatientId">,
  patientId?: string | null,
): boolean {
  if (bed.status === "Vacant") return true;
  return (
    bed.status === "Reserved" &&
    !!patientId &&
    bed.reservedForPatientId === patientId
  );
}

export interface StatusCounts {
  total: number;
  Vacant: number;
  Occupied: number;
  Reserved: number;
  "Under Cleaning": number;
  "Out of Service": number;
}

export function countByStatus(beds: Pick<IpdBedResponseDto, "status">[]): StatusCounts {
  const counts: StatusCounts = {
    total: beds.length,
    Vacant: 0,
    Occupied: 0,
    Reserved: 0,
    "Under Cleaning": 0,
    "Out of Service": 0,
  };
  for (const bed of beds) {
    if (bed.status in counts) counts[bed.status] += 1;
  }
  return counts;
}

/** Occupied beds as a whole % of beds in service; 0 when none are. */
export function occupancyPercent(counts: StatusCounts): number {
  const inService = counts.total - counts["Out of Service"];
  return inService > 0 ? Math.round((counts.Occupied / inService) * 100) : 0;
}

export interface RoomGroup<T extends IpdBedResponseDto> {
  roomId: string;
  roomName: string;
  roomType: string;
  /** One bed in the room: a private room, shown as a single card. */
  isPrivate: boolean;
  beds: T[];
}

export interface WardGroup<T extends IpdBedResponseDto> {
  wardId: string;
  wardName: string;
  wardType: string | null;
  ratePerDay: number;
  counts: StatusCounts;
  rooms: RoomGroup<T>[];
}

export interface FloorGroup<T extends IpdBedResponseDto> {
  floorId: string;
  floorName: string;
  floorNumber: number;
  buildingName: string;
  counts: StatusCounts;
  wards: WardGroup<T>[];
}

const byText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });

/**
 * Floor → Ward → Room → Bed, the way the hospital is laid out. Floors go
 * bottom-up, everything else in natural order ("Room 2" before "Room 10").
 */
export function groupBedsByLocation<T extends IpdBedResponseDto>(
  beds: T[],
): FloorGroup<T>[] {
  const floors = new Map<string, { floor: FloorGroup<T>; wards: Map<string, { ward: WardGroup<T>; rooms: Map<string, RoomGroup<T>> }> }>();

  for (const bed of beds) {
    let floorEntry = floors.get(bed.floorId);
    if (!floorEntry) {
      floorEntry = {
        floor: {
          floorId: bed.floorId,
          floorName: bed.floorName,
          floorNumber: bed.floorNumber,
          buildingName: bed.buildingName,
          counts: countByStatus([]),
          wards: [],
        },
        wards: new Map(),
      };
      floors.set(bed.floorId, floorEntry);
    }
    let wardEntry = floorEntry.wards.get(bed.wardId);
    if (!wardEntry) {
      wardEntry = {
        ward: {
          wardId: bed.wardId,
          wardName: bed.wardName,
          wardType: bed.wardType,
          ratePerDay: bed.ratePerDay,
          counts: countByStatus([]),
          rooms: [],
        },
        rooms: new Map(),
      };
      floorEntry.wards.set(bed.wardId, wardEntry);
    }
    let room = wardEntry.rooms.get(bed.roomId);
    if (!room) {
      room = {
        roomId: bed.roomId,
        roomName: bed.roomName,
        roomType: bed.roomType,
        isPrivate: bed.roomBedCount <= 1,
        beds: [],
      };
      wardEntry.rooms.set(bed.roomId, room);
    }
    room.beds.push(bed);
  }

  return [...floors.values()]
    .map(({ floor, wards }) => {
      const wardGroups = [...wards.values()]
        .map(({ ward, rooms }) => {
          const roomGroups = [...rooms.values()]
            .map((room) => ({
              ...room,
              beds: [...room.beds].sort((a, b) => byText(a.bedNumber, b.bedNumber)),
            }))
            .sort((a, b) => byText(a.roomName, b.roomName));
          return {
            ...ward,
            counts: countByStatus(roomGroups.flatMap((room) => room.beds)),
            rooms: roomGroups,
          };
        })
        .sort((a, b) => byText(a.wardName, b.wardName));
      return {
        ...floor,
        counts: countByStatus(wardGroups.flatMap((w) => w.rooms.flatMap((r) => r.beds))),
        wards: wardGroups,
      };
    })
    .sort((a, b) => a.floorNumber - b.floorNumber || byText(a.floorName, b.floorName));
}

export interface BedBoardFilters {
  floorId?: string | null;
  wardId?: string | null;
  category?: string | null;
  status?: IpdBedStatus | null;
  search?: string;
}

type SearchableBed = IpdBedResponseDto & {
  occupant?: { patientName: string; patientUhid: string | null; admissionNumber: string } | null;
};

/** Applies the board's filters; search matches bed, room, ward and patient. */
export function filterBeds<T extends SearchableBed>(
  beds: T[],
  filters: BedBoardFilters,
): T[] {
  const term = filters.search?.trim().toLowerCase() ?? "";
  return beds.filter((bed) => {
    if (filters.floorId && bed.floorId !== filters.floorId) return false;
    if (filters.wardId && bed.wardId !== filters.wardId) return false;
    if (filters.category && bed.category !== filters.category) return false;
    if (filters.status && bed.status !== filters.status) return false;
    if (!term) return true;
    const haystack = [
      bed.bedNumber,
      bed.roomName,
      bed.wardName,
      bed.reservedForPatientName,
      bed.occupant?.patientName,
      bed.occupant?.patientUhid,
      bed.occupant?.admissionNumber,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(term);
  });
}

/** Distinct values in first-seen order, e.g. the categories present. */
export function distinct<T, K>(items: T[], key: (item: T) => K): K[] {
  return [...new Set(items.map(key))];
}

/** "2h", "3d", for how long a bed has been in its current status. */
export function sinceLabel(iso: string | null, now: Date = new Date()): string | null {
  if (!iso) return null;
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60000));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export const formatRupees = (value: number): string =>
  "₹" + Math.round(value).toLocaleString("en-IN");

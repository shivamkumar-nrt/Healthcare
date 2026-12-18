import type { SortingState } from "@tanstack/react-table";
import { z } from "zod";

export const PROCEDURE_ROOM_TYPE_OPTIONS = [
  "OT",
  "Minor OT",
  "Procedure Room",
  "Consultation",
  "Ward",
  "ICU",
  "Cath Lab",
  "Endoscopy Suite",
  "Recovery",
] as const;

export const PROCEDURE_ROOM_STATUS_OPTIONS = [
  "Available",
  "Occupied",
  "Maintenance",
  "Cleaning",
  "Reserved",
] as const;

export const PROCEDURE_ROOM_EQUIPMENT_STATUS_OPTIONS = [
  "Working",
  "Needs Repair",
  "Out of Service",
] as const;

const optionalDate = z.string().trim().optional().or(z.literal(""));

export const procedureRoomFormSchema = z
  .object({
    name: z.string().trim().min(2, "Room name is required").max(160),
    code: z.string().trim().min(2, "Room code is required").max(40),
    type: z.string().trim().min(1, "Room type is required").max(120),
    /*
     * Where the room is, from Hospital Infrastructure and nowhere else.
     *
     * `buildingId` is in the form only to drive the floor picker - the server
     * is sent the floor, and reads the building and the branch off it. The
     * ward is for an in-patient room; an OPD procedure room leaves it empty.
     */
    buildingId: z.string().trim(),
    floorId: z.string().trim(),
    wardId: z.string().trim(),
    capacity: z
      .string()
      .trim()
      .min(1, "Capacity is required")
      .refine(
        (value) => Number.isInteger(Number(value)) && Number(value) >= 1,
        {
          message: "Capacity must be at least 1",
        },
      ),
    status: z.string().trim().min(1, "Room status is required").max(120),
    operatingHours: z.object({
      start: z
        .string()
        .trim()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Start time is invalid"),
      end: z
        .string()
        .trim()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "End time is invalid"),
    }),
    turnaroundTime: z
      .string()
      .trim()
      .min(1, "Turnaround time is required")
      .refine(
        (value) => Number.isInteger(Number(value)) && Number(value) >= 0,
        {
          message: "Turnaround time must be 0 or more",
        },
      ),
    isActive: z.boolean(),
    notes: z.string().trim().max(3000).optional().or(z.literal("")),
    lastCleanedAt: optionalDate,
    nextMaintenanceDate: optionalDate,
    features: z.array(z.string()),
    equipment: z.array(
      z.object({
        id: z.string().trim().optional().or(z.literal("")),
        name: z.string().trim().max(255).optional().or(z.literal("")),
        status: z
          .string()
          .trim()
          .min(1, "Equipment status is required")
          .max(120),
        lastMaintenance: optionalDate,
      }),
    ),
  })
  .refine((values) => values.operatingHours.start < values.operatingHours.end, {
    path: ["operatingHours", "end"],
    message: "End time must be later than start time",
  })
  .superRefine((values, context) => {
    // The building is asked for first because it narrows the floor list, but
    // the floor is what makes a room placed, so both have to be answered.
    if (!z.string().uuid().safeParse(values.buildingId).success) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["buildingId"],
        message: "Building is required",
      });
    }
    if (!z.string().uuid().safeParse(values.floorId).success) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["floorId"],
        message: "Floor is required",
      });
    }
  })
  .superRefine((values, context) => {
    values.equipment.forEach((item, index) => {
      const hasName = Boolean(item.name?.trim());
      const hasId = Boolean(item.id?.trim());

      if (hasName && !hasId) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["equipment", index, "name"],
          message: "Select available equipment from search results",
        });
      }
    });
  });

export type ProcedureRoomFormValues = z.input<typeof procedureRoomFormSchema>;

export const emptyProcedureRoomFormValues: ProcedureRoomFormValues = {
  name: "",
  code: "",
  type: "",
  buildingId: "",
  floorId: "",
  wardId: "",
  capacity: "1",
  status: "Available",
  operatingHours: {
    start: "08:00",
    end: "18:00",
  },
  turnaroundTime: "30",
  isActive: true,
  notes: "",
  lastCleanedAt: "",
  nextMaintenanceDate: "",
  features: [],
  equipment: [],
};

export function createEmptyProcedureRoomEquipmentRow() {
  return {
    id: "",
    name: "",
    status: "Working",
    lastMaintenance: "",
  };
}

export function toProcedureRoomFormValues(input: {
  name: string;
  code: string;
  type: string;
  floorId: string;
  buildingId?: string | null;
  wardId?: string | null;
  capacity: number;
  status: string;
  operatingHours: { start: string; end: string };
  turnaroundTime: number;
  isActive: boolean;
  notes?: string | null;
  lastCleanedAt?: string | null;
  nextMaintenanceDate?: string | null;
  features: string[];
  equipment: Array<{
    id: string;
    name: string;
    status: string;
    lastMaintenance?: string | null;
  }>;
}): ProcedureRoomFormValues {
  const toDateInput = (value?: string | null) => {
    if (!value) {
      return "";
    }
    return value.slice(0, 10);
  };

  return {
    name: input.name,
    code: input.code,
    type: input.type,
    buildingId: input.buildingId ?? "",
    floorId: input.floorId,
    wardId: input.wardId ?? "",
    capacity: String(input.capacity),
    status: input.status,
    operatingHours: {
      start: input.operatingHours.start,
      end: input.operatingHours.end,
    },
    turnaroundTime: String(input.turnaroundTime),
    isActive: input.isActive,
    notes: input.notes ?? "",
    lastCleanedAt: toDateInput(input.lastCleanedAt),
    nextMaintenanceDate: toDateInput(input.nextMaintenanceDate),
    features: [...input.features],
    equipment: input.equipment.map((item) => ({
      id: item.id,
      name: item.name,
      status: item.status,
      lastMaintenance: toDateInput(item.lastMaintenance),
    })),
  };
}

export function toProcedureRoomPayload(values: ProcedureRoomFormValues) {
  const notes = values.notes?.trim();
  const lastCleanedAt = values.lastCleanedAt?.trim();
  const nextMaintenanceDate = values.nextMaintenanceDate?.trim();

  return {
    name: values.name.trim(),
    code: values.code.trim(),
    type: values.type,
    // The floor is the whole location: the server reads the building and the
    // branch off it. `buildingId` never leaves the form, and a ward is sent
    // only for an in-patient room.
    floorId: values.floorId,
    ...(values.wardId ? { wardId: values.wardId } : {}),
    capacity: Number(values.capacity),
    status: values.status,
    features: values.features.map((item) => item.trim()).filter(Boolean),
    operatingHours: {
      start: values.operatingHours.start.trim(),
      end: values.operatingHours.end.trim(),
    },
    turnaroundTime: Number(values.turnaroundTime),
    isActive: values.isActive,
    notes: notes || undefined,
    lastCleanedAt: lastCleanedAt ? `${lastCleanedAt}T00:00:00.000Z` : undefined,
    nextMaintenanceDate: nextMaintenanceDate || undefined,
    equipment: values.equipment
      .map((item) => {
        const name = item.name?.trim() ?? "";
        return {
          id: item.id?.trim() ?? "",
          name,
          status: item.status,
          lastMaintenance: item.lastMaintenance?.trim() || undefined,
        };
      })
      .filter((item) => item.id && item.name),
  };
}

export function mapProcedureRoomServerError(
  message: string,
  setError: (
    field: keyof ProcedureRoomFormValues | "root",
    error: { type: string; message: string },
  ) => void,
) {
  const lowered = message.toLowerCase();

  // "Branch access denied" is about the floor the user picked, since that is
  // what carries the branch now.
  if (lowered.includes("branch")) {
    setError("floorId", { type: "server", message });
    return true;
  }
  if (lowered.includes("code")) {
    setError("code", { type: "server", message });
    return true;
  }
  if (lowered.includes("name")) {
    setError("name", { type: "server", message });
    return true;
  }
  if (lowered.includes("type")) {
    setError("type", { type: "server", message });
    return true;
  }
  if (lowered.includes("ward")) {
    setError("wardId", { type: "server", message });
    return true;
  }
  if (lowered.includes("floor")) {
    setError("floorId", { type: "server", message });
    return true;
  }
  if (lowered.includes("building")) {
    setError("buildingId", { type: "server", message });
    return true;
  }
  if (lowered.includes("capacity")) {
    setError("capacity", { type: "server", message });
    return true;
  }
  if (lowered.includes("operating hours") || lowered.includes("time")) {
    setError("operatingHours", { type: "server", message });
    return true;
  }

  setError("root", { type: "server", message });
  return false;
}

/** The ward filter's answer for "rooms that belong to no ward", i.e. OPD rooms. */
export const PROCEDURE_ROOM_WARD_FILTER_NONE = "none";

export type ProcedureRoomFilters = {
  search?: string;
  type?: string;
  status?: string;
  /**
   * Where the room is, as Hospital Infrastructure records it: a single floor
   * id, or a set of them (e.g. every floor of one building). There is no
   * free-text floor or building filter any more - the hierarchy is the master,
   * and the room's `floor`/`building` strings are only display copies of it.
   */
  floorId?: string | string[];
  /**
   * A single ward id, a set of ward ids to match any of, or
   * `PROCEDURE_ROOM_WARD_FILTER_NONE` for rooms with no ward at all.
   */
  wardId?: string | string[];
  /**
   * Which site's rooms, for a caller that is looking at one.
   *
   * The calendar draws a column per room, so a calendar pointed at another
   * branch that still asked for every room drew that branch's day inside this
   * branch's theatres. Sent as a plain parameter rather than a `filter.` one
   * because the rooms endpoint takes it as its own argument — the branch lives
   * on a joined column and is not in its filterable set.
   */
  branchId?: string;
};

export type ProcedureRoomPagination = {
  page?: number;
  pageSize?: number;
};

export type ProcedureRoomSort = {
  field:
    | "name"
    | "code"
    | "type"
    | "floor"
    | "building"
    | "status"
    | "createdAt";
  direction: "ASC" | "DESC";
};

export function buildProcedureRoomsListQuery(
  filters: ProcedureRoomFilters = {},
  pagination: ProcedureRoomPagination = {},
  sort?: ProcedureRoomSort,
) {
  const query = new URLSearchParams();

  if (filters.search?.trim()) {
    query.set("search", filters.search.trim());
  }

  if (filters.type && filters.type !== "all") {
    query.set("filter.type", `$eq:${filters.type}`);
  }

  if (filters.status && filters.status !== "all") {
    query.set("filter.status", `$eq:${filters.status}`);
  }

  if (Array.isArray(filters.floorId)) {
    if (filters.floorId.length > 0) {
      query.set("filter.floorId", `$in:${filters.floorId.join(",")}`);
    }
  } else if (filters.floorId && filters.floorId !== "all") {
    query.set("filter.floorId", `$eq:${filters.floorId}`);
  }

  if (Array.isArray(filters.wardId)) {
    if (filters.wardId.length > 0) {
      query.set("filter.wardId", `$in:${filters.wardId.join(",")}`);
    }
  } else if (filters.wardId === PROCEDURE_ROOM_WARD_FILTER_NONE) {
    // An OPD procedure room is one on a floor but in no ward.
    query.set("filter.wardId", "$null");
  } else if (filters.wardId && filters.wardId !== "all") {
    query.set("filter.wardId", `$eq:${filters.wardId}`);
  }

  if (filters.branchId && filters.branchId !== "all") {
    query.set("branchId", filters.branchId);
  }

  if (pagination.page) {
    query.set("page", String(pagination.page));
  }

  if (pagination.pageSize) {
    query.set("limit", String(pagination.pageSize));
  }

  query.set(
    "sortBy",
    `${sort?.field ?? "createdAt"}:${sort?.direction ?? "DESC"}`,
  );

  const search = query.toString();
  return search ? `?${search}` : "";
}

export function buildProcedureRoomDetailQuery(input?: { date?: string }) {
  const query = new URLSearchParams();

  if (input?.date) {
    query.set("date", input.date);
  }

  const search = query.toString();
  return search ? `?${search}` : "";
}

export function buildProcedureRoomScheduleQuery(input?: {
  date?: string;
  type?: string;
  roomId?: string;
  /** Rooms of this branch only; omitted follows the header branch. */
  branchId?: string | null;
}) {
  const query = new URLSearchParams();

  if (input?.date) {
    query.set("date", input.date);
  }

  if (input?.type && input.type !== "all") {
    query.set("type", input.type);
  }

  if (input?.roomId) {
    query.set("roomId", input.roomId);
  }

  if (input?.branchId) {
    query.set("branchId", input.branchId);
  }

  const search = query.toString();
  return search ? `?${search}` : "";
}

export function mapProcedureRoomSortingToApi(
  sorting: SortingState,
): ProcedureRoomSort | undefined {
  const [primary] = sorting;
  if (!primary) {
    return undefined;
  }

  const fieldMap: Record<string, ProcedureRoomSort["field"] | undefined> = {
    name: "name",
    code: "code",
    type: "type",
    floor: "floor",
    building: "building",
    status: "status",
  };

  const field = fieldMap[primary.id];
  if (!field) {
    return undefined;
  }

  return {
    field,
    direction: primary.desc ? "DESC" : "ASC",
  };
}

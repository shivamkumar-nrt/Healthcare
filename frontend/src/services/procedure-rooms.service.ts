import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type {
  ApiOperationData,
  ApiOperationRequest,
} from "@/types/openapi.helpers";
import {
  buildProcedureRoomDetailQuery,
  buildProcedureRoomsListQuery,
  buildProcedureRoomScheduleQuery,
  type ProcedureRoomFilters,
  type ProcedureRoomPagination,
  type ProcedureRoomSort,
} from "@/components/tenant/features/procedures/procedure-rooms.helpers";

export type ProcedureRoomPayload =
  ApiOperationRequest<"TenantProcedureRoomsController_createRoom">;
export type ProcedureRoomUpdatePayload =
  ApiOperationRequest<"TenantProcedureRoomsController_updateRoom">;
export type ProcedureRoomDetailApi =
  ApiOperationData<"TenantProcedureRoomsController_getRoom">;

export type ProcedureRoomStatus = string;

export type ProcedureRoomType = string;

export type ProcedureRoomEquipmentStatus = string;

export type ProcedureWorkflowRoomStatus =
  | "Scheduled"
  | "Pre-Op"
  | "Engaged"
  | "Cancelled"
  | "Not Available"
  | "Checked Out";

export type ProcedureRoomBooking = {
  id: string;
  roomId: string | null;
  roomLabel: string | null;
  procedureId: string;
  procedureName: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  date: string;
  startTime: string;
  endTime: string;
  status: ProcedureWorkflowRoomStatus;
};

export type ProcedureRoomEquipment = {
  id: string;
  name: string;
  status: ProcedureRoomEquipmentStatus;
  lastMaintenance: string | null;
};

export type ProcedureRoomListItem = {
  id: string;
  /** Owning branch; null only for a room not yet given one. */
  branchId?: string | null;
  branchName?: string | null;
  name: string;
  code: string;
  type: ProcedureRoomType;
  /** Display copies of the room's place in the hierarchy, derived from floorId. */
  floor: string;
  building: string;
  /** The Hospital Infrastructure floor the room is on: every room has one. */
  floorId: string;
  /** The floor's building. Null only when the hierarchy was not loaded. */
  buildingId?: string | null;
  /** The ward, for an in-patient room; null for an OPD procedure room. */
  wardId?: string | null;
  wardName?: string | null;
  capacity: number;
  status: ProcedureRoomStatus;
  equipmentCount: number;
  equipmentIssueCount: number;
  todayBookingsCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** The column colour set in Settings › Appearance; null keeps the default. */
  calendarColor?: string | null;
};

export type ProcedureRoomDetail = ProcedureRoomListItem & {
  equipment: ProcedureRoomEquipment[];
  features: string[];
  operatingHours: {
    start: string;
    end: string;
  };
  turnaroundTime: number;
  notes: string | null;
  lastCleanedAt: string | null;
  nextMaintenanceDate: string | null;
  bookings: ProcedureRoomBooking[];
  bookingDate: string;
};

export type ProcedureRoomSummary = {
  totalRooms: number;
  activeRooms: number;
  availableRooms: number;
  maintenanceRooms: number;
  todayBookings: number;
};

export type ProcedureRoomScheduleItem = {
  id: string;
  name: string;
  code: string;
  type: ProcedureRoomType;
  status: ProcedureRoomStatus;
  floor: string;
  building: string;
  /** The ward this room serves; null for an OPD procedure room. */
  wardName: string | null;
  operatingHours: {
    start: string;
    end: string;
  };
  bookings: ProcedureRoomBooking[];
};

export type ProcedureRoomSchedule = {
  date: string;
  totalBookings: number;
  rooms: ProcedureRoomScheduleItem[];
};

export type ProcedureRoomAvailabilityBlockedReason =
  | "reserved"
  | "therapist-busy"
  | "outside-hours"
  | "clinic-closed"
  | "therapist-on-leave"
  | "therapist-off"
  | "elapsed"
  | "consultant-on-leave"
  | "consultant-off"
  | "consultant-busy"
  | null;

/** Set when a therapist was asked for: false means no procedure timings yet. */
export type ProcedureRoomTimingsFlag = { therapistHasTimings?: boolean | null };

export type ProcedureRoomAvailabilitySlot = {
  startTime: string;
  endTime: string;
  durationMinutes: number;
  isAvailable: boolean;
  availableCount: number;
  blockedReason: ProcedureRoomAvailabilityBlockedReason;
};

export type ProcedureRoomAvailability = {
  roomId: string;
  roomLabel: string;
  branchId: string | null;
  date: string;
  durationMinutes: number;
  slotIntervalMinutes: number;
  turnaroundTime: number;
  therapistId: string | null;
  operatingHours: { start: string; end: string };
  slots: ProcedureRoomAvailabilitySlot[];
};

/** Who a procedure sitting is booked against: its therapist or consultant. */
export type ProcedureStaffRole = "therapist" | "consultant";

/** One person's free slots for a procedure sitting on a date. */
export type ProcedureStaffAvailability = {
  staffId: string;
  role: ProcedureStaffRole;
  therapistId: string | null;
  branchId: string;
  date: string;
  durationMinutes: number;
  slotIntervalMinutes: number;
  /** False: the person has no timings, so no slots until they are set. */
  staffHasTimings: boolean;
  slots: ProcedureRoomAvailabilitySlot[];
};

export const procedureRoomsService = {
  listRooms: async (
    filters: ProcedureRoomFilters = {},
    pagination: ProcedureRoomPagination = {},
    sort?: ProcedureRoomSort,
  ) =>
    clientPaginatedApi<ProcedureRoomListItem>(
      `/procedures/rooms${buildProcedureRoomsListQuery(
        filters,
        pagination,
        sort,
      )}`,
      { cache: "no-store" },
    ),

  getSummary: async (): Promise<ProcedureRoomSummary> =>
    clientApi<ProcedureRoomSummary>("/procedures/rooms/summary", {
      cache: "no-store",
    }),

  getRoomById: async (
    id: string,
    input?: { date?: string },
  ): Promise<ProcedureRoomDetail> =>
    clientApi<ProcedureRoomDetail>(
      `/procedures/rooms/${id}${buildProcedureRoomDetailQuery(input)}`,
      {
        cache: "no-store",
      },
    ),

  getSchedule: async (input?: {
    date?: string;
    type?: string;
    roomId?: string;
    branchId?: string | null;
  }): Promise<ProcedureRoomSchedule> =>
    clientApi<ProcedureRoomSchedule>(
      `/procedures/rooms/schedule${buildProcedureRoomScheduleQuery(input)}`,
      {
        cache: "no-store",
      },
    ),

  deleteRoom: async (id: string): Promise<ProcedureRoomDetail> =>
    clientApi<ProcedureRoomDetail>(`/procedures/rooms/${id}`, {
      method: "DELETE",
    }),

  createRoom: async (
    payload: ProcedureRoomPayload,
  ): Promise<ProcedureRoomDetailApi> =>
    clientApi<ProcedureRoomDetailApi>("/procedures/rooms", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateRoom: async (
    id: string,
    payload: ProcedureRoomUpdatePayload,
  ): Promise<ProcedureRoomDetailApi> =>
    clientApi<ProcedureRoomDetailApi>(`/procedures/rooms/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  /** Active rooms for the reception booking picker, branch-scoped. */
  listRoomsForBranch: async (
    branchId?: string,
  ): Promise<ProcedureRoomListItem[]> => {
    const params = new URLSearchParams({ limit: "100" });
    params.set("filter.isActive", "$eq:true");
    if (branchId) {
      params.set("branchId", branchId);
    }
    const response = await clientPaginatedApi<ProcedureRoomListItem>(
      `/procedures/rooms?${params.toString()}`,
      { cache: "no-store" },
    );
    return response.data;
  },

  /** Free-slot grid for one room on a date (optionally therapist-aware). */
  getRoomAvailability: async (input: {
    roomId: string;
    date: string;
    durationMinutes: number;
    branchId?: string;
    therapistId?: string;
    slotIntervalMinutes?: number;
    /** A sitting being edited, which must not block itself. */
    excludeScheduledCaseId?: string;
    /** Its visit's consultation, which must not make the therapist busy. */
    excludeAppointmentId?: string;
  }): Promise<ProcedureRoomAvailability> => {
    const params = new URLSearchParams({
      roomId: input.roomId,
      date: input.date,
      durationMinutes: String(input.durationMinutes),
    });
    if (input.branchId) {
      params.set("branchId", input.branchId);
    }
    if (input.therapistId) {
      params.set("therapistId", input.therapistId);
    }
    if (input.slotIntervalMinutes != null) {
      params.set("slotIntervalMinutes", String(input.slotIntervalMinutes));
    }
    if (input.excludeScheduledCaseId) {
      params.set("excludeScheduledCaseId", input.excludeScheduledCaseId);
    }
    if (input.excludeAppointmentId) {
      params.set("excludeAppointmentId", input.excludeAppointmentId);
    }
    return clientApi<ProcedureRoomAvailability>(
      `/procedures/rooms/availability?${params.toString()}`,
      { cache: "no-store" },
    );
  },

  /**
   * Free-slot grid for one person on a date — how procedure sittings are
   * booked since rooms went (02-11-2026): a therapist, or the Aesthetic
   * Consultant of an Aesthetic Consultation (with its optional therapist).
   */
  getStaffAvailability: async (input: {
    staffId: string;
    role: ProcedureStaffRole;
    branchId: string;
    date: string;
    durationMinutes: number;
    therapistId?: string;
    slotIntervalMinutes?: number;
    excludeScheduledCaseId?: string;
    excludeAppointmentId?: string;
  }): Promise<ProcedureStaffAvailability> => {
    const params = new URLSearchParams({
      staffId: input.staffId,
      role: input.role,
      branchId: input.branchId,
      date: input.date,
      durationMinutes: String(input.durationMinutes),
    });
    if (input.therapistId) params.set("therapistId", input.therapistId);
    if (input.slotIntervalMinutes != null) {
      params.set("slotIntervalMinutes", String(input.slotIntervalMinutes));
    }
    if (input.excludeScheduledCaseId) {
      params.set("excludeScheduledCaseId", input.excludeScheduledCaseId);
    }
    if (input.excludeAppointmentId) {
      params.set("excludeAppointmentId", input.excludeAppointmentId);
    }
    return clientApi<ProcedureStaffAvailability>(
      `/procedures/rooms/staff-availability?${params.toString()}`,
      { cache: "no-store" },
    );
  },
};

// ─── Hospital Infrastructure: Buildings / Floors / Wards / Beds ───────────

export type HospitalBuildingItem =
  ApiOperationData<"TenantProcedureRoomsController_getBuilding">;
export type HospitalBuildingPayload =
  ApiOperationRequest<"TenantProcedureRoomsController_createBuilding">;

export type HospitalFloorItem =
  ApiOperationData<"TenantProcedureRoomsController_getFloor">;
export type HospitalFloorPayload =
  ApiOperationRequest<"TenantProcedureRoomsController_createFloor">;

export type HospitalWardItem =
  ApiOperationData<"TenantProcedureRoomsController_getWard">;
export type HospitalWardPayload =
  ApiOperationRequest<"TenantProcedureRoomsController_createWard">;

export type HospitalBedItem =
  ApiOperationData<"TenantProcedureRoomsController_listBeds">[number];
export type HospitalBedPayload =
  ApiOperationRequest<"TenantProcedureRoomsController_createBed">;
export type HospitalBedUpdatePayload =
  ApiOperationRequest<"TenantProcedureRoomsController_updateBed">;
export type HospitalBedBoardItem =
  ApiOperationData<"TenantProcedureRoomsController_listBedBoard">[number];

export type HospitalBedBoardFilters = {
  buildingId: string;
  floorId?: string;
  wardId?: string;
  roomId?: string;
  category?: string;
  status?: string;
};

export type HospitalInfrastructureListInput = {
  search?: string;
  status?: "all" | "Active" | "Inactive";
  page?: number;
  pageSize?: number;
  sortField?: string;
  sortDirection?: "ASC" | "DESC";
  parentFilter?: { key: string; value: string };
};

function buildHospitalInfrastructureListQuery(
  input: HospitalInfrastructureListInput,
) {
  const query = new URLSearchParams();
  if (input.search?.trim()) {
    query.set("search", input.search.trim());
  }
  if (input.status === "Active") {
    query.set("filter.isActive", "$eq:true");
  } else if (input.status === "Inactive") {
    query.set("filter.isActive", "$eq:false");
  }
  if (input.parentFilter) {
    query.set(`filter.${input.parentFilter.key}`, `$eq:${input.parentFilter.value}`);
  }
  query.set("page", String(input.page ?? 1));
  query.set("limit", String(input.pageSize ?? 20));
  if (input.sortField) {
    query.append("sortBy", `${input.sortField}:${input.sortDirection ?? "ASC"}`);
  }
  const queryString = query.toString();
  return queryString ? `?${queryString}` : "";
}

export const hospitalInfrastructureService = {
  // Buildings
  listBuildings: async (input: HospitalInfrastructureListInput = {}) =>
    clientPaginatedApi<HospitalBuildingItem>(
      `/procedures/rooms/buildings${buildHospitalInfrastructureListQuery(input)}`,
      { cache: "no-store" },
    ),
  createBuilding: async (payload: HospitalBuildingPayload) =>
    clientApi<HospitalBuildingItem>("/procedures/rooms/buildings", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateBuilding: async (id: string, payload: HospitalBuildingPayload) =>
    clientApi<HospitalBuildingItem>(`/procedures/rooms/buildings/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteBuilding: async (id: string) =>
    clientApi<HospitalBuildingItem>(`/procedures/rooms/buildings/${id}`, {
      method: "DELETE",
    }),

  // Floors
  listFloors: async (input: HospitalInfrastructureListInput = {}) =>
    clientPaginatedApi<HospitalFloorItem>(
      `/procedures/rooms/floors${buildHospitalInfrastructureListQuery(input)}`,
      { cache: "no-store" },
    ),
  createFloor: async (payload: HospitalFloorPayload) =>
    clientApi<HospitalFloorItem>("/procedures/rooms/floors", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateFloor: async (id: string, payload: HospitalFloorPayload) =>
    clientApi<HospitalFloorItem>(`/procedures/rooms/floors/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteFloor: async (id: string) =>
    clientApi<HospitalFloorItem>(`/procedures/rooms/floors/${id}`, {
      method: "DELETE",
    }),

  // Wards
  listWards: async (input: HospitalInfrastructureListInput = {}) =>
    clientPaginatedApi<HospitalWardItem>(
      `/procedures/rooms/wards${buildHospitalInfrastructureListQuery(input)}`,
      { cache: "no-store" },
    ),
  createWard: async (payload: HospitalWardPayload) =>
    clientApi<HospitalWardItem>("/procedures/rooms/wards", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateWard: async (id: string, payload: HospitalWardPayload) =>
    clientApi<HospitalWardItem>(`/procedures/rooms/wards/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteWard: async (id: string) =>
    clientApi<HospitalWardItem>(`/procedures/rooms/wards/${id}`, {
      method: "DELETE",
    }),

  // Beds (nested under a room)
  listBeds: async (roomId: string, input: HospitalInfrastructureListInput = {}) =>
    clientPaginatedApi<HospitalBedItem>(
      `/procedures/rooms/${roomId}/beds${buildHospitalInfrastructureListQuery(input)}`,
      { cache: "no-store" },
    ),
  createBed: async (roomId: string, payload: HospitalBedPayload) =>
    clientApi<HospitalBedItem>(`/procedures/rooms/${roomId}/beds`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateBed: async (roomId: string, bedId: string, payload: HospitalBedUpdatePayload) =>
    clientApi<HospitalBedItem>(`/procedures/rooms/${roomId}/beds/${bedId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  deleteBed: async (roomId: string, bedId: string) =>
    clientApi<HospitalBedItem>(`/procedures/rooms/${roomId}/beds/${bedId}`, {
      method: "DELETE",
    }),

  // Bed board (all beds across a building)
  listBedBoard: async (filters: HospitalBedBoardFilters) => {
    const query = new URLSearchParams();
    query.set("buildingId", filters.buildingId);
    if (filters.floorId) query.set("floorId", filters.floorId);
    if (filters.wardId) query.set("wardId", filters.wardId);
    if (filters.roomId) query.set("roomId", filters.roomId);
    if (filters.category) query.set("category", filters.category);
    if (filters.status) query.set("status", filters.status);
    return clientApi<HospitalBedBoardItem[]>(
      `/procedures/rooms/beds?${query.toString()}`,
      { cache: "no-store" },
    );
  },
};

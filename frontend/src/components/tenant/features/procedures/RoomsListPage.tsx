"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Search,
  Plus,
  MoreHorizontal,
  Eye,
  Edit,
  Copy,
  Trash2,
  DoorOpen,
  Building2,
  Layers,
  Wrench,
  CheckCircle,
  Clock,
  SprayCan,
  CalendarClock,
  Calendar,
  BedDouble,
} from "lucide-react";
import { ColumnDef, type SortingState } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import {
  hospitalInfrastructureService,
  procedureRoomsService,
  type HospitalBuildingItem,
  type HospitalFloorItem,
  type HospitalWardItem,
  type ProcedureRoomDetail,
  type ProcedureRoomListItem,
  type ProcedureRoomStatus,
  type ProcedureRoomType,
} from "@/services/procedure-rooms.service";
import {
  PROCEDURE_ROOM_STATUS_OPTIONS,
  PROCEDURE_ROOM_TYPE_OPTIONS,
  PROCEDURE_ROOM_WARD_FILTER_NONE,
  mapProcedureRoomSortingToApi,
} from "./procedure-rooms.helpers";
import { HospitalInfrastructureSubNav } from "./HospitalInfrastructureSubNav";
import { useRoomsSection } from "./use-rooms-section";
import { toast } from "sonner";
import { X } from "lucide-react";
import { useProcedureRouteModals } from "./ProcedureRouteModalHost";
import { useAuth } from "@/contexts/AuthContext";
import { joinRefs } from "@/lib/display-ref";
import { confirmAction } from "@/components/ui/confirm-dialog";

const statusConfig: Record<
  ProcedureRoomStatus,
  { label: string; bg: string; color: string; icon: any }
> = {
  Available: {
    label: "Available",
    bg: "#dcfce7",
    color: "#166534",
    icon: CheckCircle,
  },
  Occupied: {
    label: "Occupied",
    bg: "#dbeafe",
    color: "#1e40af",
    icon: Clock,
  },
  Maintenance: {
    label: "Maintenance",
    bg: "#fef3c7",
    color: "#92400e",
    icon: Wrench,
  },
  Cleaning: {
    label: "Cleaning",
    bg: "#ede9fe",
    color: "#5b21b6",
    icon: SprayCan,
  },
  Reserved: {
    label: "Reserved",
    bg: "#fce7f3",
    color: "#9d174d",
    icon: CalendarClock,
  },
};

const typeIcons: Record<ProcedureRoomType, string> = {
  OT: "\uD83D\uDD34",
  "Minor OT": "\uD83D\uDFE0",
  "Procedure Room": "\uD83D\uDFE1",
  Consultation: "\uD83D\uDFE2",
  Ward: "\uD83D\uDD35",
  ICU: "\u26AA",
  "Cath Lab": "\uD83D\uDFE3",
  "Endoscopy Suite": "\uD83D\uDFE4",
  Recovery: "\uD83D\uDCA4",
};

function formatDate(d?: string | null) {
  if (!d) return "-";
  return new Date(d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(d?: string | null) {
  if (!d) return "-";
  return new Date(d).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function getLocalDateString(date = new Date()) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000)
    .toISOString()
    .slice(0, 10);
}

function getWorkflowStatusColor(status: string) {
  return status === "Engaged"
    ? "#2563eb"
    : status === "Checked Out"
      ? "#16a34a"
      : status === "Cancelled"
        ? "#ef4444"
        : status === "Not Available"
          ? "#d97706"
          : "#6b7280";
}

export function RoomsListPage({
  /**
   * A screen to open immediately, when the browser is sitting on that screen's
   * own URL. Absent for the list's own URL, which is the common case.
   */
  initialModalRoute,
}: {
  initialModalRoute?: string;
} = {}) {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canCreate = can("procedure.rooms", "create");
  const canUpdate = can("procedure.rooms", "update");
  const canDelete = can("procedure.rooms", "delete");
  // Rooms of the header's branch plus shared rooms (no branch); reloads when
  // the branch is switched.
  const activeBranchId = activeBranch?.id ?? null;
  // The same list serves OPD procedure rooms (Procedure Master) and ward rooms
  // (Hospital Infrastructure); every link stays in the section it came from.
  const {
    inHospitalInfrastructure,
    basePath: roomsBasePath,
    sectionLabel,
    managePath,
    canManageHere,
  } = useRoomsSection();

  const todayDate = useMemo(() => getLocalDateString(), []);
  const tomorrowDate = useMemo(() => {
    const next = new Date();
    next.setDate(next.getDate() + 1);
    return getLocalDateString(next);
  }, []);

  const [rooms, setRooms] = useState<ProcedureRoomListItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  // Rooms are narrowed down the Hospital Infrastructure hierarchy -
  // building > floor > ward - in both sections, because that hierarchy is the
  // one master for where a room is. "No ward" is the answer that picks out OPD
  // procedure rooms.
  const [buildingFilter, setBuildingFilter] = useState("all");
  const [floorFilter, setFloorFilter] = useState("all");
  const [wardFilter, setWardFilter] = useState("all");
  const [hospitalBuildings, setHospitalBuildings] = useState<HospitalBuildingItem[]>([]);
  const [hospitalFloors, setHospitalFloors] = useState<HospitalFloorItem[]>([]);
  const [hospitalWards, setHospitalWards] = useState<HospitalWardItem[]>([]);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);

  const [quickViewRoom, setQuickViewRoom] =
    useState<ProcedureRoomDetail | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [quickViewLoading, setQuickViewLoading] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    debouncedSearch,
    typeFilter,
    statusFilter,
    buildingFilter,
    floorFilter,
    wardFilter,
    sorting,
  ]);

  // The hierarchy behind the filters. Both sections need it, and a branch
  // switch changes which buildings exist, so it reloads with the branch.
  useEffect(() => {
    setBuildingFilter("all");
    setFloorFilter("all");
    setWardFilter("all");
    void Promise.all([
      hospitalInfrastructureService.listBuildings({ status: "Active", page: 1, pageSize: 500 }),
      hospitalInfrastructureService.listFloors({ status: "Active", page: 1, pageSize: 500 }),
      hospitalInfrastructureService.listWards({ status: "Active", page: 1, pageSize: 500 }),
    ])
      .then(([buildingsRes, floorsRes, wardsRes]) => {
        setHospitalBuildings(buildingsRes.data);
        setHospitalFloors(floorsRes.data);
        setHospitalWards(wardsRes.data);
      })
      .catch((error) => {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load buildings, floors and wards",
        );
      });
  }, [activeBranchId]);

  // The floor response carries the building's id, not its name, so a floor
  // shown across buildings is labelled from the buildings already loaded.
  const buildingNameById = useMemo(() => {
    const names = new Map<string, string>();
    hospitalBuildings.forEach((building) => names.set(building.id, building.name));
    return names;
  }, [hospitalBuildings]);

  const floorsInSelectedBuilding = useMemo(() => {
    const floors =
      buildingFilter === "all"
        ? hospitalFloors
        : hospitalFloors.filter((floor) => floor.buildingId === buildingFilter);
    return [...floors]
      .sort((a, b) => a.floorNumber - b.floorNumber)
      .map((floor) => ({
        ...floor,
        label:
          buildingFilter === "all"
            ? `${floor.name} - ${buildingNameById.get(floor.buildingId) ?? "Unknown building"}`
            : floor.name,
      }));
  }, [buildingFilter, buildingNameById, hospitalFloors]);

  const wardsInSelectedScope = useMemo(() => {
    if (floorFilter !== "all") {
      return hospitalWards.filter((ward) => ward.floorId === floorFilter);
    }
    const floorIds = new Set(floorsInSelectedBuilding.map((floor) => floor.id));
    return hospitalWards.filter((ward) => floorIds.has(ward.floorId));
  }, [floorFilter, floorsInSelectedBuilding, hospitalWards]);

  const loadRooms = useCallback(
    async (showReloadState = false) => {
      try {
        if (showReloadState) {
          setReloading(true);
        } else {
          setLoading(true);
        }

        /*
         * A building is not a column on a room: it is reached through the
         * floor, so "this building" means "any of its floors". A building with
         * no floors therefore has no rooms, and must show none - an empty
         * `$in` would drop the filter and list every room of the tenant
         * instead.
         */
        const floorIds =
          floorFilter !== "all"
            ? floorFilter
            : buildingFilter !== "all"
              ? floorsInSelectedBuilding.map((floor) => floor.id)
              : undefined;
        if (Array.isArray(floorIds) && floorIds.length === 0) {
          setRooms([]);
          setTotalRows(0);
          setTotalPages(1);
          return;
        }

        const response = await procedureRoomsService.listRooms(
          {
            search: debouncedSearch,
            type: typeFilter,
            status: statusFilter,
            floorId: floorIds,
            wardId: wardFilter === "all" ? undefined : wardFilter,
            branchId: activeBranchId ?? undefined,
          },
          {
            page: currentPage,
            pageSize,
          },
          mapProcedureRoomSortingToApi(sorting),
        );

        setRooms(response.data);
        setTotalRows(response.meta.totalItems ?? response.data.length);
        setTotalPages(response.meta.totalPages ?? 1);
        if (
          response.meta.currentPage &&
          response.meta.currentPage !== currentPage
        ) {
          setCurrentPage(response.meta.currentPage);
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load rooms",
        );
      } finally {
        setLoading(false);
        setReloading(false);
      }
    },
    [
      activeBranchId,
      buildingFilter,
      currentPage,
      debouncedSearch,
      floorFilter,
      floorsInSelectedBuilding,
      pageSize,
      sorting,
      statusFilter,
      typeFilter,
      wardFilter,
    ],
  );

  // Add / view / edit open over this list instead of replacing it;
  // each one is permission-checked against its own route.
  const { openRoute, routeModals } = useProcedureRouteModals({
    initialRoute: initialModalRoute,
    listPath: roomsBasePath,
    onChanged: () => void loadRooms(),
  });

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  /**
   * Opens a screen that writes a room: Add, Edit or Duplicate.
   *
   * Inside Hospital Infrastructure that is a modal over this list, as before.
   * In Procedure Master it is a real navigation into Hospital Infrastructure,
   * because that is where a room is written - this list only reads. `navigateTo`
   * rather than `router.push` so a branch workspace keeps its branch slug.
   */
  const openManageRoute = useCallback(
    (suffix: string) => {
      const target = `${managePath}${suffix}`;
      if (canManageHere) {
        openRoute(target);
        return;
      }
      navigateTo(target);
    },
    [canManageHere, managePath, navigateTo, openRoute],
  );

  const handleQuickView = useCallback(
    async (roomId: string) => {
      try {
        setIsQuickViewOpen(true);
        setQuickViewLoading(true);
        const [todayDetail, tomorrowDetail] = await Promise.all([
          procedureRoomsService.getRoomById(roomId, { date: todayDate }),
          procedureRoomsService.getRoomById(roomId, { date: tomorrowDate }),
        ]);

        setQuickViewRoom({
          ...todayDetail,
          bookings: [...todayDetail.bookings, ...tomorrowDetail.bookings],
        });
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load room",
        );
        setIsQuickViewOpen(false);
        setQuickViewRoom(null);
      } finally {
        setQuickViewLoading(false);
      }
    },
    [todayDate, tomorrowDate],
  );

  const handleDelete = useCallback(
    async (roomId: string, roomName: string) => {
      const confirmed = await confirmAction({
        title: `Delete room ${roomName}?`,
        description: "The room is removed from scheduling. This cannot be undone.",
        confirmLabel: "Delete",
      });
      if (!confirmed) return;
      try {
        await procedureRoomsService.deleteRoom(roomId);
        if (quickViewRoom?.id === roomId) {
          setQuickViewRoom(null);
          setIsQuickViewOpen(false);
        }
        await loadRooms(true);
        toast.success(`Room ${roomName} deleted.`);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to delete room",
        );
      }
    },
    [loadRooms, quickViewRoom?.id],
  );

  const columns: ColumnDef<ProcedureRoomListItem, any>[] = [
    {
      accessorKey: "name",
      header: "Room",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center text-base shrink-0"
            style={{ backgroundColor: statusConfig[row.original.status]?.bg }}
          >
            <span className="text-[0.625rem] font-semibold text-gray-700 dark:text-zinc-200">{typeIcons[row.original.type] || "RM"}</span>
          </div>
          <div>
            <span
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 500 }}
            >
              {row.original.name}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {joinRefs([row.original.code, row.original.id])}
            </p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "type",
      header: "Type",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {row.original.type}
        </span>
      ),
    },
    {
      accessorKey: "floor",
      header: "Location",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.floor}
          </span>
          <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
            {/* The room's whole place in the hierarchy: a ward room says so,
                an OPD procedure room has no ward to name. */}
            {row.original.building}
            {row.original.wardName ? ` · ${row.original.wardName}` : ""}
            {row.original.branchName ? ` · ${row.original.branchName}` : ""}
          </p>
        </div>
      ),
    },
    {
      id: "equipment",
      header: "Equipment",
      enableSorting: false,
      cell: ({ row }) => {
        const total = row.original.equipmentCount;
        const issues = row.original.equipmentIssueCount;
        return (
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-gray-600 dark:text-zinc-400">
              {total} items
            </span>
            {issues > 0 && (
              <Badge
                className="text-[0.625rem] px-1.5 py-0 border-0"
                style={{ backgroundColor: "#fef3c7", color: "#92400e" }}
              >
                {issues} issue{issues > 1 ? "s" : ""}
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const s = statusConfig[row.original.status];
        return (
          <Badge
            className="text-[0.625rem] px-2 py-0.5 border-0"
            style={{ backgroundColor: s.bg, color: s.color }}
          >
            {s.label}
          </Badge>
        );
      },
    },
    {
      id: "bookings",
      header: "Today's Bookings",
      enableSorting: false,
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {row.original.todayBookingsCount > 0
            ? `${row.original.todayBookingsCount} scheduled`
            : "-"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      size: 40,
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-gray-400 dark:text-zinc-500"
              onClick={(e) => e.stopPropagation()}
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
              onClick={(e) => {
                e.stopPropagation();
                void handleQuickView(row.original.id);
              }}
            >
              <Eye className="w-4 h-4 mr-2" />
              Quick View
            </DropdownMenuItem>
            <DropdownMenuItem
              className="text-sm text-gray-700 dark:text-zinc-300"
              onClick={(e) => {
                e.stopPropagation();
                openRoute(`${roomsBasePath}/${row.original.id}`);
              }}
            >
              <DoorOpen className="w-4 h-4 mr-2" />
              View Details
            </DropdownMenuItem>
            {canUpdate && (
              <DropdownMenuItem
                className="text-sm text-gray-700 dark:text-zinc-300"
                onClick={(e) => {
                  e.stopPropagation();
                  openManageRoute(`/${row.original.id}/edit`);
                }}
              >
                <Edit className="w-4 h-4 mr-2" />
                Edit Room
              </DropdownMenuItem>
            )}
            {canManageHere && canCreate && (
              <DropdownMenuItem
                className="text-sm text-gray-700 dark:text-zinc-300"
                onClick={(e) => {
                  e.stopPropagation();
                  openRoute(`${roomsBasePath}/${row.original.id}/duplicate`);
                }}
              >
                <Copy className="w-4 h-4 mr-2" />
                Duplicate Room
              </DropdownMenuItem>
            )}
            {canDelete && canManageHere && (
              <>
                <DropdownMenuSeparator className="bg-gray-200 dark:bg-zinc-800" />
                <DropdownMenuItem
                  className="text-sm text-red-600 dark:text-red-400"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDelete(row.original.id, row.original.name);
                  }}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search room name, code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {PROCEDURE_ROOM_TYPE_OPTIONS.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {PROCEDURE_ROOM_STATUS_OPTIONS.map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={buildingFilter}
          onValueChange={(value) => {
            setBuildingFilter(value);
            // The floor and the ward below it no longer exist in the new
            // building, so they go back to "all".
            setFloorFilter("all");
            setWardFilter("all");
          }}
        >
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Building" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Buildings</SelectItem>
            {hospitalBuildings.map((building) => (
              <SelectItem key={building.id} value={building.id}>
                {building.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={floorFilter}
          onValueChange={(value) => {
            setFloorFilter(value);
            setWardFilter("all");
          }}
        >
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Floor" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Floors</SelectItem>
            {floorsInSelectedBuilding.map((floor) => (
              <SelectItem key={floor.id} value={floor.id}>
                {floor.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={wardFilter} onValueChange={setWardFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Ward" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Wards</SelectItem>
            <SelectItem value={PROCEDURE_ROOM_WARD_FILTER_NONE}>
              No ward (OPD rooms)
            </SelectItem>
            {wardsInSelectedScope.map((ward) => (
              <SelectItem key={ward.id} value={ward.id}>
                {ward.name}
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
        title="Room Management"
        breadcrumbs={[{ label: sectionLabel }, { label: "Rooms" }]}
        actions={[
          {
            label: "Room Schedule",
            icon: Calendar,
            onClick: () => openRoute(`${roomsBasePath}/schedule`),
            variant: "outline" as const,
          },
          ...(canCreate
            ? [
                {
                  label: "Add Room",
                  icon: Plus,
                  onClick: () => openManageRoute("/add"),
                  variant: "default" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        description={`${totalRows} room${totalRows !== 1 ? "s" : ""}`}
      />

      <div
        className={
          inHospitalInfrastructure ? "p-4 flex flex-col gap-4 lg:flex-row" : "p-4"
        }
      >
        {inHospitalInfrastructure && <HospitalInfrastructureSubNav />}
        <div className="min-w-0 flex-1">
        <DataTable
          columns={columns}
          data={rooms}
          onRowClick={(room) => void handleQuickView(room.id)}
          loading={loading || reloading}
          loadingText={loading ? "Loading rooms..." : "Refreshing rooms..."}
          manualPagination
          manualSorting
          pageCount={totalPages}
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={setPageSize}
          onSortingChange={setSorting}
          emptyState={
            <div className="text-center py-12">
              <DoorOpen className="w-10 h-10 text-gray-300 dark:text-zinc-600 mx-auto mb-3" />
              <p
                className="text-sm text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 500 }}
              >
                No rooms found
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                Try adjusting your filters or add a new room
              </p>
            </div>
          }
          mobileCard={(room) => {
            const sc = statusConfig[room.status];
            return (
              <Card
                className="p-3 cursor-pointer"
                onClick={() => void handleQuickView(room.id)}
              >
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-base shrink-0"
                      style={{ backgroundColor: sc.bg }}
                    >
                      <span className="text-[0.625rem] font-semibold text-gray-700 dark:text-zinc-200">{typeIcons[room.type] || "RM"}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p
                        className="text-sm text-gray-900 dark:text-white truncate"
                        style={{ fontWeight: 500 }}
                      >
                        {room.name}
                      </p>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 truncate">
                        {room.code} &middot; {room.type}
                      </p>
                    </div>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0 text-gray-400 dark:text-zinc-500"
                        onClick={(e) => e.stopPropagation()}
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
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleQuickView(room.id);
                        }}
                      >
                        <Eye className="w-4 h-4 mr-2" />
                        Quick View
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-sm text-gray-700 dark:text-zinc-300"
                        onClick={(e) => {
                          e.stopPropagation();
                          openRoute(`${roomsBasePath}/${room.id}`);
                        }}
                      >
                        <DoorOpen className="w-4 h-4 mr-2" />
                        View Details
                      </DropdownMenuItem>
                      {canUpdate && (
                        <DropdownMenuItem
                          className="text-sm text-gray-700 dark:text-zinc-300"
                          onClick={(e) => {
                            e.stopPropagation();
                            openManageRoute(`/${room.id}/edit`);
                          }}
                        >
                          <Edit className="w-4 h-4 mr-2" />
                          Edit Room
                        </DropdownMenuItem>
                      )}
                      {canManageHere && canCreate && (
                        <DropdownMenuItem
                          className="text-sm text-gray-700 dark:text-zinc-300"
                          onClick={(e) => {
                            e.stopPropagation();
                            openRoute(`${roomsBasePath}/${room.id}/duplicate`);
                          }}
                        >
                          <Copy className="w-4 h-4 mr-2" />
                          Duplicate Room
                        </DropdownMenuItem>
                      )}
                      {canDelete && canManageHere && (
                        <>
                          <DropdownMenuSeparator className="bg-gray-200 dark:bg-zinc-800" />
                          <DropdownMenuItem
                            className="text-sm text-red-600 dark:text-red-400"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDelete(room.id, room.name);
                            }}
                          >
                            <Trash2 className="w-4 h-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Badge
                      className="text-[0.625rem] px-2 py-0.5 border-0"
                      style={{ backgroundColor: sc.bg, color: sc.color }}
                    >
                      {sc.label}
                    </Badge>
                    <span className="text-gray-500 dark:text-zinc-400">
                      {room.floor}, {room.building}
                      {room.wardName ? `, ${room.wardName}` : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {room.equipmentIssueCount > 0 && (
                      <Badge
                        className="text-[0.625rem] px-1.5 py-0 border-0"
                        style={{
                          backgroundColor: "#fef3c7",
                          color: "#92400e",
                        }}
                      >
                        {room.equipmentIssueCount} issue
                        {room.equipmentIssueCount > 1 ? "s" : ""}
                      </Badge>
                    )}
                    {room.todayBookingsCount > 0 && (
                      <span className="text-gray-400 dark:text-zinc-500">
                        {room.todayBookingsCount} today
                      </span>
                    )}
                  </div>
                </div>
              </Card>
            );
          }}
        />
        </div>
      </div>

      <QuickViewRoom
        room={quickViewRoom}
        open={isQuickViewOpen}
        loading={quickViewLoading}
        todayDate={todayDate}
        tomorrowDate={tomorrowDate}
        onClose={() => {
          setIsQuickViewOpen(false);
          setQuickViewLoading(false);
          setQuickViewRoom(null);
        }}
        onViewFull={(id) => {
          setIsQuickViewOpen(false);
          openRoute(`${roomsBasePath}/${id}`);
        }}
        onEdit={
          canUpdate
            ? (id) => {
                setIsQuickViewOpen(false);
                openRoute(`${roomsBasePath}/${id}/edit`);
              }
            : undefined
        }
      />

      {routeModals}
    </>
  );
}

function QuickViewRoom({
  room,
  open,
  loading,
  todayDate,
  tomorrowDate,
  onClose,
  onViewFull,
  onEdit,
}: {
  room: ProcedureRoomDetail | null;
  open: boolean;
  loading: boolean;
  todayDate: string;
  tomorrowDate: string;
  onClose: () => void;
  onViewFull?: (id: string) => void;
  onEdit?: (id: string) => void;
}) {
  if (!room && !loading) return null;

  if (loading || !room) {
    return (
      <Sheet open={open} onOpenChange={onClose}>
        <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-full overflow-hidden">
          <SheetHeader variant="brand">
            <SheetTitle>Room details</SheetTitle>
          </SheetHeader>
          <div className="flex flex-1 items-center justify-center text-sm text-gray-500 dark:text-zinc-400">
            Loading room details...
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  const sc = statusConfig[room.status];
  const todayBookings = room.bookings.filter((b) => b.date === todayDate);
  const tomorrowBookings = room.bookings.filter((b) => b.date === tomorrowDate);

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-full overflow-hidden [&>button:last-child]:hidden">
        <SheetHeader variant="brand">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center text-lg ${SHEET_BRAND_HEADER_TILE_CLASS}`}
              >
                <span className="text-[0.625rem] font-semibold text-white">{typeIcons[room.type] || "RM"}</span>
              </div>
              <div>
                <SheetTitle>
                  {room.name}
                </SheetTitle>
                <SheetDescription>
                  {room.code} &middot; {room.type}
                </SheetDescription>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={`text-[0.625rem] px-1.5 py-0 border-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                style={{ color: sc.color }}
              >
                {sc.label}
              </Badge>
              <button
                onClick={onClose}
                className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto">
          <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
            <div className="grid grid-cols-2 gap-3">
              <DetailRow icon={Building2} label="Building" value={room.building} />
              <DetailRow icon={Layers} label="Floor" value={room.floor} />
              <DetailRow
                icon={BedDouble}
                label="Ward"
                value={room.wardName ?? "No ward (OPD room)"}
              />
              <DetailRow
                icon={Clock}
                label="Hours"
                value={`${room.operatingHours.start} - ${room.operatingHours.end}`}
              />
              <DetailRow
                icon={Clock}
                label="Turnaround"
                value={`${room.turnaroundTime} min`}
              />
              <DetailRow
                icon={DoorOpen}
                label="Capacity"
                value={`${room.capacity} patient${room.capacity > 1 ? "s" : ""}`}
              />
              <DetailRow
                icon={SprayCan}
                label="Last Cleaned"
                value={formatDateTime(room.lastCleanedAt)}
              />
            </div>
          </div>

          {room.features.length > 0 && (
            <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
              <h4
                className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2"
                style={{ fontWeight: 600 }}
              >
                Features
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {room.features.map((feature) => (
                  <Badge
                    key={feature}
                    variant="outline"
                    className="text-[0.625rem] px-2 py-0.5 border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
                  >
                    {feature}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
            <h4
              className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2"
              style={{ fontWeight: 600 }}
            >
              Equipment ({room.equipment.length})
            </h4>
            <div className="space-y-2">
              {room.equipment.map((equipment) => (
                <div
                  key={equipment.id}
                  className="flex items-center justify-between text-sm"
                >
                  <span className="text-gray-700 dark:text-zinc-300 truncate flex-1 mr-2">
                    {equipment.name}
                  </span>
                  <Badge
                    className="text-[0.625rem] px-1.5 py-0 border-0 shrink-0"
                    style={{
                      backgroundColor:
                        equipment.status === "Working"
                          ? "#dcfce7"
                          : equipment.status === "Needs Repair"
                            ? "#fef3c7"
                            : "#fee2e2",
                      color:
                        equipment.status === "Working"
                          ? "#166534"
                          : equipment.status === "Needs Repair"
                            ? "#92400e"
                            : "#991b1b",
                    }}
                  >
                    {equipment.status}
                  </Badge>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
            <h4
              className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2"
              style={{ fontWeight: 600 }}
            >
              Today's Schedule ({todayBookings.length})
            </h4>
            {todayBookings.length === 0 ? (
              <p className="text-xs text-gray-400 dark:text-zinc-500">
                No bookings today
              </p>
            ) : (
              <div className="space-y-2">
                {todayBookings.map((booking) => {
                  const bookingStatusColor = getWorkflowStatusColor(
                    booking.status,
                  );
                  return (
                    <div
                      key={booking.id}
                      className="p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800"
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className="text-xs text-gray-900 dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {booking.procedureName}
                        </span>
                        <span
                          className="text-[0.625rem] px-1.5 py-0.5 rounded-full"
                          style={{
                            backgroundColor: `${bookingStatusColor}15`,
                            color: bookingStatusColor,
                            fontWeight: 500,
                          }}
                        >
                          {booking.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                        <span>
                          {booking.startTime} - {booking.endTime}
                        </span>
                        <span>&middot;</span>
                        <span>{booking.doctorName}</span>
                      </div>
                      <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                        {booking.patientName}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {tomorrowBookings.length > 0 && (
            <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
              <h4
                className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2"
                style={{ fontWeight: 600 }}
              >
                Tomorrow ({tomorrowBookings.length})
              </h4>
              <div className="space-y-1.5">
                {tomorrowBookings.map((booking) => (
                  <div
                    key={booking.id}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="text-gray-700 dark:text-zinc-300">
                      {booking.procedureName}
                    </span>
                    <span className="text-gray-400 dark:text-zinc-500">
                      {booking.startTime} - {booking.endTime}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {room.notes && (
            <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
              <h4
                className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2"
                style={{ fontWeight: 600 }}
              >
                Notes
              </h4>
              <p className="text-sm text-gray-600 dark:text-zinc-400 whitespace-pre-wrap break-words">
                {room.notes}
              </p>
            </div>
          )}

          <div className="p-4">
            <div className="flex items-center justify-between text-[0.6875rem] text-gray-400 dark:text-zinc-500">
              <span>Created {formatDate(room.createdAt)}</span>
              <span>
                Next Maintenance: {formatDate(room.nextMaintenanceDate)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <div className="flex flex-col gap-2">
            <Button
              className="w-full text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
              onClick={() => onViewFull?.(room.id)}
            >
              <DoorOpen className="w-4 h-4 mr-1.5" />
              View Full Details
            </Button>
            {onEdit && (
              <Button
                variant="outline"
                className="w-full border-gray-200 dark:border-zinc-700"
                onClick={() => onEdit?.(room.id)}
              >
                <Edit className="w-4 h-4 mr-1.5" />
                Edit Room
              </Button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: any;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 mt-0.5 shrink-0" />
      <div className="min-w-0">
        <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
          {label}
        </p>
        <p
          className="text-sm text-gray-700 dark:text-zinc-300 truncate"
          style={{ fontWeight: 500 }}
        >
          {value}
        </p>
      </div>
    </div>
  );
}

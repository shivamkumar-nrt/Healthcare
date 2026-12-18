"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, RotateCcw, Search, Unlock } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankReservationsService,
  type BloodReservation,
} from "@/services/blood-bank-reservations.service";
import type { BloodRequest } from "@/services/blood-bank-requests.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import {
  buildPlainListQuery,
  describeTimeLeft,
  formatDateTime,
  humanizeStatus,
  TONE_STYLES,
} from "./blood-bank.helpers";
import { useComponentLabels, useRequestLabels } from "./BloodBankFlowLabels";
import {
  BloodBankReservationCreateDialog,
  BloodBankReservationReleaseDialog,
} from "./BloodBankReservationDialogs";
import { BloodBankRequestPicker } from "./BloodBankRequestPickers";
import {
  getReservationActions,
  RESERVATION_PERMISSIONS,
  RESERVATION_STATUS_OPTIONS,
  reservationExpiryTone,
} from "./reservation.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";

// `list` does not use `this`, so the reference is stable across renders (the list hook refetches when it changes).
const listReservations = (query: string) => bloodBankReservationsService.list(query);

export function BloodBankReservationsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const can = useBloodBankCan();

  const [status, setStatus] = useState(ALL);
  const [requestFilter, setRequestFilter] = useState<BloodRequest | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [releasing, setReleasing] = useState<BloodReservation | null>(null);
  const [now, setNow] = useState(() => new Date());

  const filters = useMemo(
    () => ({ status, requestId: requestFilter?.id }),
    [status, requestFilter],
  );

  const fetcher = useCallback(async (query: string) => {
    const response = await listReservations(query);
    setNow(new Date());
    return response;
  }, []);

  const list = useBloodBankList<BloodReservation>({
    fetcher,
    defaultSort: "reservedAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load reservations",
  });
  const { reload: reloadList } = list;
  const reload = useCallback(() => void reloadList(), [reloadList]);

  const requestLabels = useRequestLabels(list.rows.map((row) => row.requestId));
  const componentLabels = useComponentLabels(list.rows.map((row) => row.componentId));

  const resetAll = () => {
    setStatus(ALL);
    setRequestFilter(null);
    list.resetCriteria();
  };

  const expiryCell = useCallback(
    (row: BloodReservation) => {
      if (!row.expiresAt) return "No expiry";
      const tone = reservationExpiryTone(row.expiresAt, row.status, now);
      return (
        <div className="leading-tight">
          <div>{formatDateTime(row.expiresAt)}</div>
          {row.status === "ACTIVE" ? (
            <div
              className="text-xs"
              style={tone === "neutral" ? undefined : { color: TONE_STYLES[tone].color, fontWeight: 600 }}
            >
              {describeTimeLeft(row.expiresAt, now)}
            </div>
          ) : null}
        </div>
      );
    },
    [now],
  );

  const columns = useMemo<ColumnDef<BloodReservation>[]>(
    () => [
      {
        accessorKey: "reservationNumber",
        header: "Reservation",
        cell: ({ row }) => (
          <span className="text-sm" style={{ fontWeight: 600 }}>
            {row.original.reservationNumber}
          </span>
        ),
      },
      {
        id: "request",
        header: "Request",
        enableSorting: false,
        cell: ({ row }) => (
          <button
            type="button"
            className="text-sm underline-offset-2 hover:underline"
            onClick={() => navigateTo(`/blood-bank/requests/${row.original.requestId}`)}
          >
            {requestLabels[row.original.requestId]?.requestNumber ?? "—"}
          </button>
        ),
      },
      {
        id: "component",
        header: "Component",
        enableSorting: false,
        cell: ({ row }) => componentLabels[row.original.componentId]?.componentNumber ?? "—",
      },
      {
        id: "bloodGroup",
        header: "Group",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodGroupBadge group={componentLabels[row.original.componentId]?.bloodGroup} />
        ),
      },
      {
        accessorKey: "reservedAt",
        header: "Reserved at",
        cell: ({ row }) => formatDateTime(row.original.reservedAt),
      },
      {
        accessorKey: "expiresAt",
        header: "Expires at",
        cell: ({ row }) => expiryCell(row.original),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) =>
          getReservationActions(row.original.status, can).includes("release") ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 text-xs"
              onClick={() => setReleasing(row.original)}
            >
              <Unlock className="h-3.5 w-3.5" /> Release
            </Button>
          ) : null,
      },
    ],
    [can, componentLabels, expiryCell, navigateTo, requestLabels],
  );

  return (
    <>
      <PageHeader
        title="Reservations"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Reservations" },
        ]}
        actions={
          can(RESERVATION_PERMISSIONS.create)
            ? [
                {
                  label: "New reservation",
                  icon: Plus,
                  onClick: () => setCreateOpen(true),
                  variant: "primary" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={reload}
        isReloading={list.loading}
        reloadTooltip="Refresh reservations"
        filterPanel={
          <Card className="p-4">
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search reservation number..."
                  aria-label="Search reservations"
                  value={list.search}
                  onChange={(event) => list.setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm"
                  maxLength={60}
                />
              </div>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-9 text-sm w-full" aria-label="Status">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All statuses</SelectItem>
                  {RESERVATION_STATUS_OPTIONS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanizeStatus(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <BloodBankRequestPicker
                scope="any"
                value={requestFilter}
                onChange={setRequestFilter}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 gap-1.5"
                onClick={resetAll}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </Button>
            </div>
          </Card>
        }
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          loadingText="Refreshing reservations..."
          manualPagination
          manualSorting
          pageIndex={list.page - 1}
          pageSize={list.pageSize}
          pageCount={list.totalPages}
          totalRows={list.totalRows}
          onPageChange={(index) => list.setPage(index + 1)}
          onPageSizeChange={list.setPageSize}
          onSortingChange={list.setSorting}
          emptyState={
            <BloodBankEmptyState
              title="No reservations found"
              description="Adjust the filters, or reserve a unit with a compatible cross-match."
            />
          }
          mobileCard={(row) => (
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm" style={{ fontWeight: 600 }}>
                  {row.reservationNumber}
                </span>
                <BloodBankStatusBadge status={row.status} />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                <span>{requestLabels[row.requestId]?.requestNumber ?? "—"}</span>
                <span>{componentLabels[row.componentId]?.componentNumber ?? "—"}</span>
                <BloodGroupBadge group={componentLabels[row.componentId]?.bloodGroup} />
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                Reserved {formatDateTime(row.reservedAt)}
                {row.status === "ACTIVE" && row.expiresAt
                  ? ` · ${describeTimeLeft(row.expiresAt, now)}`
                  : ""}
              </div>
              {getReservationActions(row.status, can).includes("release") ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1.5 text-xs"
                  onClick={() => setReleasing(row)}
                >
                  <Unlock className="h-3.5 w-3.5" /> Release
                </Button>
              ) : null}
            </div>
          )}
        />
      </div>

      <BloodBankReservationCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={reload}
      />
      <BloodBankReservationReleaseDialog
        reservation={releasing}
        onClose={() => setReleasing(null)}
        onDone={() => {
          setReleasing(null);
          reload();
        }}
      />
    </>
  );
}

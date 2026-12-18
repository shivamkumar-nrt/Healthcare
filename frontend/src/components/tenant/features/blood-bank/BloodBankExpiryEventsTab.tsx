"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankExpiryService,
  type BloodBankExpiryEvent,
} from "@/services/blood-bank-expiry.service";
import { BloodBankEmptyState, BloodBankStatusBadge, useBloodBankCan } from "./blood-bank-ui";
import { buildPlainListQuery, formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { useBloodBankNameMap } from "./BloodBankCollectionHooks";
import { BloodBankDateRangeFilter } from "./BloodBankDateRangeFilter";
import { BloodBankListToolbarActions } from "./BloodBankListToolbar";
import { EXPIRY_EVENT_TYPES, EXPIRY_PERMISSIONS } from "./expiry.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";

export function BloodBankExpiryEventsTab({
  registerReload,
}: {
  registerReload: (reload: () => void) => void;
}) {
  const { navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const bankNames = useBloodBankNameMap();

  const [eventType, setEventType] = useState(ALL);
  const [bankId, setBankId] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });

  const fetcher = useCallback((query: string) => bloodBankExpiryService.listEvents(query), []);
  const filters = useMemo(
    () => ({ eventType, bloodBankId: bankId, from: range.from, to: range.to }),
    [eventType, bankId, range],
  );
  const list = useBloodBankList<BloodBankExpiryEvent>({
    fetcher,
    defaultSort: "occurredAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load expiry events",
  });

  const { reload } = list;
  useEffect(() => {
    registerReload(() => void reload());
  }, [registerReload, reload]);

  const resetAll = () => {
    setEventType(ALL);
    setBankId("");
    setRange({ from: "", to: "" });
    list.resetCriteria();
  };

  const columns = useMemo<ColumnDef<BloodBankExpiryEvent>[]>(
    () => [
      {
        accessorKey: "occurredAt",
        header: "When",
        cell: ({ row }) => <span className="text-xs">{formatDateTime(row.original.occurredAt)}</span>,
      },
      {
        accessorKey: "eventType",
        header: "Event",
        cell: ({ row }) => (
          <BloodBankStatusBadge
            status={row.original.eventType}
            tone={row.original.eventType === "EXPIRED" ? "danger" : "orange"}
          />
        ),
      },
      {
        id: "component",
        header: "Component",
        enableSorting: false,
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => navigateTo(`/blood-bank/inventory/${row.original.componentId}`)}
            className="text-xs text-gray-900 hover:underline dark:text-white"
            style={{ fontWeight: 600 }}
          >
            Open component
          </button>
        ),
      },
      {
        id: "bank",
        header: "Blood bank",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs">{bankNames[row.original.bloodBankId] ?? "—"}</span>
        ),
      },
      {
        id: "transition",
        header: "Status change",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs">
            {humanizeStatus(row.original.previousStatus)} to {humanizeStatus(row.original.newStatus)}
          </span>
        ),
      },
      {
        accessorKey: "expiresAt",
        header: "Expiry date",
        cell: ({ row }) => <span className="text-xs">{formatDateTime(row.original.expiresAt)}</span>,
      },
      {
        id: "reason",
        header: "Note",
        enableSorting: false,
        cell: ({ row }) => <span className="text-xs">{row.original.reason ?? "—"}</span>,
      },
    ],
    [bankNames, navigateTo],
  );

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Select value={eventType} onValueChange={setEventType}>
            <SelectTrigger className="h-9 w-full text-sm" aria-label="Event type">
              <SelectValue placeholder="All events" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All events</SelectItem>
              {EXPIRY_EVENT_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {humanizeStatus(type)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {can(EXPIRY_PERMISSIONS.facilityRead) ? (
            <BloodBankBankSelect value={bankId} onChange={(id) => setBankId(id)} allowAll />
          ) : null}
          <BloodBankDateRangeFilter label="Occurred" value={range} onChange={setRange} />
          <div className="flex items-end justify-end">
            <BloodBankListToolbarActions
              onReload={() => void list.reload()}
              onReset={resetAll}
              loading={list.loading}
              refreshLabel="Refresh events"
            />
          </div>
        </div>
      </Card>
      <DataTable
        columns={columns}
        data={list.rows}
        loading={list.loading}
        loadingText="Refreshing events..."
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
            title="No expiry events"
            description="Events are logged when detection flags or expires a component."
          />
        }
        mobileCard={(event) => (
          <div className="space-y-1.5 rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <BloodBankStatusBadge
                status={event.eventType}
                tone={event.eventType === "EXPIRED" ? "danger" : "orange"}
              />
              <span className="text-xs text-gray-500">{formatDateTime(event.occurredAt)}</span>
            </div>
            <div className="text-xs">
              {humanizeStatus(event.previousStatus)} to {humanizeStatus(event.newStatus)}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-0 text-xs"
              onClick={() => navigateTo(`/blood-bank/inventory/${event.componentId}`)}
            >
              Open component
            </Button>
          </div>
        )}
      />
    </div>
  );
}

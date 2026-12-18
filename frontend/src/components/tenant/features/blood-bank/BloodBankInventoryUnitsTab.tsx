"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw, Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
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
  bloodBankUnitsService,
  type BloodBankUnit,
} from "@/services/blood-bank-units.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import {
  BLOOD_GROUPS,
  formatDateTime,
  formatVolume,
  humanizeStatus,
} from "./blood-bank.helpers";
import { INVENTORY_PERMISSIONS, UNIT_LIST_STATUSES } from "./inventory.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";

export function BloodBankInventoryUnitsTab({
  registerReload,
}: {
  registerReload: (reload: () => void) => void;
}) {
  const { navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const [bloodBankId, setBloodBankId] = useState("");
  const [bloodGroup, setBloodGroup] = useState(ALL);
  const [status, setStatus] = useState(ALL);

  const filters = useMemo(
    () => ({ bloodBankId, bloodGroup, status }),
    [bloodBankId, bloodGroup, status],
  );
  const list = useBloodBankList<BloodBankUnit>({
    fetcher: bloodBankUnitsService.list,
    defaultSort: "collectedAt:DESC",
    filters,
    errorMessage: "Failed to load blood units",
  });

  const { reload } = list;
  useEffect(() => {
    registerReload(() => void reload());
  }, [registerReload, reload]);

  const open = useCallback(
    (unit: BloodBankUnit) => navigateTo(`/blood-bank/inventory/units/${unit.id}`),
    [navigateTo],
  );

  const columns: ColumnDef<BloodBankUnit>[] = useMemo(
    () => [
      {
        accessorKey: "unitNumber",
        header: "Unit",
        cell: ({ row }) => (
          <button
            onClick={() => open(row.original)}
            className="text-sm text-gray-900 dark:text-white hover:underline"
            style={{ fontWeight: 600 }}
          >
            {row.original.unitNumber}
          </button>
        ),
      },
      {
        id: "bloodGroup",
        header: "Group",
        enableSorting: false,
        cell: ({ row }) => <BloodGroupBadge group={row.original.bloodGroup} />,
      },
      {
        id: "volumeMl",
        header: "Volume",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs">{formatVolume(row.original.volumeMl)}</span>
        ),
      },
      {
        accessorKey: "collectedAt",
        header: "Collected",
        cell: ({ row }) => (
          <span className="text-xs">{formatDateTime(row.original.collectedAt)}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
    ],
    [open],
  );

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search unit number..."
              aria-label="Search unit number"
              value={list.search}
              onChange={(event) => list.setSearch(event.target.value)}
              className="pl-9 h-9 text-sm"
              maxLength={60}
            />
          </div>
          {can(INVENTORY_PERMISSIONS.facilityRead) ? (
            <BloodBankBankSelect value={bloodBankId} onChange={(id) => setBloodBankId(id)} allowAll />
          ) : null}
          <Select value={bloodGroup} onValueChange={setBloodGroup}>
            <SelectTrigger className="h-9 text-sm w-full" aria-label="Blood group">
              <SelectValue placeholder="All blood groups" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All blood groups</SelectItem>
              {BLOOD_GROUPS.map((group) => (
                <SelectItem key={group} value={group}>
                  {group}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-9 text-sm w-full" aria-label="Status">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              {UNIT_LIST_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {humanizeStatus(s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              className="h-9"
              onClick={() => {
                setBloodBankId("");
                setBloodGroup(ALL);
                setStatus(ALL);
                list.resetCriteria();
              }}
            >
              <RotateCcw className="w-3.5 h-3.5 mr-2" /> Reset
            </Button>
          </div>
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={list.rows}
        loading={list.loading}
        loadingText="Refreshing units..."
        manualPagination
        manualSorting
        pageIndex={list.page - 1}
        pageSize={list.pageSize}
        pageCount={list.totalPages}
        totalRows={list.totalRows}
        onPageChange={(pageIndex) => list.setPage(pageIndex + 1)}
        onPageSizeChange={list.setPageSize}
        onSortingChange={list.setSorting}
        onRowClick={open}
        emptyState={
          <BloodBankEmptyState
            title="No blood units found"
            description="No units match the current filters."
          />
        }
        mobileCard={(unit) => (
          <button
            onClick={() => open(unit)}
            className="w-full text-left rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5"
          >
            <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {unit.unitNumber}
            </div>
            <div className="flex items-center gap-2">
              <BloodGroupBadge group={unit.bloodGroup} />
              <BloodBankStatusBadge status={unit.status} />
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {formatDateTime(unit.collectedAt)} · {formatVolume(unit.volumeMl)}
            </div>
          </button>
        )}
      />
    </div>
  );
}

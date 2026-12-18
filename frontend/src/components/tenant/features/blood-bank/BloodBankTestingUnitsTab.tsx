"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw, Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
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
  bloodBankTestingService,
  type BloodBankTestUnit,
} from "@/services/blood-bank-testing.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
} from "./blood-bank-ui";
import { BLOOD_GROUPS, formatDateTime } from "./blood-bank.helpers";
import { withDomainParams } from "./collection.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";
/** The units endpoint filters on one status at a time. */
const AWAITING_STATUSES = ["COLLECTED", "TESTING", "QUARANTINE"] as const;

interface Props {
  reloadKey: number;
  onOpenUnit: (unitId: string) => void;
}

export function BloodBankTestingUnitsTab({ reloadKey, onOpenUnit }: Props) {
  const [status, setStatus] = useState<string>("COLLECTED");
  const [bankId, setBankId] = useState("");
  const [bloodGroup, setBloodGroup] = useState(ALL);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const domainParams = useMemo(
    () => ({
      status,
      bloodBankId: bankId,
      bloodGroup: bloodGroup === ALL ? "" : bloodGroup,
      from,
      to,
    }),
    [status, bankId, bloodGroup, from, to],
  );
  const domainKey = JSON.stringify(domainParams);

  const fetcher = useCallback(
    (query: string) =>
      bloodBankTestingService.listUnits(withDomainParams(query, domainParams)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- domainKey is the content key for domainParams
    [domainKey],
  );
  const list = useBloodBankList<BloodBankTestUnit>({
    fetcher,
    defaultSort: "collectedAt:ASC",
    errorMessage: "Failed to load units",
  });
  const { setPage, reload } = list;

  useEffect(() => {
    setPage(1);
  }, [domainKey, setPage]);

  useEffect(() => {
    if (reloadKey > 0) void reload();
  }, [reloadKey, reload]);

  const reset = () => {
    setStatus("COLLECTED");
    setBankId("");
    setBloodGroup(ALL);
    setFrom("");
    setTo("");
    list.resetCriteria();
  };

  const columns = useMemo<ColumnDef<BloodBankTestUnit>[]>(
    () => [
      {
        accessorKey: "unitNumber",
        header: "Unit",
        cell: ({ row }) => <span style={{ fontWeight: 600 }}>{row.original.unitNumber}</span>,
      },
      {
        id: "bloodGroup",
        header: "Group",
        enableSorting: false,
        cell: ({ row }) => <BloodGroupBadge group={row.original.bloodGroup} />,
      },
      {
        accessorKey: "collectedAt",
        header: "Collected at",
        cell: ({ row }) => formatDateTime(row.original.collectedAt),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
      {
        id: "open",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={(event) => {
              event.stopPropagation();
              onOpenUnit(row.original.id);
            }}
          >
            Open tests
          </Button>
        ),
      },
    ],
    [onOpenUnit],
  );

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search unit number..."
              value={list.search}
              onChange={(event) => list.setSearch(event.target.value)}
              className="pl-9 h-9 text-sm"
              maxLength={60}
            />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-9 text-sm w-full" aria-label="Unit status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {AWAITING_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {value.charAt(0) + value.slice(1).toLowerCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <BloodBankBankSelect value={bankId} onChange={(id) => setBankId(id)} allowAll />
          <Select value={bloodGroup} onValueChange={setBloodGroup}>
            <SelectTrigger className="h-9 text-sm w-full">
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
          <Input
            type="date"
            aria-label="Collected from"
            value={from}
            max={to || undefined}
            onChange={(event) => setFrom(event.target.value)}
            className="h-9 text-sm"
          />
          <Input
            type="date"
            aria-label="Collected to"
            value={to}
            min={from || undefined}
            onChange={(event) => setTo(event.target.value)}
            className="h-9 text-sm"
          />
          <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 lg:col-start-4" onClick={reset}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Button>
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
        onPageChange={(index) => list.setPage(index + 1)}
        onPageSizeChange={list.setPageSize}
        onSortingChange={list.setSorting}
        onRowClick={(row) => onOpenUnit(row.id)}
        emptyState={
          <BloodBankEmptyState
            title="No units awaiting testing"
            description="Units appear here once a collection is completed."
          />
        }
        mobileCard={(row) => (
          <button
            type="button"
            onClick={() => onOpenUnit(row.id)}
            className="w-full text-left rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm" style={{ fontWeight: 600 }}>
                {row.unitNumber}
              </span>
              <BloodBankStatusBadge status={row.status} />
            </div>
            <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
              <BloodGroupBadge group={row.bloodGroup} />
              <span>{formatDateTime(row.collectedAt)}</span>
            </div>
          </button>
        )}
      />
    </div>
  );
}

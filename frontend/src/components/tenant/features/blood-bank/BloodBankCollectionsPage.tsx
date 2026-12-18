"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, RotateCcw, Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useAuth } from "@/contexts/AuthContext";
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
  bloodBankCollectionsService,
  type BloodBankCollectionList,
} from "@/services/blood-bank-collections.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import {
  BLOOD_GROUPS,
  formatDateTime,
  formatVolume,
} from "./blood-bank.helpers";
import { withDomainParams } from "./collection.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { useBloodBankList } from "./use-blood-bank-list";
import { useBloodBankNameMap } from "./BloodBankCollectionHooks";

type Row = BloodBankCollectionList["data"][number];

const ALL = "all";
const STATUSES = ["IN_PROGRESS", "COMPLETED", "ABORTED"] as const;

export function BloodBankCollectionsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { user } = useAuth();
  const can = useBloodBankCan();
  const bankNames = useBloodBankNameMap();

  const [bankId, setBankId] = useState("");
  const [status, setStatus] = useState(ALL);
  const [bloodGroup, setBloodGroup] = useState(ALL);
  const [mineOnly, setMineOnly] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const domainParams = useMemo(
    () => ({
      bloodBankId: bankId,
      status: status === ALL ? "" : status,
      bloodGroup: bloodGroup === ALL ? "" : bloodGroup,
      collector: mineOnly ? (user?.id ?? "") : "",
      from,
      to,
    }),
    [bankId, status, bloodGroup, mineOnly, user?.id, from, to],
  );
  const domainKey = JSON.stringify(domainParams);

  const fetcher = useCallback(
    (query: string) =>
      bloodBankCollectionsService.list(withDomainParams(query, domainParams)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- domainKey is the content key for domainParams
    [domainKey],
  );

  const list = useBloodBankList<Row>({
    fetcher,
    defaultSort: "collectedAt:DESC",
    errorMessage: "Failed to load collections",
  });
  const { setPage } = list;

  useEffect(() => {
    setPage(1);
  }, [domainKey, setPage]);

  const resetAll = () => {
    setBankId("");
    setStatus(ALL);
    setBloodGroup(ALL);
    setMineOnly(false);
    setFrom("");
    setTo("");
    list.resetCriteria();
  };

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        accessorKey: "collectionNumber",
        header: "Collection",
        cell: ({ row }) => (
          <span className="text-sm" style={{ fontWeight: 600 }}>
            {row.original.collectionNumber}
          </span>
        ),
      },
      {
        id: "donor",
        header: "Donor",
        enableSorting: false,
        cell: ({ row }) => row.original.donorNumber ?? "—",
      },
      {
        id: "unit",
        header: "Unit",
        enableSorting: false,
        cell: ({ row }) => row.original.unitNumber ?? "—",
      },
      {
        id: "bank",
        header: "Blood bank",
        enableSorting: false,
        cell: ({ row }) => bankNames[row.original.bloodBankId] ?? "—",
      },
      {
        id: "bloodGroup",
        header: "Group",
        enableSorting: false,
        cell: ({ row }) => <BloodGroupBadge group={row.original.bloodGroup} />,
      },
      {
        id: "volume",
        header: "Volume",
        enableSorting: false,
        cell: ({ row }) => formatVolume(row.original.volumeMl),
      },
      {
        id: "collector",
        header: "Collector",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.collectorUserId === user?.id ? "You" : "Staff member",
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
    ],
    [bankNames, user?.id],
  );

  return (
    <>
      <PageHeader
        title="Collections"
        breadcrumbs={[
          {
            label: "Blood Bank",
            onClick: () => navigateTo("/blood-bank/dashboard"),
          },
          { label: "Collections" },
        ]}
        actions={
          can("tenant:blood_bank.collection:create")
            ? [
                {
                  label: "New collection",
                  icon: Plus,
                  onClick: () => navigateTo("/blood-bank/collections/add"),
                  variant: "primary" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => list.reload()}
        isReloading={list.loading}
        reloadTooltip="Refresh collections"
        filterPanel={
          <Card className="p-4">
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <div className="relative lg:col-span-2">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search collection or unit number..."
                  value={list.search}
                  onChange={(event) => list.setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm"
                  maxLength={60}
                />
              </div>
              <BloodBankBankSelect
                value={bankId}
                onChange={(id) => setBankId(id)}
                allowAll
              />
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-9 text-sm w-full">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All statuses</SelectItem>
                  {STATUSES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value === "IN_PROGRESS"
                        ? "In progress"
                        : value.charAt(0) + value.slice(1).toLowerCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
              <Select
                value={mineOnly ? "me" : ALL}
                onValueChange={(value) => setMineOnly(value === "me")}
              >
                <SelectTrigger className="h-9 text-sm w-full">
                  <SelectValue placeholder="Any collector" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Any collector</SelectItem>
                  <SelectItem value="me">Collected by me</SelectItem>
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
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 lg:col-start-4"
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
          loadingText="Refreshing collections..."
          manualPagination
          manualSorting
          pageIndex={list.page - 1}
          pageSize={list.pageSize}
          pageCount={list.totalPages}
          totalRows={list.totalRows}
          onPageChange={(index) => list.setPage(index + 1)}
          onPageSizeChange={list.setPageSize}
          onSortingChange={list.setSorting}
          onRowClick={(row) => navigateTo(`/blood-bank/collections/${row.id}`)}
          emptyState={
            <BloodBankEmptyState
              title="No collections found"
              description="Adjust the filters, or start a new collection."
            />
          }
          mobileCard={(row) => (
            <button
              type="button"
              onClick={() => navigateTo(`/blood-bank/collections/${row.id}`)}
              className="w-full text-left rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm" style={{ fontWeight: 600 }}>
                  {row.collectionNumber}
                </span>
                <BloodBankStatusBadge status={row.status} />
              </div>
              <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                <BloodGroupBadge group={row.bloodGroup} />
                <span>{formatVolume(row.volumeMl)}</span>
                <span>{row.unitNumber ?? "No unit yet"}</span>
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                {formatDateTime(row.collectedAt)}
              </div>
            </button>
          )}
        />
      </div>
    </>
  );
}

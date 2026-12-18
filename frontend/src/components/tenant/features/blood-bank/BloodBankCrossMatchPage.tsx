"use client";

import { useCallback, useMemo, useState } from "react";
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
  bloodBankCrossMatchService,
  type BloodCrossMatch,
} from "@/services/blood-bank-crossmatch.service";
import type { BloodRequest } from "@/services/blood-bank-requests.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import {
  buildPlainListQuery,
  formatDateTime,
  humanizeStatus,
} from "./blood-bank.helpers";
import {
  BloodBankCrossMatchActionDialogs,
  BloodBankCrossMatchCreateDialog,
} from "./BloodBankCrossMatchDialogs";
import { BloodBankCrossMatchRowMenu } from "./BloodBankCrossMatchRowMenu";
import {
  describeActor,
  useComponentLabels,
  useRequestLabels,
  useStaffNames,
} from "./BloodBankFlowLabels";
import { BloodBankRequestPicker } from "./BloodBankRequestPickers";
import {
  CROSSMATCH_PERMISSIONS,
  CROSSMATCH_STATUS_OPTIONS,
  getCrossMatchActions,
  type CrossMatchRowAction,
} from "./crossmatch.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";

// `list` does not use `this`, so the reference is stable across renders (the list hook refetches when it changes).
const listCrossMatches = (query: string) => bloodBankCrossMatchService.list(query);

export function BloodBankCrossMatchPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { user } = useAuth();
  const can = useBloodBankCan();
  const staffNames = useStaffNames();

  const [status, setStatus] = useState(ALL);
  const [requestFilter, setRequestFilter] = useState<BloodRequest | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pending, setPending] = useState<{
    action: CrossMatchRowAction;
    crossMatch: BloodCrossMatch;
  } | null>(null);

  const filters = useMemo(
    () => ({ status, requestId: requestFilter?.id }),
    [status, requestFilter],
  );

  const list = useBloodBankList<BloodCrossMatch>({
    fetcher: listCrossMatches,
    defaultSort: "createdAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load cross-matches",
  });

  const requestLabels = useRequestLabels(list.rows.map((row) => row.requestId));
  const componentLabels = useComponentLabels(list.rows.map((row) => row.componentId));

  const resetAll = () => {
    setStatus(ALL);
    setRequestFilter(null);
    list.resetCriteria();
  };

  const columns = useMemo<ColumnDef<BloodCrossMatch>[]>(
    () => [
      {
        accessorKey: "crossMatchNumber",
        header: "Cross-match",
        cell: ({ row }) => (
          <span className="text-sm" style={{ fontWeight: 600 }}>
            {row.original.crossMatchNumber}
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
        id: "sample",
        header: "Sample",
        enableSorting: false,
        cell: ({ row }) => row.original.sampleReference,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
      {
        id: "performed",
        header: "Performed by",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="leading-tight">
            <div className="text-sm">
              {describeActor(row.original.performedByUserId, user?.id, staffNames)}
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {formatDateTime(row.original.performedAt)}
            </div>
          </div>
        ),
      },
      {
        id: "verified",
        header: "Verified by",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="leading-tight">
            <div className="text-sm">
              {describeActor(row.original.verifiedByUserId, user?.id, staffNames)}
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {formatDateTime(row.original.verifiedAt)}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Created",
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodBankCrossMatchRowMenu
            actions={getCrossMatchActions(row.original, can)}
            onSelect={(action) => setPending({ action, crossMatch: row.original })}
          />
        ),
      },
    ],
    [can, componentLabels, navigateTo, requestLabels, staffNames, user?.id],
  );

  const { reload: reloadList } = list;
  const reload = useCallback(() => void reloadList(), [reloadList]);

  return (
    <>
      <PageHeader
        title="Cross-match"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Cross-match" },
        ]}
        actions={
          can(CROSSMATCH_PERMISSIONS.create)
            ? [
                {
                  label: "New cross-match",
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
        reloadTooltip="Refresh cross-matches"
        filterPanel={
          <Card className="p-4">
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search cross-match number or sample..."
                  aria-label="Search cross-matches"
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
                  {CROSSMATCH_STATUS_OPTIONS.map((value) => (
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
          loadingText="Refreshing cross-matches..."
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
              title="No cross-matches found"
              description="Adjust the filters, or start a cross-match from an approved request."
            />
          }
          mobileCard={(row) => (
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm" style={{ fontWeight: 600 }}>
                  {row.crossMatchNumber}
                </span>
                <div className="flex items-center gap-1">
                  <BloodBankStatusBadge status={row.status} />
                  <BloodBankCrossMatchRowMenu
                    actions={getCrossMatchActions(row, can)}
                    onSelect={(action) => setPending({ action, crossMatch: row })}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                <span>{requestLabels[row.requestId]?.requestNumber ?? "—"}</span>
                <span>{componentLabels[row.componentId]?.componentNumber ?? "—"}</span>
                <BloodGroupBadge group={componentLabels[row.componentId]?.bloodGroup} />
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                Sample {row.sampleReference} · {formatDateTime(row.createdAt)}
              </div>
            </div>
          )}
        />
      </div>

      <BloodBankCrossMatchCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={reload}
      />
      <BloodBankCrossMatchActionDialogs
        pending={pending}
        onClose={() => setPending(null)}
        onDone={() => {
          setPending(null);
          reload();
        }}
      />
    </>
  );
}

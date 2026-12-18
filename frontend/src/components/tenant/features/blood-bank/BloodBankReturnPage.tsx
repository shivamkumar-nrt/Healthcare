"use client";

import { useCallback, useMemo, useState } from "react";
import { ClipboardCheck, Eye, Plus, RotateCcw } from "lucide-react";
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
  bloodBankReturnsService,
  type BloodBankReturn,
} from "@/services/blood-bank-returns.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { buildPlainListQuery, formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { useBloodBankList } from "./use-blood-bank-list";
import {
  useComponentRefs,
  useIssueRefs,
  useMasterNames,
} from "./BloodBankIssueRefs";
import { BloodBankIssueRowMenu, type RowMenuItem } from "./BloodBankIssueRowMenu";
import { BloodBankReturnCreateDialog } from "./BloodBankReturnCreateDialog";
import { BloodBankReturnEvaluateDialog } from "./BloodBankReturnEvaluateDialog";
import { BloodBankReturnSheet } from "./BloodBankReturnSheet";
import {
  getReturnRowActions,
  RETURN_PERMISSIONS,
  RETURN_STATUSES,
  type ReturnRowAction,
} from "./return.helpers";

const ALL = "all";

const MENU: Record<ReturnRowAction, RowMenuItem<ReturnRowAction>> = {
  view: { key: "view", label: "View", icon: Eye },
  evaluate: { key: "evaluate", label: "Evaluate", icon: ClipboardCheck },
};

export function BloodBankReturnPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();

  const [status, setStatus] = useState(ALL);
  const [createOpen, setCreateOpen] = useState(false);
  const [viewing, setViewing] = useState<BloodBankReturn | null>(null);
  const [evaluating, setEvaluating] = useState<BloodBankReturn | null>(null);

  const filters = useMemo(() => ({ status: status === ALL ? "" : status }), [status]);
  const fetcher = useCallback((query: string) => bloodBankReturnsService.list(query), []);
  const list = useBloodBankList<BloodBankReturn>({
    fetcher,
    defaultSort: "returnedAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load returns",
  });

  const reasons = useMasterNames("RETURN_REASON");
  const issues = useIssueRefs(list.rows.map((row) => row.issueId));
  const components = useComponentRefs(list.rows.map((row) => row.componentId));

  const resetAll = () => {
    setStatus(ALL);
    list.resetCriteria();
  };

  const handleAction = useCallback((action: ReturnRowAction, row: BloodBankReturn) => {
    if (action === "view") setViewing(row);
    if (action === "evaluate") setEvaluating(row);
  }, []);

  const columns = useMemo<ColumnDef<BloodBankReturn>[]>(
    () => [
      {
        accessorKey: "returnNumber",
        header: "Return",
        cell: ({ row }) => (
          <span className="text-sm" style={{ fontWeight: 600 }}>
            {row.original.returnNumber}
          </span>
        ),
      },
      {
        id: "issue",
        header: "Issue",
        enableSorting: false,
        cell: ({ row }) => issues[row.original.issueId]?.issueNumber ?? "—",
      },
      {
        id: "component",
        header: "Component",
        enableSorting: false,
        cell: ({ row }) => components[row.original.componentId]?.componentNumber ?? "—",
      },
      {
        id: "reason",
        header: "Reason",
        enableSorting: false,
        cell: ({ row }) => reasons[row.original.reason] ?? row.original.reason,
      },
      {
        accessorKey: "returnedAt",
        header: "Returned at",
        cell: ({ row }) => formatDateTime(row.original.returnedAt),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
      {
        id: "finalOutcome",
        header: "Final outcome",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.finalOutcome ? (
            <BloodBankStatusBadge status={row.original.finalOutcome} />
          ) : (
            "—"
          ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodBankIssueRowMenu
            items={getReturnRowActions(row.original.status, can).map((key) => MENU[key])}
            onSelect={(key) => handleAction(key, row.original)}
          />
        ),
      },
    ],
    [issues, components, reasons, can, handleAction],
  );

  return (
    <>
      <PageHeader
        title="Returns"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Returns" },
        ]}
        actions={
          can(RETURN_PERMISSIONS.create)
            ? [
                {
                  label: "Record return",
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
        onReload={() => list.reload()}
        isReloading={list.loading}
        reloadTooltip="Refresh returns"
        filterPanel={
          <Card className="p-4">
            <div className="grid gap-3 md:grid-cols-3">
              <Input
                placeholder="Search return number..."
                value={list.search}
                onChange={(event) => list.setSearch(event.target.value)}
                className="h-9 text-sm"
                maxLength={60}
              />
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-9 text-sm w-full">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All statuses</SelectItem>
                  {RETURN_STATUSES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanizeStatus(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex justify-end">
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
            </div>
          </Card>
        }
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          loadingText="Refreshing returns..."
          manualPagination
          manualSorting
          pageIndex={list.page - 1}
          pageSize={list.pageSize}
          pageCount={list.totalPages}
          totalRows={list.totalRows}
          onPageChange={(index) => list.setPage(index + 1)}
          onPageSizeChange={list.setPageSize}
          onSortingChange={list.setSorting}
          onRowClick={(row) => setViewing(row)}
          emptyState={
            <BloodBankEmptyState
              title="No returns found"
              description="Adjust the filters, or record a returned unit."
            />
          }
          mobileCard={(row) => (
            <button
              type="button"
              onClick={() => setViewing(row)}
              className="w-full text-left rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm" style={{ fontWeight: 600 }}>
                  {row.returnNumber}
                </span>
                <BloodBankStatusBadge status={row.status} />
              </div>
              <div className="text-xs text-gray-600 dark:text-zinc-400">
                {components[row.componentId]?.componentNumber ?? "—"} ·{" "}
                {reasons[row.reason] ?? row.reason}
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                {formatDateTime(row.returnedAt)}
              </div>
            </button>
          )}
        />
      </div>

      {createOpen ? (
        <BloodBankReturnCreateDialog
          onClose={() => setCreateOpen(false)}
          onDone={() => {
            setCreateOpen(false);
            list.reload();
          }}
        />
      ) : null}

      <BloodBankReturnSheet
        returned={viewing}
        onClose={() => setViewing(null)}
        onEvaluate={(row) => {
          setViewing(null);
          setEvaluating(row);
        }}
      />

      {evaluating ? (
        <BloodBankReturnEvaluateDialog
          returned={evaluating}
          onClose={() => setEvaluating(null)}
          onDone={() => {
            setEvaluating(null);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

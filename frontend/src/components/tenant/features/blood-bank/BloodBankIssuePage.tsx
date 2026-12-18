"use client";

import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Eye, PackageCheck, RotateCcw, Syringe, X } from "lucide-react";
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
  bloodBankIssuesService,
  type BloodBankIssue,
} from "@/services/blood-bank-issues.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { buildPlainListQuery, formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { useBloodBankList } from "./use-blood-bank-list";
import {
  useComponentRefs,
  useDepartmentNames,
  useRequestRefs,
} from "./BloodBankIssueRefs";
import { BloodBankIssueDialog } from "./BloodBankIssueDialog";
import { BloodBankIssueRowMenu, type RowMenuItem } from "./BloodBankIssueRowMenu";
import { BloodBankIssueSheet } from "./BloodBankIssueSheet";
import { BloodBankReturnCreateDialog } from "./BloodBankReturnCreateDialog";
import { BloodBankTransfusionStartDialog } from "./BloodBankTransfusionStartDialog";
import {
  getIssueRowActions,
  ISSUE_PERMISSIONS,
  ISSUE_STATUSES,
  type IssueRowAction,
} from "./issue.helpers";

const ALL = "all";

const MENU: Record<IssueRowAction, RowMenuItem<IssueRowAction>> = {
  view: { key: "view", label: "View", icon: Eye },
  startTransfusion: { key: "startTransfusion", label: "Start transfusion", icon: Syringe },
  recordReturn: { key: "recordReturn", label: "Record return", icon: RotateCcw },
};

export function BloodBankIssuePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { user } = useAuth();
  const can = useBloodBankCan();
  const searchParams = useSearchParams();

  const linkedRequestId = searchParams.get("requestId") ?? "";
  const linkedReservationId = searchParams.get("reservationId");
  const canIssue = can(ISSUE_PERMISSIONS.create);

  const [status, setStatus] = useState(ALL);
  const [requestId, setRequestId] = useState(linkedRequestId);
  const [issueOpen, setIssueOpen] = useState(false);
  const [linkDismissed, setLinkDismissed] = useState(false);
  const [viewing, setViewing] = useState<BloodBankIssue | null>(null);
  const [transfusionFor, setTransfusionFor] = useState<BloodBankIssue | null>(null);
  const [returnFor, setReturnFor] = useState<BloodBankIssue | null>(null);

  // A deep link from the reservations screen opens the dialog once permissions have loaded.
  const linkOpen = canIssue && Boolean(linkedReservationId) && !linkDismissed;
  const dialogOpen = issueOpen || linkOpen;

  const filters = useMemo(
    () => ({ status: status === ALL ? "" : status, requestId }),
    [status, requestId],
  );

  const fetcher = useCallback(
    (query: string) => bloodBankIssuesService.list(query),
    [],
  );
  const list = useBloodBankList<BloodBankIssue>({
    fetcher,
    defaultSort: "issuedAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load issues",
  });

  const components = useComponentRefs(list.rows.map((row) => row.componentId));
  const requests = useRequestRefs(list.rows.map((row) => row.requestId));
  const departments = useDepartmentNames();
  const requestLabel = requests[requestId]?.requestNumber;

  const resetAll = () => {
    setStatus(ALL);
    setRequestId("");
    list.resetCriteria();
  };

  const closeDialog = () => {
    setIssueOpen(false);
    setLinkDismissed(true);
  };

  const handleAction = useCallback((action: IssueRowAction, row: BloodBankIssue) => {
    if (action === "view") setViewing(row);
    if (action === "startTransfusion") setTransfusionFor(row);
    if (action === "recordReturn") setReturnFor(row);
  }, []);

  const person = useCallback(
    (id: string) => (id === user?.id ? "You" : "Staff member"),
    [user?.id],
  );

  const columns = useMemo<ColumnDef<BloodBankIssue>[]>(
    () => [
      {
        accessorKey: "issueNumber",
        header: "Issue",
        cell: ({ row }) => (
          <span className="text-sm" style={{ fontWeight: 600 }}>
            {row.original.issueNumber}
          </span>
        ),
      },
      {
        id: "request",
        header: "Request",
        enableSorting: false,
        cell: ({ row }) => requests[row.original.requestId]?.requestNumber ?? "—",
      },
      {
        id: "component",
        header: "Component",
        enableSorting: false,
        cell: ({ row }) => components[row.original.componentId]?.componentNumber ?? "—",
      },
      {
        id: "bloodGroup",
        header: "Group",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodGroupBadge group={components[row.original.componentId]?.bloodGroup} />
        ),
      },
      {
        accessorKey: "issuedAt",
        header: "Issued at",
        cell: ({ row }) => formatDateTime(row.original.issuedAt),
      },
      {
        id: "staff",
        header: "Issued / authorised by",
        enableSorting: false,
        cell: ({ row }) =>
          `${person(row.original.issuedByUserId)} / ${person(row.original.authorizedByUserId)}`,
      },
      {
        id: "receiver",
        header: "Received by",
        enableSorting: false,
        cell: ({ row }) => {
          const department = row.original.receivingDepartmentId
            ? departments[row.original.receivingDepartmentId]
            : null;
          return [department, row.original.receivedByName].filter(Boolean).join(" · ") || "—";
        },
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
        cell: ({ row }) => (
          <BloodBankIssueRowMenu
            items={getIssueRowActions(row.original.status, can).map((key) => MENU[key])}
            onSelect={(key) => handleAction(key, row.original)}
          />
        ),
      },
    ],
    [requests, components, departments, person, can, handleAction],
  );

  return (
    <>
      <PageHeader
        title="Blood Issue"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Issues" },
        ]}
        actions={
          canIssue
            ? [
                {
                  label: "Issue blood",
                  icon: PackageCheck,
                  onClick: () => setIssueOpen(true),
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
        reloadTooltip="Refresh issues"
        filterPanel={
          <Card className="p-4 space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <Input
                placeholder="Search issue number..."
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
                  {ISSUE_STATUSES.map((value) => (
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
            {requestId ? (
              <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                Showing issues for request {requestLabel ?? "selected request"}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 gap-1 px-2"
                  onClick={() => setRequestId("")}
                >
                  <X className="h-3 w-3" /> Clear
                </Button>
              </div>
            ) : null}
          </Card>
        }
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          loadingText="Refreshing issues..."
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
              title="No issues found"
              description="Adjust the filters, or issue a reserved unit."
            />
          }
          mobileCard={(row) => (
            <div className="w-full rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5">
              <button
                type="button"
                onClick={() => setViewing(row)}
                className="w-full text-left space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm" style={{ fontWeight: 600 }}>
                    {row.issueNumber}
                  </span>
                  <BloodBankStatusBadge status={row.status} />
                </div>
                <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                  <BloodGroupBadge group={components[row.componentId]?.bloodGroup} />
                  <span>{components[row.componentId]?.componentNumber ?? "—"}</span>
                  <span>{requests[row.requestId]?.requestNumber ?? ""}</span>
                </div>
                <div className="text-xs text-gray-500 dark:text-zinc-400">
                  {formatDateTime(row.issuedAt)}
                </div>
              </button>
            </div>
          )}
        />
      </div>

      {dialogOpen ? (
        <BloodBankIssueDialog
          initialReservationId={linkOpen ? linkedReservationId : null}
          onClose={closeDialog}
          onDone={() => {
            closeDialog();
            list.reload();
          }}
        />
      ) : null}

      <BloodBankIssueSheet
        issue={viewing}
        onClose={() => setViewing(null)}
        onStartTransfusion={(issue) => {
          setViewing(null);
          setTransfusionFor(issue);
        }}
        onRecordReturn={(issue) => {
          setViewing(null);
          setReturnFor(issue);
        }}
      />

      {transfusionFor ? (
        <BloodBankTransfusionStartDialog
          initialIssueId={transfusionFor.id}
          onClose={() => setTransfusionFor(null)}
          onDone={() => {
            setTransfusionFor(null);
            list.reload();
          }}
        />
      ) : null}

      {returnFor ? (
        <BloodBankReturnCreateDialog
          initialIssueId={returnFor.id}
          onClose={() => setReturnFor(null)}
          onDone={() => {
            setReturnFor(null);
            list.reload();
          }}
        />
      ) : null}
    </>
  );
}

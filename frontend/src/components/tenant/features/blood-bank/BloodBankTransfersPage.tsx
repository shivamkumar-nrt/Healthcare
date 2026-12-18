"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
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
  bloodBankTransfersService,
  type BloodBankTransfer,
} from "@/services/blood-bank-transfers.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { buildPlainListQuery, formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { useBloodBankNameMap } from "./BloodBankCollectionHooks";
import { BloodBankDateRangeFilter } from "./BloodBankDateRangeFilter";
import { BloodBankListToolbarActions } from "./BloodBankListToolbar";
import { BloodBankTransferActionDialogs, type TransferDialogAction } from "./BloodBankTransferActionDialogs";
import { BloodBankTransferRowMenu } from "./BloodBankTransferRowMenu";
import {
  getTransferActions,
  TRANSFER_PERMISSIONS,
  TRANSFER_STATUSES,
  type TransferAction,
} from "./transfer.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";

export function BloodBankTransfersPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const bankNames = useBloodBankNameMap();

  const [status, setStatus] = useState(ALL);
  const [sourceBankId, setSourceBankId] = useState("");
  const [destinationBankId, setDestinationBankId] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const [dialog, setDialog] = useState<{
    action: TransferDialogAction;
    transfer: BloodBankTransfer;
  } | null>(null);

  const filters = useMemo(
    () => ({
      status,
      sourceBloodBankId: sourceBankId,
      destinationBloodBankId: destinationBankId,
      from: range.from,
      to: range.to,
    }),
    [status, sourceBankId, destinationBankId, range],
  );

  const fetcher = useCallback(
    (query: string) => bloodBankTransfersService.list(query),
    [],
  );
  const list = useBloodBankList<BloodBankTransfer>({
    fetcher,
    defaultSort: "createdAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load transfers",
  });

  const resetAll = () => {
    setStatus(ALL);
    setSourceBankId("");
    setDestinationBankId("");
    setRange({ from: "", to: "" });
    list.resetCriteria();
  };

  const handleAction = useCallback(
    (action: TransferAction, transfer: BloodBankTransfer) => {
      if (action === "view") navigateTo(`/blood-bank/transfers/${transfer.id}`);
      else if (action === "edit") navigateTo(`/blood-bank/transfers/${transfer.id}/edit`);
      else setDialog({ action, transfer });
    },
    [navigateTo],
  );

  const columns = useMemo<ColumnDef<BloodBankTransfer>[]>(
    () => [
      {
        accessorKey: "transferNumber",
        header: "Transfer",
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => navigateTo(`/blood-bank/transfers/${row.original.id}`)}
            className="text-sm text-gray-900 hover:underline dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {row.original.transferNumber}
          </button>
        ),
      },
      {
        id: "route",
        header: "From / to",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-xs">
            <div>{bankNames[row.original.sourceBloodBankId] ?? "—"}</div>
            <div className="text-gray-500 dark:text-zinc-400">
              to {bankNames[row.original.destinationBloodBankId] ?? "—"}
            </div>
          </div>
        ),
      },
      {
        id: "items",
        header: "Items",
        enableSorting: false,
        cell: ({ row }) => <span className="text-xs">{row.original.items.length}</span>,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "createdAt",
        header: "Created",
        cell: ({ row }) => <span className="text-xs">{formatDateTime(row.original.createdAt)}</span>,
      },
      {
        accessorKey: "dispatchedAt",
        header: "Dispatched",
        cell: ({ row }) => <span className="text-xs">{formatDateTime(row.original.dispatchedAt)}</span>,
      },
      {
        id: "receivedAt",
        header: "Received",
        enableSorting: false,
        cell: ({ row }) => <span className="text-xs">{formatDateTime(row.original.receivedAt)}</span>,
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodBankTransferRowMenu
            actions={getTransferActions(row.original.status, can)}
            onSelect={(action) => handleAction(action, row.original)}
          />
        ),
      },
    ],
    [bankNames, can, handleAction, navigateTo],
  );

  return (
    <>
      <PageHeader
        title="Blood Transfers"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Transfers" },
        ]}
        actions={
          can(TRANSFER_PERMISSIONS.create)
            ? [
                {
                  label: "New transfer",
                  icon: Plus,
                  onClick: () => navigateTo("/blood-bank/transfers/add"),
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
        reloadTooltip="Refresh transfers"
        filterPanel={
          <Card className="p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search transfer number..."
                  aria-label="Search transfer number"
                  value={list.search}
                  onChange={(event) => list.setSearch(event.target.value)}
                  className="h-9 pl-9 text-sm"
                  maxLength={60}
                />
              </div>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-9 w-full text-sm" aria-label="Status">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All statuses</SelectItem>
                  {TRANSFER_STATUSES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanizeStatus(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <BloodBankBankSelect
                value={sourceBankId}
                onChange={(id) => setSourceBankId(id)}
                allowAll
                allLabel="Any source bank"
              />
              <BloodBankBankSelect
                value={destinationBankId}
                onChange={(id) => setDestinationBankId(id)}
                allowAll
                allLabel="Any destination bank"
              />
              <BloodBankDateRangeFilter label="Created" value={range} onChange={setRange} />
              <div className="flex items-end justify-end md:col-span-1 xl:col-start-4">
                <BloodBankListToolbarActions
                  onReload={() => void list.reload()}
                  onReset={resetAll}
                  loading={list.loading}
                  refreshLabel="Refresh transfers"
                />
              </div>
            </div>
          </Card>
        }
      />

      <div className="space-y-4 px-4 pb-6 pt-4">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          Transfers move available components between blood banks of this hospital.
        </p>
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          loadingText="Refreshing transfers..."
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
              title="No transfers found"
              description="Adjust the filters, or create a transfer between two blood banks."
            />
          }
          mobileCard={(transfer) => (
            <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => navigateTo(`/blood-bank/transfers/${transfer.id}`)}
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {transfer.transferNumber}
                </button>
                <BloodBankTransferRowMenu
                  actions={getTransferActions(transfer.status, can)}
                  onSelect={(action) => handleAction(action, transfer)}
                />
              </div>
              <div className="text-xs text-gray-600 dark:text-zinc-400">
                {bankNames[transfer.sourceBloodBankId] ?? "—"} to{" "}
                {bankNames[transfer.destinationBloodBankId] ?? "—"}
              </div>
              <div className="flex items-center gap-2 text-xs">
                <BloodBankStatusBadge status={transfer.status} />
                <span>{transfer.items.length} item{transfer.items.length === 1 ? "" : "s"}</span>
              </div>
            </div>
          )}
        />
      </div>

      <BloodBankTransferActionDialogs
        action={dialog?.action ?? null}
        transfer={dialog?.transfer ?? null}
        bankNames={bankNames}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          void list.reload();
        }}
      />
    </>
  );
}

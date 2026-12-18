"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useAuth } from "@/contexts/AuthContext";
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
  bloodBankDisposalService,
  type BloodBankDisposal,
} from "@/services/blood-bank-disposal.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import {
  BLOOD_GROUPS,
  buildPlainListQuery,
  formatDateTime,
  humanizeStatus,
} from "./blood-bank.helpers";
import {
  BloodBankDisposalActionDialogs,
  BloodBankDisposalRowMenu,
  type DisposalDialogAction,
} from "./BloodBankDisposalActions";
import { BloodBankDisposalRequestDialog } from "./BloodBankDisposalRequestDialog";
import { BloodBankDateRangeFilter } from "./BloodBankDateRangeFilter";
import { BloodBankListToolbarActions } from "./BloodBankListToolbar";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import {
  DISPOSAL_PERMISSIONS,
  DISPOSAL_STATUSES,
  getDisposalActions,
  type DisposalAction,
} from "./disposal.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";

function itemLabel(row: BloodBankDisposal): string {
  return row.componentNumber ?? row.unitNumber ?? "—";
}

export function BloodBankDisposalPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { user } = useAuth();
  const can = useBloodBankCan();

  const [status, setStatus] = useState(ALL);
  const [reasonCode, setReasonCode] = useState("");
  const [bloodGroup, setBloodGroup] = useState(ALL);
  const [range, setRange] = useState({ from: "", to: "" });
  const [dialog, setDialog] = useState<{
    action: DisposalDialogAction;
    disposal: BloodBankDisposal;
  } | null>(null);
  const [requestOpen, setRequestOpen] = useState(false);

  const filters = useMemo(
    () => ({
      status,
      reasonCode,
      bloodGroup,
      requestedFrom: range.from,
      requestedTo: range.to,
    }),
    [status, reasonCode, bloodGroup, range],
  );
  const fetcher = useCallback((query: string) => bloodBankDisposalService.list(query), []);
  const list = useBloodBankList<BloodBankDisposal>({
    fetcher,
    defaultSort: "requestedAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load disposals",
  });

  const resetAll = () => {
    setStatus(ALL);
    setReasonCode("");
    setBloodGroup(ALL);
    setRange({ from: "", to: "" });
    list.resetCriteria();
  };

  const handleAction = useCallback(
    (action: DisposalAction, disposal: BloodBankDisposal) => {
      if (action === "view") navigateTo(`/blood-bank/disposal/${disposal.id}`);
      else setDialog({ action, disposal });
    },
    [navigateTo],
  );

  const columns = useMemo<ColumnDef<BloodBankDisposal>[]>(
    () => [
      {
        accessorKey: "disposalNumber",
        header: "Disposal",
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => navigateTo(`/blood-bank/disposal/${row.original.id}`)}
            className="text-sm text-gray-900 hover:underline dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {row.original.disposalNumber}
          </button>
        ),
      },
      {
        id: "item",
        header: "Unit / component",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-xs">
            <div style={{ fontWeight: 600 }}>{itemLabel(row.original)}</div>
            {row.original.componentNumber && row.original.unitNumber ? (
              <div className="text-gray-500 dark:text-zinc-400">Unit {row.original.unitNumber}</div>
            ) : null}
          </div>
        ),
      },
      {
        id: "bloodGroup",
        header: "Group",
        enableSorting: false,
        cell: ({ row }) => <BloodGroupBadge group={row.original.bloodGroup} />,
      },
      {
        id: "reason",
        header: "Reason",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-xs">
            <div>{humanizeStatus(row.original.reasonCode)}</div>
            {row.original.category ? (
              <div className="text-gray-500 dark:text-zinc-400">{row.original.category}</div>
            ) : null}
          </div>
        ),
      },
      {
        id: "previousStatus",
        header: "Previous status",
        enableSorting: false,
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.previousStatus} />,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: "requestedAt",
        header: "Requested",
        cell: ({ row }) => <span className="text-xs">{formatDateTime(row.original.requestedAt)}</span>,
      },
      {
        id: "requester",
        header: "Requested by",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs">
            {row.original.requestedByUserId === user?.id ? "You" : "Staff member"}
          </span>
        ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodBankDisposalRowMenu
            actions={getDisposalActions(row.original.status, can)}
            onSelect={(action) => handleAction(action, row.original)}
          />
        ),
      },
    ],
    [can, handleAction, navigateTo, user?.id],
  );

  return (
    <>
      <PageHeader
        title="Blood Disposal"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Disposal" },
        ]}
        actions={
          can(DISPOSAL_PERMISSIONS.create)
            ? [
                {
                  label: "Request disposal",
                  icon: Plus,
                  onClick: () => setRequestOpen(true),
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
        reloadTooltip="Refresh disposals"
        filterPanel={
          <Card className="p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search disposal or unit number..."
                  aria-label="Search disposal or unit number"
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
                  {DISPOSAL_STATUSES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanizeStatus(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <BloodBankMasterSelect
                type="DISPOSAL_REASON"
                value={reasonCode}
                onChange={(code) => setReasonCode(code)}
                allowAll
                allLabel="All reasons"
              />
              <Select value={bloodGroup} onValueChange={setBloodGroup}>
                <SelectTrigger className="h-9 w-full text-sm" aria-label="Blood group">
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
              <BloodBankDateRangeFilter label="Requested" value={range} onChange={setRange} />
              <div className="flex items-end justify-end md:col-span-2 xl:col-span-3">
                <BloodBankListToolbarActions
                  onReload={() => void list.reload()}
                  onReset={resetAll}
                  loading={list.loading}
                  refreshLabel="Refresh disposals"
                />
              </div>
            </div>
          </Card>
        }
      />

      <div className="space-y-4 px-4 pb-6 pt-4">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          Disposal is the approved, physical destruction of a unit or component. Expiry only marks
          stock, and wastage records volume lost in handling.
        </p>
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          loadingText="Refreshing disposals..."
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
              title="No disposals found"
              description="Adjust the filters, or request a disposal from the expiry queue."
            />
          }
          mobileCard={(row) => (
            <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => navigateTo(`/blood-bank/disposal/${row.id}`)}
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {row.disposalNumber}
                </button>
                <BloodBankDisposalRowMenu
                  actions={getDisposalActions(row.status, can)}
                  onSelect={(action) => handleAction(action, row)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <BloodGroupBadge group={row.bloodGroup} />
                <span>{itemLabel(row)}</span>
                <BloodBankStatusBadge status={row.status} />
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                {humanizeStatus(row.reasonCode)} · {formatDateTime(row.requestedAt)}
              </div>
            </div>
          )}
        />
      </div>

      <BloodBankDisposalActionDialogs
        action={dialog?.action ?? null}
        disposal={dialog?.disposal ?? null}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          void list.reload();
        }}
      />

      {requestOpen ? (
        <BloodBankDisposalRequestDialog
          onClose={() => setRequestOpen(false)}
          onCreated={(created) => {
            setRequestOpen(false);
            void list.reload();
            navigateTo(`/blood-bank/disposal/${created.id}`);
          }}
        />
      ) : null}
    </>
  );
}

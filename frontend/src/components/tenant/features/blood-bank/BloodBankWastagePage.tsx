"use client";

import { useCallback, useMemo, useState } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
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
  bloodBankWastageService,
  type BloodBankWastage,
} from "@/services/blood-bank-wastage.service";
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
  formatVolume,
  humanizeStatus,
} from "./blood-bank.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import { useBloodBankNameMap } from "./BloodBankCollectionHooks";
import { BloodBankCollectionReasonDialog } from "./BloodBankCollectionReasonDialog";
import { BloodBankDateRangeFilter } from "./BloodBankDateRangeFilter";
import { BloodBankListToolbarActions } from "./BloodBankListToolbar";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { BloodBankWastageFormDialog } from "./BloodBankWastageFormDialog";
import {
  getWastageActions,
  WASTAGE_PERMISSIONS,
  WASTAGE_SCOPE_NOTE,
  WASTAGE_STATUSES,
  type WastageAction,
} from "./wastage.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";

function WastageActionButtons({
  wastage,
  actions,
  onSelect,
}: {
  wastage: BloodBankWastage;
  actions: WastageAction[];
  onSelect: (action: WastageAction, wastage: BloodBankWastage) => void;
}) {
  if (actions.length === 0) return null;
  return (
    <div className="flex items-center gap-1.5">
      {actions.includes("approve") ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1"
          onClick={() => onSelect("approve", wastage)}
        >
          <Check className="h-3.5 w-3.5" /> Approve
        </Button>
      ) : null}
      {actions.includes("reject") ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1 text-red-600"
          onClick={() => onSelect("reject", wastage)}
        >
          <X className="h-3.5 w-3.5" /> Reject
        </Button>
      ) : null}
    </div>
  );
}

export function BloodBankWastagePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const bankNames = useBloodBankNameMap();

  const [status, setStatus] = useState(ALL);
  const [reasonCode, setReasonCode] = useState("");
  const [bloodGroup, setBloodGroup] = useState(ALL);
  const [componentCode, setComponentCode] = useState("");
  const [bankId, setBankId] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const [formOpen, setFormOpen] = useState(false);
  const [decision, setDecision] = useState<{
    action: WastageAction;
    wastage: BloodBankWastage;
  } | null>(null);

  const filters = useMemo(
    () => ({
      status,
      reasonCode,
      bloodGroup,
      componentCode,
      bloodBankId: bankId,
      wastedFrom: range.from,
      wastedTo: range.to,
    }),
    [status, reasonCode, bloodGroup, componentCode, bankId, range],
  );
  const fetcher = useCallback((query: string) => bloodBankWastageService.list(query), []);
  const list = useBloodBankList<BloodBankWastage>({
    fetcher,
    defaultSort: "wastedAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load wastage",
  });

  const resetAll = () => {
    setStatus(ALL);
    setReasonCode("");
    setBloodGroup(ALL);
    setComponentCode("");
    setBankId("");
    setRange({ from: "", to: "" });
    list.resetCriteria();
  };

  const select = useCallback(
    (action: WastageAction, wastage: BloodBankWastage) => setDecision({ action, wastage }),
    [],
  );

  const columns = useMemo<ColumnDef<BloodBankWastage>[]>(
    () => [
      {
        accessorKey: "wastageNumber",
        header: "Wastage",
        cell: ({ row }) => (
          <span className="text-sm" style={{ fontWeight: 600 }}>
            {row.original.wastageNumber}
          </span>
        ),
      },
      {
        id: "component",
        header: "Component",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-xs">
            <div>{row.original.componentCode}</div>
            {row.original.componentId ? (
              <button
                type="button"
                onClick={() => navigateTo(`/blood-bank/inventory/${row.original.componentId}`)}
                className="text-gray-500 hover:underline dark:text-zinc-400"
              >
                Open component
              </button>
            ) : (
              <span className="text-gray-500 dark:text-zinc-400">Entered manually</span>
            )}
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
        id: "volume",
        header: "Volume",
        enableSorting: false,
        cell: ({ row }) => <span className="text-xs">{formatVolume(row.original.volumeMl)}</span>,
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
        id: "reason",
        header: "Reason",
        enableSorting: false,
        cell: ({ row }) => <span className="text-xs">{humanizeStatus(row.original.reasonCode)}</span>,
      },
      {
        accessorKey: "wastedAt",
        header: "Wasted at",
        cell: ({ row }) => <span className="text-xs">{formatDateTime(row.original.wastedAt)}</span>,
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
          <WastageActionButtons
            wastage={row.original}
            actions={getWastageActions(row.original.status, can)}
            onSelect={select}
          />
        ),
      },
    ],
    [bankNames, can, navigateTo, select],
  );

  return (
    <>
      <PageHeader
        title="Blood Wastage"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Wastage" },
        ]}
        actions={
          can(WASTAGE_PERMISSIONS.create)
            ? [
                {
                  label: "Record wastage",
                  icon: Plus,
                  onClick: () => setFormOpen(true),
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
        reloadTooltip="Refresh wastage"
        filterPanel={
          <Card className="p-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  placeholder="Search wastage number..."
                  aria-label="Search wastage number"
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
                  {WASTAGE_STATUSES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanizeStatus(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <BloodBankMasterSelect
                type="WASTAGE_REASON"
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
              <BloodBankMasterSelect
                type="COMPONENT"
                value={componentCode}
                onChange={(code) => setComponentCode(code)}
                allowAll
                allLabel="All components"
              />
              {can(WASTAGE_PERMISSIONS.facilityRead) ? (
                <BloodBankBankSelect value={bankId} onChange={(id) => setBankId(id)} allowAll />
              ) : null}
              <BloodBankDateRangeFilter label="Wasted" value={range} onChange={setRange} />
              <div className="flex items-end justify-end">
                <BloodBankListToolbarActions
                  onReload={() => void list.reload()}
                  onReset={resetAll}
                  loading={list.loading}
                  refreshLabel="Refresh wastage"
                />
              </div>
            </div>
          </Card>
        }
      />

      <div className="space-y-4 px-4 pb-6 pt-4">
        <p className="text-xs text-gray-500 dark:text-zinc-400">{WASTAGE_SCOPE_NOTE}</p>
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          loadingText="Refreshing wastage..."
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
              title="No wastage recorded"
              description="Adjust the filters, or record a wastage entry."
            />
          }
          mobileCard={(row) => (
            <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm" style={{ fontWeight: 600 }}>
                  {row.wastageNumber}
                </span>
                <BloodBankStatusBadge status={row.status} />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <BloodGroupBadge group={row.bloodGroup} />
                <span>{row.componentCode}</span>
                <span>{formatVolume(row.volumeMl)}</span>
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                {humanizeStatus(row.reasonCode)} · {formatDateTime(row.wastedAt)}
              </div>
              <WastageActionButtons
                wastage={row}
                actions={getWastageActions(row.status, can)}
                onSelect={select}
              />
            </div>
          )}
        />
      </div>

      {formOpen ? (
        <BloodBankWastageFormDialog
          onClose={() => setFormOpen(false)}
          onCreated={() => {
            setFormOpen(false);
            void list.reload();
          }}
        />
      ) : null}

      {decision?.action === "approve" ? (
        <BloodBankConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setDecision(null);
          }}
          title={`Approve ${decision.wastage.wastageNumber}?`}
          description="Approving confirms the loss is genuine. The person who reported it cannot approve it."
          confirmLabel="Approve"
          destructive={false}
          onConfirm={async () => {
            await bloodBankWastageService.approve(decision.wastage.id);
            toast.success(`${decision.wastage.wastageNumber} approved`);
            void list.reload();
          }}
        />
      ) : null}
      {decision?.action === "reject" ? (
        <BloodBankCollectionReasonDialog
          open
          onOpenChange={(open) => {
            if (!open) setDecision(null);
          }}
          title={`Reject ${decision.wastage.wastageNumber}?`}
          description="Rejecting says the entry is not accepted as wastage. Give the reason so the reporter can see it."
          confirmLabel="Reject wastage"
          onConfirm={async (reason) => {
            await bloodBankWastageService.reject(decision.wastage.id, reason);
            toast.success(`${decision.wastage.wastageNumber} rejected`);
            void list.reload();
          }}
        />
      ) : null}
    </>
  );
}

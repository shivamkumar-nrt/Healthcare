"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Eye, Pencil, RotateCcw } from "lucide-react";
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
  bloodBankReactionsService,
  type BloodBankReaction,
} from "@/services/blood-bank-reactions.service";
import { BloodBankEmptyState, BloodBankStatusBadge, useBloodBankCan } from "./blood-bank-ui";
import { buildPlainListQuery, formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { useBloodBankList } from "./use-blood-bank-list";
import { useMasterNames, useTransfusionRefs } from "./BloodBankIssueRefs";
import { BloodBankIssueRowMenu, type RowMenuItem } from "./BloodBankIssueRowMenu";
import { BloodBankReactionSheet } from "./BloodBankReactionSheet";
import { BloodBankReactionUpdateDialog } from "./BloodBankReactionUpdateDialog";
import {
  getReactionRowActions,
  REACTION_STATUSES,
  type ReactionRowAction,
} from "./reaction.helpers";

const ALL = "all";

const MENU: Record<ReactionRowAction, RowMenuItem<ReactionRowAction>> = {
  view: { key: "view", label: "View", icon: Eye },
  update: { key: "update", label: "Update investigation", icon: Pencil },
};

export function BloodBankReactionsTab({
  registerReload,
}: {
  registerReload: (reload: () => void) => void;
}) {
  const can = useBloodBankCan();
  const [status, setStatus] = useState(ALL);
  const [viewing, setViewing] = useState<BloodBankReaction | null>(null);
  const [updating, setUpdating] = useState<BloodBankReaction | null>(null);

  const filters = useMemo(
    () => ({ investigationStatus: status === ALL ? "" : status }),
    [status],
  );
  const fetcher = useCallback((query: string) => bloodBankReactionsService.list(query), []);
  const list = useBloodBankList<BloodBankReaction>({
    fetcher,
    defaultSort: "occurredAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load reactions",
  });
  const { reload } = list;
  useEffect(() => registerReload(reload), [registerReload, reload]);

  const categories = useMasterNames("REACTION_CATEGORY");
  const transfusions = useTransfusionRefs(list.rows.map((row) => row.transfusionId));

  const handleAction = useCallback((action: ReactionRowAction, row: BloodBankReaction) => {
    if (action === "view") setViewing(row);
    if (action === "update") setUpdating(row);
  }, []);

  const columns = useMemo<ColumnDef<BloodBankReaction>[]>(
    () => [
      {
        accessorKey: "reactionNumber",
        header: "Reaction",
        cell: ({ row }) => (
          <span className="text-sm" style={{ fontWeight: 600 }}>
            {row.original.reactionNumber}
          </span>
        ),
      },
      {
        id: "transfusion",
        header: "Transfusion",
        enableSorting: false,
        cell: ({ row }) => transfusions[row.original.transfusionId]?.transfusionNumber ?? "—",
      },
      {
        accessorKey: "occurredAt",
        header: "Occurred at",
        cell: ({ row }) => formatDateTime(row.original.occurredAt),
      },
      {
        id: "category",
        header: "Category",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.category ? (categories[row.original.category] ?? row.original.category) : "—",
      },
      {
        id: "investigationStatus",
        header: "Investigation",
        enableSorting: false,
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.investigationStatus} />,
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodBankIssueRowMenu
            items={getReactionRowActions(row.original.investigationStatus, can).map((key) => MENU[key])}
            onSelect={(key) => handleAction(key, row.original)}
          />
        ),
      },
    ],
    [transfusions, categories, can, handleAction],
  );

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-3">
          <Input
            placeholder="Search reaction number..."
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
              {REACTION_STATUSES.map((value) => (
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
              onClick={() => {
                setStatus(ALL);
                list.resetCriteria();
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </Button>
          </div>
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={list.rows}
        loading={list.loading}
        loadingText="Refreshing reactions..."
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
            title="No reactions found"
            description="Adjust the filters. Reactions appear here once they are reported."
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
                {row.reactionNumber}
              </span>
              <BloodBankStatusBadge status={row.investigationStatus} />
            </div>
            <div className="text-xs text-gray-600 dark:text-zinc-400">
              {transfusions[row.transfusionId]?.transfusionNumber ?? "—"}
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {formatDateTime(row.occurredAt)}
            </div>
          </button>
        )}
      />

      <BloodBankReactionSheet
        reaction={viewing}
        onClose={() => setViewing(null)}
        onUpdate={(row) => {
          setViewing(null);
          setUpdating(row);
        }}
      />
      {updating ? (
        <BloodBankReactionUpdateDialog
          reaction={updating}
          onClose={() => setUpdating(null)}
          onDone={() => {
            setUpdating(null);
            list.reload();
          }}
        />
      ) : null}
    </div>
  );
}

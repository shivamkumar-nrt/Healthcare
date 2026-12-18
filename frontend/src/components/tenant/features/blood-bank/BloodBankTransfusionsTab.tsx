"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardPlus,
  Eye,
  OctagonX,
  RotateCcw,
  TriangleAlert,
} from "lucide-react";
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
  bloodBankTransfusionsService,
  type BloodBankTransfusion,
} from "@/services/blood-bank-transfusions.service";
import { BloodBankEmptyState, BloodBankStatusBadge, useBloodBankCan } from "./blood-bank-ui";
import { buildPlainListQuery, formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { useBloodBankList } from "./use-blood-bank-list";
import { useComponentRefs, useIssueRefs } from "./BloodBankIssueRefs";
import { BloodBankIssueRowMenu, type RowMenuItem } from "./BloodBankIssueRowMenu";
import {
  BloodBankTransfusionCompleteDialog,
  BloodBankTransfusionStopDialog,
} from "./BloodBankTransfusionActionDialogs";
import { BloodBankTransfusionSheet } from "./BloodBankTransfusionSheet";
import {
  getTransfusionActions,
  TRANSFUSION_STATUSES,
  type TransfusionAction,
} from "./transfusion.helpers";

const ALL = "all";

const MENU: Record<TransfusionAction, RowMenuItem<TransfusionAction>> = {
  view: { key: "view", label: "View", icon: Eye },
  observe: { key: "observe", label: "Add observation", icon: ClipboardPlus },
  complete: { key: "complete", label: "Complete", icon: CheckCircle2 },
  stop: { key: "stop", label: "Stop", icon: OctagonX, danger: true },
  reportReaction: { key: "reportReaction", label: "Report reaction", icon: TriangleAlert },
};

export function BloodBankTransfusionsTab({
  registerReload,
  onReportReaction,
}: {
  registerReload: (reload: () => void) => void;
  onReportReaction: (transfusion: BloodBankTransfusion) => void;
}) {
  const can = useBloodBankCan();
  const [status, setStatus] = useState(ALL);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [completing, setCompleting] = useState<BloodBankTransfusion | null>(null);
  const [stopping, setStopping] = useState<BloodBankTransfusion | null>(null);

  const filters = useMemo(() => ({ status: status === ALL ? "" : status }), [status]);
  const fetcher = useCallback((query: string) => bloodBankTransfusionsService.list(query), []);
  const list = useBloodBankList<BloodBankTransfusion>({
    fetcher,
    defaultSort: "startedAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load transfusions",
  });
  const { reload } = list;
  useEffect(() => registerReload(reload), [registerReload, reload]);

  const issues = useIssueRefs(list.rows.map((row) => row.issueId));
  const components = useComponentRefs(list.rows.map((row) => row.componentId));

  const handleAction = useCallback(
    (action: TransfusionAction, row: BloodBankTransfusion) => {
      if (action === "view" || action === "observe") setViewingId(row.id);
      if (action === "complete") setCompleting(row);
      if (action === "stop") setStopping(row);
      if (action === "reportReaction") onReportReaction(row);
    },
    [onReportReaction],
  );

  const columns = useMemo<ColumnDef<BloodBankTransfusion>[]>(
    () => [
      {
        accessorKey: "transfusionNumber",
        header: "Transfusion",
        cell: ({ row }) => (
          <span className="text-sm" style={{ fontWeight: 600 }}>
            {row.original.transfusionNumber}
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
        accessorKey: "startedAt",
        header: "Started",
        cell: ({ row }) => formatDateTime(row.original.startedAt),
      },
      {
        accessorKey: "endedAt",
        header: "Ended",
        cell: ({ row }) => formatDateTime(row.original.endedAt),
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
            items={getTransfusionActions(row.original.status, can).map((key) => MENU[key])}
            onSelect={(key) => handleAction(key, row.original)}
          />
        ),
      },
    ],
    [issues, components, can, handleAction],
  );

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-3">
          <Input
            placeholder="Search transfusion number..."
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
              {TRANSFUSION_STATUSES.map((value) => (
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
        loadingText="Refreshing transfusions..."
        manualPagination
        manualSorting
        pageIndex={list.page - 1}
        pageSize={list.pageSize}
        pageCount={list.totalPages}
        totalRows={list.totalRows}
        onPageChange={(index) => list.setPage(index + 1)}
        onPageSizeChange={list.setPageSize}
        onSortingChange={list.setSorting}
        onRowClick={(row) => setViewingId(row.id)}
        emptyState={
          <BloodBankEmptyState
            title="No transfusions found"
            description="Adjust the filters, or start a transfusion for an issued unit."
          />
        }
        mobileCard={(row) => (
          <button
            type="button"
            onClick={() => setViewingId(row.id)}
            className="w-full text-left rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm" style={{ fontWeight: 600 }}>
                {row.transfusionNumber}
              </span>
              <BloodBankStatusBadge status={row.status} />
            </div>
            <div className="text-xs text-gray-600 dark:text-zinc-400">
              {components[row.componentId]?.componentNumber ?? "—"} ·{" "}
              {issues[row.issueId]?.issueNumber ?? "—"}
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {formatDateTime(row.startedAt)}
            </div>
          </button>
        )}
      />

      <BloodBankTransfusionSheet
        transfusionId={viewingId}
        onClose={() => setViewingId(null)}
        onChanged={() => list.reload()}
        onReportReaction={(transfusion) => {
          setViewingId(null);
          onReportReaction(transfusion);
        }}
      />
      {completing ? (
        <BloodBankTransfusionCompleteDialog
          transfusion={completing}
          onClose={() => setCompleting(null)}
          onDone={() => {
            setCompleting(null);
            list.reload();
          }}
        />
      ) : null}
      {stopping ? (
        <BloodBankTransfusionStopDialog
          transfusion={stopping}
          onClose={() => setStopping(null)}
          onDone={() => {
            setStopping(null);
            list.reload();
          }}
        />
      ) : null}
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { Eye, Plus } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankEligibilityService,
  type BloodBankAssessment,
} from "@/services/blood-bank-eligibility.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDate, formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { useBloodBankList } from "./use-blood-bank-list";
import { ASSESSMENT_STATUSES } from "./eligibility.validation";
import { BloodBankDonorPicker } from "./BloodBankDonorPicker";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankListToolbarActions } from "./BloodBankListToolbar";
import {
  BloodBankDateRangeFilter,
  type DateRangeValue,
} from "./BloodBankDateRangeFilter";
import { BloodBankAssessmentDialog } from "./BloodBankAssessmentDialog";
import { BloodBankAssessmentDrawer } from "./BloodBankAssessmentDrawer";

const ALL = "all";
const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };

export function BloodBankAssessmentsTab() {
  const can = useBloodBankCan();
  const canCreate = can("tenant:blood_bank.eligibility:create");

  const [donorId, setDonorId] = useState("");
  const [bloodBankId, setBloodBankId] = useState("");
  const [status, setStatus] = useState(ALL);
  const [assessedRange, setAssessedRange] = useState(EMPTY_RANGE);
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<BloodBankAssessment | null>(null);

  const list = useBloodBankList<BloodBankAssessment>({
    fetcher: bloodBankEligibilityService.list,
    defaultSort: "assessedAt:DESC",
    errorMessage: "Failed to load assessments",
    filters: { donorId, bloodBankId, status },
    ranges: { assessedAt: assessedRange },
  });

  const reset = () => {
    setDonorId("");
    setBloodBankId("");
    setStatus(ALL);
    setAssessedRange(EMPTY_RANGE);
    list.resetCriteria();
  };

  const columns = useMemo<ColumnDef<BloodBankAssessment>[]>(
    () => [
      {
        accessorKey: "assessedAt",
        header: "Assessed At",
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setSelected(row.original)}
            className="text-sm text-gray-900 dark:text-white hover:underline"
            style={{ fontWeight: 600 }}
          >
            {formatDateTime(row.original.assessedAt)}
          </button>
        ),
      },
      {
        id: "donorNumber",
        header: "Donor",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.donorNumber ?? "—"}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Outcome",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
      {
        id: "deferredUntil",
        header: "Deferred Until",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {formatDate(row.original.deferredUntil)}
          </span>
        ),
      },
      {
        id: "reason",
        header: "Reason",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="block max-w-[18rem] truncate text-xs text-gray-600 dark:text-zinc-300">
            {row.original.reason ?? "—"}
          </span>
        ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            aria-label="View assessment"
            onClick={() => setSelected(row.original)}
          >
            <Eye className="w-4 h-4" />
          </Button>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="flex-1" />
            {canCreate ? (
              <Button
                type="button"
                size="sm"
                className="h-9"
                style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="w-3.5 h-3.5 mr-1.5" /> New assessment
              </Button>
            ) : null}
          </div>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <BloodBankDonorPicker
              value={donorId}
              onChange={(id) => setDonorId(id)}
              placeholder="Filter by donor"
              clearable
            />
            <BloodBankBankSelect
              value={bloodBankId}
              onChange={(id) => setBloodBankId(id)}
              allowAll
            />
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="h-9 text-sm w-full">
                <SelectValue placeholder="Outcome" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All outcomes</SelectItem>
                {ASSESSMENT_STATUSES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {humanizeStatus(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col md:flex-row md:items-end gap-3">
            <BloodBankDateRangeFilter
              label="Assessed date"
              value={assessedRange}
              onChange={setAssessedRange}
            />
            <div className="md:ml-auto">
              <BloodBankListToolbarActions
                onReload={() => void list.reload()}
                onReset={reset}
                loading={list.loading}
                refreshLabel="Refresh assessments"
              />
            </div>
          </div>
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={list.rows}
        loading={list.loading}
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
            title="No assessments found"
            description="Adjust the filters or record a new assessment."
          />
        }
        mobileCard={(assessment) => (
          <button
            type="button"
            onClick={() => setSelected(assessment)}
            className="w-full rounded-lg border border-gray-200 p-3 text-left space-y-1.5 dark:border-zinc-800"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                {assessment.donorNumber ?? "Donor"}
              </span>
              <BloodBankStatusBadge status={assessment.status} />
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {formatDateTime(assessment.assessedAt)}
            </div>
          </button>
        )}
      />

      <BloodBankAssessmentDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSaved={() => void list.reload()}
      />
      <BloodBankAssessmentDrawer
        assessment={selected}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}

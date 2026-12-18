"use client";

import { useMemo } from "react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import type {
  BloodBankReportColumn,
  BloodBankReportRow,
} from "@/services/blood-bank-reports.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
} from "./blood-bank-ui";
import {
  formatReportValue,
  isRightAligned,
  pickColumnKind,
  type ReportColumnKind,
} from "./reports.helpers";

function ReportCell({
  kind,
  value,
}: {
  kind: ReportColumnKind;
  value: BloodBankReportRow[string] | undefined;
}) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-gray-400">—</span>;
  }
  if (kind === "bloodGroup") return <BloodGroupBadge group={String(value)} />;
  if (kind === "status") return <BloodBankStatusBadge status={String(value)} />;
  const text = formatReportValue(kind, value);
  return (
    <span
      className={`block max-w-[16rem] truncate ${isRightAligned(kind) ? "text-right tabular-nums" : ""}`}
      title={text}
    >
      {text}
    </span>
  );
}

interface BloodBankReportTableProps {
  columns: BloodBankReportColumn[];
  rows: BloodBankReportRow[];
  loading: boolean;
  page: number;
  pageSize: number;
  totalPages: number;
  totalRows: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onSortingChange: (sorting: SortingState) => void;
  emptyDescription: string;
}

export function BloodBankReportTable({
  columns,
  rows,
  loading,
  page,
  pageSize,
  totalPages,
  totalRows,
  onPageChange,
  onPageSizeChange,
  onSortingChange,
  emptyDescription,
}: BloodBankReportTableProps) {
  const defs = useMemo<ColumnDef<BloodBankReportRow>[]>(
    () =>
      columns.map((column) => {
        const kind = pickColumnKind(
          column.key,
          rows.map((row) => row[column.key]),
        );
        const align = isRightAligned(kind) ? "text-right" : "";
        return {
          id: column.key,
          header: column.label,
          accessorFn: (row) => row[column.key],
          cell: ({ row }) => (
            <ReportCell kind={kind} value={row.original[column.key]} />
          ),
          meta: { className: align, headerClassName: align },
        };
      }),
    [columns, rows],
  );

  return (
    <DataTable
      columns={defs}
      data={rows}
      loading={loading}
      loadingText="Running report..."
      manualPagination
      manualSorting
      pageIndex={page - 1}
      pageSize={pageSize}
      pageCount={totalPages}
      totalRows={totalRows}
      onPageChange={(index) => onPageChange(index + 1)}
      onPageSizeChange={onPageSizeChange}
      onSortingChange={onSortingChange}
      emptyState={
        <BloodBankEmptyState
          title="No rows for this report"
          description={emptyDescription}
        />
      }
    />
  );
}

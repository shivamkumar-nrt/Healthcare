"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw, Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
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
  bloodBankTestingService,
  type BloodBankTest,
} from "@/services/blood-bank-testing.service";
import { BloodBankEmptyState, BloodBankStatusBadge } from "./blood-bank-ui";
import { useBloodBankTestTypeLabel } from "./use-test-type-label";
import { formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { withDomainParams } from "./collection.helpers";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";
const RESULT_STATUSES = ["PENDING", "ACCEPTABLE", "REACTIVE", "REJECTED", "CANCELLED"] as const;

interface Props {
  reloadKey: number;
  onOpenUnit: (unitId: string) => void;
}

export function BloodBankTestingAllTestsTab({ reloadKey, onOpenUnit }: Props) {
  const { user } = useAuth();
  const testLabel = useBloodBankTestTypeLabel();
  const [testType, setTestType] = useState("");
  const [resultStatus, setResultStatus] = useState(ALL);
  const [mineOnly, setMineOnly] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const domainParams = useMemo(
    () => ({
      testType,
      resultStatus: resultStatus === ALL ? "" : resultStatus,
      performer: mineOnly ? (user?.id ?? "") : "",
      from,
      to,
    }),
    [testType, resultStatus, mineOnly, user?.id, from, to],
  );
  const domainKey = JSON.stringify(domainParams);

  const fetcher = useCallback(
    (query: string) =>
      bloodBankTestingService.listTests(withDomainParams(query, domainParams)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- domainKey is the content key for domainParams
    [domainKey],
  );
  const list = useBloodBankList<BloodBankTest>({
    fetcher,
    defaultSort: "createdAt:DESC",
    errorMessage: "Failed to load test results",
  });
  const { setPage, reload } = list;

  useEffect(() => {
    setPage(1);
  }, [domainKey, setPage]);

  useEffect(() => {
    if (reloadKey > 0) void reload();
  }, [reloadKey, reload]);

  const reset = () => {
    setTestType("");
    setResultStatus(ALL);
    setMineOnly(false);
    setFrom("");
    setTo("");
    list.resetCriteria();
  };

  const columns = useMemo<ColumnDef<BloodBankTest>[]>(
    () => [
      {
        id: "unit",
        header: "Unit",
        enableSorting: false,
        cell: ({ row }) => <span style={{ fontWeight: 600 }}>{row.original.unitNumber ?? "—"}</span>,
      },
      {
        accessorKey: "testType",
        header: "Test",
        cell: ({ row }) => testLabel(row.original.testType),
      },
      {
        id: "result",
        header: "Result",
        enableSorting: false,
        cell: ({ row }) => row.original.result ?? "—",
      },
      {
        accessorKey: "resultStatus",
        header: "Outcome",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.resultStatus} />,
      },
      {
        accessorKey: "performedAt",
        header: "Performed at",
        cell: ({ row }) => formatDateTime(row.original.performedAt),
      },
      {
        id: "verified",
        header: "Verified",
        enableSorting: false,
        cell: ({ row }) => (row.original.verifiedAt ? formatDateTime(row.original.verifiedAt) : "No"),
      },
      {
        id: "labReference",
        header: "Lab ref",
        enableSorting: false,
        cell: ({ row }) => row.original.labReference ?? "—",
      },
      {
        id: "unitStatus",
        header: "Unit status",
        enableSorting: false,
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.unitStatus} />,
      },
    ],
    [testLabel],
  );

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search unit, test or lab reference..."
              value={list.search}
              onChange={(event) => list.setSearch(event.target.value)}
              className="pl-9 h-9 text-sm"
              maxLength={60}
            />
          </div>
          <BloodBankMasterSelect
            type="TEST_TYPE"
            value={testType}
            onChange={(code) => setTestType(code)}
            allowAll
            allLabel="All tests"
          />
          <Select value={resultStatus} onValueChange={setResultStatus}>
            <SelectTrigger className="h-9 text-sm w-full" aria-label="Outcome">
              <SelectValue placeholder="All outcomes" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All outcomes</SelectItem>
              {RESULT_STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {humanizeStatus(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={mineOnly ? "me" : ALL} onValueChange={(value) => setMineOnly(value === "me")}>
            <SelectTrigger className="h-9 text-sm w-full" aria-label="Performed by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Anyone</SelectItem>
              <SelectItem value="me">Performed by me</SelectItem>
            </SelectContent>
          </Select>
          <Input
            type="date"
            aria-label="From date"
            value={from}
            max={to || undefined}
            onChange={(event) => setFrom(event.target.value)}
            className="h-9 text-sm"
          />
          <Input
            type="date"
            aria-label="To date"
            value={to}
            min={from || undefined}
            onChange={(event) => setTo(event.target.value)}
            className="h-9 text-sm"
          />
          <Button type="button" variant="outline" size="sm" className="h-9 gap-1.5 lg:col-start-4" onClick={reset}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Button>
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={list.rows}
        loading={list.loading}
        loadingText="Refreshing test results..."
        manualPagination
        manualSorting
        pageIndex={list.page - 1}
        pageSize={list.pageSize}
        pageCount={list.totalPages}
        totalRows={list.totalRows}
        onPageChange={(index) => list.setPage(index + 1)}
        onPageSizeChange={list.setPageSize}
        onSortingChange={list.setSorting}
        onRowClick={(row) => onOpenUnit(row.unitId)}
        emptyState={<BloodBankEmptyState title="No test results found" description="Adjust the filters." />}
        mobileCard={(row) => (
          <button
            type="button"
            onClick={() => onOpenUnit(row.unitId)}
            className="w-full text-left rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm" style={{ fontWeight: 600 }}>
                {row.unitNumber ?? "—"} · {testLabel(row.testType)}
              </span>
              <BloodBankStatusBadge status={row.resultStatus} />
            </div>
            <div className="text-xs text-gray-600 dark:text-zinc-400">
              {row.result ?? "No result yet"}
            </div>
          </button>
        )}
      />
    </div>
  );
}

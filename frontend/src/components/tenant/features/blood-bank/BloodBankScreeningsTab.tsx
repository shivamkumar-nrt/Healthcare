"use client";

import { useMemo, useState } from "react";
import {
  BadgeCheck,
  ClipboardEdit,
  MoreHorizontal,
  Plus,
  Search,
  XCircle,
} from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  bloodBankScreeningsService,
  type BloodBankScreening,
} from "@/services/blood-bank-screenings.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { useBloodBankTestTypeLabel } from "./use-test-type-label";
import { formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { useBloodBankList } from "./use-blood-bank-list";
import { screeningActions } from "./screening.validation";
import { BloodBankDonorPicker } from "./BloodBankDonorPicker";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { BloodBankListToolbarActions } from "./BloodBankListToolbar";
import {
  CancelScreeningDialog,
  RecordScreeningDialog,
  RecordScreeningResultDialog,
} from "./BloodBankScreeningDialogs";

const RESULT_STATUSES = ["PENDING", "ACCEPTABLE", "REACTIVE", "REJECTED", "CANCELLED"];
const ALL = "all";

export function BloodBankScreeningsTab() {
  const testLabel = useBloodBankTestTypeLabel();
  const can = useBloodBankCan();
  const canCreate = can("tenant:blood_bank.screening:create");
  const canVerify = can("tenant:blood_bank.screening:verify");

  const [donorId, setDonorId] = useState("");
  const [bloodBankId, setBloodBankId] = useState("");
  const [testType, setTestType] = useState("");
  const [resultStatus, setResultStatus] = useState(ALL);
  const [recordOpen, setRecordOpen] = useState(false);
  const [resultTarget, setResultTarget] = useState<BloodBankScreening | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BloodBankScreening | null>(null);
  const [verifyTarget, setVerifyTarget] = useState<BloodBankScreening | null>(null);
  const [verifying, setVerifying] = useState(false);

  const list = useBloodBankList<BloodBankScreening>({
    fetcher: bloodBankScreeningsService.list,
    defaultSort: "screenedAt:DESC",
    errorMessage: "Failed to load screenings",
    filters: { donorId, bloodBankId, testType, resultStatus },
  });

  const reset = () => {
    setDonorId("");
    setBloodBankId("");
    setTestType("");
    setResultStatus(ALL);
    list.resetCriteria();
  };

  const confirmVerify = async () => {
    if (!verifyTarget) return;
    setVerifying(true);
    try {
      await bloodBankScreeningsService.verify(verifyTarget.id);
      toast.success(`Screening ${verifyTarget.screeningNumber} verified`);
      setVerifyTarget(null);
      await list.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to verify screening");
      setVerifyTarget(null);
    } finally {
      setVerifying(false);
    }
  };

  const columns = useMemo<ColumnDef<BloodBankScreening>[]>(
    () => [
      {
        accessorKey: "screeningNumber",
        header: "Screening No.",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {row.original.screeningNumber}
          </span>
        ),
      },
      {
        id: "donorNumber",
        header: "Donor",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.donorNumber}
          </span>
        ),
      },
      {
        id: "testType",
        header: "Test",
        enableSorting: false,
        cell: ({ row }) => (
          <div>
            <div className="text-sm text-gray-900 dark:text-white">{testLabel(row.original.testType)}</div>
            {row.original.sampleId ? (
              <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                {`Sample ${row.original.sampleId}`}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "screenedAt",
        header: "Screened At",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {formatDateTime(row.original.screenedAt)}
          </span>
        ),
      },
      {
        accessorKey: "resultStatus",
        header: "Result",
        cell: ({ row }) => (
          <div className="flex flex-col gap-1">
            <BloodBankStatusBadge status={row.original.resultStatus} />
            {row.original.result ? (
              <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 max-w-[14rem] truncate">
                {row.original.result}
              </span>
            ) : null}
            {row.original.reportFileUrl ? (
              <a
                href={row.original.reportFileUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[0.625rem] text-[var(--brand-primary)] hover:underline max-w-[14rem] truncate"
              >
                {row.original.reportFileName || "View report"}
              </a>
            ) : null}
          </div>
        ),
      },
      {
        id: "verified",
        header: "Verified",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.verified ? (
            <BloodBankStatusBadge status="APPROVED" label="Verified" />
          ) : (
            <span className="text-xs text-gray-400">—</span>
          ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => {
          const actions = screeningActions(row.original);
          const items = [
            canCreate && actions.canRecordResult ? (
              <DropdownMenuItem key="result" onClick={() => setResultTarget(row.original)}>
                <ClipboardEdit className="w-3.5 h-3.5 mr-2" /> Record result
              </DropdownMenuItem>
            ) : null,
            canVerify && actions.canVerify ? (
              <DropdownMenuItem key="verify" onClick={() => setVerifyTarget(row.original)}>
                <BadgeCheck className="w-3.5 h-3.5 mr-2" /> Verify
              </DropdownMenuItem>
            ) : null,
            canCreate && actions.canCancel ? (
              <DropdownMenuItem
                key="cancel"
                onClick={() => setCancelTarget(row.original)}
                className="text-red-600 focus:text-red-600"
              >
                <XCircle className="w-3.5 h-3.5 mr-2" /> Cancel
              </DropdownMenuItem>
            ) : null,
          ].filter(Boolean);
          if (items.length === 0) return null;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0"
                  aria-label={`Actions for ${row.original.screeningNumber}`}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {items}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canCreate, canVerify, testLabel],
  );

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="flex-1 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <Input
                aria-label="Search screenings"
                placeholder="Search by screening number, donor number or sample id..."
                value={list.search}
                onChange={(event) => list.setSearch(event.target.value)}
                className="pl-9 h-9 text-sm"
              />
            </div>
            {canCreate ? (
              <Button
                type="button"
                size="sm"
                className="h-9"
                style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
                onClick={() => setRecordOpen(true)}
              >
                <Plus className="w-3.5 h-3.5 mr-1.5" /> Record screening
              </Button>
            ) : null}
          </div>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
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
            <BloodBankMasterSelect
              type="TEST_TYPE"
              value={testType}
              onChange={(code) => setTestType(code)}
              allowAll
              allLabel="All test types"
            />
            <Select value={resultStatus} onValueChange={setResultStatus}>
              <SelectTrigger className="h-9 text-sm w-full">
                <SelectValue placeholder="Result" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All results</SelectItem>
                {RESULT_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {humanizeStatus(status)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex lg:justify-end">
              <BloodBankListToolbarActions
                onReload={() => void list.reload()}
                onReset={reset}
                loading={list.loading}
                refreshLabel="Refresh screenings"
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
            title="No screenings found"
            description="Adjust the filters or record a new screening."
          />
        }
        mobileCard={(screening) => (
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                {screening.screeningNumber}
              </span>
              <BloodBankStatusBadge status={screening.resultStatus} />
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {screening.donorNumber} · {testLabel(screening.testType)} · {formatDateTime(screening.screenedAt)}
            </div>
          </div>
        )}
      />

      <RecordScreeningDialog
        open={recordOpen}
        onOpenChange={setRecordOpen}
        onSaved={() => void list.reload()}
      />
      <RecordScreeningResultDialog
        screening={resultTarget}
        onClose={() => setResultTarget(null)}
        onSaved={() => void list.reload()}
      />
      <CancelScreeningDialog
        screening={cancelTarget}
        onClose={() => setCancelTarget(null)}
        onSaved={() => void list.reload()}
      />

      <AlertDialog
        open={verifyTarget !== null}
        onOpenChange={(open) => !open && !verifying && setVerifyTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Verify screening?</AlertDialogTitle>
            <AlertDialogDescription>
              {verifyTarget
                ? `${verifyTarget.screeningNumber} (${humanizeStatus(verifyTarget.resultStatus)}) becomes read-only once verified.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={verifying}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={verifying}
              onClick={(event) => {
                event.preventDefault();
                void confirmVerify();
              }}
            >
              {verifying ? "Verifying..." : "Verify"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

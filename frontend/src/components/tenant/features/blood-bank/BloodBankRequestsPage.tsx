"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus, RotateCcw, Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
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
  bloodBankRequestsService,
  type BloodRequest,
} from "@/services/blood-bank-requests.service";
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
  TONE_STYLES,
} from "./blood-bank.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { BloodBankDateRangeFilter } from "./BloodBankDateRangeFilter";
import { useAuth } from "@/contexts/AuthContext";
import { useBloodBankNameMap } from "./BloodBankCollectionHooks";
import { useMasterNames } from "./BloodBankFlowLabels";
import {
  BloodBankRequestActionDialogs,
  type RequestWorkflowAction,
} from "./BloodBankRequestActionDialogs";
import { BloodBankRequestRowMenu } from "./BloodBankRequestRowMenu";
import {
  dayRangeToIso,
  getRequestActions,
  REQUEST_PERMISSIONS,
  REQUEST_STATUS_OPTIONS,
  requiredAtTone,
  requestProgress,
  type RequestRowAction,
} from "./request.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

const ALL = "all";

export function BloodBankRequestsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { user } = useAuth();
  const can = useBloodBankCan();
  const bankNames = useBloodBankNameMap();
  const componentNames = useMasterNames("COMPONENT");
  const priorityNames = useMasterNames("REQUEST_PRIORITY");

  const [status, setStatus] = useState(ALL);
  const [componentCode, setComponentCode] = useState("");
  const [bloodGroup, setBloodGroup] = useState(ALL);
  const [priority, setPriority] = useState("");
  const [bankId, setBankId] = useState("");
  const [required, setRequired] = useState({ from: "", to: "" });
  const [now, setNow] = useState(() => new Date());
  const [pending, setPending] = useState<{
    action: RequestWorkflowAction;
    request: BloodRequest;
  } | null>(null);

  const bounds = dayRangeToIso(required.from, required.to);
  const filters = useMemo(
    () => ({
      status,
      componentCode,
      bloodGroup,
      priority,
      bloodBankId: bankId,
      requiredFrom: bounds.from,
      requiredTo: bounds.to,
    }),
    [status, componentCode, bloodGroup, priority, bankId, bounds.from, bounds.to],
  );

  const fetcher = useCallback(async (query: string) => {
    const response = await bloodBankRequestsService.list(query);
    setNow(new Date());
    return response;
  }, []);

  const list = useBloodBankList<BloodRequest>({
    fetcher,
    defaultSort: "createdAt:DESC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load blood requests",
  });

  const resetAll = () => {
    setStatus(ALL);
    setComponentCode("");
    setBloodGroup(ALL);
    setPriority("");
    setBankId("");
    setRequired({ from: "", to: "" });
    list.resetCriteria();
  };

  const handleAction = useCallback(
    (action: RequestRowAction, request: BloodRequest) => {
      if (action === "view") {
        navigateTo(`/blood-bank/requests/${request.id}`);
      } else if (action === "edit") {
        navigateTo(`/blood-bank/requests/${request.id}/edit`);
      } else {
        setPending({ action, request });
      }
    },
    [navigateTo],
  );

  const columns = useMemo<ColumnDef<BloodRequest>[]>(
    () => [
      {
        accessorKey: "requestNumber",
        header: "Request",
        cell: ({ row }) => (
          <span className="text-sm" style={{ fontWeight: 600 }}>
            {row.original.requestNumber}
          </span>
        ),
      },
      {
        id: "patient",
        header: "Patient",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.patient ? (
            <div className="leading-tight">
              <div className="text-sm">{row.original.patient.fullName}</div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                {row.original.patient.patientNumber}
              </div>
            </div>
          ) : (
            "—"
          ),
      },
      {
        id: "component",
        header: "Component",
        enableSorting: false,
        cell: ({ row }) =>
          componentNames[row.original.componentCode] ?? row.original.componentCode,
      },
      {
        id: "bloodGroup",
        header: "Group",
        enableSorting: false,
        cell: ({ row }) => <BloodGroupBadge group={row.original.bloodGroup} />,
      },
      {
        id: "quantity",
        header: "Fulfilled",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="tabular-nums">
            {requestProgress({
              quantity: row.original.quantity,
              fulfilledQuantity: row.original.fulfilledQuantity,
              activeReservations: 0,
            }).fulfilledLabel}
          </span>
        ),
      },
      {
        accessorKey: "priority",
        header: "Priority",
        cell: ({ row }) =>
          priorityNames[row.original.priority] ?? humanizeStatus(row.original.priority),
      },
      {
        accessorKey: "requiredAt",
        header: "Required at",
        cell: ({ row }) => {
          const tone = requiredAtTone(row.original.requiredAt, row.original.status, now);
          return (
            <span
              className="whitespace-nowrap"
              style={tone === "neutral" ? undefined : { color: TONE_STYLES[tone].color, fontWeight: 600 }}
            >
              {formatDateTime(row.original.requiredAt)}
              {tone === "danger" ? " (overdue)" : ""}
            </span>
          );
        },
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
      {
        id: "bank",
        header: "Blood bank",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.bloodBankId ? (bankNames[row.original.bloodBankId] ?? "—") : "—",
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodBankRequestRowMenu
            actions={getRequestActions(row.original.status, can, row.original.requestedByUserId === user?.id)}
            onSelect={(action) => handleAction(action, row.original)}
          />
        ),
      },
    ],
    [bankNames, can, componentNames, handleAction, now, priorityNames, user?.id],
  );

  return (
    <>
      <PageHeader
        title="Blood requests"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Requests" },
        ]}
        actions={
          can(REQUEST_PERMISSIONS.create)
            ? [
                {
                  label: "New request",
                  icon: Plus,
                  onClick: () => navigateTo("/blood-bank/requests/add"),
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
        reloadTooltip="Refresh requests"
        filterPanel={
          <Card className="p-4 space-y-3">
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search by request number..."
                  aria-label="Search by request number"
                  value={list.search}
                  onChange={(event) => list.setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm"
                  maxLength={60}
                />
              </div>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-9 text-sm w-full" aria-label="Status">
                  <SelectValue placeholder="All statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All statuses</SelectItem>
                  {REQUEST_STATUS_OPTIONS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {humanizeStatus(value)}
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
              <Select value={bloodGroup} onValueChange={setBloodGroup}>
                <SelectTrigger className="h-9 text-sm w-full" aria-label="Blood group">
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
                type="REQUEST_PRIORITY"
                value={priority}
                onChange={(code) => setPriority(code)}
                allowAll
                allLabel="All priorities"
              />
              <BloodBankBankSelect
                value={bankId}
                onChange={(id) => setBankId(id)}
                allowAll
              />
              <BloodBankDateRangeFilter
                label="Required between"
                value={required}
                onChange={setRequired}
              />
              <div className="flex items-end lg:justify-end">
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
          </Card>
        }
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          loadingText="Refreshing requests..."
          manualPagination
          manualSorting
          pageIndex={list.page - 1}
          pageSize={list.pageSize}
          pageCount={list.totalPages}
          totalRows={list.totalRows}
          onPageChange={(index) => list.setPage(index + 1)}
          onPageSizeChange={list.setPageSize}
          onSortingChange={list.setSorting}
          onRowClick={(row) => navigateTo(`/blood-bank/requests/${row.id}`)}
          emptyState={
            <BloodBankEmptyState
              title="No blood requests found"
              description="Adjust the filters, or raise a new request."
            />
          }
          mobileCard={(row) => (
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => navigateTo(`/blood-bank/requests/${row.id}`)}
                  className="text-sm text-left"
                  style={{ fontWeight: 600 }}
                >
                  {row.requestNumber}
                </button>
                <div className="flex items-center gap-1">
                  <BloodBankStatusBadge status={row.status} />
                  <BloodBankRequestRowMenu
                    actions={getRequestActions(row.status, can, row.requestedByUserId === user?.id)}
                    onSelect={(action) => handleAction(action, row)}
                  />
                </div>
              </div>
              <div className="text-xs text-gray-600 dark:text-zinc-400">
                {row.patient ? `${row.patient.fullName} · ${row.patient.patientNumber}` : "—"}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                <BloodGroupBadge group={row.bloodGroup} />
                <span>{componentNames[row.componentCode] ?? row.componentCode}</span>
                <span>
                  {row.fulfilledQuantity}/{row.quantity}
                </span>
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                Required {formatDateTime(row.requiredAt)}
              </div>
            </div>
          )}
        />
      </div>

      <BloodBankRequestActionDialogs
        pending={pending}
        onClose={() => setPending(null)}
        onDone={() => {
          setPending(null);
          void list.reload();
        }}
      />
    </>
  );
}

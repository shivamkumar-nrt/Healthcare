"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { RotateCcw, Search } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankInventoryService,
  type BloodBankInventoryItem,
  type BloodBankInventorySummaryRow,
} from "@/services/blood-bank-inventory.service";
import { bloodBankQrService } from "@/services/blood-bank-qr.service";
import {
  BloodBankEmptyState,
  BloodBankErrorBanner,
  BloodBankStatGrid,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import {
  BloodBankInventoryActionDialogs,
  type InventoryDialogAction,
} from "./BloodBankInventoryActionDialogs";
import { BloodBankInventoryRowMenu } from "./BloodBankInventoryRowMenu";
import {
  BLOOD_GROUPS,
  describeTimeLeft,
  formatDate,
  formatDateTime,
  formatVolume,
  statusTone,
  TONE_STYLES,
} from "./blood-bank.helpers";
import {
  buildStatusMatrix,
  expiryToneFor,
  getInventoryRowActions,
  INVENTORY_PERMISSIONS,
  INVENTORY_STATUSES,
  readNearExpiryMeta,
  summarizeByStatus,
  type InventoryRowAction,
} from "./inventory.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

const HEADLINE_STATUSES = ["AVAILABLE", "QUARANTINE", "RESERVED", "ISSUED", "EXPIRED"];
const ALL = "all";

interface ComponentsTabProps {
  /** Lets the page header's refresh button and the process dialog reload this tab. */
  registerReload: (reload: () => void) => void;
  nearExpiryHours: number | null;
}

export function BloodBankInventoryComponentsTab({
  registerReload,
  nearExpiryHours,
}: ComponentsTabProps) {
  const { navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();

  const [bloodBankId, setBloodBankId] = useState("");
  const [componentCode, setComponentCode] = useState("");
  const [bloodGroup, setBloodGroup] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [expiresFrom, setExpiresFrom] = useState("");
  const [expiresTo, setExpiresTo] = useState("");
  const [nearExpiry, setNearExpiry] = useState(false);
  const [nearExpiryMeta, setNearExpiryMeta] = useState(() =>
    readNearExpiryMeta(null),
  );

  const [now, setNow] = useState(() => new Date());
  const fetcher = useCallback(async (query: string) => {
    const response = await bloodBankInventoryService.list(query);
    setNearExpiryMeta(readNearExpiryMeta(response.meta));
    setNow(new Date());
    return response;
  }, []);

  const filters = useMemo(
    () => ({
      bloodBankId,
      componentCode,
      bloodGroup,
      status,
      expiresFrom,
      expiresTo,
      nearExpiry: nearExpiry ? "true" : undefined,
    }),
    [bloodBankId, componentCode, bloodGroup, status, expiresFrom, expiresTo, nearExpiry],
  );

  const list = useBloodBankList<BloodBankInventoryItem>({
    fetcher,
    defaultSort: "expiresAt:ASC",
    filters,
    errorMessage: "Failed to load inventory",
  });

  const [summary, setSummary] = useState<BloodBankInventorySummaryRow[] | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      setSummary(await bloodBankInventoryService.summary(bloodBankId || undefined));
      setSummaryError(null);
    } catch (error) {
      setSummaryError(
        error instanceof Error ? error.message : "Failed to load stock summary",
      );
    }
  }, [bloodBankId]);

  useEffect(() => {
    // Deferred so the fetch never sets state in the effect's own synchronous pass.
    const timer = window.setTimeout(() => void loadSummary(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSummary]);

  const { reload } = list;
  useEffect(() => {
    registerReload(() => {
      void reload();
      void loadSummary();
    });
  }, [registerReload, reload, loadSummary]);

  const [dialog, setDialog] = useState<{
    action: InventoryDialogAction;
    item: BloodBankInventoryItem;
  } | null>(null);

  const handleAction = useCallback(
    (action: InventoryRowAction, item: BloodBankInventoryItem) => {
      switch (action) {
        case "view":
        case "qr":
          navigateTo(`/blood-bank/inventory/${item.id}`);
          return;
        case "label":
          bloodBankQrService.openComponentLabelPdf(item.id);
          return;
        default:
          setDialog({ action, item });
      }
    },
    [navigateTo],
  );

  const resetAll = () => {
    setBloodBankId("");
    setComponentCode("");
    setBloodGroup(ALL);
    setStatus(ALL);
    setExpiresFrom("");
    setExpiresTo("");
    setNearExpiry(false);
    list.resetCriteria();
  };

  const columns: ColumnDef<BloodBankInventoryItem>[] = useMemo(
    () => [
      {
        accessorKey: "componentNumber",
        header: "Component",
        cell: ({ row }) => (
          <div>
            <button
              onClick={() => navigateTo(`/blood-bank/inventory/${row.original.id}`)}
              className="text-sm text-gray-900 dark:text-white hover:underline"
              style={{ fontWeight: 600 }}
            >
              {row.original.componentNumber}
            </button>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              Unit {row.original.unitNumber ?? "—"}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "componentCode",
        header: "Type",
        cell: ({ row }) => (
          <span className="text-xs text-gray-700 dark:text-zinc-300">
            {row.original.componentCode}
          </span>
        ),
      },
      {
        accessorKey: "bloodGroup",
        header: "Group",
        cell: ({ row }) => <BloodGroupBadge group={row.original.bloodGroup} />,
      },
      {
        id: "volumeMl",
        header: "Volume",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs">{formatVolume(row.original.volumeMl)}</span>
        ),
      },
      {
        id: "collectedAt",
        header: "Collected",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs">{formatDate(row.original.collectedAt)}</span>
        ),
      },
      {
        accessorKey: "processedAt",
        header: "Processed",
        cell: ({ row }) => (
          <span className="text-xs">{formatDate(row.original.processedAt)}</span>
        ),
      },
      {
        accessorKey: "expiresAt",
        header: "Expires",
        cell: ({ row }) => {
          const tone = TONE_STYLES[expiryToneFor(row.original.expiresAt, nearExpiryHours, now)];
          return (
            <div>
              <div className="text-xs">{formatDateTime(row.original.expiresAt)}</div>
              <div className="text-[0.625rem]" style={{ color: tone.color, fontWeight: 600 }}>
                {describeTimeLeft(row.original.expiresAt, now)}
              </div>
            </div>
          );
        },
      },
      {
        id: "storage",
        header: "Location",
        enableSorting: false,
        cell: ({ row }) => (
          <div>
            <div className="text-xs">{row.original.storageLocationName ?? "—"}</div>
            <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
              {row.original.bloodBankName ?? "—"}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <div className="space-y-0.5">
            <BloodBankStatusBadge status={row.original.status} />
            {row.original.requestNumber ? (
              <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                {row.original.requestNumber}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodBankInventoryRowMenu
            actions={getInventoryRowActions(row.original.status, can)}
            onSelect={(action) => handleAction(action, row.original)}
          />
        ),
      },
    ],
    [can, handleAction, navigateTo, nearExpiryHours, now],
  );

  const totals = summary ? summarizeByStatus(summary) : {};
  const matrixStatuses = INVENTORY_STATUSES.filter((s) => (totals[s] ?? 0) > 0);
  const matrix = summary ? buildStatusMatrix(summary, BLOOD_GROUPS, matrixStatuses) : [];
  const nearExpiryUnconfigured = nearExpiry && nearExpiryMeta?.applied === false;

  return (
    <div className="space-y-4">
      {summaryError ? <BloodBankErrorBanner message={summaryError} /> : null}
      {summary === null && !summaryError ? (
        <Skeleton className="h-20 w-full" />
      ) : summary ? (
        <>
          <BloodBankStatGrid
            items={HEADLINE_STATUSES.map((s) => ({
              label: s === "ISSUED" ? "Issued" : s.charAt(0) + s.slice(1).toLowerCase(),
              value: totals[s] ?? 0,
              color: TONE_STYLES[statusTone(s)].color,
            }))}
          />
          {matrixStatuses.length > 0 ? (
            <Card className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-zinc-800 text-gray-500 dark:text-zinc-400">
                    <th className="px-3 py-2 text-left" style={{ fontWeight: 600 }}>
                      Blood group
                    </th>
                    {matrixStatuses.map((s) => (
                      <th key={s} className="px-3 py-2 text-right whitespace-nowrap" style={{ fontWeight: 600 }}>
                        {s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ")}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right" style={{ fontWeight: 600 }}>
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((row) => (
                    <tr key={row.bloodGroup} className="border-b last:border-b-0 border-gray-100 dark:border-zinc-900">
                      <td className="px-3 py-1.5">
                        <BloodGroupBadge group={row.bloodGroup} />
                      </td>
                      {matrixStatuses.map((s) => (
                        <td key={s} className="px-3 py-1.5 text-right tabular-nums text-gray-700 dark:text-zinc-300">
                          {row.counts[s] || "—"}
                        </td>
                      ))}
                      <td className="px-3 py-1.5 text-right tabular-nums" style={{ fontWeight: 600 }}>
                        {row.total}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ) : null}
        </>
      ) : null}

      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search unit or component number..."
              aria-label="Search unit or component number"
              value={list.search}
              onChange={(event) => list.setSearch(event.target.value)}
              className="pl-9 h-9 text-sm"
              maxLength={60}
            />
          </div>
          {can(INVENTORY_PERMISSIONS.facilityRead) ? (
            <BloodBankBankSelect
              value={bloodBankId}
              onChange={(id) => setBloodBankId(id)}
              allowAll
            />
          ) : null}
          {can(INVENTORY_PERMISSIONS.settingsRead) ? (
            <BloodBankMasterSelect
              type="COMPONENT"
              value={componentCode}
              onChange={(code) => setComponentCode(code)}
              allowAll
              allLabel="All components"
            />
          ) : null}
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
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="h-9 text-sm w-full" aria-label="Status">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              {INVENTORY_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2">
            <Input
              type="date"
              aria-label="Expires from"
              value={expiresFrom}
              max={expiresTo || undefined}
              onChange={(event) => setExpiresFrom(event.target.value)}
              className="h-9 text-sm"
            />
            <span className="text-xs text-gray-500">to</span>
            <Input
              type="date"
              aria-label="Expires to"
              value={expiresTo}
              min={expiresFrom || undefined}
              onChange={(event) => setExpiresTo(event.target.value)}
              className="h-9 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-zinc-300">
            <Switch
              checked={nearExpiry}
              onCheckedChange={setNearExpiry}
              showStateLabel={false}
              aria-label="Near expiry"
            />
            Near expiry
          </label>
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={resetAll} className="h-9">
              <RotateCcw className="w-3.5 h-3.5 mr-2" /> Reset
            </Button>
          </div>
        </div>
      </Card>

      {nearExpiryUnconfigured ? (
        <Card>
          <BloodBankEmptyState
            title="Near-expiry window is not configured"
            description={
              nearExpiryMeta?.reason
                ? `${nearExpiryMeta.reason}. Set the near-expiry hours in Blood Bank settings to use this filter.`
                : "Set the near-expiry hours in Blood Bank settings to use this filter."
            }
          />
        </Card>
      ) : (
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          loadingText="Refreshing inventory..."
          manualPagination
          manualSorting
          pageIndex={list.page - 1}
          pageSize={list.pageSize}
          pageCount={list.totalPages}
          totalRows={list.totalRows}
          onPageChange={(pageIndex) => list.setPage(pageIndex + 1)}
          onPageSizeChange={list.setPageSize}
          onSortingChange={list.setSorting}
          emptyState={
            <BloodBankEmptyState
              title="No stock found"
              description="No components match the current filters."
            />
          }
          mobileCard={(item) => (
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <button
                  onClick={() => navigateTo(`/blood-bank/inventory/${item.id}`)}
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {item.componentNumber}
                </button>
                <BloodBankInventoryRowMenu
                  actions={getInventoryRowActions(item.status, can)}
                  onSelect={(action) => handleAction(action, item)}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <BloodGroupBadge group={item.bloodGroup} />
                <span>{item.componentCode}</span>
                <BloodBankStatusBadge status={item.status} />
              </div>
              <div className="text-xs text-gray-600 dark:text-zinc-400">
                {describeTimeLeft(item.expiresAt, now)} · {item.storageLocationName ?? "No location"}
              </div>
            </div>
          )}
        />
      )}

      <BloodBankInventoryActionDialogs
        action={dialog?.action ?? null}
        item={dialog?.item ?? null}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          void list.reload();
          void loadSummary();
        }}
      />
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Settings, Trash2 } from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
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
  bloodBankExpiryService,
  type BloodBankExpiryComponent,
} from "@/services/blood-bank-expiry.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import {
  BLOOD_GROUPS,
  buildPlainListQuery,
  describeTimeLeft,
  formatDateTime,
  formatVolume,
  TONE_STYLES,
} from "./blood-bank.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { useBloodBankNameMap } from "./BloodBankCollectionHooks";
import { BloodBankListToolbarActions } from "./BloodBankListToolbar";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import {
  EXPIRY_PERMISSIONS,
  expiryToneFromHours,
  readThresholdMeta,
  shouldShowThresholdNote,
  type ExpiryTab,
} from "./expiry.helpers";
import { componentToTarget, type PickedTarget } from "./BloodBankDisposalTargetPicker";
import { useBloodBankList } from "./use-blood-bank-list";
import { DISPOSAL_PERMISSIONS } from "./disposal.helpers";

const ALL = "all";

type ComponentsMode = Extract<ExpiryTab, "near" | "expired" | "queue">;

interface Props {
  mode: ComponentsMode;
  registerReload: (reload: () => void) => void;
  onRequestDisposal: (target: PickedTarget) => void;
}

const EMPTY: Record<ComponentsMode, { title: string; description: string }> = {
  near: {
    title: "Nothing is near expiry",
    description: "No stock is inside the near-expiry window right now.",
  },
  expired: {
    title: "No expired components",
    description: "Expired stock appears here once detection has marked it.",
  },
  queue: {
    title: "The disposal queue is empty",
    description: "Expired or rejected items without an open disposal show up here.",
  },
};

export function BloodBankExpiryComponentsTab({ mode, registerReload, onRequestDisposal }: Props) {
  const { navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const bankNames = useBloodBankNameMap();
  const canRequest = can(DISPOSAL_PERMISSIONS.create);

  const [bankId, setBankId] = useState("");
  const [componentCode, setComponentCode] = useState("");
  const [bloodGroup, setBloodGroup] = useState(ALL);
  const [threshold, setThreshold] = useState(() => readThresholdMeta(null));
  const [now, setNow] = useState(() => new Date());

  const fetcher = useCallback(
    async (query: string) => {
      const response =
        mode === "near"
          ? await bloodBankExpiryService.listNear(query)
          : mode === "expired"
            ? await bloodBankExpiryService.listExpired(query)
            : await bloodBankExpiryService.listDisposalQueue(query);
      setThreshold(readThresholdMeta(response.meta));
      setNow(new Date());
      return response;
    },
    [mode],
  );

  const filters = useMemo(
    () => ({ bloodBankId: bankId, componentCode, bloodGroup }),
    [bankId, componentCode, bloodGroup],
  );
  const list = useBloodBankList<BloodBankExpiryComponent>({
    fetcher,
    defaultSort: "expiresAt:ASC",
    filters,
    queryBuilder: buildPlainListQuery,
    errorMessage: "Failed to load expiry data",
  });

  const { reload } = list;
  useEffect(() => {
    registerReload(() => void reload());
  }, [registerReload, reload]);

  const resetAll = () => {
    setBankId("");
    setComponentCode("");
    setBloodGroup(ALL);
    list.resetCriteria();
  };

  const columns = useMemo<ColumnDef<BloodBankExpiryComponent>[]>(() => {
    const base: ColumnDef<BloodBankExpiryComponent>[] = [
      {
        accessorKey: "componentNumber",
        header: "Component",
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => navigateTo(`/blood-bank/inventory/${row.original.id}`)}
            className="text-sm text-gray-900 hover:underline dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {row.original.componentNumber}
          </button>
        ),
      },
      {
        id: "componentCode",
        header: "Type",
        enableSorting: false,
        cell: ({ row }) => <span className="text-xs">{row.original.componentCode}</span>,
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
        accessorKey: "expiresAt",
        header: "Expires",
        cell: ({ row }) => {
          const tone = TONE_STYLES[expiryToneFromHours(row.original.hoursToExpiry)];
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
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
    ];
    if (mode === "queue" && canRequest) {
      base.push({
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 gap-1.5"
            onClick={() =>
              onRequestDisposal(
                componentToTarget(row.original),
              )
            }
          >
            <Trash2 className="h-3.5 w-3.5" /> Request disposal
          </Button>
        ),
      });
    }
    return base;
  }, [bankNames, canRequest, mode, navigateTo, now, onRequestDisposal]);

  const showNote = shouldShowThresholdNote(mode, threshold);

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search component number..."
              aria-label="Search component number"
              value={list.search}
              onChange={(event) => list.setSearch(event.target.value)}
              className="h-9 pl-9 text-sm"
              maxLength={60}
            />
          </div>
          {can(EXPIRY_PERMISSIONS.facilityRead) ? (
            <BloodBankBankSelect value={bankId} onChange={(id) => setBankId(id)} allowAll />
          ) : null}
          <BloodBankMasterSelect
            type="COMPONENT"
            value={componentCode}
            onChange={(code) => setComponentCode(code)}
            allowAll
            allLabel="All components"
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
          <div className="md:col-span-2 xl:col-span-4 flex justify-end">
            <BloodBankListToolbarActions
              onReload={() => void list.reload()}
              onReset={resetAll}
              loading={list.loading}
              refreshLabel="Refresh list"
            />
          </div>
        </div>
      </Card>

      {showNote ? (
        <Card>
          <BloodBankEmptyState
            title="Near-expiry window is not configured"
            description={
              threshold.message ??
              "Set the near-expiry hours in Blood Bank settings to see stock that is about to expire."
            }
          />
          {can(EXPIRY_PERMISSIONS.settingsRead) ? (
            <div className="flex justify-center pb-6">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() => navigateTo("/blood-bank/settings")}
              >
                <Settings className="h-3.5 w-3.5" /> Open Settings, General
              </Button>
            </div>
          ) : (
            <p className="pb-6 text-center text-xs text-gray-500 dark:text-zinc-400">
              Ask an administrator to configure it under Blood Bank settings.
            </p>
          )}
        </Card>
      ) : (
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          loadingText="Refreshing..."
          manualPagination
          manualSorting
          pageIndex={list.page - 1}
          pageSize={list.pageSize}
          pageCount={list.totalPages}
          totalRows={list.totalRows}
          onPageChange={(index) => list.setPage(index + 1)}
          onPageSizeChange={list.setPageSize}
          onSortingChange={list.setSorting}
          emptyState={<BloodBankEmptyState {...EMPTY[mode]} />}
          mobileCard={(item) => {
            const tone = TONE_STYLES[expiryToneFromHours(item.hoursToExpiry)];
            return (
              <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => navigateTo(`/blood-bank/inventory/${item.id}`)}
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {item.componentNumber}
                  </button>
                  <BloodBankStatusBadge status={item.status} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <BloodGroupBadge group={item.bloodGroup} />
                  <span>{item.componentCode}</span>
                  <span style={{ color: tone.color, fontWeight: 600 }}>
                    {describeTimeLeft(item.expiresAt, now)}
                  </span>
                </div>
                {mode === "queue" && canRequest ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 w-full gap-1.5"
                    onClick={() =>
                      onRequestDisposal(
                        componentToTarget(item),
                      )
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Request disposal
                  </Button>
                ) : null}
              </div>
            );
          }}
        />
      )}
    </div>
  );
}

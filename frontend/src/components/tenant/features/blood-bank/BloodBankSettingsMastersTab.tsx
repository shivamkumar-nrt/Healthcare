"use client";

import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal, Pencil, Plus, Power, RefreshCw, RotateCcw, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankSettingsService,
  type BloodBankMaster,
} from "@/services/blood-bank-settings.service";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import {
  BloodBankMasterDialog,
  type MasterDialogState,
} from "./BloodBankSettingsMasterDialog";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
} from "./blood-bank-ui";
import { humanizeStatus } from "./blood-bank.helpers";
import { MASTER_TYPES, masterTypeLabel, type MasterType } from "./settings.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

type Pending =
  | { kind: "toggle"; master: BloodBankMaster }
  | { kind: "delete"; master: BloodBankMaster }
  | null;

function configSummary(type: string, config: Record<string, unknown>): string {
  const parts: string[] = [];
  if (type === "COMPONENT") {
    parts.push(
      typeof config.shelfLifeHours === "number"
        ? `Shelf life ${config.shelfLifeHours} h`
        : "No shelf life set",
    );
  }
  if (typeof config.reasonClass === "string") {
    parts.push(humanizeStatus(config.reasonClass));
  }
  if (typeof config.mandatory === "boolean") {
    parts.push(config.mandatory ? "Mandatory" : "Optional");
  }
  return parts.join(" · ") || "—";
}

export function BloodBankSettingsMastersTab({ canEdit }: { canEdit: boolean }) {
  const [type, setType] = useState<MasterType>("COMPONENT");
  const [activeFilter, setActiveFilter] = useState("all");
  const [dialog, setDialog] = useState<MasterDialogState | null>(null);
  const [pending, setPending] = useState<Pending>(null);

  const list = useBloodBankList<BloodBankMaster>({
    fetcher: bloodBankSettingsService.listMasters,
    defaultSort: "sortOrder:ASC",
    filters: { type, isActive: activeFilter },
    errorMessage: "Failed to load masters",
  });

  const columns = useMemo<ColumnDef<BloodBankMaster>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Code",
        cell: ({ row }) => (
          <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {row.original.code}
          </span>
        ),
      },
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => (
          <div>
            <div className="text-sm text-gray-900 dark:text-white">{row.original.name}</div>
            {row.original.description ? (
              <div className="max-w-xs truncate text-xs text-gray-500 dark:text-zinc-400">
                {row.original.description}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        id: "config",
        header: "Configuration",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {configSummary(row.original.type, row.original.config ?? {})}
          </span>
        ),
      },
      { accessorKey: "sortOrder", header: "Order" },
      {
        id: "isActive",
        header: "Status",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodBankStatusBadge status={row.original.isActive ? "ACTIVE" : "INACTIVE"} />
        ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) =>
          canEdit ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 w-7 p-0"
                  aria-label={`Actions for ${row.original.name}`}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => setDialog({ editing: row.original })}>
                  <Pencil className="mr-2 h-3.5 w-3.5" /> Edit
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setPending({ kind: "toggle", master: row.original })}
                >
                  <Power className="mr-2 h-3.5 w-3.5" />
                  {row.original.isActive ? "Deactivate" : "Activate"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-red-600 focus:text-red-600"
                  onClick={() => setPending({ kind: "delete", master: row.original })}
                >
                  <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null,
      },
    ],
    [canEdit],
  );

  const master = pending?.master;
  const deactivating = pending?.kind === "toggle" && master?.isActive;

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <Select value={type} onValueChange={(value) => setType(value as MasterType)}>
            <SelectTrigger className="h-9 w-full text-sm md:w-[220px]" aria-label="Master type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MASTER_TYPES.map((option) => (
                <SelectItem key={option} value={option}>
                  {masterTypeLabel(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search by code or name..."
              value={list.search}
              onChange={(event) => list.setSearch(event.target.value)}
              className="h-9 pl-9 text-sm"
              aria-label="Search masters"
            />
          </div>
          <Select value={activeFilter} onValueChange={setActiveFilter}>
            <SelectTrigger className="h-9 w-full text-sm md:w-[150px]" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All status</SelectItem>
              <SelectItem value="true">Active</SelectItem>
              <SelectItem value="false">Inactive</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            className="h-9"
            onClick={() => {
              setActiveFilter("all");
              list.resetCriteria();
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9"
            aria-label="Refresh masters"
            title="Refresh masters"
            disabled={list.loading}
            onClick={() => void list.reload()}
          >
            <RefreshCw className={list.loading ? "animate-spin" : ""} />
          </Button>
          {canEdit ? (
            <Button className="h-9" onClick={() => setDialog({})}>
              <Plus className="h-4 w-4" /> Add
            </Button>
          ) : null}
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={list.rows}
        loading={list.loading}
        loadingText="Loading masters..."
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
            title={`No ${masterTypeLabel(type).toLowerCase()} entries`}
            description="Add the first one, or adjust the search and status filter."
          />
        }
        mobileCard={(item) => (
          <Card className="p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {item.name}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {item.code} · {configSummary(item.type, item.config ?? {})}
                </p>
              </div>
              <BloodBankStatusBadge status={item.isActive ? "ACTIVE" : "INACTIVE"} />
            </div>
          </Card>
        )}
      />

      <BloodBankMasterDialog
        type={type}
        state={dialog}
        onClose={() => setDialog(null)}
        onSaved={() => void list.reload()}
      />

      <BloodBankConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={
          pending?.kind === "delete"
            ? `Delete ${master?.name ?? "entry"}?`
            : deactivating
              ? `Deactivate ${master?.name ?? "entry"}?`
              : `Activate ${master?.name ?? "entry"}?`
        }
        description={
          pending?.kind === "delete"
            ? "The entry is removed from every list. Existing records keep the code they stored."
            : deactivating
              ? "It will no longer be offered when recording new data. Existing records are unchanged."
              : "It will be offered again when recording new data."
        }
        confirmLabel={
          pending?.kind === "delete" ? "Delete" : deactivating ? "Deactivate" : "Activate"
        }
        destructive={pending?.kind === "delete" || Boolean(deactivating)}
        onConfirm={async () => {
          if (!pending) return;
          if (pending.kind === "delete") {
            await bloodBankSettingsService.removeMaster(pending.master.id);
            toast.success(`${pending.master.name} deleted`);
          } else {
            await bloodBankSettingsService.updateMaster(pending.master.id, {
              isActive: !pending.master.isActive,
            });
            toast.success(
              `${pending.master.name} ${pending.master.isActive ? "deactivated" : "activated"}`,
            );
          }
          await list.reload();
        }}
      />
    </div>
  );
}

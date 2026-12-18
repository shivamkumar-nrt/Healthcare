"use client";

import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Eye,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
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
  bloodBankBanksService,
  type BloodBankBank,
} from "@/services/blood-bank-banks.service";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { bankPath } from "./banks.validation";
import { useBloodBankList } from "./use-blood-bank-list";

type PendingAction =
  | { kind: "status"; bank: BloodBankBank }
  | { kind: "delete"; bank: BloodBankBank }
  | null;

/** The "Blood banks" tab of Blood Bank Settings: list, add, edit, activate, delete. */
export function BloodBankSettingsBanksTab() {
  const { navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const canCreate = can("tenant:blood_bank.facility:create");
  const canUpdate = can("tenant:blood_bank.facility:update");
  const canDelete = can("tenant:blood_bank.facility:delete");

  const [statusFilter, setStatusFilter] = useState("all");
  const [pending, setPending] = useState<PendingAction>(null);

  const list = useBloodBankList<BloodBankBank>({
    fetcher: bloodBankBanksService.list,
    defaultSort: "name:ASC",
    filters: { status: statusFilter },
    errorMessage: "Failed to load blood banks",
  });

  const resetFilters = () => {
    setStatusFilter("all");
    list.resetCriteria();
  };

  const columns = useMemo<ColumnDef<BloodBankBank>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Blood bank",
        cell: ({ row }) => (
          <div>
            <button
              type="button"
              onClick={() => navigateTo(bankPath(row.original.id))}
              className="text-sm text-gray-900 hover:underline dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {row.original.name}
            </button>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.code}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "city",
        header: "Location",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {[row.original.city, row.original.state].filter(Boolean).join(", ") ||
              "—"}
          </span>
        ),
      },
      {
        id: "licenseNumber",
        header: "Licence no.",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.licenseNumber ?? "—"}
          </span>
        ),
      },
      {
        id: "responsibleOfficer",
        header: "Responsible officer",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.responsibleOfficer ?? "—"}
          </span>
        ),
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
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem
                onClick={() => navigateTo(bankPath(row.original.id))}
              >
                <Eye className="mr-2 h-3.5 w-3.5" /> View
              </DropdownMenuItem>
              {canUpdate ? (
                <>
                  <DropdownMenuItem
                    onClick={() => navigateTo(bankPath(row.original.id, "edit"))}
                  >
                    <Pencil className="mr-2 h-3.5 w-3.5" /> Edit
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setPending({ kind: "status", bank: row.original })}
                  >
                    <Power className="mr-2 h-3.5 w-3.5" />
                    {row.original.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </DropdownMenuItem>
                </>
              ) : null}
              {canDelete ? (
                <DropdownMenuItem
                  className="text-red-600 focus:text-red-600"
                  onClick={() => setPending({ kind: "delete", bank: row.original })}
                >
                  <Trash2 className="mr-2 h-3.5 w-3.5" /> Delete
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [canDelete, canUpdate, navigateTo],
  );

  const target = pending?.bank;
  const deactivating = target?.status === "ACTIVE";

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search by name, code or city..."
              value={list.search}
              onChange={(event) => list.setSearch(event.target.value)}
              className="h-9 pl-9 text-sm"
              aria-label="Search blood banks"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-9 w-full text-sm md:w-[180px]">
              <SelectValue placeholder="All status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All status</SelectItem>
              <SelectItem value="ACTIVE">Active</SelectItem>
              <SelectItem value="INACTIVE">Inactive</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" className="h-9" onClick={resetFilters}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </Button>
          {canCreate ? (
            <Button className="h-9" onClick={() => navigateTo(bankPath("add"))}>
              <Plus className="h-3.5 w-3.5" /> Add Blood Bank
            </Button>
          ) : null}
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={list.rows}
        loading={list.loading}
        loadingText="Loading blood banks..."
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
            title="No blood banks found"
            description="Add a blood bank, or adjust the search and status filter."
          />
        }
        mobileCard={(bank) => (
          <Card
            className="cursor-pointer p-3"
            onClick={() => navigateTo(bankPath(bank.id))}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p
                  className="truncate text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {bank.name}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {bank.code}
                  {bank.city ? ` · ${bank.city}` : ""}
                </p>
              </div>
              <BloodBankStatusBadge status={bank.status} />
            </div>
          </Card>
        )}
      />

      <BloodBankConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={
          pending?.kind === "delete"
            ? `Delete ${target?.name ?? "blood bank"}?`
            : deactivating
              ? `Deactivate ${target?.name ?? "blood bank"}?`
              : `Activate ${target?.name ?? "blood bank"}?`
        }
        description={
          pending?.kind === "delete"
            ? "This removes the blood bank. It is refused while the bank still holds units, components or open requests."
            : deactivating
              ? "An inactive blood bank cannot be chosen for new collections or stock."
              : "The blood bank becomes available for collections and stock again."
        }
        confirmLabel={
          pending?.kind === "delete"
            ? "Delete"
            : deactivating
              ? "Deactivate"
              : "Activate"
        }
        destructive={pending?.kind === "delete" || deactivating}
        onConfirm={async () => {
          if (!pending) return;
          if (pending.kind === "delete") {
            await bloodBankBanksService.remove(pending.bank.id);
            toast.success(`${pending.bank.name} deleted`);
          } else {
            await bloodBankBanksService.setStatus(
              pending.bank.id,
              pending.bank.status === "ACTIVE" ? "INACTIVE" : "ACTIVE",
            );
            toast.success(
              `${pending.bank.name} ${deactivating ? "deactivated" : "activated"}`,
            );
          }
          await list.reload();
        }}
      />
    </div>
  );
}

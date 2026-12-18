"use client";

import { useEffect, useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { MoreHorizontal, Pencil, Plus, Power, RefreshCw, RotateCcw, Search } from "lucide-react";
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
import { bloodBankBanksService } from "@/services/blood-bank-banks.service";
import {
  bloodBankSettingsService,
  type BloodBankDonationRule,
} from "@/services/blood-bank-settings.service";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import {
  BloodBankDonationRuleDialog,
  type RuleDialogState,
} from "./BloodBankSettingsRuleDialog";
import { BloodBankEmptyState, BloodBankStatusBadge, useBloodBankCan } from "./blood-bank-ui";
import { buildListQuery, formatDate, humanizeStatus } from "./blood-bank.helpers";
import { buildMasterOptions } from "./settings.helpers";
import { useBloodBankList } from "./use-blood-bank-list";

type Option = { value: string; label: string };

export function BloodBankSettingsRulesTab({ canEdit }: { canEdit: boolean }) {
  const can = useBloodBankCan();
  const canReadBanks = can("tenant:blood_bank.facility:read");

  const [activeFilter, setActiveFilter] = useState("all");
  const [dialog, setDialog] = useState<RuleDialogState | null>(null);
  const [toggling, setToggling] = useState<BloodBankDonationRule | null>(null);
  const [banks, setBanks] = useState<Option[]>([]);
  const [donationTypes, setDonationTypes] = useState<Option[]>([]);

  const list = useBloodBankList<BloodBankDonationRule>({
    fetcher: bloodBankSettingsService.listDonationRules,
    defaultSort: "effectiveFrom:DESC",
    filters: { isActive: activeFilter },
    errorMessage: "Failed to load donation rules",
  });

  useEffect(() => {
    let cancelled = false;
    const loadOptions = async () => {
      const [bankPage, typePage] = await Promise.all([
        canReadBanks
          ? bloodBankBanksService
              .list(buildListQuery({ limit: 100, sortBy: "name:ASC", filters: { status: "ACTIVE" } }))
              .catch(() => null)
          : Promise.resolve(null),
        bloodBankSettingsService
          .listMasters(
            buildListQuery({
              limit: 100,
              sortBy: "sortOrder:ASC",
              filters: { type: "DONATION_TYPE", isActive: "true" },
            }),
          )
          .catch(() => null),
      ]);
      if (cancelled) return;
      setBanks(bankPage?.data.map((bank) => ({ value: bank.id, label: bank.name })) ?? []);
      setDonationTypes(typePage ? buildMasterOptions(typePage.data) : []);
    };
    void loadOptions();
    return () => {
      cancelled = true;
    };
  }, [canReadBanks]);

  const bankName = useMemo(
    () => new Map(banks.map((bank) => [bank.value, bank.label])),
    [banks],
  );
  const typeName = useMemo(
    () => new Map(donationTypes.map((type) => [type.value, type.label])),
    [donationTypes],
  );

  const intervalText = (rule: BloodBankDonationRule) => {
    const noun = rule.intervalUnit.slice(0, -1).toLowerCase();
    return `${rule.intervalValue} ${rule.intervalValue === 1 ? noun : `${noun}s`}`;
  };

  const columns = useMemo<ColumnDef<BloodBankDonationRule>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Rule",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {row.original.name}
          </span>
        ),
      },
      {
        id: "scope",
        header: "Applies to",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="text-xs text-gray-600 dark:text-zinc-300">
            <div>
              {row.original.bloodBankId
                ? (bankName.get(row.original.bloodBankId) ?? "One blood bank")
                : "All blood banks"}
            </div>
            <div className="text-gray-500 dark:text-zinc-400">
              {row.original.donationType
                ? (typeName.get(row.original.donationType) ??
                  humanizeStatus(row.original.donationType))
                : "Any donation type"}
            </div>
          </div>
        ),
      },
      {
        id: "interval",
        header: "Interval",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">{intervalText(row.original)}</span>
        ),
      },
      {
        accessorKey: "effectiveFrom",
        header: "Effective",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {formatDate(row.original.effectiveFrom)} –{" "}
            {row.original.effectiveTo ? formatDate(row.original.effectiveTo) : "open"}
          </span>
        ),
      },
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
                <DropdownMenuItem onClick={() => setToggling(row.original)}>
                  <Power className="mr-2 h-3.5 w-3.5" />
                  {row.original.isActive ? "Deactivate" : "Activate"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null,
      },
    ],
    [bankName, typeName, canEdit],
  );

  const deactivating = toggling?.isActive;

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search by rule name or donation type..."
              value={list.search}
              onChange={(event) => list.setSearch(event.target.value)}
              className="h-9 pl-9 text-sm"
              aria-label="Search donation rules"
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
            aria-label="Refresh donation rules"
            title="Refresh donation rules"
            disabled={list.loading}
            onClick={() => void list.reload()}
          >
            <RefreshCw className={list.loading ? "animate-spin" : ""} />
          </Button>
          {canEdit ? (
            <Button className="h-9" onClick={() => setDialog({})}>
              <Plus className="h-4 w-4" /> Add rule
            </Button>
          ) : null}
        </div>
      </Card>

      <DataTable
        columns={columns}
        data={list.rows}
        loading={list.loading}
        loadingText="Loading donation rules..."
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
            title="No donation interval rules"
            description="Without an active rule, the collection check has no interval to enforce. Add one."
          />
        }
        mobileCard={(rule) => (
          <Card className="p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {rule.name}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Every {intervalText(rule)} · from {formatDate(rule.effectiveFrom)}
                </p>
              </div>
              <BloodBankStatusBadge status={rule.isActive ? "ACTIVE" : "INACTIVE"} />
            </div>
          </Card>
        )}
      />

      <BloodBankDonationRuleDialog
        state={dialog}
        banks={banks}
        donationTypes={donationTypes}
        onClose={() => setDialog(null)}
        onSaved={() => void list.reload()}
      />

      <BloodBankConfirmDialog
        open={toggling !== null}
        onOpenChange={(open) => {
          if (!open) setToggling(null);
        }}
        title={`${deactivating ? "Deactivate" : "Activate"} ${toggling?.name ?? "rule"}?`}
        description={
          deactivating
            ? "Donors will no longer be held to this interval. Deactivating the only matching rule leaves no interval to enforce."
            : "Donors will be held to this interval again."
        }
        confirmLabel={deactivating ? "Deactivate" : "Activate"}
        destructive={Boolean(deactivating)}
        onConfirm={async () => {
          if (!toggling) return;
          await bloodBankSettingsService.setDonationRuleActive(
            toggling.id,
            !toggling.isActive,
          );
          toast.success(`${toggling.name} ${toggling.isActive ? "deactivated" : "activated"}`);
          await list.reload();
        }}
      />
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BookMarked, Lock, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyAccountingService,
  type AccountGroupDefinition,
  type BalanceSide,
  type LedgerAccount,
} from "@/services/pharmacy-accounting.service";

import {
  BalanceCell,
  NoteBlock,
  StatCard,
  errorMessage,
  formatINR,
} from "./accounting-ui";
import { LedgerBranchOpenings } from "./LedgerBranchOpenings";
import { confirmAction } from "@/components/ui/confirm-dialog";

/**
 * The Ledger Master (§7 Masters → Ledger Master).
 *
 * The catalogue side of the books: creating accounts, setting the balance each
 * one was carried in with, and configuring the budgets §7 asks for. The
 * *statements* those accounts produce live next door in Books → All Ledgers,
 * because maintaining a chart of accounts and reading one are different jobs
 * done by different people on different days.
 *
 * The accounting group is a fixed list rather than free text. A balance sheet
 * is a classification, and it is only correct if every ledger sits under a
 * group the report understands — a clinic that could invent "Misc Stuff" would
 * get a statement that is wrong in a way nobody can see.
 */

const EMPTY_FORM = {
  name: "",
  code: "",
  group: "" as string,
  openingBalance: "0",
  openingBalanceType: "Dr" as BalanceSide,
  openingAsOn: "",
  gstin: "",
  pan: "",
  phone: "",
  email: "",
  address: "",
  state: "",
  stateCode: "",
  bankIfsc: "",
  bankAccountNumber: "",
  creditLimitAmount: "",
  creditDays: "",
  budgetAmount: "",
  budgetPeriod: "none",
  isActive: true,
  notes: "",
};

type FormState = typeof EMPTY_FORM;

export function LedgerMasterPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canEdit =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.billing:payment");

  const [ledgers, setLedgers] = useState<LedgerAccount[]>([]);
  const [groups, setGroups] = useState<AccountGroupDefinition[]>([]);
  const [groupFilter, setGroupFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const [editing, setEditing] = useState<LedgerAccount | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [rows, groupDefinitions] = await Promise.all([
        pharmacyAccountingService.listLedgers({
          group: groupFilter === "all" ? undefined : groupFilter,
          includeInactive,
        }),
        pharmacyAccountingService.listAccountGroups().catch(() => []),
      ]);
      setLedgers(rows);
      setGroups(groupDefinitions);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load the ledger master"));
    } finally {
      setIsLoading(false);
    }
  }, [groupFilter, includeInactive]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleLedgers = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return ledgers;
    return ledgers.filter(
      (ledger) =>
        ledger.name.toLowerCase().includes(term) ||
        (ledger.code ?? "").toLowerCase().includes(term) ||
        (ledger.gstin ?? "").toLowerCase().includes(term),
    );
  }, [ledgers, searchQuery]);

  const openCreate = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, group: groups[0]?.group ?? "" });
    setIsDialogOpen(true);
  };

  const openEdit = (ledger: LedgerAccount) => {
    setEditing(ledger);
    setForm({
      name: ledger.name,
      code: ledger.code ?? "",
      group: ledger.group,
      openingBalance: String(ledger.openingBalance ?? 0),
      openingBalanceType: ledger.openingBalanceType,
      openingAsOn: ledger.openingAsOn ?? "",
      gstin: ledger.gstin ?? "",
      pan: ledger.pan ?? "",
      phone: ledger.phone ?? "",
      email: ledger.email ?? "",
      address: ledger.address ?? "",
      state: ledger.state ?? "",
      stateCode: ledger.stateCode ?? "",
      bankIfsc: ledger.bankIfsc ?? "",
      bankAccountNumber: ledger.bankAccountNumber ?? "",
      creditLimitAmount:
        ledger.creditLimitAmount === null
          ? ""
          : String(ledger.creditLimitAmount),
      creditDays: ledger.creditDays === null ? "" : String(ledger.creditDays),
      budgetAmount:
        ledger.budgetAmount === null ? "" : String(ledger.budgetAmount),
      budgetPeriod: ledger.budgetPeriod ?? "none",
      isActive: ledger.isActive,
      notes: ledger.notes ?? "",
    });
    setIsDialogOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error("A ledger needs a name.");
      return;
    }
    if (!form.group) {
      toast.error("Pick an accounting group.");
      return;
    }

    const optionalNumber = (value: string) =>
      value.trim() === "" ? undefined : Number(value);

    const payload = {
      name: form.name.trim(),
      code: form.code.trim() || undefined,
      group: form.group,
      openingBalance: Number(form.openingBalance || 0),
      openingBalanceType: form.openingBalanceType,
      openingAsOn: form.openingAsOn || undefined,
      gstin: form.gstin.trim() || undefined,
      pan: form.pan.trim() || undefined,
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || undefined,
      address: form.address.trim() || undefined,
      state: form.state.trim() || undefined,
      stateCode: form.stateCode.trim() || undefined,
      bankIfsc: form.bankIfsc.trim() || undefined,
      bankAccountNumber: form.bankAccountNumber.trim() || undefined,
      creditLimitAmount: optionalNumber(form.creditLimitAmount),
      creditDays: optionalNumber(form.creditDays),
      budgetAmount: optionalNumber(form.budgetAmount),
      budgetPeriod:
        form.budgetPeriod === "none"
          ? undefined
          : (form.budgetPeriod as "Monthly" | "Quarterly" | "Yearly"),
      isActive: form.isActive,
      notes: form.notes.trim() || undefined,
    };

    setIsSaving(true);
    try {
      if (editing) {
        await pharmacyAccountingService.updateLedger(
          editing.id,
          payload as Partial<LedgerAccount>,
        );
        toast.success(`${payload.name} updated`);
      } else {
        await pharmacyAccountingService.createLedger(
          payload as Partial<LedgerAccount>,
        );
        toast.success(`${payload.name} created`);
      }
      setIsDialogOpen(false);
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to save the ledger"));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (ledger: LedgerAccount) => {
    const confirmed = await confirmAction({
      title: `Delete ledger ${ledger.name}?`,
      description:
        "This is refused once anything has posted to it, because removing a ledger would change every past trial balance.",
      confirmLabel: "Delete",
    });
    if (!confirmed) {
      return;
    }

    try {
      await pharmacyAccountingService.deleteLedger(ledger.id);
      toast.success(`${ledger.name} deleted`);
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to delete the ledger"));
    }
  };

  const columns = useMemo<ColumnDef<LedgerAccount>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Ledger",
        cell: ({ row }) => (
          <div className="flex items-start gap-2">
            {row.original.isSystem ? (
              <Lock className="w-3.5 h-3.5 mt-0.5 text-gray-400 dark:text-zinc-600 shrink-0" />
            ) : null}
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.name}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {row.original.code ?? row.original.group}
                {row.original.supplierName
                  ? ` · ${row.original.supplierName}`
                  : ""}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "group",
        header: "Group",
        cell: ({ row }) => (
          <div>
            <Badge variant="outline">{row.original.group}</Badge>
            {row.original.nature ? (
              <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                {row.original.nature}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "opening",
        header: "Opening",
        cell: ({ row }) => (
          <div className="text-right">
            <BalanceCell
              debit={
                row.original.openingBalanceType === "Dr"
                  ? row.original.openingBalance
                  : 0
              }
              credit={
                row.original.openingBalanceType === "Cr"
                  ? row.original.openingBalance
                  : 0
              }
            />
            {row.original.openingAsOn ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                as on {row.original.openingAsOn}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "budget",
        header: "Budget",
        cell: ({ row }) =>
          row.original.budgetAmount ? (
            <div className="text-right">
              <p className="text-sm text-gray-900 dark:text-white">
                {formatINR(row.original.budgetAmount)}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {row.original.budgetPeriod ?? "—"}
              </p>
            </div>
          ) : (
            <span className="text-sm text-gray-400 dark:text-zinc-600">—</span>
          ),
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) =>
          row.original.isActive ? (
            <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400">
              Active
            </Badge>
          ) : (
            <Badge className="bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400">
              Inactive
            </Badge>
          ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          canEdit ? (
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => openEdit(row.original)}
              >
                Edit
              </Button>
              {!row.original.isSystem ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-red-600 dark:text-red-400"
                  onClick={() => void handleDelete(row.original)}
                >
                  Delete
                </Button>
              ) : null}
            </div>
          ) : null,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by name, code or GSTIN..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select value={groupFilter} onValueChange={setGroupFilter}>
        <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
          <SelectValue placeholder="Group" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Groups</SelectItem>
          {groups.map((group) => (
            <SelectItem key={group.group} value={group.group}>
              {group.group}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="flex items-center gap-2">
        <Switch
          id="include-inactive"
          checked={includeInactive}
          onCheckedChange={setIncludeInactive}
        />
        <Label
          htmlFor="include-inactive"
          className="text-xs text-gray-600 dark:text-zinc-400"
        >
          Show inactive
        </Label>
      </div>
    </div>
  );

  const systemCount = ledgers.filter((ledger) => ledger.isSystem).length;

  return (
    <>
      <PageHeader
        title="Ledger Master"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Masters" },
          { label: "Ledger Master" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
        actions={
          canEdit
            ? [{ label: "New Ledger", icon: Plus, onClick: openCreate }]
            : []
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Ledgers" value={ledgers.length} />
          <StatCard label="System ledgers" value={systemCount} />
          <StatCard
            label="Party ledgers"
            value={
              ledgers.filter(
                (ledger) => ledger.supplierId || ledger.patientId,
              ).length
            }
          />
          <StatCard
            label="With a budget"
            value={ledgers.filter((ledger) => ledger.budgetAmount).length}
          />
        </div>

        <NoteBlock>
          Ledgers marked with a lock are the ones the module posts into by
          itself. They can be renamed — posting finds them by a stable key — but
          not moved to another group or deleted: putting Output CGST under
          Indirect Incomes breaks the GST return and the balance sheet at once,
          and both still produce a number.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visibleLedgers}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <BookMarked className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No ledgers match this filter.
              </p>
            </div>
          }
        />
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Edit ${editing.name}` : "New Ledger"}
            </DialogTitle>
            <DialogDescription>
              The opening balance is the figure carried in from before the books
              started — a magnitude and a side, the way it was printed by
              whatever came before.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-2">
            <Field label="Name" required>
              <Input
                value={form.name}
                onChange={(event) =>
                  setForm((f) => ({ ...f, name: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Code">
              <Input
                value={form.code}
                onChange={(event) =>
                  setForm((f) => ({ ...f, code: event.target.value }))
                }
                placeholder="SC-CIPLA"
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Accounting group" required>
              <Select
                value={form.group}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, group: value }))
                }
                disabled={editing?.isSystem}
              >
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder="Pick a group" />
                </SelectTrigger>
                <SelectContent>
                  {groups.map((group) => (
                    <SelectItem key={group.group} value={group.group}>
                      {group.group} · {group.nature}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {editing?.isSystem ? (
                <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                  A system ledger stays in its group. Rename it freely.
                </p>
              ) : null}
            </Field>

            <Field label="Opening as on">
              <Input
                type="date"
                value={form.openingAsOn}
                onChange={(event) =>
                  setForm((f) => ({ ...f, openingAsOn: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Opening balance">
              <div className="flex gap-2">
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.openingBalance}
                  onChange={(event) =>
                    setForm((f) => ({
                      ...f,
                      openingBalance: event.target.value,
                    }))
                  }
                  className="h-9 text-sm"
                />
                <Select
                  value={form.openingBalanceType}
                  onValueChange={(value) =>
                    setForm((f) => ({
                      ...f,
                      openingBalanceType: value as BalanceSide,
                    }))
                  }
                >
                  <SelectTrigger className="h-9 w-[90px] text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Dr">Dr</SelectItem>
                    <SelectItem value="Cr">Cr</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </Field>

            <Field label="GSTIN">
              <Input
                value={form.gstin}
                onChange={(event) =>
                  setForm((f) => ({ ...f, gstin: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="PAN">
              <Input
                value={form.pan}
                onChange={(event) =>
                  setForm((f) => ({ ...f, pan: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Phone">
              <Input
                value={form.phone}
                onChange={(event) =>
                  setForm((f) => ({ ...f, phone: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Email">
              <Input
                value={form.email}
                onChange={(event) =>
                  setForm((f) => ({ ...f, email: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="State">
              <Input
                value={form.state}
                onChange={(event) =>
                  setForm((f) => ({ ...f, state: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="State code">
              <Input
                value={form.stateCode}
                onChange={(event) =>
                  setForm((f) => ({ ...f, stateCode: event.target.value }))
                }
                maxLength={2}
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Bank IFSC">
              <Input
                value={form.bankIfsc}
                onChange={(event) =>
                  setForm((f) => ({ ...f, bankIfsc: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Bank account number">
              <Input
                value={form.bankAccountNumber}
                onChange={(event) =>
                  setForm((f) => ({
                    ...f,
                    bankAccountNumber: event.target.value,
                  }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Credit limit">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.creditLimitAmount}
                onChange={(event) =>
                  setForm((f) => ({
                    ...f,
                    creditLimitAmount: event.target.value,
                  }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Credit days">
              <Input
                type="number"
                min="0"
                value={form.creditDays}
                onChange={(event) =>
                  setForm((f) => ({ ...f, creditDays: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Budget / target">
              <Input
                type="number"
                step="0.01"
                min="0"
                value={form.budgetAmount}
                onChange={(event) =>
                  setForm((f) => ({ ...f, budgetAmount: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </Field>

            <Field label="Budget period">
              <Select
                value={form.budgetPeriod}
                onValueChange={(value) =>
                  setForm((f) => ({ ...f, budgetPeriod: value }))
                }
              >
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No budget</SelectItem>
                  <SelectItem value="Monthly">Monthly</SelectItem>
                  <SelectItem value="Quarterly">Quarterly</SelectItem>
                  <SelectItem value="Yearly">Yearly</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <div className="sm:col-span-2">
              <Field label="Address">
                <Textarea
                  value={form.address}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, address: event.target.value }))
                  }
                  rows={2}
                  className="text-sm"
                />
              </Field>
            </div>

            <div className="sm:col-span-2">
              <Field label="Notes">
                <Textarea
                  value={form.notes}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, notes: event.target.value }))
                  }
                  rows={2}
                  className="text-sm"
                />
              </Field>
            </div>

            <div className="sm:col-span-2 flex items-center gap-2">
              <Switch
                id="ledger-active"
                checked={form.isActive}
                onCheckedChange={(checked) =>
                  setForm((f) => ({ ...f, isActive: checked }))
                }
              />
              <Label
                htmlFor="ledger-active"
                className="text-sm text-gray-700 dark:text-zinc-300"
              >
                Active — a deactivated ledger cannot be posted to, but keeps its
                history
              </Label>
            </div>
          </div>

          {editing ? (
            <LedgerBranchOpenings ledgerId={editing.id} canEdit={canEdit} />
          ) : null}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDialogOpen(false)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button onClick={() => void handleSave()} disabled={isSaving}>
              {isSaving ? "Saving…" : editing ? "Save changes" : "Create ledger"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
        {label}
        {required ? <span className="text-red-500 ml-0.5">*</span> : null}
      </Label>
      {children}
    </div>
  );
}

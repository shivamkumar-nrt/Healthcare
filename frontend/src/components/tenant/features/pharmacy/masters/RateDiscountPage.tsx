"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Percent, Plus, Search, Tags } from "lucide-react";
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
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyOperationsService,
  type PharmacyRateRule,
  type RateRuleType,
} from "@/services/pharmacy-operations.service";
import {
  pharmacyService,
  type PharmacyMedicine,
} from "@/services/pharmacy.service";

import {
  NoteBlock,
  StatCard,
  ViewTabs,
  errorMessage,
  formatINR,
  todayISO,
} from "../accounting/accounting-ui";
import { confirmAction } from "@/components/ui/confirm-dialog";

/**
 * Rate & Discount Master (§7 Masters).
 *
 * Three of the specification's leaves on one screen: the price list, trade
 * schemes, and party special rates. They belong together because they answer
 * one question at three levels — what does this item cost, before and after
 * whatever arrangement applies.
 *
 * The distinction the screen exists to preserve is that a **scheme is quantity,
 * not money**. Eleven strips for the price of ten is 9.09% off, not 10%, and a
 * buyer comparing a 10+1 against a flat 10% gets that backwards routinely.
 * Converting schemes to a discount at entry — which is what a system without
 * this screen forces — destroys the comparison and overstates purchase value on
 * every unit sold afterwards.
 */

const VIEWS = [
  { id: "price-list" as const, label: "Price List" },
  { id: "Scheme" as const, label: "Schemes" },
  { id: "PartyRate" as const, label: "Party Rates" },
];

type View = (typeof VIEWS)[number]["id"];

const EMPTY_RULE = {
  ruleType: "Scheme" as RateRuleType,
  name: "",
  manufacturer: "",
  category: "",
  buyQty: "10",
  freeQty: "1",
  rateBasis: "Percent" as "Percent" | "FixedRate",
  discountPercent: "",
  fixedRate: "",
  validFrom: todayISO(),
  validTo: "",
  notes: "",
};

export function RateDiscountPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canEdit =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:purchase");

  const [view, setView] = useState<View>("price-list");
  const [rules, setRules] = useState<PharmacyRateRule[]>([]);
  const [medicines, setMedicines] = useState<PharmacyMedicine[]>([]);
  const [manufacturers, setManufacturers] = useState<string[]>([]);
  const [manufacturerFilter, setManufacturerFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_RULE);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      if (view === "price-list") {
        const [page, facets] = await Promise.all([
          pharmacyService.listMedicines({
            manufacturer:
              manufacturerFilter === "all" ? undefined : manufacturerFilter,
            search: searchQuery.trim() || undefined,
            limit: 100,
          }),
          pharmacyService.listMedicineFacets().catch(() => null),
        ]);
        setMedicines(page.data);
        if (facets) {
          setManufacturers(facets.manufacturers.map((row) => row.value));
        }
      } else {
        setRules(
          await pharmacyOperationsService.listRateRules({
            ruleType: view,
            search: searchQuery.trim() || undefined,
            includeInactive: true,
          }),
        );
      }
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load rates and schemes"));
    } finally {
      setIsLoading(false);
    }
  }, [view, manufacturerFilter, searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load]);

  const openCreate = () => {
    setForm({
      ...EMPTY_RULE,
      ruleType: view === "PartyRate" ? "PartyRate" : "Scheme",
    });
    setIsDialogOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error("Give the rule a name.");
      return;
    }
    if (!form.validTo) {
      toast.error(
        "Set an end date. An open-ended scheme is still being claimed in March.",
      );
      return;
    }

    const payload: Partial<PharmacyRateRule> = {
      ruleType: form.ruleType,
      name: form.name.trim(),
      manufacturer: form.manufacturer.trim() || null,
      category: form.category.trim() || null,
      validFrom: form.validFrom,
      validTo: form.validTo,
      notes: form.notes.trim() || null,
      isActive: true,
    };

    if (form.ruleType === "Scheme") {
      payload.buyQty = Number(form.buyQty);
      payload.freeQty = Number(form.freeQty);
    } else {
      payload.rateBasis = form.rateBasis;
      if (form.rateBasis === "Percent") {
        payload.discountPercent = Number(form.discountPercent);
      } else {
        payload.fixedRate = Number(form.fixedRate);
      }
    }

    setIsSaving(true);
    try {
      await pharmacyOperationsService.createRateRule(payload);
      toast.success(`${payload.name} created`);
      setIsDialogOpen(false);
      setView(form.ruleType);
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to save the rule"));
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (rule: PharmacyRateRule) => {
    const confirmed = await confirmAction({
      title: `Remove rule "${rule.name}"?`,
      description: "The rule stops applying to new bills. This cannot be undone.",
      confirmLabel: "Remove",
    });
    if (!confirmed) return;
    try {
      await pharmacyOperationsService.deleteRateRule(rule.id);
      toast.success("Rule removed");
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to remove the rule"));
    }
  };

  const priceColumns = useMemo<ColumnDef<PharmacyMedicine>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Item",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.name}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.code} · {row.original.manufacturer || "—"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "packSize",
        header: "Pack",
        cell: ({ row }) => (
          <p className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.packSize || "—"}
          </p>
        ),
      },
      {
        accessorKey: "purchasePrice",
        header: "Cost",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-600 dark:text-zinc-400">
            {formatINR(row.original.purchasePrice)}
          </div>
        ),
      },
      {
        accessorKey: "sellingPrice",
        header: "Selling",
        cell: ({ row }) => (
          <div
            className="text-right text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {formatINR(row.original.sellingPrice)}
          </div>
        ),
      },
      {
        accessorKey: "mrp",
        header: "MRP",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-600 dark:text-zinc-400">
            {formatINR(row.original.mrp)}
          </div>
        ),
      },
      {
        id: "margin",
        header: "Margin",
        cell: ({ row }) => {
          const cost = row.original.purchasePrice;
          const sell = row.original.sellingPrice;
          if (!sell) {
            return (
              <div className="text-right text-sm text-gray-400 dark:text-zinc-600">
                —
              </div>
            );
          }
          const margin = ((sell - cost) / sell) * 100;
          return (
            <div
              className="text-right text-sm"
              style={{ color: margin < 0 ? "#dc2626" : undefined }}
            >
              {margin.toFixed(1)}%
            </div>
          );
        },
      },
    ],
    [],
  );

  const ruleColumns = useMemo<ColumnDef<PharmacyRateRule>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Rule",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.name}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.medicineName ??
                row.original.manufacturer ??
                row.original.category ??
                "whole catalogue"}
            </p>
          </div>
        ),
      },
      {
        id: "terms",
        header: "Terms",
        cell: ({ row }) =>
          row.original.ruleType === "Scheme" ? (
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.buyQty} + {row.original.freeQty} free
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {(
                  ((row.original.freeQty ?? 0) /
                    ((row.original.buyQty ?? 1) + (row.original.freeQty ?? 0))) *
                  100
                ).toFixed(2)}
                % effective
              </p>
            </div>
          ) : (
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.rateBasis === "Percent"
                ? `${row.original.discountPercent}% off`
                : formatINR(row.original.fixedRate)}
            </p>
          ),
      },
      {
        id: "party",
        header: "Party",
        cell: ({ row }) => (
          <p className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.supplierName ??
              (row.original.patientId ? "One customer" : "Everybody")}
          </p>
        ),
      },
      {
        id: "window",
        header: "Valid",
        cell: ({ row }) => {
          const expired = row.original.validTo < todayISO();
          return (
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.validFrom} → {row.original.validTo}
              </p>
              {expired ? (
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  expired
                </p>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "status",
        header: "Status",
        cell: ({ row }) =>
          row.original.isActive && row.original.validTo >= todayISO() ? (
            <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400">
              Live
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
            <div className="flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs text-red-600 dark:text-red-400"
                onClick={() => void handleDelete(row.original)}
              >
                Remove
              </Button>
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
            placeholder={
              view === "price-list"
                ? "Search items..."
                : "Search rules by name, company or category..."
            }
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      {view === "price-list" ? (
        <Select
          value={manufacturerFilter}
          onValueChange={setManufacturerFilter}
        >
          <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
            <SelectValue placeholder="Company" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Companies</SelectItem>
            {manufacturers.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );

  const live = rules.filter(
    (rule) => rule.isActive && rule.validTo >= todayISO(),
  );

  return (
    <>
      <PageHeader
        title="Rates & Schemes"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Masters" },
          { label: "Rates & Schemes" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
        actions={
          canEdit && view !== "price-list"
            ? [
                {
                  label: view === "Scheme" ? "New Scheme" : "New Party Rate",
                  icon: Plus,
                  onClick: openCreate,
                },
              ]
            : []
        }
      />

      <div className="p-4 space-y-4">
        <ViewTabs views={VIEWS} active={view} onChange={setView} />

        {view === "price-list" ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <StatCard label="Items listed" value={medicines.length} />
              <StatCard
                label="Priced below cost"
                value={
                  medicines.filter(
                    (row) =>
                      row.sellingPrice > 0 &&
                      row.sellingPrice < row.purchasePrice,
                  ).length
                }
                color={
                  medicines.some(
                    (row) =>
                      row.sellingPrice > 0 &&
                      row.sellingPrice < row.purchasePrice,
                  )
                    ? "#dc2626"
                    : undefined
                }
              />
              <StatCard
                label="Selling above MRP"
                value={
                  medicines.filter(
                    (row) => row.mrp > 0 && row.sellingPrice > row.mrp,
                  ).length
                }
                color={
                  medicines.some(
                    (row) => row.mrp > 0 && row.sellingPrice > row.mrp,
                  )
                    ? "#dc2626"
                    : undefined
                }
              />
            </div>

            <NoteBlock>
              Selling above MRP is illegal, and selling below cost is a loss on
              every unit — both are counted above because a price list of four
              thousand rows hides them otherwise. Prices are edited on the item
              itself; this is the list to review them against.
            </NoteBlock>

            <DataTable
              columns={priceColumns}
              data={medicines}
              loading={isLoading}
              emptyState={
                <div className="py-10 text-center">
                  <Tags className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                  <p className="text-sm text-gray-500 dark:text-zinc-400">
                    No items match that filter.
                  </p>
                </div>
              }
            />
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <StatCard label="Rules" value={rules.length} />
              <StatCard label="Live today" value={live.length} />
              <StatCard
                label="Expired"
                value={rules.length - live.length}
                color={rules.length - live.length > 0 ? "#f59e0b" : undefined}
              />
            </div>

            <NoteBlock>
              {view === "Scheme"
                ? "A scheme is quantity, not money: free stock lowers the average cost of the batch rather than discounting the bill. Eleven strips for the price of ten is 9.09% off, not 10% — the effective figure is shown beside each rule because buyers compare the two and get it backwards."
                : "A negotiated price for one party. At most one party rate applies to a line: stacking two discounts produces a price nobody agreed to. Where several match, the most specific wins."}
            </NoteBlock>

            <DataTable
              columns={ruleColumns}
              data={rules}
              loading={isLoading}
              emptyState={
                <div className="py-10 text-center">
                  <Percent className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                  <p className="text-sm text-gray-500 dark:text-zinc-400">
                    No {view === "Scheme" ? "schemes" : "party rates"} set up
                    yet.
                  </p>
                </div>
              }
            />
          </>
        )}
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {form.ruleType === "Scheme" ? "New Scheme" : "New Party Rate"}
            </DialogTitle>
            <DialogDescription>
              Leave the scope fields blank to apply the rule to the whole
              catalogue. A rule naming an item beats one naming a company, which
              beats one naming a category.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-2">
            <div className="sm:col-span-2">
              <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                Name
              </Label>
              <Input
                value={form.name}
                onChange={(event) =>
                  setForm((f) => ({ ...f, name: event.target.value }))
                }
                placeholder="Cipla monsoon 10+1"
                className="h-9 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                Company (optional)
              </Label>
              <Input
                value={form.manufacturer}
                onChange={(event) =>
                  setForm((f) => ({ ...f, manufacturer: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                Category (optional)
              </Label>
              <Input
                value={form.category}
                onChange={(event) =>
                  setForm((f) => ({ ...f, category: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </div>

            {form.ruleType === "Scheme" ? (
              <>
                <div>
                  <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                    Buy quantity
                  </Label>
                  <Input
                    type="number"
                    min="1"
                    value={form.buyQty}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, buyQty: event.target.value }))
                    }
                    className="h-9 text-sm"
                  />
                </div>
                <div>
                  <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                    Free quantity
                  </Label>
                  <Input
                    type="number"
                    min="1"
                    value={form.freeQty}
                    onChange={(event) =>
                      setForm((f) => ({ ...f, freeQty: event.target.value }))
                    }
                    className="h-9 text-sm"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                    Rate basis
                  </Label>
                  <Select
                    value={form.rateBasis}
                    onValueChange={(value) =>
                      setForm((f) => ({
                        ...f,
                        rateBasis: value as "Percent" | "FixedRate",
                      }))
                    }
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Percent">Percentage off</SelectItem>
                      <SelectItem value="FixedRate">Fixed rate</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                    {form.rateBasis === "Percent"
                      ? "Discount %"
                      : "Agreed rate"}
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={
                      form.rateBasis === "Percent"
                        ? form.discountPercent
                        : form.fixedRate
                    }
                    onChange={(event) =>
                      setForm((f) =>
                        f.rateBasis === "Percent"
                          ? { ...f, discountPercent: event.target.value }
                          : { ...f, fixedRate: event.target.value },
                      )
                    }
                    className="h-9 text-sm"
                  />
                </div>
              </>
            )}

            <div>
              <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                Valid from
              </Label>
              <Input
                type="date"
                value={form.validFrom}
                onChange={(event) =>
                  setForm((f) => ({ ...f, validFrom: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </div>

            <div>
              <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                Valid to
              </Label>
              <Input
                type="date"
                value={form.validTo}
                onChange={(event) =>
                  setForm((f) => ({ ...f, validTo: event.target.value }))
                }
                className="h-9 text-sm"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDialogOpen(false)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button onClick={() => void handleSave()} disabled={isSaving}>
              {isSaving ? "Saving…" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Plus, Search } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacyHsnAudit,
  type PharmacyTaxRate,
} from "@/services/pharmacy.service";
import type { ColumnDef } from "@tanstack/react-table";
import { confirmAction } from "@/components/ui/confirm-dialog";

/**
 * §2.3, the screen that was missing.
 *
 * The tax master itself was built — rates keyed by HSN with an effective-from
 * date, resolved against the invoice's own date so a historical bill keeps the
 * rate it was raised under. What was missing was any way for the clinic to
 * touch it, which meant a GST Council rate change still needed a developer —
 * exactly what the brief's "data update, never code change" rule rules out.
 *
 * A rate is never edited in place. Changing 12% to 5% would silently re-price
 * every invoice already raised under the old rate, so a change is a *new row*
 * with a new effective-from date and the old one stays where it is. The form
 * says so, because the alternative is somebody discovering it at an audit.
 */

const taxRateSchema = z.object({
  hsnCode: z
    .string()
    .trim()
    .min(2, "HSN code is required")
    .max(8, "An HSN code is at most 8 digits")
    .regex(/^\d+$/, "An HSN code is digits only"),
  description: z.string().trim().max(255).optional().or(z.literal("")),
  ratePercent: z.number().min(0, "Cannot be negative").max(100),
  cessPercent: z.number().min(0).max(100),
  isExempt: z.boolean(),
  effectiveFrom: z.string().min(1, "An effective-from date is required"),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});

type TaxRateFormValues = z.infer<typeof taxRateSchema>;

const emptyValues: TaxRateFormValues = {
  hsnCode: "",
  description: "",
  ratePercent: 5,
  cessPercent: 0,
  isExempt: false,
  effectiveFrom: new Date().toISOString().slice(0, 10),
  notes: "",
};

const formatPercent = (value: number) => `${Number(value ?? 0)}%`;

export function TaxMasterPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canStock = can("pharmacy.inventory", "stock");

  const [rates, setRates] = useState<PharmacyTaxRate[]>([]);
  const [audit, setAudit] = useState<PharmacyHsnAudit | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  /** Set when a new rate is being added *for* an existing HSN code. */
  const [supersedingHsn, setSupersedingHsn] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<TaxRateFormValues>({
    resolver: zodResolver(taxRateSchema),
    defaultValues: emptyValues,
  });

  const isExempt = watch("isExempt");

  const loadRates = useCallback(async () => {
    setIsLoading(true);
    try {
      const [rateRows, auditResult] = await Promise.all([
        pharmacyService.listTaxRates({ includeInactive: showInactive }),
        pharmacyService.auditHsnRates().catch(() => null),
      ]);
      setRates(rateRows);
      setAudit(auditResult);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load tax rates",
      );
    } finally {
      setIsLoading(false);
    }
  }, [showInactive]);

  useEffect(() => {
    void loadRates();
  }, [loadRates]);

  const visibleRates = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return rates;
    return rates.filter(
      (rate) =>
        rate.hsnCode.toLowerCase().includes(term) ||
        (rate.description ?? "").toLowerCase().includes(term),
    );
  }, [rates, searchQuery]);

  const currentCount = useMemo(
    () => rates.filter((rate) => rate.isCurrent).length,
    [rates],
  );
  const mismatchCount = audit?.mismatches?.length ?? 0;

  const openNewRate = (hsnCode?: string) => {
    setSupersedingHsn(hsnCode ?? null);
    reset({ ...emptyValues, hsnCode: hsnCode ?? "" });
    setIsFormOpen(true);
  };

  const onSubmit = async (values: TaxRateFormValues) => {
    try {
      await pharmacyService.createTaxRate({
        hsnCode: values.hsnCode,
        description: values.description || undefined,
        // An exempt line is zero-rated by definition; sending the typed rate
        // alongside the exempt flag would leave two sources of truth.
        ratePercent: values.isExempt ? 0 : values.ratePercent,
        cessPercent: values.isExempt ? 0 : values.cessPercent,
        isExempt: values.isExempt,
        effectiveFrom: values.effectiveFrom,
        notes: values.notes || undefined,
      });
      toast.success(
        `Rate for HSN ${values.hsnCode} takes effect from ${values.effectiveFrom}`,
      );
      setIsFormOpen(false);
      await loadRates();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save the rate";
      const lowered = message.toLowerCase();
      if (lowered.includes("hsn")) {
        setError("hsnCode", { type: "server", message });
      } else if (lowered.includes("effective") || lowered.includes("date")) {
        setError("effectiveFrom", { type: "server", message });
      }
      toast.error(message);
    }
  };

  const handleRetire = async (rate: PharmacyTaxRate) => {
    if (rate.isActive) {
      const confirmed = await confirmAction({
        title: `Retire the rate for HSN ${rate.hsnCode}?`,
        description: "New bills stop using this rate until it is restored.",
        confirmLabel: "Retire",
        destructive: false,
      });
      if (!confirmed) return;
    }
    try {
      await pharmacyService.updateTaxRate(rate.id, { isActive: !rate.isActive });
      toast.success(
        rate.isActive
          ? `Rate for HSN ${rate.hsnCode} retired`
          : `Rate for HSN ${rate.hsnCode} restored`,
      );
      await loadRates();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update the rate",
      );
    }
  };

  const columns = useMemo<ColumnDef<PharmacyTaxRate>[]>(
    () => [
      {
        accessorKey: "hsnCode",
        header: "HSN",
        cell: ({ row }) => (
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.hsnCode}
            </p>
            {row.original.description ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {row.original.description}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "ratePercent",
        header: "Rate",
        cell: ({ row }) =>
          row.original.isExempt ? (
            <Badge variant="outline">Exempt</Badge>
          ) : (
            <span className="text-sm text-gray-900 dark:text-white">
              {formatPercent(row.original.ratePercent)}
              {row.original.cessPercent > 0
                ? ` + ${formatPercent(row.original.cessPercent)} cess`
                : ""}
            </span>
          ),
      },
      {
        accessorKey: "effectiveFrom",
        header: "Effective from",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-300">
            {row.original.effectiveFrom}
          </span>
        ),
      },
      {
        id: "state",
        header: "State",
        cell: ({ row }) => {
          if (!row.original.isActive) {
            return <Badge variant="outline">Retired</Badge>;
          }
          return row.original.isCurrent ? (
            <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400">
              In force
            </Badge>
          ) : (
            <Badge variant="outline">Superseded</Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          canStock ? (
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => openNewRate(row.original.hsnCode)}
              >
                New rate
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => void handleRetire(row.original)}
              >
                {row.original.isActive ? "Retire" : "Restore"}
              </Button>
            </div>
          ) : null,
      },
    ],
    // `openNewRate` and `handleRetire` are stable enough for a list that is
    // reloaded whenever anything changes; the deps mirror what they read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canStock, showInactive],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by HSN code or description..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select
        value={showInactive ? "all" : "active"}
        onValueChange={(value) => setShowInactive(value === "all")}
      >
        <SelectTrigger className="w-full md:w-[200px] h-9 text-sm">
          <SelectValue placeholder="Show" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="active">Active rates only</SelectItem>
          <SelectItem value="all">Include retired</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Tax Master"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Tax Master" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        actions={
          canStock
            ? [
                {
                  label: "Add Rate",
                  icon: Plus,
                  onClick: () => openNewRate(),
                  variant: "primary" as const,
                },
              ]
            : []
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="HSN rates" value={rates.length} />
          <StatCard label="In force today" value={currentCount} />
          <StatCard
            label="Items disagreeing"
            value={mismatchCount}
            color={mismatchCount > 0 ? "#b45309" : undefined}
          />
        </div>

        {mismatchCount > 0 ? (
          <div className="px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30">
            <p className="text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-px" />
              <span>
                {mismatchCount} item
                {mismatchCount === 1 ? "" : "s"} carry a GST rate that does not
                match the master for their HSN code. The invoice uses the master,
                so the item&rsquo;s own figure is only misleading &mdash; but it
                is worth correcting on the item.
              </span>
            </p>
          </div>
        ) : null}

        <DataTable
          columns={columns}
          data={visibleRates}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No tax rates yet.
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                Add one per HSN code. Invoices read the rate that was in force on
                their own date, so historical bills are never re-priced.
              </p>
            </div>
          }
        />
      </div>

      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {supersedingHsn
                ? `New rate for HSN ${supersedingHsn}`
                : "Add a tax rate"}
            </DialogTitle>
            <DialogDescription>
              A rate is never edited in place. This is added as a new row from
              its effective date &mdash; every invoice already raised keeps the
              rate it was raised under.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSubmit(onSubmit)}
            className="space-y-4"
            noValidate
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  HSN Code
                </Label>
                <Input
                  {...register("hsnCode")}
                  disabled={Boolean(supersedingHsn) || isSubmitting}
                  placeholder="3004"
                />
                {errors.hsnCode ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.hsnCode.message}
                  </p>
                ) : null}
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Effective From
                </Label>
                <Input
                  type="date"
                  {...register("effectiveFrom")}
                  disabled={isSubmitting}
                />
                {errors.effectiveFrom ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.effectiveFrom.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div>
              <Label className="mb-2 block text-xs font-medium">
                Description
              </Label>
              <Input
                {...register("description")}
                disabled={isSubmitting}
                placeholder="Medicaments, retail"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-3 dark:border-zinc-800">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">
                  Nil-rated / exempt
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Life-saving drugs the Council has zero-rated.
                </p>
              </div>
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={isExempt}
                onChange={(event) => setValue("isExempt", event.target.checked)}
                disabled={isSubmitting}
                aria-label="Nil-rated or exempt"
              />
            </div>

            {!isExempt ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label className="mb-2 block text-xs font-medium">
                    GST Rate %
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    {...register("ratePercent", { valueAsNumber: true })}
                    disabled={isSubmitting}
                  />
                  {errors.ratePercent ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.ratePercent.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="mb-2 block text-xs font-medium">
                    Cess %
                  </Label>
                  <Input
                    type="number"
                    step="0.01"
                    {...register("cessPercent", { valueAsNumber: true })}
                    disabled={isSubmitting}
                  />
                </div>
              </div>
            ) : null}

            <div>
              <Label className="mb-2 block text-xs font-medium">Notes</Label>
              <Input
                {...register("notes")}
                disabled={isSubmitting}
                placeholder="e.g. Council notification 09/2025"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsFormOpen(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Saving..." : "Save Rate"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}

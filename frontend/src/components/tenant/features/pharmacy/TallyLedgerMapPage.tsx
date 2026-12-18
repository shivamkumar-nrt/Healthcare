"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacyTallyLedgerMap,
} from "@/services/pharmacy.service";

/**
 * §9's ledger-mapping screen: the names belong to the accountant.
 *
 * The exporter builds correct, balanced Tally vouchers — but only if the
 * ledger names in them match the ones in the accountant's company. Those names
 * are theirs, not ours: "Sales – Pharmacy @5%" is a suggestion, and a firm
 * that calls it "Pharmacy Sales 5%" should not need a developer to say so.
 *
 * Rate-wise sales ledgers are edited as a small list rather than fixed fields,
 * because the set of GST rates is itself data — the September 2025
 * rationalisation moved medicines to 5% and nil, and a screen with hard-coded
 * 5/12/18 boxes would have needed a release to follow it.
 */

/**
 * The named ledgers, grouped the way an accountant reads a trial balance.
 *
 * Every `key` here must be a key the API actually returns. Three of them were
 * not — `roundOffLedger`, `advanceLedger` and `supplierLedgerGroup` against an
 * API that sends `roundOff`, `patientAdvanceLedger` and `sundryCreditorsGroup`
 * — so those fields rendered blank and saving them wrote keys the exporter
 * never read. Nothing failed: the map accepts unknown keys, the save returned
 * 200, and the export quietly kept using the defaults.
 */
const LEDGER_GROUPS: Array<{
  title: string;
  note: string;
  fields: Array<{ key: keyof PharmacyTallyLedgerMap; label: string }>;
}> = [
  {
    title: "Sales & output tax",
    note: "Where a pharmacy bill lands, and the tax it carries.",
    fields: [
      { key: "defaultSalesLedger", label: "Sales – default" },
      { key: "outputCgst", label: "Output CGST" },
      { key: "outputSgst", label: "Output SGST" },
      { key: "outputIgst", label: "Output IGST" },
      { key: "outputCess", label: "Output Cess" },
      { key: "discountLedger", label: "Discount allowed" },
      { key: "deliveryIncomeLedger", label: "Delivery charges" },
      { key: "roundOff", label: "Round off" },
    ],
  },
  {
    title: "Purchases & input tax",
    note: "The other side: what was bought and the credit it carries.",
    fields: [
      { key: "purchaseLedger", label: "Purchase – Pharmacy" },
      { key: "inputCgst", label: "Input CGST" },
      { key: "inputSgst", label: "Input SGST" },
      { key: "inputIgst", label: "Input IGST" },
      { key: "inputCess", label: "Input Cess" },
      { key: "sundryCreditorsGroup", label: "Supplier group" },
    ],
  },
  {
    title: "Money & adjustments",
    note: "Receipts by mode, patient advances, and stock written off.",
    fields: [
      { key: "cashLedger", label: "Cash" },
      { key: "cardLedger", label: "Card" },
      { key: "upiLedger", label: "UPI" },
      { key: "gatewayLedger", label: "Payment gateway" },
      { key: "patientAdvanceLedger", label: "Advance from patients" },
      { key: "sundryDebtorsGroup", label: "Customer group" },
      { key: "writeOffLedger", label: "Stock written off" },
    ],
  },
];

export function TallyLedgerMapPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canSave = can("pharmacy.inventory", "stock");

  const [map, setMap] = useState<PharmacyTallyLedgerMap>({});
  const [saved, setSaved] = useState<PharmacyTallyLedgerMap>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await pharmacyService.getTallyLedgerMap();
      setMap(result);
      setSaved(result);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load the ledger mapping",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const salesByRate = useMemo(
    () => (map.salesByRate ?? {}) as Record<string, string>,
    [map],
  );

  const isDirty = useMemo(
    () => JSON.stringify(map) !== JSON.stringify(saved),
    [map, saved],
  );

  const setField = (key: keyof PharmacyTallyLedgerMap, value: string) =>
    setMap((current) => ({ ...current, [key]: value }));

  const setRateLedger = (rate: string, value: string) =>
    setMap((current) => ({
      ...current,
      salesByRate: { ...(current.salesByRate ?? {}), [rate]: value },
    }));

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const result = await pharmacyService.updateTallyLedgerMap(map);
      setMap(result);
      setSaved(result);
      toast.success("Ledger mapping saved — the next export uses these names");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save the ledger mapping",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Tally Ledger Map"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          {
            label: "GST & Tally",
            onClick: () => navigateTo("/pharmacy/gst-returns"),
          },
          { label: "Ledger Map" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: () => setMap(saved),
            variant: "outline" as const,
            disabled: isLoading || isSaving || !isDirty,
          },
          ...(canSave
            ? [
                {
                  label: isSaving ? "Saving..." : "Save Mapping",
                  icon: Check,
                  onClick: () => void handleSave(),
                  variant: "primary" as const,
                  disabled: isLoading || isSaving || !isDirty,
                },
              ]
            : []),
        ]}
      />

      <div className="p-4 space-y-4">
        <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            These are the ledger names the export writes into the voucher. They
            have to match the accountant&rsquo;s company exactly &mdash; Tally
            will create a ledger it does not recognise, which is how a
            duplicate ledger appears halfway through a year. Change them here
            rather than correcting the import afterwards.
          </p>
        </div>

        <section className="rounded-lg border border-gray-200 dark:border-zinc-800">
          <div className="px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
            <p className="text-xs font-medium text-gray-700 dark:text-zinc-200">
              Sales ledger per GST rate
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
              One per rate the pharmacy actually bills at. Rates come from the
              tax master, so this list follows a Council change rather than
              needing a release.
            </p>
          </div>
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {Object.keys(salesByRate).length === 0 ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                No rate-wise ledgers configured yet. The export falls back to a
                single sales ledger until one is set.
              </p>
            ) : (
              Object.entries(salesByRate).map(([rate, ledger]) => (
                <div key={rate}>
                  <Label className="mb-2 block text-xs font-medium">
                    Sales @ {rate}%
                  </Label>
                  <Input
                    value={ledger ?? ""}
                    onChange={(event) => setRateLedger(rate, event.target.value)}
                    disabled={isLoading || isSaving}
                    placeholder={`Sales – Pharmacy @${rate}%`}
                  />
                </div>
              ))
            )}
          </div>
        </section>

        {LEDGER_GROUPS.map((group) => (
          <section
            key={group.title}
            className="rounded-lg border border-gray-200 dark:border-zinc-800"
          >
            <div className="px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
              <p className="text-xs font-medium text-gray-700 dark:text-zinc-200">
                {group.title}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                {group.note}
              </p>
            </div>
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {group.fields.map((field) => (
                <div key={String(field.key)}>
                  <Label className="mb-2 block text-xs font-medium">
                    {field.label}
                  </Label>
                  <Input
                    value={(map[field.key] as string) ?? ""}
                    onChange={(event) =>
                      setField(field.key, event.target.value)
                    }
                    disabled={isLoading || isSaving}
                    placeholder={field.label}
                  />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

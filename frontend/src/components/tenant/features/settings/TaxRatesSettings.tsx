"use client";

import { useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { taxRatesService } from "@/services/tax-rates.service";
import { taxDraftError, type TaxRateOption } from "./tax-rates.helpers";
import { useTaxRates } from "./use-tax-rates";

interface TaxDraft {
  id: string | null;
  name: string;
  ratePercent: string;
  isExempt: boolean;
}

const EMPTY_DRAFT: TaxDraft = {
  id: null,
  name: "",
  ratePercent: "",
  isExempt: false,
};

/**
 * General Settings → GST & Taxes (04-11-2026). The clinic's taxes, picked by
 * every service, procedure, invoice and purchase order that charges GST.
 * Changing a rate here reaches every service and procedure using it; bills
 * already raised keep theirs. Lives inside the settings form, so its buttons
 * are `type="button"` and never submit it.
 */
export function TaxRatesSettings({ canEdit }: { canEdit: boolean }) {
  const { rates, loading, reload } = useTaxRates();
  const [draft, setDraft] = useState<TaxDraft | null>(null);
  const [saving, setSaving] = useState(false);

  const rateValue = Number(draft?.ratePercent);
  const draftError = draft ? taxDraftError(draft) : null;

  const save = async () => {
    if (!draft || draftError) return;
    setSaving(true);
    try {
      const input = {
        name: draft.name.trim(),
        ratePercent: draft.isExempt ? 0 : rateValue,
        isExempt: draft.isExempt,
      };
      if (draft.id) {
        await taxRatesService.update(draft.id, input);
        toast.success("Tax updated. Services and procedures using it now charge the new rate.");
      } else {
        await taxRatesService.create(input);
        toast.success("Tax added");
      }
      setDraft(null);
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the tax");
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (rate: TaxRateOption) => {
    if (
      rate.isActive &&
      !(await confirmAction({
        title: `Deactivate ${rate.name}?`,
        description:
          "It can no longer be picked. Services and procedures already using it keep charging it.",
        confirmLabel: "Deactivate",
      }))
    ) {
      return;
    }
    try {
      await taxRatesService.update(rate.id, { isActive: !rate.isActive });
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the tax");
    }
  };

  const remove = async (rate: TaxRateOption) => {
    if (!(await confirmAction({ title: `Delete ${rate.name}?` }))) return;
    try {
      await taxRatesService.remove(rate.id);
      toast.success("Tax deleted");
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete the tax");
    }
  };

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-md border border-gray-200 dark:border-zinc-800">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-600 dark:bg-zinc-900 dark:text-zinc-400">
            <tr>
              <th className="px-3 py-2 font-medium">Tax</th>
              <th className="px-3 py-2 font-medium">Rate</th>
              <th className="px-3 py-2 font-medium">Used by</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-zinc-800">
            {loading ? (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-center text-xs text-gray-500">
                  <Loader2 className="mr-2 inline h-3.5 w-3.5 animate-spin" />
                  Loading taxes…
                </td>
              </tr>
            ) : rates.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-center text-xs text-gray-500">
                  No taxes yet.
                </td>
              </tr>
            ) : (
              rates.map((rate) => (
                <tr key={rate.id}>
                  <td className="px-3 py-2 text-gray-900 dark:text-white">
                    {rate.name}
                  </td>
                  <td className="px-3 py-2 font-mono text-gray-700 dark:text-zinc-300">
                    {rate.isExempt ? "Exempt" : `${Number(rate.ratePercent)}%`}
                    {!rate.isExempt ? (
                      <span className="ml-2 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                        CGST {Number(rate.ratePercent) / 2}% + SGST {Number(rate.ratePercent) / 2}%
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-xs text-gray-600 dark:text-zinc-400">
                    {rate.usageCount ?? 0}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {rate.isActive ? (
                      <span className="text-emerald-700 dark:text-emerald-400">Active</span>
                    ) : (
                      <span className="text-gray-500">Inactive</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {canEdit ? (
                      <div className="flex justify-end gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Edit ${rate.name}`}
                          onClick={() =>
                            setDraft({
                              id: rate.id,
                              name: rate.name,
                              ratePercent: String(Number(rate.ratePercent)),
                              isExempt: rate.isExempt,
                            })
                          }
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => void toggleActive(rate)}
                        >
                          {rate.isActive ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${rate.name}`}
                          title={
                            rate.usageCount
                              ? "In use — move its services to another tax, or deactivate it"
                              : "Delete"
                          }
                          onClick={() => void remove(rate)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </Button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {canEdit && draft ? (
        <div className="space-y-3 rounded-md border border-gray-200 p-3 dark:border-zinc-800">
          <div className="grid gap-3 sm:grid-cols-[1fr_140px_auto] sm:items-end">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-zinc-300">
                Name
              </label>
              <Input
                value={draft.name}
                maxLength={80}
                placeholder="GST 18%"
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-zinc-300">
                GST rate (%)
              </label>
              <Input
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={draft.isExempt ? "0" : draft.ratePercent}
                disabled={draft.isExempt}
                onChange={(event) =>
                  setDraft({ ...draft, ratePercent: event.target.value })
                }
              />
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm text-gray-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={draft.isExempt}
                onChange={(event) =>
                  setDraft({ ...draft, isExempt: event.target.checked })
                }
              />
              Exempt
            </label>
          </div>
          {draft.id ? (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              A new rate applies to every service and procedure using this tax
              from their next bill. Bills already raised keep their tax.
            </p>
          ) : null}
          {draftError ? (
            <p className="text-xs text-red-600">{draftError}</p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || Boolean(draftError)}
              onClick={() => void save()}
            >
              {saving ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
              {draft.id ? "Save tax" : "Add tax"}
            </Button>
          </div>
        </div>
      ) : null}

      {canEdit && !draft ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setDraft(EMPTY_DRAFT)}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Add tax
        </Button>
      ) : null}
    </div>
  );
}

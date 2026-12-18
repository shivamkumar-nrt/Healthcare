"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/contexts/AuthContext";
import {
  quotationService,
  type CreateQuotationItemInput,
  type Quotation,
  type QuotationDiscountType,
} from "@/services/quotation.service";

const CATEGORIES = [
  "Face",
  "Laser",
  "Hair Growth",
  "Cosmetic Injectables",
  "Body",
  "Skin Analysis",
  "Other",
];
const GST_OPTIONS = [0, 5, 12, 18];

interface RowState {
  procedureName: string;
  category: string;
  sittings: string;
  costPerSitting: string;
  discountType: QuotationDiscountType;
  discountValue: string;
  gstPercent: string;
}

const emptyRow = (): RowState => ({
  procedureName: "",
  category: CATEGORIES[0],
  sittings: "1",
  costPerSitting: "",
  discountType: "percent",
  discountValue: "0",
  gstPercent: "18",
});

const selectClass =
  "h-9 rounded-md border border-input bg-transparent px-2 text-sm dark:border-zinc-800";

function formatCurrency(value: number): string {
  return `₹${value.toLocaleString("en-IN")}`;
}

function previewFinal(row: RowState): number {
  const gross = (Number(row.sittings) || 0) * (Number(row.costPerSitting) || 0);
  const dv = Number(row.discountValue) || 0;
  const discount = Math.min(
    row.discountType === "percent" ? (gross * dv) / 100 : dv,
    gross,
  );
  const taxable = gross - discount;
  const gst = (taxable * (Number(row.gstPercent) || 0)) / 100;
  return Math.round((taxable + gst + Number.EPSILON) * 100) / 100;
}

// The next contextual action for a quote given its status. Backend enforces the
// real transition rules + role permissions; this only surfaces the button.
// `permission` is the feature/action pair the matching route checks, so the
// button only shows to someone the API would let do it.
function nextAction(status: string): {
  label: string;
  run: (id: string) => Promise<unknown>;
  permission: [feature: string, action: string];
} | null {
  if (status === "draft" || status === "prepared") {
    return {
      label: "Approve",
      run: quotationService.approve,
      permission: ["opd.consultation", "emr"],
    };
  }
  if (status === "approved" || status === "shared") {
    return {
      label: "Accept",
      run: quotationService.accept,
      permission: ["clinical.emr", "treatment-plan"],
    };
  }
  if (status === "accepted") {
    return {
      label: "Convert to package",
      run: quotationService.convertToPackage,
      permission: ["procedure.packages", "create"],
    };
  }
  return null;
}

export function QuotationFlow({ patientId }: { patientId: string }) {
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [rows, setRows] = useState<RowState[]>([emptyRow()]);
  const [isSaving, setIsSaving] = useState(false);
  const [actioningId, setActioningId] = useState<string | null>(null);
  // Creating and sharing a quotation are both the treatment-plan permission.
  const { can } = useAuth();
  const canManageQuotations = can("clinical.emr", "treatment-plan");

  const loadQuotations = useCallback(async () => {
    setIsLoading(true);
    try {
      setQuotations(await quotationService.listForPatient(patientId));
    } catch {
      setQuotations([]);
    } finally {
      setIsLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void loadQuotations();
  }, [loadQuotations]);

  const updateRow = (index: number, patch: Partial<RowState>) =>
    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );

  const runQuotationAction = async (quotation: Quotation) => {
    const action = nextAction(quotation.status);
    if (!action) return;
    setActioningId(quotation.id);
    try {
      await action.run(quotation.id);
      toast.success(`${quotation.quotationNumber}: ${action.label} done`);
      await loadQuotations();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Action failed");
    } finally {
      setActioningId(null);
    }
  };

  const shareQuotation = async (quotation: Quotation) => {
    setActioningId(quotation.id);
    try {
      await quotationService.share(quotation.id, "whatsapp");
      toast.success(`${quotation.quotationNumber} shared via WhatsApp`);
      await loadQuotations();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Share failed");
    } finally {
      setActioningId(null);
    }
  };

  const previewTotal = rows.reduce((sum, row) => sum + previewFinal(row), 0);

  const handleCreate = async () => {
    const items: CreateQuotationItemInput[] = rows
      .filter(
        (row) => row.procedureName.trim() && Number(row.costPerSitting) > 0,
      )
      .map((row) => ({
        procedureName: row.procedureName.trim(),
        category: row.category,
        sittings: Math.max(1, Math.trunc(Number(row.sittings) || 1)),
        costPerSitting: Number(row.costPerSitting) || 0,
        discountType: row.discountType,
        discountValue: Number(row.discountValue) || 0,
        gstPercent: Number(row.gstPercent) || 0,
      }));

    if (items.length === 0) {
      toast.error("Add at least one procedure with a name and rate.");
      return;
    }

    setIsSaving(true);
    try {
      const created = await quotationService.create({ patientId, items });
      toast.success(`Quotation ${created.quotationNumber} created`);
      setRows([emptyRow()]);
      await loadQuotations();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to create quotation",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Existing quotations */}
      <div>
        <p className="mb-1 text-[0.6875rem] font-medium uppercase tracking-wide text-gray-400">
          Existing quotations
        </p>
        {isLoading ? (
          <p className="text-xs text-gray-500">Loading…</p>
        ) : quotations.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            No quotations yet for this patient.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100 rounded-md border border-gray-200 dark:divide-zinc-900 dark:border-zinc-800">
            {quotations.map((quotation) => {
              const next = nextAction(quotation.status);
              const action =
                next && can(next.permission[0], next.permission[1])
                  ? next
                  : null;
              return (
                <li
                  key={quotation.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-gray-900 dark:text-white">
                    {quotation.quotationNumber}
                    <span className="ml-2 font-normal capitalize text-gray-500">
                      {quotation.status.replace(/_/g, " ")}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-gray-600 dark:text-zinc-400">
                      {formatCurrency(quotation.finalPayable)} ·{" "}
                      {quotation.items.length} proc.
                    </span>
                    {canManageQuotations &&
                    (quotation.status === "approved" ||
                      quotation.status === "shared") ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={actioningId === quotation.id}
                        onClick={() => void shareQuotation(quotation)}
                      >
                        Share
                      </Button>
                    ) : null}
                    {action ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={actioningId === quotation.id}
                        onClick={() => void runQuotationAction(quotation)}
                      >
                        {actioningId === quotation.id ? "…" : action.label}
                      </Button>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* New quotation */}
      {canManageQuotations ? (
        <div className="rounded-md border border-gray-200 p-3 dark:border-zinc-800">
          <p className="mb-2 text-[0.6875rem] font-medium uppercase tracking-wide text-gray-400">
            New quotation · money is recalculated by the system on save
          </p>
          <div className="space-y-2">
            {rows.map((row, index) => (
              <div
                key={index}
                className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto_auto]"
              >
                <Input
                  placeholder="Procedure name"
                  value={row.procedureName}
                  onChange={(event) =>
                    updateRow(index, { procedureName: event.target.value })
                  }
                />
                <select
                  className={selectClass}
                  aria-label="Category"
                  value={row.category}
                  onChange={(event) =>
                    updateRow(index, { category: event.target.value })
                  }
                >
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
                <Input
                  type="number"
                  min={1}
                  className="w-20"
                  placeholder="Sittings"
                  value={row.sittings}
                  onChange={(event) =>
                    updateRow(index, { sittings: event.target.value })
                  }
                />
                <Input
                  type="number"
                  min={0}
                  className="w-24"
                  placeholder="Rate"
                  value={row.costPerSitting}
                  onChange={(event) =>
                    updateRow(index, { costPerSitting: event.target.value })
                  }
                />
                <div className="flex items-center gap-1">
                  <select
                    className={selectClass}
                    aria-label="Discount type"
                    value={row.discountType}
                    onChange={(event) =>
                      updateRow(index, {
                        discountType: event.target.value as QuotationDiscountType,
                      })
                    }
                  >
                    <option value="percent">%</option>
                    <option value="fixed">₹</option>
                  </select>
                  <Input
                    type="number"
                    min={0}
                    className="w-16"
                    placeholder="Disc."
                    value={row.discountValue}
                    onChange={(event) =>
                      updateRow(index, { discountValue: event.target.value })
                    }
                  />
                </div>
                <div className="flex items-center gap-1">
                  <select
                    className={selectClass}
                    aria-label="GST percent"
                    value={row.gstPercent}
                    onChange={(event) =>
                      updateRow(index, { gstPercent: event.target.value })
                    }
                  >
                    {GST_OPTIONS.map((gst) => (
                      <option key={gst} value={String(gst)}>
                        {gst}% GST
                      </option>
                    ))}
                  </select>
                  {rows.length > 1 ? (
                    <button
                      type="button"
                      aria-label="Remove row"
                      onClick={() =>
                        setRows((prev) => prev.filter((_, i) => i !== index))
                      }
                      className="text-gray-400 hover:text-red-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRows((prev) => [...prev, emptyRow()])}
            >
              <Plus className="mr-1 h-3.5 w-3.5" /> Add procedure
            </Button>
            <div className="flex items-center gap-3">
              <span className="text-sm text-gray-600 dark:text-zinc-400">
                Est. total{" "}
                <span className="font-semibold text-gray-900 dark:text-white">
                  {formatCurrency(previewTotal)}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                disabled={isSaving}
                onClick={() => void handleCreate()}
              >
                {isSaving ? "Saving…" : "Create quotation"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

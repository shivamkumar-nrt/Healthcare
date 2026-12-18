"use client";

import { useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Percent } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/AuthContext";
import { billingService, type BillingInvoice } from "@/services/billing.service";

import {
  buildInvoiceDiscountSchema,
  discountRupees,
  type InvoiceDiscountFormInput,
  type InvoiceDiscountFormValues,
} from "./invoice-discount.helpers";

const formatRupees = (value: number) =>
  `₹${(Math.round(value * 100) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/**
 * "Additional discount" in the Collect payment popup: the desk takes some off
 * what is still due — in ₹ or as a % of the amount due — with a reason, to settle
 * the bill. Shown only to people holding `finance.billing:discount`.
 *
 * It lives inside the payment form, so it submits from a button rather than a
 * form of its own (forms cannot nest).
 */
export function InvoiceDiscountSection({
  invoiceId,
  amountDue,
  onApplied,
}: {
  invoiceId: string | null;
  amountDue: number;
  onApplied: (invoice: BillingInvoice) => void;
}) {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const schema = useMemo(
    () => buildInvoiceDiscountSchema({ amountDue }),
    [amountDue],
  );
  const form = useForm<
    InvoiceDiscountFormInput,
    unknown,
    InvoiceDiscountFormValues
  >({
    resolver: zodResolver(schema),
    defaultValues: { mode: "amount", value: "", reason: "" },
  });
  const { control, register, handleSubmit, reset, setError, formState } = form;
  const mode = useWatch({ control, name: "mode" });
  const typed = Number(useWatch({ control, name: "value" }));
  const rupees = discountRupees(mode, typed, amountDue);

  if (!invoiceId || amountDue <= 0 || !can("finance.billing", "discount")) {
    return null;
  }

  const apply = async (values: InvoiceDiscountFormValues) => {
    try {
      const amount = discountRupees(values.mode, values.value, amountDue);
      const invoice = await billingService.applyInvoiceDiscount(invoiceId, {
        amount,
        reason: values.reason,
      });
      toast.success(
        Number(invoice.amountDue) > 0
          ? `${formatRupees(amount)} discount given · ${formatRupees(
              Number(invoice.amountDue),
            )} still due`
          : `${formatRupees(amount)} discount given · bill settled`,
      );
      reset();
      setOpen(false);
      onApplied(invoice);
    } catch (error: unknown) {
      setError("value", {
        type: "server",
        message:
          error instanceof Error ? error.message : "Discount could not be saved.",
      });
    }
  };

  if (!open) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-8 px-2 text-[var(--brand-primary)]"
        onClick={() => setOpen(true)}
      >
        <Percent className="mr-1 h-4 w-4" />
        Additional discount
      </Button>
    );
  }

  const valueError = formState.errors.value?.message;
  const reasonError = formState.errors.reason?.message;

  return (
    <div className="space-y-2 rounded-md border border-gray-200 p-3 dark:border-zinc-800">
      <Label className="text-xs">Additional discount</Label>
      <div className="flex items-center gap-2">
        <Controller
          control={control}
          name="mode"
          render={({ field }) => (
            <div
              className="inline-flex h-9 shrink-0 overflow-hidden rounded-md border border-gray-200 dark:border-zinc-800"
              role="group"
              aria-label="Discount in rupees or percent"
            >
              {(["amount", "percent"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={field.value === option}
                  className={`w-9 text-sm ${
                    field.value === option
                      ? "bg-[var(--brand-primary)] text-white"
                      : "text-gray-600 dark:text-zinc-300"
                  }`}
                  onClick={() => field.onChange(option)}
                >
                  {option === "amount" ? "₹" : "%"}
                </button>
              ))}
            </div>
          )}
        />
        <Input
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          className="h-9 w-28 tabular-nums"
          aria-label="Discount"
          aria-invalid={Boolean(valueError)}
          {...register("value")}
        />
        <span className="text-sm text-gray-600 tabular-nums dark:text-zinc-300">
          {mode === "percent" && rupees > 0 ? `= ${formatRupees(rupees)}` : ""}
        </span>
      </div>
      <Input
        className="h-9"
        placeholder="Reason (required), e.g. Final settlement"
        aria-label="Discount reason"
        aria-invalid={Boolean(reasonError)}
        {...register("reason")}
      />
      {valueError || reasonError ? (
        <p className="text-xs text-[var(--status-danger-fg)]">
          {valueError ?? reasonError}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            reset();
            setOpen(false);
          }}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={formState.isSubmitting || rupees <= 0}
          onClick={() => void handleSubmit(apply)()}
        >
          {formState.isSubmitting ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : null}
          Apply {rupees > 0 ? formatRupees(rupees) : ""} discount
        </Button>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Controller,
  useFieldArray,
  useForm,
  useWatch,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { IndianRupee, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { appointmentsService } from "@/services/appointments.service";
import { billingService } from "@/services/billing.service";

import {
  APPOINTMENT_PAYMENT_METHODS,
  buildAppointmentPaymentSchema,
  buildPaymentLine,
  nextPaymentMethod,
  paymentMethodTakesReference,
  referencePlaceholder,
  roundRupees,
  sumPaymentLines,
  toCollectPaymentPayload,
  type AppointmentPaymentFormInput,
  type AppointmentPaymentFormValues,
} from "./appointment-payment.helpers";
import { InvoiceDiscountSection } from "./InvoiceDiscountSection";

export interface AppointmentPaymentTarget {
  /** The appointment — or, with `kind: "invoice"`, the bill itself. */
  id: string;
  patientName: string;
  /**
   * "appointment" (the default) opens the appointment's bill, raising it if
   * needed; "invoice" opens a bill that exists on its own — a package's.
   */
  kind?: "appointment" | "invoice";
  /** What the bill is for, under the title: "GST Peel Package". */
  label?: string;
  /**
   * Other bills for the same sitting with money still owed — a package's
   * balance beside the visit's bill — offered under the form, so the desk
   * collects both from one ₹ without hunting for the second.
   */
  related?: Array<{ invoiceId: string; label: string; amountDue: number }>;
}

/** What the popup shows and collects against, whichever bill it is. */
interface BillTotalsData {
  total: number;
  /** Discounts already on the bill; total is after them. */
  discount: number;
  amountPaid: number;
  amountDue: number;
}

const formatRupees = (value: number) =>
  `₹${roundRupees(value).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/**
 * Collect payment for an OPD appointment, from the day's list.
 *
 * Opens on the appointment's bill — raised now if it has not been — and takes
 * the money in as many parts as the patient pays in: a line per mode, each with
 * its amount and, for anything but cash, the reference the mode carries. Less
 * than the amount due is fine (the bill goes to partial); more is refused.
 */
export function AppointmentPaymentDialog({
  appointment,
  onOpenChange,
  onCollected,
}: {
  /** The booking to collect for; null keeps the dialog closed. */
  appointment: AppointmentPaymentTarget | null;
  onOpenChange: (open: boolean) => void;
  onCollected?: () => void;
}) {
  // A related bill picked from under the form replaces the one opened.
  // Remembered with the booking it was picked for, so opening the popup for
  // another booking starts on that booking's own bill.
  const [switched, setSwitched] = useState<{
    forId: string;
    target: AppointmentPaymentTarget;
  } | null>(null);
  const switchedTo =
    switched && appointment && switched.forId === appointment.id
      ? switched.target
      : null;
  const target = switchedTo ?? appointment;
  const close = (open: boolean) => {
    if (!open) setSwitched(null);
    onOpenChange(open);
  };
  return (
    <Dialog open={Boolean(appointment)} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Collect payment</DialogTitle>
          <DialogDescription>
            {target?.patientName ?? ""}
            {target?.label ? ` · ${target.label}` : ""} — split across as many
            payment modes as the patient pays in.
          </DialogDescription>
        </DialogHeader>
        {target ? (
          // Keyed per bill, so it is fetched fresh and the form is bound to
          // what that bill owes.
          <BillPayment
            key={`${target.kind ?? "appointment"}-${target.id}`}
            target={target}
            onCancel={() => close(false)}
            onCollected={() => {
              onCollected?.();
              close(false);
            }}
          />
        ) : null}
        {target?.related?.length && !switchedTo ? (
          <div className="space-y-1.5 border-t border-gray-200 pt-3 dark:border-zinc-800">
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              Also owed for this sitting
            </p>
            {target.related.map((bill) => (
              <div
                key={bill.invoiceId}
                className="flex items-center justify-between gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm dark:bg-amber-950/30"
              >
                <span className="text-gray-700 dark:text-zinc-200">
                  {bill.label} ·{" "}
                  <span className="font-semibold tabular-nums">
                    {formatRupees(bill.amountDue)} due
                  </span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    appointment &&
                    setSwitched({
                      forId: appointment.id,
                      target: {
                        id: bill.invoiceId,
                        kind: "invoice",
                        label: bill.label,
                        patientName: target.patientName,
                      },
                    })
                  }
                >
                  Collect this
                </Button>
              </div>
            ))}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function toTotals(bill: {
  total?: number | string | null;
  discount?: number | string | null;
  amountPaid?: number | string | null;
  amountDue?: number | string | null;
}): BillTotalsData {
  return {
    total: Number(bill.total) || 0,
    discount: Number(bill.discount) || 0,
    amountPaid: Number(bill.amountPaid) || 0,
    amountDue: Number(bill.amountDue) || 0,
  };
}

/** The bill — an appointment's, raised if need be, or one on its own. */
function BillPayment({
  target,
  onCancel,
  onCollected,
}: {
  target: AppointmentPaymentTarget;
  onCancel: () => void;
  onCollected: () => void;
}) {
  const [summary, setSummary] = useState<BillTotalsData | null>(null);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  // Bumped after a discount so the payment lines start again from the new due.
  const [formVersion, setFormVersion] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const isInvoice = target.kind === "invoice";

  useEffect(() => {
    let cancelled = false;
    (isInvoice
      ? billingService.getInvoiceById(target.id)
      : appointmentsService.openAppointmentBill(target.id)
    )
      .then((result) => {
        if (!cancelled) {
          setSummary(toTotals(result));
          setInvoiceId(
            "invoiceId" in result ? result.invoiceId : (result.id ?? null),
          );
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(
            error instanceof Error ? error.message : "Could not load the bill.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isInvoice, target.id]);

  if (loadError) {
    return (
      <p className="text-sm text-[var(--status-danger-fg)]">{loadError}</p>
    );
  }
  if (!summary) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-gray-500 dark:text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Loading the bill…
      </div>
    );
  }
  return (
    <PaymentForm
      key={formVersion}
      discount={
        <InvoiceDiscountSection
          invoiceId={invoiceId}
          amountDue={summary.amountDue}
          onApplied={(invoice) => {
            const next = toTotals(invoice);
            if (next.amountDue <= 0) {
              onCollected();
              return;
            }
            setSummary(next);
            setFormVersion((version) => version + 1);
          }}
        />
      }
      collect={async (payload) =>
        toTotals(
          isInvoice
            ? await billingService.recordSplitPayment(target.id, payload)
            : await appointmentsService.collectAppointmentPayment(
                target.id,
                payload,
              ),
        )
      }
      summary={summary}
      onCancel={onCancel}
      onCollected={onCollected}
    />
  );
}

function PaymentForm({
  collect,
  summary,
  discount,
  onCancel,
  onCollected,
}: {
  /** "Additional discount", for those allowed to give one. */
  discount?: ReactNode;
  collect: (
    payload: ReturnType<typeof toCollectPaymentPayload>,
  ) => Promise<BillTotalsData>;
  summary: BillTotalsData;
  onCancel: () => void;
  onCollected: () => void;
}) {
  const amountDue = roundRupees(summary.amountDue);
  const schema = useMemo(
    () => buildAppointmentPaymentSchema(amountDue),
    [amountDue],
  );
  const form = useForm<
    AppointmentPaymentFormInput,
    unknown,
    AppointmentPaymentFormValues
  >({
    resolver: zodResolver(schema),
    defaultValues: {
      payments: [buildPaymentLine(amountDue)],
      notes: "",
    },
  });
  const { control, register, handleSubmit, setError, formState } = form;
  const { fields, append, remove } = useFieldArray({
    control,
    name: "payments",
  });
  const watched = useWatch({ control, name: "payments" }) ?? [];
  const collecting = sumPaymentLines(watched);
  const balance = roundRupees(amountDue - collecting);

  const onSubmit = async (values: AppointmentPaymentFormValues) => {
    try {
      const next = await collect(toCollectPaymentPayload(values));
      toast.success(
        `${formatRupees(sumPaymentLines(values.payments))} collected${
          next.amountDue > 0
            ? ` · ${formatRupees(next.amountDue)} still due`
            : " · bill paid in full"
        }`,
      );
      onCollected();
    } catch (error: unknown) {
      // Every refusal the endpoint makes is about the collection as a whole —
      // too much, a cancelled bill, a mode it does not take — so it belongs on
      // the list rather than on one line.
      setError("payments", {
        type: "server",
        message:
          error instanceof Error ? error.message : "Payment could not be saved.",
      });
    }
  };

  if (amountDue <= 0) {
    return (
      <>
        <BillTotals summary={summary} />
        <p className="text-sm text-gray-600 dark:text-zinc-300">
          Nothing is due on this bill.
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel}>
            Close
          </Button>
        </DialogFooter>
      </>
    );
  }

  const listError =
    formState.errors.payments?.message ??
    formState.errors.payments?.root?.message;

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <BillTotals summary={summary} />

      <div className="space-y-2">
        {fields.map((field, index) => {
          const method = watched[index]?.method ?? field.method;
          const lineErrors = formState.errors.payments?.[index];
          return (
            <div key={field.id} className="space-y-1">
              <div className="flex items-start gap-2">
                <Controller
                  control={control}
                  name={`payments.${index}.method`}
                  render={({ field: methodField }) => (
                    <Select
                      value={methodField.value}
                      onValueChange={methodField.onChange}
                    >
                      <SelectTrigger
                        className="h-9 w-36 shrink-0"
                        aria-label={`Payment mode ${index + 1}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {APPOINTMENT_PAYMENT_METHODS.map((option) => (
                          <SelectItem key={option} value={option}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <div className="relative w-32 shrink-0">
                  <IndianRupee
                    className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400"
                    aria-hidden="true"
                  />
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    className="h-9 pl-7 tabular-nums"
                    aria-label={`Amount ${index + 1}`}
                    aria-invalid={Boolean(lineErrors?.amount)}
                    {...register(`payments.${index}.amount`)}
                  />
                </div>
                {paymentMethodTakesReference(method) ? (
                  <Input
                    className="h-9 min-w-0 flex-1"
                    placeholder={referencePlaceholder(method)}
                    aria-label={`Reference ${index + 1}`}
                    {...register(`payments.${index}.reference`)}
                  />
                ) : (
                  <div className="flex-1" />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 shrink-0 text-gray-400"
                  aria-label={`Remove payment mode ${index + 1}`}
                  title="Remove"
                  disabled={fields.length === 1}
                  onClick={() => remove(index)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              {lineErrors?.amount?.message || lineErrors?.reference?.message ? (
                <p className="text-xs text-[var(--status-danger-fg)]">
                  {lineErrors?.amount?.message ?? lineErrors?.reference?.message}
                </p>
              ) : null}
            </div>
          );
        })}

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-[var(--brand-primary)]"
          disabled={fields.length >= APPOINTMENT_PAYMENT_METHODS.length * 2}
          onClick={() =>
            append(
              buildPaymentLine(
                balance,
                nextPaymentMethod(watched.map((line) => line.method)),
              ),
            )
          }
        >
          <Plus className="mr-1 h-4 w-4" />
          Add payment mode
        </Button>
      </div>

      {discount}

      <div className="space-y-1">
        <Label htmlFor="payment-notes" className="text-xs">
          Note (optional)
        </Label>
        <Input
          id="payment-notes"
          className="h-9"
          placeholder="e.g. Balance to be paid at next visit"
          {...register("notes")}
        />
      </div>

      <div className="flex items-center justify-between rounded-md bg-gray-50 px-3 py-2 text-sm dark:bg-zinc-900">
        <span className="text-gray-600 dark:text-zinc-300">
          Collecting{" "}
          <span className="font-semibold text-gray-900 dark:text-white tabular-nums">
            {formatRupees(collecting)}
          </span>
        </span>
        <span
          className={
            balance < 0
              ? "text-[var(--status-danger-fg)]"
              : "text-gray-600 dark:text-zinc-300"
          }
        >
          {balance < 0 ? "Over by " : "Balance "}
          <span className="font-semibold tabular-nums">
            {formatRupees(Math.abs(balance))}
          </span>
        </span>
      </div>

      {listError ? (
        <p className="text-sm text-[var(--status-danger-fg)]">{listError}</p>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={formState.isSubmitting || collecting <= 0 || balance < 0}
          className="bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90"
        >
          {formState.isSubmitting ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : null}
          Collect {formatRupees(collecting)}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Total / Paid / Due. Once a bill carries a discount the desk (and accounts)
 * must see what it was before and how much came off, so the bill amount and
 * the discount are shown ahead of the discounted total.
 */
function BillTotals({ summary }: { summary: BillTotalsData }) {
  const discount = roundRupees(summary.discount);
  const cells: Array<{ label: string; value: number; tone?: "discount" }> =
    discount > 0
      ? [
          { label: "Bill amount", value: summary.total + discount },
          { label: "Discount", value: -discount, tone: "discount" },
          { label: "Total", value: summary.total },
          { label: "Paid", value: summary.amountPaid },
          { label: "Due", value: summary.amountDue },
        ]
      : [
          { label: "Total", value: summary.total },
          { label: "Paid", value: summary.amountPaid },
          { label: "Due", value: summary.amountDue },
        ];

  return (
    <div
      className={`grid gap-2 rounded-md border border-gray-200 p-3 text-center dark:border-zinc-800 ${
        cells.length > 3 ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-3"
      }`}
    >
      {cells.map(({ label, value, tone }) => (
        <div key={label}>
          <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            {label}
          </div>
          <div
            className={`text-sm font-semibold tabular-nums ${
              tone === "discount"
                ? "text-green-600 dark:text-green-400"
                : "text-gray-900 dark:text-white"
            }`}
          >
            {value < 0 ? `−${formatRupees(-value)}` : formatRupees(value)}
          </div>
        </div>
      ))}
    </div>
  );
}

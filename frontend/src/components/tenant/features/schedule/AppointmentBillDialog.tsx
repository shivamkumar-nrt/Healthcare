"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  IndianRupee,
  Loader2,
  Plus,
  Printer,
  Receipt,
  Send,
  Stethoscope,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/components/ui/utils";
import { appointmentsService } from "@/services/appointments.service";
import {
  billingService,
  type BillingInvoice,
  type BillingServiceItem,
} from "@/services/billing.service";

import {
  EMPTY_BILL_CHARGE,
  billChargeSchema,
  billStatusLabel,
  chargeAmount,
  formatBillRupees,
  canAddCharge,
  isBillEditable,
  removeBlockedReason,
  type BillChargeFormInput,
  type BillChargeFormValues,
  type BillTone,
} from "./appointment-bill.helpers";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { TaxRateSelect } from "@/components/tenant/features/settings/TaxRateSelect";
import { taxRateForMaster } from "@/components/tenant/features/settings/tax-rates.helpers";
import { useTaxRates } from "@/components/tenant/features/settings/use-tax-rates";

export interface AppointmentBillTarget {
  id: string;
  patientName: string;
  patientNumber?: string | null;
  doctorName?: string | null;
  /** e.g. "Fri, 9 Oct • 9:30 AM", shown under the name. */
  when?: string | null;
}

// On the white chip in the coloured band, so the state reads at a glance.
const TONE_CHIP: Record<BillTone, string> = {
  success: "text-[var(--status-success-fg)]",
  warning: "text-[var(--status-warning-fg)]",
  danger: "text-[var(--status-danger-fg)]",
  neutral: "text-[var(--status-neutral-fg)]",
};

const formatDate = (value: string | null | undefined) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
};

/**
 * The visit's own bill, from "Raise a bill" on the appointment popup.
 *
 * It opens the bill the appointment already has — raising it first if it has
 * none — rather than a blank invoice form, so a visit is never billed twice.
 * Charges are added to it or taken off it here, and payment is collected
 * against it through the same split-payment popup the day's list uses.
 */
export function AppointmentBillDialog({
  appointment,
  onOpenChange,
  onCollectPayment,
  onChanged,
  canManageInvoices,
}: {
  /** The booking whose bill to show; null keeps the dialog closed. */
  appointment: AppointmentBillTarget | null;
  onOpenChange: (open: boolean) => void;
  /** Hand over to the payment popup for this booking. */
  onCollectPayment: (appointment: AppointmentBillTarget) => void;
  /** The bill changed — the day's cards show its paid / due state. */
  onChanged?: () => void;
  /** Print, send and the services list need the invoice permission. */
  canManageInvoices: boolean;
}) {
  return (
    <Dialog open={Boolean(appointment)} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
      >
        {appointment ? (
          <VisitBill
            key={appointment.id}
            appointment={appointment}
            onClose={() => onOpenChange(false)}
            onCollectPayment={onCollectPayment}
            onChanged={onChanged}
            canManageInvoices={canManageInvoices}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function VisitBill({
  appointment,
  onClose,
  onCollectPayment,
  onChanged,
  canManageInvoices,
}: {
  appointment: AppointmentBillTarget;
  onClose: () => void;
  onCollectPayment: (appointment: AppointmentBillTarget) => void;
  onChanged?: () => void;
  canManageInvoices: boolean;
}) {
  const [bill, setBill] = useState<BillingInvoice | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [serviceItems, setServiceItems] = useState<BillingServiceItem[]>([]);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Raised first if the booking has no bill yet, then read in full.
    appointmentsService
      .openAppointmentBill(appointment.id)
      .then(() => appointmentsService.getAppointmentBill(appointment.id))
      .then((result) => {
        if (cancelled) return;
        if (!result) {
          setLoadError("This appointment has no bill.");
          return;
        }
        setBill(result);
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
  }, [appointment.id]);

  useEffect(() => {
    if (!canManageInvoices) return;
    let cancelled = false;
    billingService
      .getServiceItems()
      .then((items) => {
        if (!cancelled) setServiceItems(items);
      })
      // The list only speeds typing up; a charge can still be typed in.
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [canManageInvoices]);

  const applyBill = useCallback(
    (next: BillingInvoice) => {
      setBill(next);
      onChanged?.();
    },
    [onChanged],
  );

  const removeItem = async (itemId: string, description: string) => {
    const confirmed = await confirmAction({
      title: `Remove ${description} from the bill?`,
      description: "The charge is taken off this visit's bill.",
      confirmLabel: "Remove",
    });
    if (!confirmed) return;
    setRemovingId(itemId);
    try {
      applyBill(
        await appointmentsService.removeAppointmentBillItem(
          appointment.id,
          itemId,
        ),
      );
      toast.success("Charge removed from the bill");
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : "Could not remove the charge",
      );
    } finally {
      setRemovingId(null);
    }
  };

  const sendToPatient = async () => {
    if (!bill) return;
    setIsSending(true);
    try {
      await billingService.sendInvoiceToPatient(bill.id);
      toast.success(`Bill sent to ${appointment.patientName}`);
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : "Could not send the bill",
      );
    } finally {
      setIsSending(false);
    }
  };

  const status = billStatusLabel(bill?.status);
  const editable = isBillEditable(bill?.status);
  const amountDue = bill?.amountDue ?? 0;

  return (
    <>
      {/* Same band as the appointment popup it opens from — inset and
          rounded, like every other modal's. */}
      <div className="m-5 mb-0 flex shrink-0 items-start justify-between gap-3 rounded-xl bg-[linear-gradient(135deg,var(--procedure),var(--consult))] px-6 py-4 text-white">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
            <Receipt className="h-4.5 w-4.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <DialogTitle
              className="truncate text-lg tracking-tight"
              style={{ fontWeight: 600 }}
            >
              Bill
              {bill?.invoiceNumber ? (
                <span className="ml-2 text-sm font-light text-white/80">
                  {bill.invoiceNumber}
                </span>
              ) : null}
            </DialogTitle>
            <DialogDescription className="truncate text-xs font-light text-white/85">
              {appointment.patientName}
              {appointment.patientNumber
                ? ` · ${appointment.patientNumber}`
                : ""}
              {appointment.doctorName ? ` · ${appointment.doctorName}` : ""}
              {appointment.when ? ` · ${appointment.when}` : ""}
            </DialogDescription>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {bill ? (
            <span
              className={cn(
                "rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold shadow-sm",
                TONE_CHIP[status.tone],
              )}
            >
              {status.label}
            </span>
          ) : null}
          <Button
            variant="ghost"
            size="icon-sm"
            className="ml-1 size-8 rounded-full border border-white/40 bg-white/15 text-white hover:bg-white/25 hover:text-white"
            title="Close"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        {loadError ? (
          <p className="text-sm text-[var(--status-danger-fg)]">{loadError}</p>
        ) : !bill ? (
          <div className="flex items-center gap-2 py-10 text-sm text-gray-500 dark:text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Opening the bill…
          </div>
        ) : (
          <div className="space-y-5">
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-gray-200 bg-gray-50/60 p-4 text-sm sm:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-900/40">
              {[
                ["Bill date", formatDate(bill.date)],
                ["Doctor", bill.doctorName ?? appointment.doctorName ?? "—"],
                ["Department", bill.department ?? "—"],
                ["Branch", bill.branch ?? "—"],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400">
                    {label}
                  </dt>
                  <dd className="truncate font-medium text-gray-900 dark:text-white">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            <section aria-label="Charges">
              <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-zinc-800">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">
                        Charge
                      </th>
                      <th className="w-16 px-2 py-2 text-right font-medium">
                        Qty
                      </th>
                      <th className="w-28 px-2 py-2 text-right font-medium">
                        Rate
                      </th>
                      <th className="w-28 px-2 py-2 text-right font-medium">
                        Amount
                      </th>
                      <th className="w-10 px-2 py-2">
                        <span className="sr-only">Remove</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                    {bill.items.map((item) => {
                      const blocked = removeBlockedReason(item, bill);
                      const isFee = item.serviceType === "consultation_fee";
                      return (
                        <tr key={item.id}>
                          <td className="px-4 py-2.5">
                            <span className="flex items-center gap-2 text-gray-900 dark:text-white">
                              {isFee ? (
                                <Stethoscope
                                  className="h-3.5 w-3.5 shrink-0 text-[var(--consult)]"
                                  aria-label="Consultation"
                                />
                              ) : null}
                              {item.description}
                            </span>
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums text-gray-700 dark:text-zinc-300">
                            {item.qty}
                          </td>
                          <td className="px-2 py-2.5 text-right tabular-nums text-gray-700 dark:text-zinc-300">
                            {formatBillRupees(item.rate)}
                          </td>
                          <td className="px-2 py-2.5 text-right font-medium tabular-nums text-gray-900 dark:text-white">
                            {formatBillRupees(item.amount)}
                          </td>
                          <td className="px-2 py-2.5 text-right">
                            {isFee ? null : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                className="text-gray-400 hover:text-[var(--status-danger-fg)]"
                                title={blocked ?? `Remove ${item.description}`}
                                aria-label={`Remove ${item.description}`}
                                disabled={
                                  Boolean(blocked) || removingId !== null
                                }
                                onClick={() => void removeItem(item.id, item.description)}
                              >
                                {removingId === item.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {canAddCharge(bill?.status, bill?.amountPaid) ? (
                  <AddChargeRow
                    appointmentId={appointment.id}
                    serviceItems={serviceItems}
                    onAdded={(next) => {
                      applyBill(next);
                      toast.success("Charge added to the bill");
                    }}
                  />
                ) : null}
              </div>
            </section>

            <div className="grid gap-4 sm:grid-cols-[1fr_18rem]">
              <PaymentsList bill={bill} />
              <dl className="space-y-1.5 rounded-xl border border-gray-200 p-4 text-sm dark:border-zinc-800">
                <TotalRow label="Subtotal" value={bill.subtotal} />
                {bill.discount > 0 ? (
                  <TotalRow label="Discount" value={-bill.discount} />
                ) : null}
                {bill.tax > 0 ? (
                  <TotalRow label="Tax" value={bill.tax} />
                ) : null}
                <div className="my-2 border-t border-dashed border-gray-200 dark:border-zinc-700" />
                <TotalRow label="Total" value={bill.total} strong />
                <TotalRow
                  label="Paid"
                  value={bill.amountPaid}
                  className="text-[var(--status-success-fg)]"
                />
                <div
                  className={cn(
                    "mt-2 flex items-center justify-between rounded-lg px-3 py-2",
                    amountDue > 0
                      ? "bg-[var(--status-danger-soft)] text-[var(--status-danger-fg)]"
                      : "bg-[var(--status-success-soft)] text-[var(--status-success-fg)]",
                  )}
                >
                  <dt className="font-medium">
                    {amountDue > 0 ? "Due" : "Settled"}
                  </dt>
                  <dd className="text-base font-semibold tabular-nums">
                    {formatBillRupees(amountDue)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-gray-200 bg-gray-50/70 px-6 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
        {canManageInvoices && bill ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                window.open(
                  billingService.getInvoicePdfUrl(bill.id),
                  "_blank",
                  "noopener,noreferrer",
                )
              }
            >
              <Printer className="mr-1.5 h-4 w-4" />
              Print
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSending}
              onClick={() => void sendToPatient()}
            >
              {isSending ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <Send className="mr-1.5 h-4 w-4" />
              )}
              Send to patient
            </Button>
          </>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          {bill && amountDue > 0 && editable ? (
            <Button
              type="button"
              size="sm"
              className="bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90"
              onClick={() => onCollectPayment(appointment)}
            >
              <IndianRupee className="mr-1 h-4 w-4" />
              Collect {formatBillRupees(amountDue)}
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}

const CUSTOM_CHARGE = "__custom__";

/** One more charge on the bill: from the services list, or typed in. */
function AddChargeRow({
  appointmentId,
  serviceItems,
  onAdded,
}: {
  appointmentId: string;
  serviceItems: BillingServiceItem[];
  onAdded: (bill: BillingInvoice) => void;
}) {
  const [pickedService, setPickedService] = useState(CUSTOM_CHARGE);
  const form = useForm<BillChargeFormInput, unknown, BillChargeFormValues>({
    resolver: zodResolver(billChargeSchema),
    defaultValues: EMPTY_BILL_CHARGE,
  });
  const { control, register, handleSubmit, setValue, setError, reset } = form;
  const { errors, isSubmitting } = form.formState;
  const [qty, rate, taxRateId] = useWatch({
    control,
    name: ["qty", "rate", "taxRateId"],
  });
  const preview = chargeAmount(qty, rate);
  // Each charge at the GST picked for it (04-11-2026); exempt until one is.
  const { rates: taxRates } = useTaxRates();
  const shownTax =
    taxRates.find((tax) => tax.id === taxRateId) ??
    taxRates.find((tax) => tax.isExempt) ??
    null;

  const pickService = (code: string) => {
    setPickedService(code);
    const service = serviceItems.find((item) => item.code === code);
    if (service) {
      setValue("description", service.description, { shouldValidate: true });
      setValue("rate", service.rate, { shouldValidate: true });
      setValue("taxRateId", taxRateForMaster(taxRates, service)?.id ?? null);
    }
  };

  const onSubmit = async (values: BillChargeFormValues) => {
    try {
      const next = await appointmentsService.addAppointmentBillItems(
        appointmentId,
        [values],
      );
      reset(EMPTY_BILL_CHARGE);
      setPickedService(CUSTOM_CHARGE);
      onAdded(next);
    } catch (error: unknown) {
      setError("root", {
        type: "server",
        message:
          error instanceof Error ? error.message : "Could not add the charge.",
      });
    }
  };

  const firstError =
    errors.description?.message ??
    errors.qty?.message ??
    errors.rate?.message ??
    errors.root?.message;

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      className="space-y-2 border-t border-dashed border-gray-200 bg-[color-mix(in_srgb,var(--brand-primary)_4%,transparent)] px-4 py-3 dark:border-zinc-700"
    >
      <div className="text-[0.6875rem] font-medium uppercase tracking-wide text-[var(--brand-primary)]">
        Add a charge
      </div>
      <div className="flex flex-wrap items-start gap-2">
        {serviceItems.length > 0 ? (
          <Select value={pickedService} onValueChange={pickService}>
            <SelectTrigger
              className="h-9 w-full bg-white sm:w-48 dark:bg-zinc-950"
              aria-label="Pick from services"
            >
              <SelectValue placeholder="From services" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={CUSTOM_CHARGE}>Custom charge</SelectItem>
              {serviceItems.map((item) => (
                <SelectItem key={item.code} value={item.code}>
                  {item.description} · {formatBillRupees(item.rate)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <Input
          className="h-9 min-w-0 flex-1 bg-white dark:bg-zinc-950"
          placeholder="What is it for? e.g. Dressing"
          aria-label="Charge description"
          aria-invalid={Boolean(errors.description)}
          {...register("description")}
        />
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          className="h-9 w-16 bg-white tabular-nums dark:bg-zinc-950"
          aria-label="Quantity"
          aria-invalid={Boolean(errors.qty)}
          {...register("qty")}
        />
        <div className="relative w-28">
          <IndianRupee
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400"
            aria-hidden="true"
          />
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            className="h-9 bg-white pl-7 tabular-nums dark:bg-zinc-950"
            placeholder="Rate"
            aria-label="Rate"
            aria-invalid={Boolean(errors.rate)}
            {...register("rate")}
          />
        </div>
        <TaxRateSelect
          rates={taxRates}
          ariaLabel="GST for this charge"
          value={shownTax?.id ?? null}
          onPick={(tax) => setValue("taxRateId", tax.id)}
          className="h-9 w-32 bg-white dark:bg-zinc-950"
        />
        <Button
          type="submit"
          size="sm"
          className="h-9 bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90"
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <Plus className="mr-1 h-4 w-4" />
          )}
          Add{preview > 0 ? ` ${formatBillRupees(preview)}` : ""}
        </Button>
      </div>
      {firstError ? (
        <p className="text-xs text-[var(--status-danger-fg)]">{firstError}</p>
      ) : null}
    </form>
  );
}

function PaymentsList({ bill }: { bill: BillingInvoice }) {
  const payments = (bill.payments ?? []).filter(
    (payment) => payment.status === "success",
  );
  return (
    <section
      aria-label="Payments"
      className="rounded-xl border border-gray-200 p-4 text-sm dark:border-zinc-800"
    >
      <div className="mb-2 text-[0.6875rem] font-medium uppercase tracking-wide text-gray-500 dark:text-zinc-400">
        Payments
      </div>
      {payments.length === 0 ? (
        <p className="text-gray-500 dark:text-zinc-400">
          Nothing collected yet.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {payments.map((payment) => (
            <li
              key={payment.id}
              className="flex items-start justify-between gap-3"
            >
              <span className="min-w-0">
                <span className="font-medium text-gray-900 dark:text-white">
                  {payment.method}
                </span>
                <span className="ml-2 truncate text-xs text-gray-500 dark:text-zinc-400">
                  {formatDate(payment.paidAt)}
                  {payment.transactionReference &&
                  !payment.transactionReference.startsWith("MANUAL-")
                    ? ` · ${payment.transactionReference}`
                    : ""}
                </span>
                {/* The note typed at Collect payment (07-12-2026). */}
                {payment.notes ? (
                  <span className="mt-0.5 block whitespace-pre-wrap break-words text-xs italic text-gray-500 dark:text-zinc-400">
                    {payment.notes}
                  </span>
                ) : null}
              </span>
              <span className="tabular-nums text-[var(--status-success-fg)]">
                {formatBillRupees(payment.amount)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TotalRow({
  label,
  value,
  strong,
  className,
}: {
  label: string;
  value: number;
  strong?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between",
        strong
          ? "text-base font-semibold text-gray-900 dark:text-white"
          : "text-gray-600 dark:text-zinc-300",
        className,
      )}
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">
        {value < 0 ? `− ${formatBillRupees(-value)}` : formatBillRupees(value)}
      </dd>
    </div>
  );
}

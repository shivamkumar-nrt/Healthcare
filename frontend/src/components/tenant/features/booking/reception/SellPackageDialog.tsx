"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Loader2, Package } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/components/ui/utils";
import {
  PAYMENT_MODES,
  PAYMENT_PLANS,
  formatRupees,
} from "@/components/tenant/features/patients/journey/journey.helpers";
import {
  packageSaleDefaults,
  packageSaleErrorField,
  packageSaleFormSchema,
  suggestedSaleAmount,
  type PackageSaleFormValues,
  type PackageSaleQuote,
} from "./package-sale.helpers";

// Radix Dialog portals to document.body, outside the wizard's font wrapper, so
// the Poppins scope is re-applied on the content (as QuickAddPatientDialog).
const POPPINS_SCOPE = "[font-family:var(--font-poppins),system-ui,sans-serif]";

/**
 * The confirmation before a package is sold from the booking wizard (QA A230).
 *
 * Selling raises an invoice, so nothing happens until the desk confirms here.
 * The fields are those of "Convert to billing" on the patient's advised plans —
 * payment plan, amount collected now, mode — because that is the sale this
 * runs. A refusal from the API keeps the dialog open with the server's words.
 */
export function SellPackageDialog({
  open,
  onOpenChange,
  packageName,
  patientName,
  quote,
  onSell,
  fontVariableClass,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  packageName: string;
  patientName: string;
  quote: PackageSaleQuote;
  /** Sells and books from it; rejects with the message to show. */
  onSell: (values: PackageSaleFormValues) => Promise<void>;
  fontVariableClass?: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // A stray click must not throw away a half-entered payment.
        onInteractOutside={(event) => event.preventDefault()}
        className={cn(
          fontVariableClass,
          POPPINS_SCOPE,
          "flex max-h-[92vh] w-[min(560px,95vw)] max-w-none flex-col sm:max-w-none",
        )}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Package className="h-4 w-4 text-white" />
            Sell this package
          </DialogTitle>
          <DialogDescription className="text-xs font-light sm:text-xs">
            {packageName} for {patientName}. The package is billed now, as on
            Convert to billing; this booking then takes sitting 1 of{" "}
            {quote.sittings}, covered by the package.
          </DialogDescription>
        </DialogHeader>

        {/* Mounted only while open, so each sale starts from the defaults. */}
        {open ? (
          <SellPackageForm
            quote={quote}
            onCancel={() => onOpenChange(false)}
            onSell={onSell}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function SellPackageForm({
  quote,
  onCancel,
  onSell,
}: {
  quote: PackageSaleQuote;
  onCancel: () => void;
  onSell: (values: PackageSaleFormValues) => Promise<void>;
}) {
  const {
    control,
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<PackageSaleFormValues>({
    resolver: zodResolver(packageSaleFormSchema(quote.payable)),
    defaultValues: packageSaleDefaults(quote),
  });

  const onSubmit = async (values: PackageSaleFormValues) => {
    try {
      await onSell(values);
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Could not sell this package";
      const field = packageSaleErrorField(message);
      setError(field ?? "root.server", { type: "server", message });
      toast.error(message);
    }
  };

  return (
    <>
      <form
        id="sell-package-form"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1"
        onSubmit={handleSubmit(onSubmit)}
        noValidate
      >
        <dl className="space-y-1 rounded-lg border border-border px-3 py-2.5 text-xs">
          <SummaryRow label="Sittings" value={String(quote.sittings)} />
          <SummaryRow label="Validity" value={quote.validity} />
          <SummaryRow
            label="Package price"
            value={formatRupees(quote.subtotal)}
          />
          {quote.taxAmount > 0 ? (
            <SummaryRow label="GST" value={formatRupees(quote.taxAmount)} />
          ) : null}
          <div className="flex items-center justify-between border-t border-border pt-1.5">
            <dt className="font-semibold text-foreground">
              Payable (incl. GST)
            </dt>
            <dd className="text-sm font-semibold text-foreground">
              {formatRupees(quote.payable)}
            </dd>
          </div>
        </dl>

        <div className="flex gap-2.5">
          <SaleField
            label="Payment plan"
            required
            error={errors.paymentPlan?.message}
          >
            <Controller
              control={control}
              name="paymentPlan"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(value) => {
                    field.onChange(value);
                    // As on Convert to billing: the plan suggests the amount.
                    setValue(
                      "amountNow",
                      String(
                        suggestedSaleAmount(
                          value,
                          quote.payable,
                          quote.sittings,
                        ),
                      ),
                      { shouldValidate: true },
                    );
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent hideSearch className={POPPINS_SCOPE}>
                    {PAYMENT_PLANS.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </SaleField>
        </div>

        <div className="flex gap-2.5">
          <SaleField
            label="Amount now (₹)"
            required
            error={errors.amountNow?.message}
          >
            <Input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              {...register("amountNow")}
            />
          </SaleField>
          <SaleField label="Mode" required error={errors.paymentMode?.message}>
            <Controller
              control={control}
              name="paymentMode"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent hideSearch className={POPPINS_SCOPE}>
                    {PAYMENT_MODES.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </SaleField>
        </div>

        <p className="rounded-md bg-muted px-3 py-2 text-[0.6875rem] text-muted-foreground">
          On confirm: an invoice is generated for the package, the
          patient&apos;s package is created with its validity running from
          today, and this booking&apos;s sitting is taken from it — it is not
          billed again.
        </p>

        {errors.root?.server?.message ? (
          <p role="alert" className="text-[0.6875rem] text-destructive">
            {errors.root.server.message}
          </p>
        ) : null}
      </form>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button type="submit" form="sell-package-form" disabled={isSubmitting}>
          {isSubmitting ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : null}
          Sell &amp; generate invoice
        </Button>
      </DialogFooter>
    </>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-foreground">{value}</dd>
    </div>
  );
}

function SaleField({
  label,
  required = false,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex-1">
      <label className="mb-1 block text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
        {required ? (
          <>
            <span aria-hidden="true" className="ml-0.5 text-destructive">
              *
            </span>
            <span className="sr-only"> (required)</span>
          </>
        ) : null}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-[0.6875rem] text-destructive">{error}</p>
      ) : null}
    </div>
  );
}

"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/components/ui/utils";
import {
  offeredTaxRates,
  taxRateLabel,
  type TaxRateOption,
} from "./tax-rates.helpers";

/**
 * Picks a tax from the clinic's GST & Taxes master (04-11-2026). Every screen
 * that charges GST uses this instead of typing a rate.
 *
 * Offers the active taxes, plus the current one if it has since been
 * deactivated, so an older record still shows what it charges.
 */
export function TaxRateSelect({
  rates,
  value,
  onPick,
  disabled,
  className,
  placeholder = "Select tax",
  ariaLabel = "Tax",
}: {
  rates: readonly TaxRateOption[];
  value: string | null;
  onPick: (rate: TaxRateOption) => void;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const offered = offeredTaxRates(rates, value);

  return (
    <Select
      value={value ?? ""}
      disabled={disabled}
      onValueChange={(id) => {
        const rate = rates.find((item) => item.id === id);
        if (rate) onPick(rate);
      }}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn("h-9 text-sm", className)}
      >
        <SelectValue
          placeholder={
            offered.length === 0 ? "Add taxes in General Settings" : placeholder
          }
        />
      </SelectTrigger>
      <SelectContent>
        {offered.map((rate) => (
          <SelectItem key={rate.id} value={rate.id}>
            {taxRateLabel(rate)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

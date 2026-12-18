"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankLookupService,
  type BloodBankBankOption,
} from "@/services/blood-bank-donors.service";

const ALL = "all";

interface BloodBankBankSelectProps {
  /** Blood bank id; empty string means nothing selected. */
  value: string;
  onChange: (bankId: string, bank: BloodBankBankOption | null) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Adds a leading "all" entry whose value is the empty string (for filters). */
  allowAll?: boolean;
  allLabel?: string;
  className?: string;
  id?: string;
}

export function BloodBankBankSelect({
  value,
  onChange,
  disabled,
  placeholder = "Select blood bank",
  allowAll = false,
  allLabel = "All blood banks",
  className,
  id,
}: BloodBankBankSelectProps) {
  const [banks, setBanks] = useState<BloodBankBankOption[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    bloodBankLookupService
      .listBanks()
      .then((response) => {
        if (!cancelled) setBanks(response.data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load blood banks",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Select
      value={value || (allowAll ? ALL : "")}
      onValueChange={(next) =>
        onChange(
          next === ALL ? "" : next,
          banks.find((bank) => bank.id === next) ?? null,
        )
      }
      disabled={disabled || loading}
    >
      <SelectTrigger id={id} className={className ?? "h-9 text-sm w-full"}>
        <SelectValue placeholder={loading ? "Loading..." : placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allowAll ? <SelectItem value={ALL}>{allLabel}</SelectItem> : null}
        {banks.map((bank) => (
          <SelectItem key={bank.id} value={bank.id}>
            {bank.name} ({bank.code})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

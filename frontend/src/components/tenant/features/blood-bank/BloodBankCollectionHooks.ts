"use client";

import { useEffect, useState } from "react";
import { bloodBankLookupService } from "@/services/blood-bank-donors.service";

/** Active blood banks as an id → "Name (CODE)" lookup for table cells. */
export function useBloodBankNameMap(): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    bloodBankLookupService
      .listBanks()
      .then((response) => {
        if (cancelled) return;
        setNames(
          Object.fromEntries(
            response.data.map((bank) => [bank.id, `${bank.name} (${bank.code})`]),
          ),
        );
      })
      .catch(() => {
        // Names are cosmetic; the table falls back to a dash.
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return names;
}

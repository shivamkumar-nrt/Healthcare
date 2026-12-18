"use client";

import { useEffect, useState } from "react";
import {
  bloodBankDonorsService,
  type BloodBankEligibilityCheck,
} from "@/services/blood-bank-donors.service";

interface Settled {
  key: string;
  check: BloodBankEligibilityCheck | null;
  error: string | null;
}

/**
 * Loads `donors/:id/eligibility-check` whenever the donor, blood bank or
 * donation type changes. Nothing is requested until a donor and bank are chosen,
 * and a response for an older selection is never shown for a newer one.
 */
export function useEligibilityCheck(
  donorId: string,
  bloodBankId: string,
  donationType: string,
  refreshKey = 0,
) {
  const enabled = Boolean(donorId && bloodBankId);
  const key = `${donorId}|${bloodBankId}|${donationType}|${refreshKey}`;
  const [settled, setSettled] = useState<Settled | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      bloodBankDonorsService
        .eligibilityCheck(donorId, {
          bloodBankId,
          donationType: donationType || undefined,
        })
        .then((check) => {
          if (!cancelled) setSettled({ key, check, error: null });
        })
        .catch((reason: unknown) => {
          if (cancelled) return;
          setSettled({
            key,
            check: null,
            error:
              reason instanceof Error
                ? reason.message
                : "Failed to check donor eligibility",
          });
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled, donorId, bloodBankId, donationType, key]);

  if (!enabled) return { check: null, loading: false, error: null };
  const current = settled?.key === key ? settled : null;
  return {
    // A previous result stays visible (dimmed by the caller) while a refresh runs.
    check: current ? current.check : (settled?.check ?? null),
    loading: current === null,
    error: current ? current.error : null,
  };
}

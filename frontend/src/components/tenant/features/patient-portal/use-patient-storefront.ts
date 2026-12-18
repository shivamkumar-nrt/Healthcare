"use client";

import { useCallback, useEffect, useState } from "react";
import {
  getPatientStorefront,
  type PatientStorefront,
} from "@/services/patient-pharmacy.service";

export type PatientStorefrontState =
  | { status: "loading"; storefront: null }
  | { status: "ready"; storefront: PatientStorefront }
  | { status: "error"; storefront: null };

/**
 * The OTC shop is parked: patients reorder from their prescriptions and get
 * home delivery, but cannot browse and buy. Read as closed everywhere, so the
 * portal hides the Pharmacy tab and Home tile. Set false to bring it back.
 */
const STOREFRONT_HIDDEN = true;

/**
 * Whether this clinic's storefront is open, and on what terms.
 *
 * A failed read is treated as closed: the nav entry stays hidden and the page
 * says ordering is unavailable, rather than offering a shop that cannot take
 * an order.
 */
export function usePatientStorefront(
  tenantSlug?: string | null,
): PatientStorefrontState & {
  reload: () => void;
} {
  const [state, setState] = useState<PatientStorefrontState>(
    STOREFRONT_HIDDEN
      ? { status: "error", storefront: null }
      : { status: "loading", storefront: null },
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (STOREFRONT_HIDDEN) return;
    let active = true;
    getPatientStorefront(tenantSlug)
      .then((storefront) => {
        if (active) setState({ status: "ready", storefront });
      })
      .catch(() => {
        if (active) setState({ status: "error", storefront: null });
      });
    return () => {
      active = false;
    };
  }, [attempt, tenantSlug]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  return { ...state, reload };
}

"use client";

import { useEffect, useState } from "react";
import {
  authService,
  type AuthPasswordPolicy,
} from "@/services/auth.service";

/**
 * The password rules of the clinic at this address, as the server enforces
 * them. `policy` stays null while loading or if it could not be read; forms
 * then check only the shared bounds and let the server decide.
 */
export function usePasswordPolicy(): {
  policy: AuthPasswordPolicy | null;
  loading: boolean;
} {
  const [policy, setPolicy] = useState<AuthPasswordPolicy | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    authService
      .getPasswordPolicy()
      .then((value) => {
        if (!cancelled) setPolicy(value);
      })
      .catch(() => {
        if (!cancelled) setPolicy(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { policy, loading };
}

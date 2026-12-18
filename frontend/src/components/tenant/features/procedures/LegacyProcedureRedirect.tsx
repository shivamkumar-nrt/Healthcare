"use client";

import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";

/**
 * Sends an old `/procedures/...` URL to where that screen lives now.
 *
 * Client-side rather than a server `redirect()`, and that is the whole reason
 * this component exists. A server redirect emits the literal path it is given,
 * which drops the branch slug a branch workspace carries at the front of every
 * URL — so somebody deep-linking into a branch would be moved to the parent
 * clinic's copy of the screen without being told. `navigateTo` runs the same
 * path normalisation the rest of the shell does and keeps the branch.
 *
 * `replace` rather than `push`, so Back returns to wherever the stale link came
 * from instead of bouncing through the redirect again.
 */
export function LegacyProcedureRedirect({ to }: { to: string }) {
  const { navigateTo } = useTenantDashboardContext();

  useEffect(() => {
    navigateTo(to, { replace: true });
  }, [navigateTo, to]);

  return (
    <div className="flex h-64 w-full items-center justify-center">
      <Loader2 className="h-6 w-6 animate-spin text-gray-400 dark:text-zinc-500" />
      <span className="sr-only">Redirecting</span>
    </div>
  );
}

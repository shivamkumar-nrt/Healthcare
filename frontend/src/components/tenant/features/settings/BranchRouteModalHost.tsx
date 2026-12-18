"use client";

import { useCallback, useMemo, useState } from "react";
import {
  RouteModalShellContext,
  type RouteModalShell,
} from "@/components/tenant/dashboard/route-modal-shell";
import {
  TenantDashboardContext,
  useTenantDashboardContext,
  type TenantDashboardContextValue,
} from "@/components/tenant/dashboard/tenant-dashboard-context";
import { RouteModal } from "@/components/tenant/features/calendar/RouteModal";
import { AddAddressPage } from "./AddAddressPage";
import { EditAddressPage } from "./EditAddressPage";
import { ViewAddressPage } from "./ViewAddressPage";
import {
  matchBranchModalRoute,
  type BranchModalRouteKey,
  type BranchModalRouteMatch,
} from "./branch-route-modals.helpers";

/**
 * Add, view and edit a branch, opened over the list rather than instead of it.
 *
 * Each of these screens is reached from the branch list and returns to it. As a
 * navigation that meant the list was destroyed and rebuilt each time — search
 * text, page and scroll position gone — so adding two locations cost four
 * navigations. The screens themselves were never the problem, which is why none
 * is rewritten here: each is mounted unchanged inside a dialog.
 *
 * This is the same host `ProcedureRouteModalHost` uses for the procedure
 * master, deliberately down to the interception point: the screens all reach
 * for the dashboard context's `navigateTo`, so re-providing that one value with
 * a rewritten `navigateTo` moves all of them at once.
 *
 * The list is the only page. Its own URLs still resolve — a bookmark, a refresh
 * or a link shared with a colleague all still land on the right branch — but
 * they render the list with that screen open over it, never a bare form on its
 * own.
 */

const RENDERERS: Record<BranchModalRouteKey, (id: string) => React.ReactNode> = {
  "branch-add": () => <AddAddressPage />,
  "branch-edit": (id) => <EditAddressPage id={id} />,
  "branch-view": (id) => <ViewAddressPage id={id} />,
};

export function useBranchRouteModals({
  /** The list underneath, which the screen just closed may have changed. */
  onChanged,
  /**
   * Set when the browser is sitting on one of these URLs — a deep link, a
   * bookmark, a refresh, a new tab. The list renders and the screen opens over
   * it, so that URL shows what every other route to it shows, rather than a
   * bare form with no list behind it.
   */
  initialRoute,
  /** Where the URL should return to once that screen is closed. */
  listPath,
}: {
  onChanged?: () => void;
  initialRoute?: string;
  listPath?: string;
} = {}) {
  const dashboard = useTenantDashboardContext();
  const [stack, setStack] = useState<BranchModalRouteMatch[]>(() => {
    const entry = initialRoute ? matchBranchModalRoute(initialRoute) : null;
    return entry ? [entry] : [];
  });

  const openRoute = useCallback(
    (path: string) => {
      const entry = matchBranchModalRoute(path);
      if (!entry) {
        // Anything this host does not recognise is still a real route.
        dashboard.navigateTo(path);
        return;
      }
      setStack((current) => [...current, entry]);
    },
    [dashboard],
  );

  const closeAll = useCallback(() => {
    setStack([]);
    onChanged?.();
    /*
     * Arriving by URL means the address bar still names the screen being
     * closed. Left alone it would say "add a room" over a list with no dialog,
     * and a refresh would reopen what the user just dismissed.
     */
    if (initialRoute && listPath) {
      dashboard.navigateTo(listPath, { replace: true });
    }
  }, [dashboard, initialRoute, listPath, onChanged]);

  const pop = useCallback(() => {
    let emptied = false;
    setStack((current) => {
      if (current.length <= 1) {
        emptied = true;
        return [];
      }
      return current.slice(0, -1);
    });
    if (emptied) {
      closeAll();
    }
  }, [closeAll]);

  const top = stack[stack.length - 1] ?? null;

  /*
   * The screens inside call `navigateTo` for whatever comes next — a save that
   * lands on the detail screen, a Cancel that returns to the list. Those
   * intentions do not change because the screen is in a dialog, so they are
   * honoured here rather than made conditional inside each screen: a target
   * this host knows becomes the dialog's next screen, the list underneath means
   * "done", and anything else closes the dialog and navigates for real.
   */
  const scopedDashboard = useMemo<TenantDashboardContextValue>(
    () => ({
      ...dashboard,
      navigateTo: (to, options) => {
        if (typeof to === "number") {
          if (to < 0) pop();
          return;
        }

        const entry = matchBranchModalRoute(to);
        if (entry) {
          setStack((current) =>
            options?.replace
              ? [...current.slice(0, -1), entry]
              : [...current, entry],
          );
          // A save replaces its form with the saved branch; the list under the
          // dialog shows it now, not only once the dialog is closed.
          if (options?.replace) onChanged?.();
          return;
        }

        // The list this dialog is sitting on: it is already underneath.
        const clean = to.split("?")[0].replace(/\/+$/, "");
        if (top && clean && top.path.startsWith(`${clean}/`)) {
          closeAll();
          return;
        }

        setStack([]);
        onChanged?.();
        dashboard.navigateTo(to, options);
      },
      goBack: () => pop(),
    }),
    [closeAll, dashboard, onChanged, pop, top],
  );

  const shell = useMemo<RouteModalShell>(
    () => ({ close: closeAll, back: pop, depth: stack.length }),
    [closeAll, pop, stack.length],
  );

  const routeModals = top ? (
    <RouteModal
      open
      onOpenChange={(next) => {
        if (!next) closeAll();
      }}
      path={top.path}
      title={top.title}
      size={top.size}
    >
      <RouteModalShellContext.Provider value={shell}>
        <TenantDashboardContext.Provider value={scopedDashboard}>
          {/* Keyed by path so moving between screens remounts, rather than
              feeding one record's data into the next screen's state. */}
          <div key={top.path}>{RENDERERS[top.key](top.id)}</div>
        </TenantDashboardContext.Provider>
      </RouteModalShellContext.Provider>
    </RouteModal>
  ) : null;

  return { openRoute, routeModals, isRouteModalOpen: Boolean(top) };
}

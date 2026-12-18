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
import { AddPackagePage } from "./AddPackagePage";
import { AddProcedureConsumablePage } from "./AddProcedureConsumablePage";
import { AddProcedureEquipmentPage } from "./AddProcedureEquipmentPage";
import { AddProcedureInventorySupplierPage } from "./AddProcedureInventorySupplierPage";
import { AddProcedurePage } from "./AddProcedurePage";
import { AddProcedurePurchaseOrderPage } from "./AddProcedurePurchaseOrderPage";
import { AddRoomPage } from "./AddRoomPage";
import { RoomSchedulePage } from "./RoomSchedulePage";
import { ViewPackagePage } from "./ViewPackagePage";
import { ViewProcedureConsumablePage } from "./ViewProcedureConsumablePage";
import { ViewProcedureEquipmentPage } from "./ViewProcedureEquipmentPage";
import { ViewProcedureInventorySupplierPage } from "./ViewProcedureInventorySupplierPage";
import { ViewProcedurePage } from "./ViewProcedurePage";
import { ViewProcedurePurchaseOrderPage } from "./ViewProcedurePurchaseOrderPage";
import { ViewRoomPage } from "./ViewRoomPage";
import {
  matchProcedureModalRoute,
  type ProcedureModalRouteKey,
  type ProcedureModalRouteMatch,
} from "./procedure-route-modals.helpers";

/**
 * Add, view and edit, opened over the list rather than instead of it.
 *
 * Every one of these screens is reached from a list and returns to it. As a
 * navigation that meant the list was destroyed and rebuilt each time — filters,
 * search text, page number and scroll position gone — so adding three rooms cost
 * six navigations and three re-applications of the same filter. The screens
 * themselves were never the problem, which is why not one of them is rewritten
 * here: each is mounted unchanged inside a dialog.
 *
 * The interception is at the dashboard context rather than in the fifteen page
 * components. They all reach for the same `navigateTo`, so re-providing that one
 * value with a rewritten `navigateTo` moves all of them at once.
 *
 * The list is the only page. Its own URLs still resolve — a bookmark, a refresh
 * or a link shared with a colleague all still land on the right record — but
 * they render the list with that screen open over it, never a bare form on its
 * own. One appearance for a given screen, however it was reached.
 */

const RENDERERS: Record<
  ProcedureModalRouteKey,
  (id: string) => React.ReactNode
> = {
  "room-add": () => <AddRoomPage />,
  "room-edit": (id) => <AddRoomPage id={id} />,
  "room-duplicate": (id) => <AddRoomPage duplicateFromId={id} />,
  "room-schedule": () => <RoomSchedulePage />,
  "room-view": (id) => <ViewRoomPage id={id} />,

  "equipment-add": () => <AddProcedureEquipmentPage />,
  "equipment-edit": (id) => <AddProcedureEquipmentPage id={id} />,
  "equipment-view": (id) => <ViewProcedureEquipmentPage id={id} />,

  "consumable-add": () => <AddProcedureConsumablePage />,
  "consumable-edit": (id) => <AddProcedureConsumablePage id={id} />,
  "consumable-view": (id) => <ViewProcedureConsumablePage id={id} />,

  "supplier-add": () => <AddProcedureInventorySupplierPage />,
  "supplier-edit": (id) => <AddProcedureInventorySupplierPage id={id} />,
  "supplier-view": (id) => <ViewProcedureInventorySupplierPage id={id} />,

  "purchase-order-add": () => <AddProcedurePurchaseOrderPage />,
  "purchase-order-edit": (id) => <AddProcedurePurchaseOrderPage id={id} />,
  "purchase-order-view": (id) => <ViewProcedurePurchaseOrderPage id={id} />,

  "package-add": () => <AddPackagePage />,
  "package-edit": (id) => <AddPackagePage id={id} />,
  "package-view": (id) => <ViewPackagePage id={id} />,

  "procedure-add": () => <AddProcedurePage />,
  "procedure-edit": (id) => <AddProcedurePage id={id} />,
  "procedure-view": (id) => <ViewProcedurePage id={id} />,
};

export function useProcedureRouteModals({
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
  const [stack, setStack] = useState<ProcedureModalRouteMatch[]>(() => {
    const entry = initialRoute ? matchProcedureModalRoute(initialRoute) : null;
    return entry ? [entry] : [];
  });

  const openRoute = useCallback(
    (path: string) => {
      const entry = matchProcedureModalRoute(path);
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

        const entry = matchProcedureModalRoute(to);
        if (entry) {
          setStack((current) =>
            options?.replace
              ? [...current.slice(0, -1), entry]
              : [...current, entry],
          );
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

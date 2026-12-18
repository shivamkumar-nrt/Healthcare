"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { branchesService } from "@/services/branches.service";
import { ACTIVE_BRANCH_STORAGE_KEY } from "@/lib/active-branch";
import { normalizeTenantDashboardPath } from "./tenant-dashboard-paths";
import {
  mapTenantDashboardBranches,
  resolveActiveTenantDashboardBranchId,
} from "./tenant-dashboard-branches";
import {
  canPopHistory,
  createNavigationHistoryState,
  markHistoryPop,
  recordPathChange,
} from "./tenant-dashboard-history";
import {
  readAppointmentSidebarPinPreference,
  readHeaderPinPreference,
  readNavRailPreference,
  writeAppointmentSidebarPinPreference,
  writeHeaderPinPreference,
  writeNavRailPreference,
  type NavRailPreference,
} from "./header-pin-preferences";

type NavigateOptions = { replace?: boolean };

export type TenantDashboardBranch = {
  id: string;
  name: string;
  code?: string | null;
  isPrimary: boolean;
};

export type TenantDashboardContextValue = {
  activeModule: string;
  activeTab: { id: string; label: string };
  isHeaderPinned: boolean;
  isAppointmentSidebarPinned: boolean;
  /**
   * True while a screen has asked for the whole width of the shell.
   *
   * The day calendars do: they are a grid of columns beside a working sidebar,
   * and every pixel the navigation rail keeps is a pixel neither of them gets.
   * See `useFullWidthWorkspace` for how a screen claims it.
   */
  isWorkspaceFullWidth: boolean;
  /**
   * Whether the navigation rail is off screen right now — because the person
   * put it away, or because the screen they are on asked for the width.
   */
  isNavRailHidden: boolean;
  activeBranch: TenantDashboardBranch | null;
  availableBranches: TenantDashboardBranch[];
  isBranchLoading: boolean;
  setIsHeaderPinned: (pinned: boolean) => void;
  setIsAppointmentSidebarPinned: (pinned: boolean) => void;
  /**
   * Claim the full width, and return the release for the caller to run when it
   * goes away. Claims are counted rather than a single flag, so a screen that
   * remounts — or two that overlap during a transition — cannot leave the rail
   * hidden on the screen that follows.
   */
  claimFullWidthWorkspace: () => () => void;
  /**
   * Put the rail away, or bring it back — whichever the person can currently
   * see. Always the opposite of what is on screen, so the toolbar button is
   * never a control that does nothing.
   */
  toggleNavRail: () => void;
  setActiveBranchId: (branchId: string) => void;
  refreshBranches: (preferredBranchId?: string | null) => Promise<void>;
  navigateTo: (to: string | number, options?: NavigateOptions) => void;
  /**
   * Goes back one step inside the app. When the current screen was opened
   * directly (deep link, new tab, first page of the session) there is no
   * in-app history to pop, so `fallback` runs instead — the caller's parent
   * screen — and failing that the dashboard landing page.
   */
  goBack: (fallback?: () => void) => void;
};

/**
 * Exported so a screen can be re-hosted somewhere the router cannot reach —
 * see `ProcedureRouteModalHost`, which re-provides this value with `navigateTo`
 * rewritten so a page rendered inside a dialog navigates within the dialog
 * instead of tearing down the screen underneath it.
 */
export const TenantDashboardContext =
  createContext<TenantDashboardContextValue | null>(null);


const TAB_LABELS: Record<string, string> = {
  overview: "Overview",
  appointments: "Appointments",
  schedules: "Schedules",
  weekly: "Weekly Schedule",
  leaves: "Leaves & Time Off",
};

function toLabel(value: string) {
  if (!value) return "Overview";
  if (TAB_LABELS[value]) return TAB_LABELS[value];
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function deriveContextFromPath(pathname: string) {
  const parts = pathname.split("/").filter(Boolean);
  const moduleId = parts[0] ?? "dashboard";

  if (moduleId === "my-schedule") {
    const tabId = parts[1] === "leaves" ? "leaves" : "weekly";
    return {
      activeModule: "my-schedule",
      activeTab: { id: tabId, label: toLabel(tabId) },
    };
  }

  const tabId = parts[1] ?? "overview";
  return {
    activeModule: moduleId,
    activeTab: { id: tabId, label: toLabel(tabId) },
  };
}

export function TenantDashboardProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const [isHeaderPinned, setIsHeaderPinned] = useState(() =>
    readHeaderPinPreference(
      typeof window === "undefined" ? null : window.localStorage,
    ),
  );
  const [isAppointmentSidebarPinned, setIsAppointmentSidebarPinned] = useState(
    () =>
      readAppointmentSidebarPinPreference(
        typeof window === "undefined" ? null : window.localStorage,
      ),
  );
  const [navRailPreference, setNavRailPreference] = useState<NavRailPreference>(
    () =>
      readNavRailPreference(
        typeof window === "undefined" ? null : window.localStorage,
      ),
  );
  const [fullWidthClaimCount, setFullWidthClaimCount] = useState(0);
  const claimFullWidthWorkspace = useCallback(() => {
    setFullWidthClaimCount((count) => count + 1);
    let released = false;

    return () => {
      // Idempotent because React runs an effect's cleanup twice in development
      // Strict Mode, and a double release would drop another screen's claim.
      if (released) {
        return;
      }
      released = true;
      setFullWidthClaimCount((count) => Math.max(0, count - 1));
    };
  }, []);
  const isWorkspaceFullWidth = fullWidthClaimCount > 0;
  /*
   * What the rail actually does, out of two opinions.
   *
   * The person's choice outranks the screen's request in both directions: they
   * can put the rail away on a screen that never asked, and bring it back on one
   * that did.
   */
  const isNavRailHidden =
    navRailPreference === "hidden" ||
    (navRailPreference === "auto" && isWorkspaceFullWidth);

  const toggleNavRail = useCallback(() => {
    setNavRailPreference((preference) => {
      const isHidden =
        preference === "hidden" ||
        (preference === "auto" && fullWidthClaimCount > 0);

      if (!isHidden) {
        return "hidden";
      }

      // Bringing it back only needs to outrank a screen while there is one to
      // outrank; otherwise plain `auto`, so a calendar can still hide it later.
      return fullWidthClaimCount > 0 ? "shown" : "auto";
    });
  }, [fullWidthClaimCount]);

  useEffect(() => {
    // `shown` answers one screen's request for the width. Once that screen is
    // gone there is nothing left to outrank, and holding it would quietly
    // disable the auto-hide everywhere afterwards.
    if (!isWorkspaceFullWidth && navRailPreference === "shown") {
      setNavRailPreference("auto");
    }
  }, [isWorkspaceFullWidth, navRailPreference]);

  useEffect(() => {
    writeNavRailPreference(navRailPreference, window.localStorage);
  }, [navRailPreference]);

  const [availableBranches, setAvailableBranches] = useState<
    TenantDashboardBranch[]
  >([]);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(() => {
    if (typeof window === "undefined") {
      return null;
    }

    return window.localStorage.getItem(ACTIVE_BRANCH_STORAGE_KEY);
  });
  const [isBranchLoading, setIsBranchLoading] = useState(true);
  const routeState = deriveContextFromPath(pathname);

  const refreshBranches = useCallback(
    async (preferredBranchId?: string | null) => {
      try {
        setIsBranchLoading(true);
        const response = await branchesService.getBranchOptions();

        const branches = mapTenantDashboardBranches(response);

        setAvailableBranches(branches);
        setActiveBranchId((current) => {
          const next = resolveActiveTenantDashboardBranchId(
            branches,
            current,
            preferredBranchId,
          );

          if (typeof window !== "undefined") {
            if (next) {
              window.localStorage.setItem(ACTIVE_BRANCH_STORAGE_KEY, next);
            } else {
              window.localStorage.removeItem(ACTIVE_BRANCH_STORAGE_KEY);
            }
          }

          return next;
        });
      } catch {
        setAvailableBranches([]);
        setActiveBranchId(null);
        if (typeof window !== "undefined") {
          window.localStorage.removeItem(ACTIVE_BRANCH_STORAGE_KEY);
        }
      } finally {
        setIsBranchLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void refreshBranches();
  }, [refreshBranches]);

  useEffect(() => {
    writeHeaderPinPreference(isHeaderPinned, window.localStorage);
  }, [isHeaderPinned]);

  useEffect(() => {
    writeAppointmentSidebarPinPreference(
      isAppointmentSidebarPinned,
      window.localStorage,
    );
  }, [isAppointmentSidebarPinned]);

  // Tracks how many in-app steps can still be popped (see
  // `tenant-dashboard-history` for why `window.history.length` is not used).
  const navigationHistory = useRef(createNavigationHistoryState());

  useEffect(() => {
    recordPathChange(navigationHistory.current, pathname);
  }, [pathname]);

  const activeBranch = useMemo(
    () =>
      availableBranches.find((branch) => branch.id === activeBranchId) ?? null,
    [activeBranchId, availableBranches],
  );
  const value = useMemo<TenantDashboardContextValue>(
    () => ({
      activeModule: routeState.activeModule,
      activeTab: routeState.activeTab,
      isHeaderPinned,
      isAppointmentSidebarPinned,
      isWorkspaceFullWidth,
      isNavRailHidden,
      activeBranch,
      availableBranches,
      isBranchLoading,
      setIsHeaderPinned,
      setIsAppointmentSidebarPinned,
      claimFullWidthWorkspace,
      toggleNavRail,
      setActiveBranchId: (branchId) => {
        const selected =
          availableBranches.find((branch) => branch.id === branchId) ??
          availableBranches[0] ??
          null;
        const next = selected?.id ?? null;
        setActiveBranchId(next);
        /*
         * Selecting a branch is state, not navigation. It used to rewrite the
         * URL onto a branch-prefixed path, because a branch was a tenant of its
         * own with a host to reach it by; it is a scope inside this clinic now,
         * carried on every request from this same stored value.
         */
        if (typeof window !== "undefined") {
          if (next) {
            window.localStorage.setItem(ACTIVE_BRANCH_STORAGE_KEY, next);
          } else {
            window.localStorage.removeItem(ACTIVE_BRANCH_STORAGE_KEY);
          }
        }
      },
      refreshBranches,
      navigateTo: (to, options) => {
        if (typeof to === "number") {
          if (to < 0) {
            router.back();
          }
          return;
        }

        const normalized = normalizeTenantDashboardPath(to);
        if (options?.replace) {
          router.replace(normalized);
          return;
        }
        router.push(normalized);
      },
      goBack: (fallback) => {
        if (canPopHistory(navigationHistory.current)) {
          markHistoryPop(navigationHistory.current);
          router.back();
          return;
        }

        if (fallback) {
          fallback();
          return;
        }

        router.push(
          normalizeTenantDashboardPath("/dashboard/overview"),
        );
      },
    }),
    [
      activeBranch,
      availableBranches,
      claimFullWidthWorkspace,
      isBranchLoading,
      isNavRailHidden,
      isWorkspaceFullWidth,
      toggleNavRail,
      isAppointmentSidebarPinned,
      isHeaderPinned,
      refreshBranches,
      routeState.activeModule,
      routeState.activeTab,
      router,
    ],
  );

  return (
    <TenantDashboardContext.Provider value={value}>
      {children}
    </TenantDashboardContext.Provider>
  );
}

/**
 * Same context, but `null` instead of throwing — for shared chrome (e.g.
 * `PageHeader`) that must not crash if it is ever rendered outside the tenant
 * dashboard shell.
 */
export function useOptionalTenantDashboardContext() {
  return useContext(TenantDashboardContext);
}

export function useTenantDashboardContext() {
  const ctx = useContext(TenantDashboardContext);
  if (!ctx) {
    throw new Error(
      "useTenantDashboardContext must be used within TenantDashboardProvider",
    );
  }
  return ctx;
}

/**
 * Give this screen the whole width of the shell while it is on screen.
 *
 * The navigation rail hides and comes back on its own when the screen unmounts
 * — or when `enabled` goes false, which is what lets a page that toggles
 * between a calendar and a list release the width along with the calendar.
 *
 * Optional context on purpose: a screen that claims this can also be rendered
 * inside a route modal or a preview, where there is no shell to give up, and it
 * should render rather than throw.
 */
export function useFullWidthWorkspace(enabled: boolean = true) {
  const claim = useOptionalTenantDashboardContext()?.claimFullWidthWorkspace;

  useEffect(() => {
    if (!enabled || !claim) {
      return;
    }

    // The claim hands back its own release, which is exactly the cleanup.
    return claim();
  }, [claim, enabled]);
}

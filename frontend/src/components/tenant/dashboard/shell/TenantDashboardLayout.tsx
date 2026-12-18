"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-assign-module-variable, react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */
import {
  Bell,
  Search,
  ChevronDown,
  LogOut,
  User,
  Menu,
  PanelLeft,
  X,
  Settings,
  Bookmark,
  UserRound,
  MapPin,
  Check,
  CalendarDays,
  MessageCircle,
  Crown,
  ExternalLink,
  GitBranch,
  Loader2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import "@/styles/tenant-shell.css";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { normalizeAssetUrl } from "@/lib/asset-url";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTheme } from "@/components/tenant/dashboard/contexts/ThemeContext";
// The clinic's own brand, from Settings › General. Aliased because the shell's
// own `useTheme` above is the dark/light toggle, not the branding.
import { useTheme as useBranding } from "@/contexts/ThemeContext";
import { NotificationSidebar } from "@/components/tenant/dashboard/shell/NotificationSidebar";
import { SearchModal } from "@/components/tenant/dashboard/shell/SearchModal";
import { BookmarkSidebar } from "@/components/tenant/dashboard/shell/BookmarkSidebar";
import { PatientQuickSidebar } from "@/components/tenant/dashboard/shell/PatientQuickSidebar";
import { TenantSetupGuideFloatingWidget } from "@/components/tenant/dashboard/shell/TenantSetupGuideFloatingWidget";
import { TenantLiveChat } from "@/components/tenant/dashboard/shell/TenantLiveChat";
import { TenantDesktopSidebar } from "@/components/tenant/dashboard/shell/TenantDesktopSidebar";
import { useMyHiddenMenus } from "@/hooks/use-my-hidden-menus";
import { visibleMenuModules, visibleMenuTabs } from "@/lib/menu-visibility";
import {
  OPEN_LIVE_CHAT_EVENT,
  type OpenLiveChatDetail,
} from "@/lib/live-chat-open";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  normalizeTenantDashboardPath,
} from "@/components/tenant/dashboard/tenant-dashboard-paths";
import { useAuth } from "@/contexts/AuthContext";
import {
  formatUnreadBadge,
  useLiveChatUnreadCount,
} from "@/hooks/useLiveChatUnreadCount";
import { getTenantTesterModeConfig } from "@/lib/feature-flags";
import {
  canAccessTenantPath,
  canSeeTenantNavigationTab,
  canShowTenantAction,
  filterTenantNavigationModules,
  getFirstPermittedExternalApp,
  getFirstPermittedTenantPath,
  getTenantExternalWorkplaceApp,
  isTenantDoctorUser,
} from "@/lib/tenant-permissions";
import type { TenantAccessManifest } from "@/lib/tenant-navigation-manifest";
import { resolveTenantNavigationIcon } from "@/lib/tenant-navigation-icons";
import {
  EXTERNAL_APP_IDS,
  isKnownExternalApp,
  resolveExternalAppUrlFromWindow,
} from "@/lib/external-apps";
import {
  isPharmacyAccessDenied,
  PHARMACY_ACCESS_DENIED,
} from "@/lib/pharmacy-access";
import { authService } from "@/services/auth.service";
import { Routes } from "@/config/routes";
import { branchesService } from "@/services/branches.service";
import { notificationsService } from "@/services/notifications.service";
import { pharmacyService } from "@/services/pharmacy.service";
import {
  SubscriptionPausedPanel,
  SubscriptionReadOnlyBoundary,
} from "@/components/tenant/dashboard/subscription-read-only-boundary";

// Mock clinic locations for multi-location tenant
interface ClinicLocation {
  id: string;
  name: string;
  address: string;
  type: "main" | "sub";
  manager?: string;
  phone?: string;
  status?: "active" | "setup" | "inactive";
  // Sub-clinic restrictions — only these modules/tabs are available
  allowedModules?: string[];
  allowedTabs?: Record<string, string[]>;
}

const LIVE_CHAT_OPEN_KEY = "klinivate.liveChat.open";
const SIDEBAR_EXPANDED_KEY = "klinivate.tenantSidebar.expanded";
const SIDEBAR_OPEN_KEY = "klinivate.tenantSidebar.open";

const EMPTY_BRANCH_LOCATION: ClinicLocation = {
  id: "",
  name: "No branch",
  address: "Create a branch to start using branch-based features",
  type: "main",
  status: "inactive",
};

import { visibleNavGroups } from "./nav-groups";

/**
 * A module's tabs, optionally sorted into groups (§ pharmacy redesign).
 *
 * The group is a **tag on the tab**, not a nested array, and that is the whole
 * design. Every derivation in this file works on a flat `module.tabs` —
 * permission filtering, branch hiding, multi-pharmacy hiding, `tabs[0]` as the
 * landing tab, `find(tab => tab.id === …)` for the active one. Nesting would
 * have meant rewriting all of them and re-testing eleven modules to change the
 * look of one. Tagging leaves every one of those paths untouched: grouping
 * becomes something the header does at render time, over whatever tabs
 * survived the filters.
 *
 * A module with no `groups` renders exactly as it did before — one row.
 */
type NavTab = {
  id: string;
  label: string;
  /** Which group this tab belongs to. Ignored unless the module declares groups. */
  group?: string;
  /**
   * Set when the tab opens a separately deployed app - the pharmacy counter
   * terminal - rather than a route in this build.
   */
  externalApp?: string;
  /** Read only for an external tab, which has no route rule to be granted by. */
  permission?: string;
  /** No strip button of its own: this tab is lit while it is open. */
  shownUnder?: string;
};

type NavGroup = {
  id: string;
  label: string;
};

type NavModule = {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tabs: NavTab[];
  /** Declaring these turns the tab strip into two rows, in this order. */
  groups?: NavGroup[];
};

/** The `module/tab` key the manifest's behaviour lists are written in. */
function tabKey(moduleId: string, tabId: string): string {
  return `${moduleId}/${tabId}`;
}

/** The module a manifest path belongs to, e.g. `/pharmacy/dashboard` → `pharmacy`. */
function moduleIdOfPath(path: string): string {
  return path.split("/").filter(Boolean)[0] ?? "";
}

/**
 * The sidebar, built from the manifest.
 *
 * This used to be a 380-line literal here, duplicating a tree the role editor
 * and the route rules each held their own copy of. All that survives in this
 * file is turning an icon *name* into a component, because an icon is a React
 * component and cannot be serialised.
 */
function toNavModules(access: TenantAccessManifest): NavModule[] {
  return access.modules.map((entry) => ({
    id: entry.id,
    label: entry.label,
    icon: resolveTenantNavigationIcon(entry.icon),
    ...(entry.groups ? { groups: entry.groups } : {}),
    tabs: entry.tabs
      .map((tab) => ({
        id: tab.id,
        label: tab.label,
        ...(tab.group ? { group: tab.group } : {}),
        ...(tab.externalApp
          ? { externalApp: tab.externalApp, permission: tab.permission }
          : {}),
        ...(tab.shownUnder ? { shownUnder: tab.shownUnder } : {}),
      }))
      // A tab naming an app this build has never heard of would do nothing
      // when clicked. Better absent than dead. Checked by id rather than by
      // resolving the address, because this runs during the server render too,
      // where there is no host - and a tab dropped there is dropped for good.
      .filter((tab) => !tab.externalApp || isKnownExternalApp(tab.externalApp)),
  }));
}

/** Tabs shown only when warehouse management runs godowns. */
function isGodownTab(
  access: TenantAccessManifest,
  moduleId: string,
  tabId: string,
): boolean {
  return access.behaviour.godownTabs.has(tabKey(moduleId, tabId));
}

function isMultiplePharmacyTab(
  access: TenantAccessManifest,
  moduleId: string,
  tabId: string,
): boolean {
  return access.behaviour.multiplePharmacyTabs.has(tabKey(moduleId, tabId));
}

/**
 * Tabs a prescribing clinician never sees, dropped before any permission or
 * feature filtering so they neither render nor become a default landing tab.
 *
 * Which tabs those are is the manifest's to say — today it is the clinic-wide
 * Dashboard "Overview", leaving a doctor their own "My Dashboard".
 */
function scopeModulesForDoctor<T extends NavModule>(
  access: TenantAccessManifest,
  modules: T[],
): T[] {
  const hidden = access.behaviour.doctorHiddenTabs;
  if (hidden.size === 0) {
    return modules;
  }
  return modules.map((module) => ({
    ...module,
    tabs: module.tabs.filter((tab) => !hidden.has(tabKey(module.id, tab.id))),
  }));
}

/**
 * Stands in for the active module until the manifest arrives.
 *
 * Not navigation data — a null object. The shell renders its loading state
 * while `navigationManifestLoading` is true, so this is never on screen; it
 * exists so the hooks above that gate can read `.id` without a null check on
 * every line.
 */
const EMPTY_NAV_MODULE: NavModule = {
  id: "",
  label: "",
  icon: Loader2,
  tabs: [],
};

const EMPTY_NAV_TAB: NavTab = { id: "", label: "" };

export function TenantDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const testerModeConfig = getTenantTesterModeConfig();
  const isTenantOpdOnlyMode = testerModeConfig.enabled;
  const {
    logout,
    user,
    isLoading,
    permissionsLoading,
    permissionSlugs,
    planFeatureSlugs,
    planFeaturesResolved,
    navigationManifest: access,
    navigationManifestLoading,
    navigationManifestFailed,
    retryNavigationManifest,
    subscriptionActive,
    subscriptionReadOnlyMode,
  } = useAuth();
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const normalizedPathname = normalizeTenantDashboardPath(pathname);
  // Menus the clinic hid from this user's role (Settings › General). Display
  // only: routing and redirects keep working on the permitted lists below.
  const hiddenMenus = useMyHiddenMenus(user?.id);
  // The whole sidebar, from the manifest. Rebuilt only when the manifest is
  // replaced, which happens once per session.
  const sidebarModules = useMemo(() => toNavModules(access), [access]);
  // Both derived from manifest paths rather than named here, so a module that
  // is renamed or moved is renamed in one file.
  const pharmacyModuleId = moduleIdOfPath(
    access.behaviour.pharmacyFallbackPath,
  );
  const testerDefaultModuleId = moduleIdOfPath(testerModeConfig.defaultRoute);
  // Ids rather than objects: the module objects are derived from the manifest,
  // so holding one in state would pin a stale copy the moment it is replaced.
  // Seeded from the URL, so the first render after a refresh is already on
  // the module the user is looking at rather than on the manifest's first one.
  const [activeModuleId, setActiveModuleId] = useState<string | null>(
    () => moduleIdOfPath(pathname) || null,
  );

  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const activeModule = useMemo(
    () =>
      sidebarModules.find((module) => module.id === activeModuleId) ??
      sidebarModules[0] ??
      EMPTY_NAV_MODULE,
    [sidebarModules, activeModuleId],
  );
  const activeTab = useMemo(
    () =>
      activeModule.tabs.find((tab) => tab.id === activeTabId) ??
      activeModule.tabs[0] ??
      EMPTY_NAV_TAB,
    [activeModule, activeTabId],
  );
  const { theme } = useTheme();
  // Whatever the clinic uploaded in Settings › General, product mark if none.
  const { logoUrl: logoImage, appName: brandName } = useBranding();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // Desktop sidebar: expanded (240px) or collapsed to an icon rail (64px).
  // Default expanded; the choice is remembered. Read in an effect so the
  // server and client first render agree.
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_EXPANDED_KEY) === "0") {
        setSidebarExpanded(false);
      }
    } catch {
      // Storage blocked: stay expanded.
    }
  }, []);
  // Open/close: fully hides the sidebar (header button or Ctrl/Cmd+B).
  const [sidebarOpen, setSidebarOpen] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_OPEN_KEY) === "0") setSidebarOpen(false);
    } catch {
      // Storage blocked: stay open.
    }
  }, []);
  const toggleSidebarOpen = useCallback(() => {
    setSidebarOpen((current) => {
      const next = !current;
      try {
        localStorage.setItem(SIDEBAR_OPEN_KEY, next ? "1" : "0");
      } catch {
        // Not remembered; still toggles.
      }
      return next;
    });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebarOpen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebarOpen]);
  const toggleSidebar = () => {
    setSidebarExpanded((current) => {
      const next = !current;
      try {
        localStorage.setItem(SIDEBAR_EXPANDED_KEY, next ? "1" : "0");
      } catch {
        // Not remembered; still toggles.
      }
      return next;
    });
  };
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [isBookmarkOpen, setIsBookmarkOpen] = useState(false);
  const [isPatientQuickOpen, setIsPatientQuickOpen] = useState(false);
  const [isLiveChatOpen, setIsLiveChatOpen] = useState(false);
  // A chat notice on the bell asks for the panel on its conversation.
  const [liveChatConversationId, setLiveChatConversationId] = useState<
    string | null
  >(null);
  // A page reload must not close a chat the user is in. Read in an effect, not
  // the initial state, so the server and client first render agree.
  const liveChatStateRead = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      liveChatStateRead.current = true;
      if (sessionStorage.getItem(LIVE_CHAT_OPEN_KEY) === "1") {
        setIsLiveChatOpen(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!liveChatStateRead.current) return;
    sessionStorage.setItem(
      LIVE_CHAT_OPEN_KEY,
      isLiveChatOpen ? "1" : "0",
    );
  }, [isLiveChatOpen]);
  useEffect(() => {
    const onOpenLiveChat = (event: Event) => {
      const { conversationId } =
        (event as CustomEvent<OpenLiveChatDetail>).detail ?? {};
      if (!conversationId) return;
      setLiveChatConversationId(conversationId);
      setIsLiveChatOpen(true);
    };
    window.addEventListener(OPEN_LIVE_CHAT_EVENT, onOpenLiveChat);
    return () =>
      window.removeEventListener(OPEN_LIVE_CHAT_EVENT, onOpenLiveChat);
  }, []);
  const clearLiveChatConversationId = useCallback(
    () => setLiveChatConversationId(null),
    [],
  );
  // Also what keeps this person "online" to patients and colleagues: the hook
  // holds the live chat socket open for as long as the dashboard is.
  const unreadChatCount = useLiveChatUnreadCount("tenant");

  const [isResolving, setIsResolving] = useState(true);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [multiplePharmaciesEnabled, setMultiplePharmaciesEnabled] = useState<
    boolean | null
  >(null);
  // Warehouse management mode; godown screens show only in godown mode.
  const [stockSupplyMode, setStockSupplyMode] = useState<
    "off" | "godown" | "hub" | null
  >(null);
  const {
    activeBranch,
    availableBranches,
    isBranchLoading,
    setActiveBranchId,
  } = useTenantDashboardContext();
  const userDisplayName =
    `${user?.profile?.firstName?.trim() || ""} ${user?.profile?.lastName?.trim() || ""}`.trim() ||
    user?.email ||
    "User";
  const userInitials =
    `${user?.profile?.firstName?.[0] || ""}${user?.profile?.lastName?.[0] || ""}`.toUpperCase() ||
    userDisplayName.slice(0, 2).toUpperCase();
  const userAvatarUrl = normalizeAssetUrl(user?.profile?.avatar);

  const branchLocations = useMemo<ClinicLocation[]>(
    () =>
      availableBranches.map((branch) => ({
        id: branch.id,
        name: branch.name,
        address: branch.code ? `Code: ${branch.code}` : "Tenant branch",
        type: branch.isPrimary ? "main" : "sub",
        status: "active",
      })),
    [availableBranches],
  );

  const activeClinic = useMemo(
    () =>
      branchLocations.find((clinic) => clinic.id === activeBranch?.id) ??
      branchLocations[0] ??
      EMPTY_BRANCH_LOCATION,
    [activeBranch?.id, branchLocations],
  );
  const canUseNotifications = canShowTenantAction(
    access,
    "tenant.header.notifications",
    permissionSlugs,
    planFeatureSlugs,
  );

  useEffect(() => {
    if (!canUseNotifications) {
      setUnreadNotificationCount(0);
      setIsNotificationOpen(false);
      return;
    }

    // The server's own unread total: counting the unread rows in the first 50
    // fetched stopped the badge at 50. A failed refresh keeps the last count
    // rather than wiping it to zero.
    const loadUnreadNotificationCount = async () => {
      try {
        setUnreadNotificationCount(await notificationsService.getUnreadCount());
      } catch {
        // Keep the last known count.
      }
    };

    void loadUnreadNotificationCount();

    const unsubscribe = notificationsService.subscribeToStream(() => {
      void loadUnreadNotificationCount();
    });
    // The live stream is the fast path; this catches anything it missed (a
    // dropped connection, a proxy that closed it) within a minute.
    const fallbackTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadUnreadNotificationCount();
      }
    }, 60_000);

    return () => {
      unsubscribe();
      window.clearInterval(fallbackTimer);
    };
  }, [canUseNotifications]);

  // ─── Sub-Clinic Mode ─────
  const isSubClinic = activeClinic.type === "sub";

  const isDoctorUser = useMemo(
    () => isTenantDoctorUser(access, permissionSlugs),
    [access, permissionSlugs],
  );

  // Base navigation for this user: doctors have the Dashboard "Overview" tab
  // removed before any permission/feature filtering runs. Reused for both the
  // rendered nav and the default-landing fallback so they stay in sync.
  const roleAdjustedSidebarModules = useMemo(
    () =>
      isDoctorUser
        ? scopeModulesForDoctor(access, sidebarModules)
        : sidebarModules,
    // `sidebarModules` must be here: on a fresh login the layout mounts before
    // the manifest arrives, and with only `isDoctorUser` this memo kept the
    // empty first list for every non-doctor - a blank sidebar until a reload
    // served the manifest from the session cache.
    [access, isDoctorUser, sidebarModules],
  );

  const permissionScopedSidebarModules = useMemo(
    () =>
      filterTenantNavigationModules(
        access,
        roleAdjustedSidebarModules,
        permissionSlugs,
        planFeatureSlugs,
      ),
    [access, roleAdjustedSidebarModules, permissionSlugs, planFeatureSlugs],
  );
  const opdModule =
    sidebarModules.find((module) => module.id === testerDefaultModuleId) ??
    sidebarModules[0] ??
    EMPTY_NAV_MODULE;
  // Tester mode narrows the shell to a subset of modules; today the manifest's
  // own list is that subset, so it follows the manifest instead of a second
  // copy in `feature-flags.ts`.
  const testerAllowedModuleIds: readonly string[] = sidebarModules.map(
    (module) => module.id,
  );
  const isSubscriptionEntitlementResolving =
    user?.userType === "TENANT" && subscriptionActive === null;

  /**
   * Whether we yet know what this user may see.
   *
   * Permissions and plan features are two halves of one answer, and until both
   * have arrived every check refuses: `hasTenantPermissionAndFeature` takes an
   * empty plan-feature set at face value, so *nothing* passes. Rendering then
   * produces an empty sidebar and, worse, `getFirstPermittedTenantPath` finds
   * no permitted module and redirects the user to their profile page as though
   * they were entitled to nothing at all.
   *
   * That is what a fresh sign-in did: no cached entitlements, so the shell drew
   * itself before the profile came back. A reload looked fine only because the
   * cache was warm by then — which is why it read as a caching quirk rather
   * than the missing guard it was.
   *
   * The permission half already had this reasoning; the plan-feature half did
   * not, and `planFeaturesResolved` is the server's own answer rather than a
   * guess made from an empty set.
   */
  const isAccessContextResolving =
    !!user &&
    user.userType === "TENANT" &&
    (permissionsLoading ||
      !planFeaturesResolved ||
      permissionSlugs.size === 0 ||
      // The module list is the third part of the answer, and it was the part
      // left out. It is fetched only once a session exists, so at sign-in there
      // is always a window where the user, their permissions and their plan
      // have all arrived and the modules have not. The redirect ran inside that
      // window, found no module it could open — because there were none yet —
      // and sent the user to their profile with an empty sidebar. The render
      // gate waited for it and this flag did not, so the two disagreed exactly
      // where the comment on the redirect guard promises they cannot.
      navigationManifestLoading);

  useEffect(() => {
    if (isLoading || permissionsLoading) {
      return;
    }

    const canAccessPharmacyModule = permissionScopedSidebarModules.some(
      (module) => module.id === pharmacyModuleId,
    );

    if (!canAccessPharmacyModule) {
      setMultiplePharmaciesEnabled(null);
      return;
    }

    let cancelled = false;

    const loadPharmacySettings = async () => {
      try {
        const settings = await pharmacyService.getPosSettings();
        if (!cancelled) {
          setMultiplePharmaciesEnabled(settings.enableMultiplePharmacies);
          setStockSupplyMode(settings.stockSupplyMode ?? null);
        }
      } catch {
        if (!cancelled) {
          setMultiplePharmaciesEnabled(null);
        }
      }
    };

    void loadPharmacySettings();

    return () => {
      cancelled = true;
    };
  }, [
    isLoading,
    pharmacyModuleId,
    permissionScopedSidebarModules,
    permissionsLoading,
  ]);

  // Apply sub-clinic module/tab filtering on top of role-based filtering
  const roleScopedModules =
    isSubClinic && activeClinic.allowedModules
      ? permissionScopedSidebarModules.filter((module) =>
          activeClinic.allowedModules!.includes(module.id),
        )
      : permissionScopedSidebarModules;

  const shouldHideMultiplePharmacyTabs = multiplePharmaciesEnabled === false;
  const shouldHideGodownTabs =
    stockSupplyMode !== null && stockSupplyMode !== "godown";

  const featureScopedModules =
    shouldHideMultiplePharmacyTabs || shouldHideGodownTabs
      ? roleScopedModules
          .map((module) => ({
            ...module,
            tabs: module.tabs.filter(
              (tab) =>
                !(
                  shouldHideMultiplePharmacyTabs &&
                  isMultiplePharmacyTab(access, module.id, tab.id)
                ) &&
                !(
                  shouldHideGodownTabs &&
                  isGodownTab(access, module.id, tab.id)
                ),
            ),
          }))
          .filter((module) => module.tabs.length > 0)
      : roleScopedModules;

  /*
   * Branch operators are kept out of branch management, the public site and the
   * payment keys by their permissions, not by the URL they are on. Filtering
   * again here hid the same tabs from a Director purely for standing inside a
   * branch, which was never the intent.
   */
  const branchWorkspaceModules = featureScopedModules;

  const effectiveModules = isTenantOpdOnlyMode
    ? branchWorkspaceModules.filter((module) =>
        testerAllowedModuleIds.includes(module.id),
      )
    : branchWorkspaceModules;

  const navigationBaseModule = isTenantOpdOnlyMode
    ? (effectiveModules.find((module) => module.id === activeModule.id) ??
      effectiveModules.find((module) => module.id === testerDefaultModuleId) ??
      effectiveModules[0] ??
      opdModule)
    : (effectiveModules.find((module) => module.id === activeModule.id) ??
      activeModule);

  // The rule `handleModuleChange` uses: a page by its route, a tab that opens
  // another app (it has no route here) by its own permission. Asking the route
  // check alone dropped every such tab from the strip.
  const filteredTabs = navigationBaseModule.tabs.filter((tab) =>
    canSeeTenantNavigationTab(
      access,
      navigationBaseModule.id,
      tab,
      permissionSlugs,
      planFeatureSlugs,
    ),
  );

  const roleScopedTabs =
    isSubClinic &&
    activeClinic.allowedTabs &&
    activeClinic.allowedTabs[navigationBaseModule.id]
      ? filteredTabs.filter((tab) =>
          activeClinic.allowedTabs![navigationBaseModule.id].includes(tab.id),
        )
      : filteredTabs;

  // A tab opened from another tab's page has no strip button of its own.
  const effectiveTabs = roleScopedTabs.filter((tab) => !tab.shownUnder);
  // ...and lights the tab it opens from while it is open.
  const litTabId = activeTab.shownUnder ?? activeTab.id;

  // ─── Detect standalone pages (no sidebar module, no tabs) ─────
  const standalonePages = access.behaviour.standalonePages;
  const currentPathParts = pathname
    .split("/")
    .filter(Boolean);
  const normalizedPathParts =
    currentPathParts[0] === "tenant-dashboard"
      ? currentPathParts.slice(1)
      : currentPathParts;
  const standaloneKey =
    normalizedPathParts.length >= 1 ? normalizedPathParts[0] : "";
  const isStandalonePage = standaloneKey in standalonePages;

  const displayActiveModule = navigationBaseModule;

  const displayActiveTab = (() => {
    if (!isTenantOpdOnlyMode) {
      return (
        effectiveTabs.find((tab) => tab.id === litTabId) ??
        effectiveTabs[0] ??
        activeTab
      );
    }
    if (
      normalizedPathParts[0] === displayActiveModule.id &&
      normalizedPathParts[1]
    ) {
      const matched = effectiveTabs.find(
        (tab) => tab.id === normalizedPathParts[1],
      );
      if (matched) {
        return matched;
      }
    }
    const activeTabMatch = effectiveTabs.find((tab) => tab.id === litTabId);
    // `activeTab` is never undefined (empty tab at worst). Without it a module
    // with no tabs left (the OPD placeholder while access is still loading, or
    // a page outside the allowed modules) crashed reading `.id`.
    return (
      activeTabMatch ??
      effectiveTabs[0] ??
      displayActiveModule.tabs[0] ??
      activeTab
    );
  })();

  // What is drawn: the permitted modules and tabs minus those hidden from
  // this role. A hidden module is never drawn, even while open (it used to
  // show on its own page and vanish on leaving it); the open tab still stays.
  const visibleModules = visibleMenuModules(effectiveModules, hiddenMenus);
  const visibleTabs = visibleMenuTabs(
    displayActiveModule.id,
    effectiveTabs,
    hiddenMenus,
    displayActiveTab.id,
  );

  /**
   * The tabs a module offers in its top-bar hover menu (18-11-2026), by the
   * same rules the open module's strip uses: permission and plan, the sub
   * clinic's allowed tabs, no `shownUnder` tabs, minus those hidden from the
   * role. The open module reuses `visibleTabs`, which keeps its open tab.
   */
  const submenuTabsOf = (module: NavModule): NavTab[] => {
    if (!isStandalonePage && module.id === displayActiveModule.id) {
      return visibleTabs;
    }
    const permitted = module.tabs.filter((tab) =>
      canSeeTenantNavigationTab(
        access,
        module.id,
        tab,
        permissionSlugs,
        planFeatureSlugs,
      ),
    );
    const clinicAllowed = isSubClinic
      ? activeClinic.allowedTabs?.[module.id]
      : undefined;
    const scoped = clinicAllowed
      ? permitted.filter((tab) => clinicAllowed.includes(tab.id))
      : permitted;
    return visibleMenuTabs(
      module.id,
      scoped.filter((tab) => !tab.shownUnder),
      hiddenMenus,
      null,
    );
  };

  // Grouping lives in `nav-groups.ts` as plain functions, so the rules can be
  // tested without rendering a layout that needs a router, auth and a tenant.
  const topBarSubmenus = Object.fromEntries(
    visibleModules.map((module) => {
      const tabs = submenuTabsOf(module);
      return [module.id, { tabs, groups: visibleNavGroups(tabs, module.groups) }];
    }),
  );

  // Every module stays on the top bar and shows its tabs on hover
  // (18-11-2026). The dashboard has a single tab (Overview), so no tab row is
  // drawn for it on phones; the page simply opens (17-11-2026).
  const isDashboardModule = displayActiveModule.id === "dashboard";

  const navigate = useCallback(
    (to: string, options?: { replace?: boolean }) => {
      const normalized = normalizeTenantDashboardPath(to);
      if (options?.replace) {
        router.replace(normalized);
        return;
      }
      router.push(normalized);
    },
    [router],
  );
  const handleLogout = () => {
    logout();
  };

  /**
   * Opens a tab that belongs to another app, and says whether it did.
   *
   * `noopener` because the terminal is a separate origin: a window handle back
   * into this one is a capability it has no reason to hold.
   */
  const openExternalTab = (tab: { externalApp?: string }): boolean => {
    if (!tab.externalApp) {
      return false;
    }
    const url = resolveExternalAppUrlFromWindow(tab.externalApp);
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
    }
    // Handled either way: there is no route to fall through to.
    return true;
  };

  const handleModuleChange = (module: NavModule) => {
    // Same rule the tab strip is filtered by, so a module cannot land on a tab
    // the strip would not have shown. Asking `canAccessTenantPath` directly
    // refuses a tab that opens another app - it has no route to grant - and
    // then the fallback lands on a path that does not exist.
    const allowedTabs = module.tabs.filter((tab) =>
      canSeeTenantNavigationTab(
        access,
        module.id,
        tab,
        permissionSlugs,
        planFeatureSlugs,
      ),
    );
    // Land on the first tab this role is shown, else the first permitted one.
    const firstTab =
      visibleMenuTabs(
        module.id,
        allowedTabs.filter((tab) => !tab.shownUnder),
        hiddenMenus,
        null,
      )[0] ??
      (allowedTabs.length > 0 ? allowedTabs[0] : module.tabs[0]);
    if (!firstTab) {
      return;
    }

    // A module whose only landing tab is another app opens that app. This is
    // the pharmacy module today: it is dormant here, and clicking it takes a
    // pharmacist to the counter terminal rather than to a route that redirects
    // them straight back out.
    //
    // Checked before anything is marked active, because nothing here was
    // navigated to: leaving Pharmacy highlighted over the dashboard the
    // operator is still looking at says they are somewhere they are not.
    if (openExternalTab(firstTab)) {
      setIsMobileMenuOpen(false);
      return;
    }

    setActiveModuleId(module.id);
    setActiveTabId(firstTab.id);
    navigate(`/${module.id}/${firstTab.id}`);
    setIsMobileMenuOpen(false);
  };

  /** A tab chosen from a module's top-bar menu: open that module on it. */
  const handleModuleTabSelect = (module: NavModule, tab: NavTab) => {
    if (openExternalTab(tab)) {
      return;
    }
    setActiveModuleId(module.id);
    setActiveTabId(tab.id);
    navigate(`/${module.id}/${tab.id}`);
    setIsMobileMenuOpen(false);
  };

  const handleTabChange = (tab: any) => {
    // A tab that opens another app leaves this one's routing alone entirely:
    // no active tab to set, because the operator is still on the page they
    // were.
    if (openExternalTab(tab)) {
      return;
    }

    setActiveModuleId(displayActiveModule.id);
    setActiveTabId(tab.id);
    navigate(`/${displayActiveModule.id}/${tab.id}`);
  };

  const isPharmacyPosPage = normalizedPathname === access.behaviour.posPath;

  // Sync state with URL on mount and location change
  useEffect(() => {
    if (
      isLoading ||
      isAccessContextResolving ||
      isSubscriptionEntitlementResolving ||
      !user
      // `isAccessContextResolving` carries what used to be spelled out here:
      // an empty permission set means "not resolved yet", not "denied", and the
      // same is now true of an empty plan-feature set. Both are folded into one
      // flag so this effect and the render gate can never disagree about
      // whether the answer has arrived.
    ) {
      return;
    }

    const tenantPathname = pathname;
    const pathParts = tenantPathname.split("/").filter(Boolean);
    const normalizedParts =
      pathParts[0] === "tenant-dashboard" ? pathParts.slice(1) : pathParts;

    // Somebody whose whole job is in another app should be taken there on
    // sign-in, not left on the account screen. A pharmacist is exactly this:
    // Pharmacy is dormant here, so this build has no page for them at all.
    // Replaced rather than redirected to, because there is nothing here to
    // come back to.
    const landingApp =
      // Somebody whose job is that app goes there even though this one has
      // pages they could open - a pharmacist can search patients, and being
      // dropped on the patient list is still not the counter they signed in to
      // stand at.
      getTenantExternalWorkplaceApp(access, permissionSlugs, planFeatureSlugs) ??
      getFirstPermittedExternalApp(
        access,
        roleAdjustedSidebarModules,
        permissionSlugs,
        planFeatureSlugs,
      );
    // Deliberately ahead of OPD-only tester mode, which was a mistake here the
    // first time round. That flag narrows which of *this* app's modules are
    // shown; it says nothing about somebody whose work is in another app. With
    // the check the other way, a tenant running OPD-only - which this one does -
    // sent every pharmacist to the OPD route instead of the counter, and the
    // redirect looked broken rather than skipped.
    if (landingApp) {
      const url = resolveExternalAppUrlFromWindow(landingApp);
      if (url) {
        if (landingApp !== EXTERNAL_APP_IDS.pharmacyTerminal) {
          window.location.replace(url);
          return;
        }
        // A pharmacist whose every branch is run by an outside operator (or
        // has no pharmacy) has nothing there: signed out here, with the
        // reason on the login screen, rather than handed to the pharmacy app
        // only to be turned away. Fails open: a lookup problem never locks
        // anyone out.
        void (async () => {
          const [branches, access] = await Promise.all([
            branchesService.getBranchOptions().catch(() => []),
            pharmacyService.getBranchAccess().catch(() => null),
          ]);
          const denied = isPharmacyAccessDenied(
            branches
              .filter((branch) => branch.isActive !== false)
              .map((branch) => branch.id),
            (access?.closedBranches ?? []).map((row) => row.branchId),
          );
          if (!denied) {
            window.location.replace(url);
            return;
          }
          await authService.logout().catch(() => undefined);
          window.location.replace(
            `${Routes.Login}?denied=${PHARMACY_ACCESS_DENIED}`,
          );
        })();
        return;
      }
    }

    const fallbackPath = getFirstPermittedTenantPath(
      access,
      roleAdjustedSidebarModules,
      permissionSlugs,
      planFeatureSlugs,
    );
    // Doctors land on the Appointments (booking) screen by default; fall back to
    // their first permitted path if they somehow lack access to it.
    const doctorDefaultLandingPath = access.behaviour.doctorLandingPath;
    const defaultLandingPath =
      isDoctorUser &&
      canAccessTenantPath(
        access,
        doctorDefaultLandingPath,
        permissionSlugs,
        planFeatureSlugs,
      )
        ? doctorDefaultLandingPath
        : fallbackPath;
    const currentPath = `/${normalizedParts.join("/")}`;

    // If on index route /tenant-dashboard or /, redirect to the default landing
    if (
      (pathParts.length === 1 && pathParts[0] === "tenant-dashboard") ||
      normalizedParts.length === 0
    ) {
      navigate(
        isTenantOpdOnlyMode
          ? testerModeConfig.defaultRoute
          : defaultLandingPath,
        { replace: true },
      );
      return;
    }

    // When the current path is not accessible (e.g. the post-login
    // /dashboard/overview redirect for a doctor, who has no Overview tab), send
    // the user to their default landing — which for doctors is the Appointments
    // screen. `defaultLandingPath` equals `fallbackPath` for non-doctors, so
    // their behaviour is unchanged, and it's guarded to be an accessible path so
    // this cannot loop.
    if (
      !canAccessTenantPath(
        access,
        currentPath,
        permissionSlugs,
        planFeatureSlugs,
      )
    ) {
      navigate(defaultLandingPath, { replace: true });
      return;
    }

    if (
      (shouldHideMultiplePharmacyTabs &&
        isMultiplePharmacyTab(
          access,
          normalizedParts[0],
          normalizedParts[1] ?? "",
        )) ||
      (shouldHideGodownTabs &&
        isGodownTab(access, normalizedParts[0], normalizedParts[1] ?? ""))
    ) {
      navigate(access.behaviour.pharmacyFallbackPath, { replace: true });
      return;
    }

    // Doctors have no Overview tab — the post-login /dashboard/overview redirect
    // (or a bookmark) lands them on it, so send them to their default landing
    // (Appointments, or My Dashboard if they lack appointment access).
    if (
      isDoctorUser &&
      access.behaviour.doctorHiddenTabs.has(
        tabKey(normalizedParts[0], normalizedParts[1] ?? ""),
      )
    ) {
      navigate(defaultLandingPath, {
        replace: true,
      });
      return;
    }

    if (normalizedParts.length >= 2) {
      let [moduleId, tabId] = normalizedParts;

      // Resolve legacy module aliases to new module IDs
      const alias = access.behaviour.moduleAliases[moduleId];
      if (alias) {
        moduleId = alias.moduleId;
        if (alias.tabMap && alias.tabMap[tabId]) {
          tabId = alias.tabMap[tabId];
        }
      }

      const module = sidebarModules.find((m) => m.id === moduleId);
      if (module) {
        setActiveModuleId(module.id);
        const tab = module.tabs.find((t: NavTab) => t.id === tabId);
        if (tab) {
          setActiveTabId(tab.id);
        }
      }
    }
  }, [
    access,
    isAccessContextResolving,
    isTenantOpdOnlyMode,
    isDoctorUser,
    isLoading,
    isSubscriptionEntitlementResolving,
    navigate,
    pathname,
    planFeatureSlugs,
    permissionSlugs,
    permissionsLoading,
    roleAdjustedSidebarModules,
    sidebarModules,
    shouldHideGodownTabs,
    shouldHideMultiplePharmacyTabs,
    testerModeConfig.defaultRoute,
    user,
  ]);

  // Lock body scroll when mobile menu is open
  useEffect(() => {
    if (isMobileMenuOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMobileMenuOpen]);

  // Match admin behavior: show loader only on first mount / full reload
  useEffect(() => {
    const timer = setTimeout(() => setIsResolving(false), 500);
    return () => clearTimeout(timer);
  }, []);

  /*
   * Redirect to the first permitted module when the one in the URL is not
   * allowed.
   *
   * It judged `activeModule`, which after a refresh is still the placeholder
   * (the manifest's first module, Dashboard) until the URL-sync effect above
   * catches up — and it ran before the access context had resolved. A Lab
   * Manager or doctor has no Dashboard, so refreshing /lab/orders sent them to
   * their first allowed module, OPD. The URL is what the user is on, and the
   * answer is only final once the access context has resolved.
   */
  useEffect(() => {
    if (
      isLoading ||
      permissionsLoading ||
      isAccessContextResolving ||
      isSubscriptionEntitlementResolving ||
      !user
    ) {
      return;
    }

    if (isTenantOpdOnlyMode || isStandalonePage) {
      return;
    }

    const urlSegment = normalizedPathParts[0] ?? "";
    const urlModuleId =
      access.behaviour.moduleAliases[urlSegment]?.moduleId ?? urlSegment;
    // Paths that are not a sidebar module are the URL-sync effect's business.
    if (!sidebarModules.some((m) => m.id === urlModuleId)) {
      return;
    }
    const isCurrentModuleAllowed = effectiveModules.some(
      (m) => m.id === urlModuleId,
    );
    if (!isCurrentModuleAllowed && effectiveModules.length > 0) {
      handleModuleChange(effectiveModules[0]);
    }
  }, [
    activeClinic.id,
    pathname,
    effectiveModules,
    isLoading,
    isAccessContextResolving,
    isStandalonePage,
    isSubscriptionEntitlementResolving,
    isTenantOpdOnlyMode,
    permissionsLoading,
  ]);


  /*
   * The manifest never arrived, after four attempts.
   *
   * Nothing can be rendered without it — there is no navigation and every route
   * check refuses — so the honest thing is to say so and offer another go,
   * rather than hold a spinner over a request that is not coming back.
   */
  if (navigationManifestFailed) {
    return (
      <div className="h-screen w-full bg-white dark:bg-black flex items-center justify-center px-6">
        <div className="max-w-sm text-center">
          <p className="text-sm font-medium text-gray-900 dark:text-white">
            Could not load your workspace
          </p>
          <p className="mt-1 text-sm text-gray-500 dark:text-zinc-400">
            The navigation settings could not be reached. Check your connection
            and try again.
          </p>
          <Button
            variant="outline"
            className="mt-4"
            onClick={retryNavigationManifest}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (
    isResolving ||
    isLoading ||
    // Both halves of "what may this user see", not just the permissions half.
    // Drawing the shell before the plan features arrive shows an empty sidebar
    // and bounces the user to their profile.
    isAccessContextResolving ||
    // The manifest is part of `isAccessContextResolving` now, so the gate and
    // the redirect guard wait on exactly the same three things.
    isSubscriptionEntitlementResolving
  ) {
    return (
      <div className="h-screen w-full bg-white dark:bg-black flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-gray-500 dark:text-zinc-400" />
      </div>
    );
  }

  if (isPharmacyPosPage && !subscriptionReadOnlyMode) {
    return (
      <div className="h-screen w-full overflow-hidden bg-white dark:bg-black">
        {children}
      </div>
    );
  }

  return (
    <div className="ts-shell h-screen w-full bg-white dark:bg-black text-stone-900 flex flex-col overflow-hidden">
      {/* Top Bar: Logo | Team Name | Active Module | Tabs | Icons | User Dropdown */}
      <header className="ts-header h-12 bg-ink-900/85 backdrop-blur-md border-b border-stone-200 flex items-center flex-shrink-0">
        {/* Logo / Hamburger Menu - Aligned with sidebar width */}
        <div className="w-12 flex items-center justify-center flex-shrink-0 border-r border-stone-200 h-full">
          {/* Mobile: Hamburger Menu */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="lg:hidden text-stone-500 hover:text-stone-900 hover:bg-stone-100 h-7 w-7"
          >
            <Menu className="w-4 h-4" />
          </Button>
          {/* Desktop: Logo */}
          <img
            src={logoImage}
            alt={brandName}
            className="hidden lg:block w-8 h-8 object-contain"
          />
        </div>
        {/* Desktop: open / close sidebar (Ctrl+B) */}
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleSidebarOpen}
          aria-label={sidebarOpen ? "Close sidebar" : "Open sidebar"}
          aria-pressed={sidebarOpen}
          title={`${sidebarOpen ? "Close" : "Open"} sidebar (Ctrl+B)`}
          className="hidden lg:inline-flex ml-2 text-stone-500 hover:text-stone-900 hover:bg-stone-100 h-8 w-8"
        >
          <PanelLeft className="w-4 h-4" />
        </Button>

        {/* Brand Name & Active Module Name with Dropdown */}
        <div className="ml-3 mr-3 flex items-center gap-0">
          {/*
            The switcher stays available inside a branch workspace.
            Replacing it with plain text there was a one-way door: a branch URL
            could be entered and never left, because this is the only control
            that leaves one. `setActiveBranchId` has always handled the way back
            — it strips the current branch prefix and applies the selected
            branch's slug, or none at all for the clinic itself.
          */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center gap-1 hover:bg-stone-100 rounded-sm px-2 py-1 transition-colors cursor-pointer">
                <MapPin className="w-3.5 h-3.5 text-stone-500 flex-shrink-0" />
                <span className="text-sm whitespace-nowrap text-stone-500 hidden lg:inline">
                  {activeClinic.name}
                </span>
                <span className="text-sm whitespace-nowrap text-stone-500 lg:hidden max-w-[100px] truncate">
                  {activeClinic.name}
                </span>
                <ChevronDown className="w-3 h-3 text-gray-400 dark:text-zinc-500 flex-shrink-0" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-72 bg-ink-850 border-stone-200 rounded-sm"
            >
              <DropdownMenuLabel className="text-stone-900 flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5" />
                Switch Branch
              </DropdownMenuLabel>
              <DropdownMenuSeparator className="border-stone-200" />
              {!branchLocations.length && !isBranchLoading && (
                <DropdownMenuItem
                  disabled
                  className="text-stone-500 cursor-default"
                >
                  No branch
                </DropdownMenuItem>
              )}
              {branchLocations.map((clinic) => {
                const isSelected = activeClinic.id === clinic.id;
                return (
                  <DropdownMenuItem
                    key={clinic.id}
                    onClick={() => setActiveBranchId(clinic.id)}
                    className="text-stone-900 hover:bg-stone-100 cursor-pointer flex items-start gap-2.5 py-2"
                    style={
                      isSelected
                        ? {
                            backgroundColor:
                              "color-mix(in srgb, var(--brand-primary) 10%, transparent)",
                          }
                        : undefined
                    }
                  >
                    <MapPin
                      className="w-3.5 h-3.5 mt-0.5 flex-shrink-0"
                      style={
                        isSelected
                          ? { color: "var(--brand-primary)" }
                          : undefined
                      }
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="text-sm"
                          style={
                            isSelected
                              ? {
                                  color: "var(--brand-primary)",
                                  fontWeight: 600,
                                }
                              : undefined
                          }
                        >
                          {clinic.name}
                        </span>
                        {clinic.type === "main" ? (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0 rounded text-[0.5625rem] bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                            style={{ fontWeight: 600 }}
                          >
                            <Crown className="w-2.5 h-2.5" />
                            HQ
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-0.5 px-1.5 py-0 rounded text-[0.5625rem] bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400"
                            style={{ fontWeight: 500 }}
                          >
                            <GitBranch className="w-2.5 h-2.5" />
                            SUB
                          </span>
                        )}
                        {clinic.status === "setup" && (
                          <span
                            className="px-1.5 py-0 rounded text-[0.5625rem] bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400"
                            style={{ fontWeight: 500 }}
                          >
                            SETUP
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-stone-500 truncate">
                        {clinic.address}
                      </div>
                      {clinic.manager && (
                        <div className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-0.5">
                          {clinic.manager}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check
                        className="w-3.5 h-3.5 mt-0.5 flex-shrink-0"
                        style={{ color: "var(--brand-primary)" }}
                      />
                    )}
                  </DropdownMenuItem>
                );
              })}
              {isBranchLoading && (
                <DropdownMenuItem
                  disabled
                  className="text-stone-500 cursor-default"
                >
                  Loading branches...
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Spacer - pushes icons to the right. Modules live in the sidebar
            on desktop and in the drawer on phones. */}
        <div className="flex-1"></div>

        {/* Icons */}
        <div className="flex items-center gap-0.5 ml-2 mr-3">
          <HeaderTooltip label="Search">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Search"
              className="text-stone-500 hover:text-stone-900 hover:bg-stone-100 h-7 w-7"
              onClick={() => setIsSearchModalOpen(true)}
            >
              <Search className="w-4 h-4" aria-hidden="true" />
            </Button>
          </HeaderTooltip>

          <HeaderTooltip label="Bookmarks">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open bookmarks"
              className="hidden lg:inline-flex text-stone-500 hover:text-stone-900 hover:bg-stone-100 h-7 w-7"
              onClick={() => {
                setIsBookmarkOpen(!isBookmarkOpen);
                setIsPatientQuickOpen(false);
              }}
            >
              <Bookmark className="w-4 h-4" />
            </Button>
          </HeaderTooltip>

          <HeaderTooltip label="Patients">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open patient quick list"
              className="hidden lg:inline-flex text-stone-500 hover:text-stone-900 hover:bg-stone-100 h-7 w-7"
              onClick={() => {
                setIsPatientQuickOpen(!isPatientQuickOpen);
                setIsBookmarkOpen(false);
              }}
            >
              <UserRound className="w-4 h-4" />
            </Button>
          </HeaderTooltip>

          {/* Straight to the OPD appointments calendar from anywhere — the
              screen reception lives on. Hidden from roles that cannot open it,
              by the same rule that hides its tab. */}
          {canAccessTenantPath(
            access,
            "/opd/appointments",
            permissionSlugs,
            planFeatureSlugs,
          ) && (
            <HeaderTooltip label="Appointment Calendar">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Open OPD appointment calendar"
                className="hidden lg:inline-flex text-stone-500 hover:text-stone-900 hover:bg-stone-100 h-7 w-7"
                onClick={() => {
                  setIsPatientQuickOpen(false);
                  setIsBookmarkOpen(false);
                  navigate("/opd/appointments");
                }}
              >
                <CalendarDays className="w-4 h-4" aria-hidden="true" />
              </Button>
            </HeaderTooltip>
          )}

          {canUseNotifications && (
            <HeaderTooltip label={
                unreadNotificationCount > 0
                  ? `Notifications (${unreadNotificationCount} unread)`
                  : "Notifications"
              }>
              <Button
                variant="ghost"
                size="icon"
                // The unread marker is a 6px red dot, which is nothing at all to
                // a screen reader — so the count goes in the name.
                aria-label={
                  unreadNotificationCount > 0
                    ? `Notifications, ${unreadNotificationCount} unread`
                    : "Notifications"
                }
                aria-expanded={isNotificationOpen}
                className="text-stone-500 hover:text-stone-900 hover:bg-stone-100 relative h-7 w-7"
                onClick={() => setIsNotificationOpen(!isNotificationOpen)}
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-red-500 rounded-full"></span>
                )}
              </Button>
            </HeaderTooltip>
          )}

          {/* Live Chat */}
          <HeaderTooltip label="Live chat support">
            <Button
              variant="ghost"
              size="icon"
              className="relative h-7 w-7"
              style={
                isLiveChatOpen
                  ? {
                      color: "var(--brand-primary)",
                      backgroundColor:
                        "color-mix(in srgb, var(--brand-primary) 15%, transparent)",
                    }
                  : undefined
              }
              onClick={() => setIsLiveChatOpen(!isLiveChatOpen)}
              aria-label="Live chat support"
            >
              <MessageCircle
                className={`w-4 h-4 ${!isLiveChatOpen ? "text-stone-500" : ""}`}
              />
              {unreadChatCount > 0 ? (
                <span
                  className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[0.5625rem] leading-none text-white border border-white dark:border-zinc-900"
                  style={{ fontWeight: 700 }}
                  aria-label={`${unreadChatCount} unread chat ${unreadChatCount === 1 ? "message" : "messages"}`}
                >
                  {formatUnreadBadge(unreadChatCount)}
                </span>
              ) : null}
            </Button>

          </HeaderTooltip>

          {/* User Dropdown */}
          <DropdownMenu>
            <HeaderTooltip label="Account">
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Account menu"
                className="flex items-center gap-0.5 text-stone-500 hover:text-stone-900 hover:bg-stone-100 rounded-sm px-1 py-1 cursor-pointer"
              >
                <Avatar className="w-6 h-6">
                  {userAvatarUrl ? (
                    <AvatarImage
                      src={userAvatarUrl}
                      alt={userDisplayName}
                      className="object-cover"
                    />
                  ) : null}
                  <AvatarFallback
                    className="text-white text-xs"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                  >
                    {userInitials}
                  </AvatarFallback>
                </Avatar>
                <ChevronDown className="w-3 h-3" />
              </button>
            </DropdownMenuTrigger>
            </HeaderTooltip>
            <DropdownMenuContent
              align="end"
              className="w-56 bg-ink-850 border-stone-200 rounded-sm"
            >
              <DropdownMenuLabel className="text-stone-900">
                {userDisplayName}
              </DropdownMenuLabel>
              <DropdownMenuSeparator className="border-stone-200" />
              <DropdownMenuItem
                onClick={() => navigate("/account/profile")}
                className="text-stone-900 hover:bg-stone-100 cursor-pointer"
              >
                <User className="mr-2 h-4 w-4" />
                Profile
              </DropdownMenuItem>
              {canShowTenantAction(
                access,
                "tenant.header.settings",
                permissionSlugs,
                planFeatureSlugs,
              ) && (
                <DropdownMenuItem
                  onClick={() => navigate("/administration/general")}
                  className="text-stone-900 hover:bg-stone-100 cursor-pointer"
                >
                  <Settings className="mr-2 h-4 w-4" />
                  Settings
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator className="border-stone-200" />
              {canShowTenantAction(
                access,
                "tenant.header.support",
                permissionSlugs,
                planFeatureSlugs,
              ) && (
                <>
                  <DropdownMenuLabel className="text-stone-500 text-xs">
                    Support
                  </DropdownMenuLabel>
                  <DropdownMenuItem
                    onClick={() => navigate("/communications/tickets")}
                    className="text-stone-900 hover:bg-stone-100 cursor-pointer"
                  >
                    <MessageCircle className="mr-2 h-4 w-4" />
                    Tickets
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="border-gray-300 dark:border-zinc-800" />
                </>
              )}
              <DropdownMenuItem
                onClick={handleLogout}
                className="text-red-500 hover:bg-red-50 dark:hover:bg-zinc-800 hover:text-red-600 cursor-pointer"
              >
                <LogOut className="mr-2 h-4 w-4" />
                Logout
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {subscriptionReadOnlyMode && <SubscriptionPausedPanel />}

      {/* Mobile Tabs Bar - Separate row below header. Not on the
          dashboard: its only tab (Overview) is the dashboard itself. */}
      {!isStandalonePage && !isDashboardModule && (
        <div className="lg:hidden h-12 bg-gray-100 dark:bg-zinc-900 flex items-center overflow-x-auto flex-shrink-0 scrollbar-none">
          {visibleTabs.map((tab: any, index: number) => {
            const isTabActive = displayActiveTab.id === tab.id;
            return (
              <button
                key={`${tab.id}-${index}`}
                onClick={() => handleTabChange(tab)}
                className="px-2.5 py-1 text-xs whitespace-nowrap transition-colors h-12 flex-shrink-0 cursor-pointer"
                style={
                  isTabActive
                    ? {
                        color: "var(--brand-primary)",
                        fontWeight: "bold",
                        borderTop: "2px solid var(--brand-primary)",
                        borderLeft: `1px solid ${theme === "dark" ? "rgb(39 39 42)" : "rgb(209 213 219)"}`,
                        borderRight: `1px solid ${theme === "dark" ? "rgb(39 39 42)" : "rgb(209 213 219)"}`,
                        backgroundColor: theme === "dark" ? "black" : "white",
                      }
                    : {
                        borderBottom: `1px solid ${theme === "dark" ? "rgb(39 39 42)" : "rgb(209 213 219)"}`,
                      }
                }
              >
                {tab.label}
                {tab.externalApp && (
                  <>
                    <ExternalLink
                      className="inline-block w-3 h-3 ml-1 -mt-0.5 align-middle"
                      aria-hidden="true"
                    />
                    {/* The icon is decorative; this is the only cue a screen
                        reader gets that the tab leaves the app. */}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Container: Sidebar + Content */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Mobile Drawer Overlay */}
        {isMobileMenuOpen && (
          <div
            className="fixed inset-0 bg-black/50 z-40 lg:hidden cursor-pointer"
            onClick={() => setIsMobileMenuOpen(false)}
          />
        )}

        {/* Mobile Drawer Sidebar */}
        <aside
          className={`fixed top-0 left-0 h-full w-64 bg-gray-100 dark:bg-zinc-900 border-r border-gray-300 dark:border-zinc-800 z-50 transform transition-transform duration-300 ease-in-out lg:hidden ${
            isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {/* Drawer Header */}
          <div className="h-12 flex items-center justify-between px-4 border-b border-gray-300 dark:border-zinc-800">
            <div className="flex items-center gap-2">
              <img
                src={logoImage}
                alt={brandName}
                className="w-6 h-6 object-contain"
              />
              <span className="text-sm font-semibold text-gray-900 dark:text-white">
                {brandName}
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsMobileMenuOpen(false)}
              className="text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 h-7 w-7"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>

          {/* Drawer Navigation */}
          <nav className="p-2 space-y-1">
            {visibleModules.map((module) => {
              const Icon = module.icon;
              const isModuleActive =
                !isStandalonePage && displayActiveModule.id === module.id;
              return (
                <button
                  key={module.id}
                  onClick={() => handleModuleChange(module)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md transition-colors hover:bg-gray-200 dark:hover:bg-zinc-800 cursor-pointer"
                  style={
                    isModuleActive
                      ? {
                          backgroundColor:
                            "color-mix(in srgb, var(--brand-primary) 20%, transparent)",
                          color: "var(--brand-primary)",
                        }
                      : undefined
                  }
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-sm font-medium">{module.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Desktop Sidebar */}
        {sidebarOpen && (
        <TenantDesktopSidebar
          modules={visibleModules}
          activeModuleId={isStandalonePage ? null : displayActiveModule.id}
          activeTabId={isStandalonePage ? null : displayActiveTab.id}
          submenus={topBarSubmenus}
          expanded={sidebarExpanded}
          onToggle={toggleSidebar}
          onSelectModule={handleModuleChange}
          onSelectTab={handleModuleTabSelect}
        />
        )}

        {/* Content wrapper — the page; modules and their tabs live in the sidebar */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Main Content Area - Scrollable */}
          <main className="flex-1 overflow-y-auto overflow-x-hidden bg-white dark:bg-black">
            <SubscriptionReadOnlyBoundary enabled={subscriptionReadOnlyMode}>
              {children}
            </SubscriptionReadOnlyBoundary>
          </main>
        </div>
      </div>

      {/* Notification Sidebar */}
      {canUseNotifications && (
        <NotificationSidebar
          isOpen={isNotificationOpen}
          onClose={() => setIsNotificationOpen(false)}
        />
      )}

      {/* Search Modal */}
      <SearchModal
        isOpen={isSearchModalOpen}
        onClose={() => setIsSearchModalOpen(false)}
      />

      {/* Bookmark Sidebar */}
      <BookmarkSidebar
        isOpen={isBookmarkOpen}
        onClose={() => setIsBookmarkOpen(false)}
      />

      {/* Patient Quick Sidebar */}
      <PatientQuickSidebar
        isOpen={isPatientQuickOpen}
        onClose={() => setIsPatientQuickOpen(false)}
      />

      {/* Tenant Live Chat */}
      <TenantLiveChat
        isOpen={isLiveChatOpen}
        onClose={() => {
          setIsLiveChatOpen(false);
          setLiveChatConversationId(null);
        }}
        openConversationId={liveChatConversationId}
        onConversationOpened={clearLiveChatConversationId}
      />
      {/* Tenant Setup Guide */}
      <TenantSetupGuideFloatingWidget />
    </div>
  );
}

/**
 * The hover label on a header icon.
 *
 * The header is a row of bare icons, and only the sidebar and layout toggles
 * said what they were on hover; the rest had a name for screen readers and
 * nothing for a pointer, or a native `title` that takes seconds to appear.
 * Every icon now carries the same tooltip, shown straight away.
 */
function HeaderTooltip({
  label,
  children,
}: {
  label: string;
  children: React.ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

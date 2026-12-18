/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Bell,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  LogOut,
  Menu,
  MoreHorizontal,
  Search,
  Settings,
  User,
  X,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

// import logoImage from "figma:asset/3023f9c14f29576ff4b7abd53808d624aaee55cb.png"; // TODO: Replace
import { BookmarkSidebar } from "@/components/admin/layout/BookmarkSidebar";
import { NotificationSidebar } from "@/components/admin/layout/NotificationSidebar";
import { SearchModal } from "@/components/admin/layout/SearchModal";
import { useDashboard } from "@/contexts/DashboardContext";
import { BrandMark } from "@/components/shared/BrandMark";
import { useTheme } from "@/contexts/ThemeContext";
import { useAuth } from "@/contexts/AuthContext";
import { canAccessPath, normalizeAppPath } from "@/lib/route-permissions";
import { notificationsService } from "@/services/notifications.service";
import "@/styles/admin-shell.css";

export function DashboardLayoutContent({
  sidebarModules,
  isTenantView = false,
  children,
}: {
  sidebarModules: any[];
  isTenantView?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { activeModule, setActiveModule, activeTab, setActiveTab } =
    useDashboard();
  const { theme, appName } = useTheme();
  const {
    logout,
    isLoading: isAuthLoading,
    permissionsLoading: isPermissionsLoading,
    permissionSlugs,
  } = useAuth();

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [railExpanded, setRailExpanded] = useState(true);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [isBookmarkOpen, setIsBookmarkOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const effectiveSidebarModules = useMemo(() => {
    if (isTenantView) {
      return sidebarModules;
    }

    if (isPermissionsLoading) {
      return sidebarModules;
    }

    return sidebarModules
      .map((module) => ({
        ...module,
        tabs: module.tabs.filter((tab: { path: string }) =>
          canAccessPath(`/${tab.path}`, permissionSlugs),
        ),
      }))
      .filter((module) => module.tabs.length > 0);
  }, [isPermissionsLoading, isTenantView, permissionSlugs, sidebarModules]);

  const currentModule =
    effectiveSidebarModules.find((module) => module.id === activeModule?.id) ??
    effectiveSidebarModules[0];
  const currentTab =
    currentModule?.tabs.find((tab: { id: string }) => tab.id === activeTab?.id) ??
    currentModule?.tabs?.[0];
  const hasVisibleSidebar = effectiveSidebarModules.length > 0;
  const canOpenSettings = canAccessPath(
    "/settings/branding",
    permissionSlugs,
  );
  const showHeaderShortcuts = !isTenantView;
  const tenantDefaultPath = "/dashboard/overview";
  const adminDefaultPath = "/dashboard/overview";
  const defaultDashboardPath = isTenantView ? tenantDefaultPath : adminDefaultPath;
  const profilePath = isTenantView ? tenantDefaultPath : "/account/profile";

  const handleLogout = () => {
    logout();
  };

  const handleModuleChange = (module: (typeof effectiveSidebarModules)[0]) => {
    if (!module?.tabs?.length) return;
    setActiveModule(module);
    setActiveTab(module.tabs[0]);
    const firstTab = module.tabs[0];
    router.push(`/${firstTab.path}`);
    setIsMobileMenuOpen(false);
  };

  const handleTabChange = (tab: any) => {
    setActiveTab(tab);
    router.push(`/${tab.path}`);
    setIsMobileMoreOpen(false);
  };

  // Sync state with URL on mount and location change
  const [isResolving, setIsResolving] = useState(true);

  useEffect(() => {
    // Initial load logic: delay resolution to show loader
    if (isResolving) {
      const timer = setTimeout(() => {
        resolvePath();
        setIsResolving(false);
      }, 500); // 500ms meaningful delay for initial load
      return () => clearTimeout(timer);
    } else {
      // Subsequent navigation: resolve immediately
      resolvePath();
    }

    function resolvePath() {
      const relativePath = normalizeAppPath(pathname).replace(/^\/+/, "");

      if (relativePath) {
        // Find the matching tab by path (best match = longest matching path)
        let bestModule = null;
        let bestTab = null;

        for (const mod of effectiveSidebarModules) {
          for (const tab of mod.tabs) {
            if (
              relativePath === tab.path ||
              relativePath.startsWith(tab.path + "/")
            ) {
              if (!bestTab || tab.path.length > bestTab.path.length) {
                bestModule = mod;
                bestTab = tab;
              }
            }
          }
        }

        if (bestModule && bestTab) {
          setActiveModule(bestModule);
          setActiveTab(bestTab);
        }
      }
    }
  }, [
    pathname,
    setActiveModule,
    setActiveTab,
    isResolving,
    effectiveSidebarModules,
  ]);

  useEffect(() => {
    if (isAuthLoading || isPermissionsLoading) {
      return;
    }

    const isAllowed = canAccessPath(pathname, permissionSlugs);
    if (isAllowed) {
      return;
    }

    const fallbackPath = effectiveSidebarModules[0]?.tabs?.[0]?.path
      ? `/${effectiveSidebarModules[0].tabs[0].path}`
      : defaultDashboardPath;

    if (pathname !== fallbackPath) {
      router.replace(fallbackPath);
    }
  }, [
    effectiveSidebarModules,
    isAuthLoading,
    isPermissionsLoading,
    pathname,
    permissionSlugs,
    defaultDashboardPath,
    profilePath,
    router,
  ]);

  useEffect(() => {
    if (!currentModule || activeModule?.id === currentModule.id) {
      return;
    }

    setActiveModule(currentModule);
    if (
      !currentTab ||
      currentTab.id !== activeTab?.id ||
      !currentModule.tabs.some((tab: { id: string }) => tab.id === activeTab?.id)
    ) {
      setActiveTab(currentModule.tabs[0]);
    }
  }, [activeModule?.id, activeTab?.id, currentModule, currentTab, setActiveModule, setActiveTab]);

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

  useEffect(() => {
    const loadUnreadCount = async () => {
      try {
        const response = await notificationsService.getNotifications(1, 50);
        const unread = response.data.filter((notification) => !notification.isRead);
        setUnreadCount(unread.length);
      } catch {
        // Keep header stable even if notifications fetch fails.
      }
    };

    void loadUnreadCount();

    const unsubscribe = notificationsService.subscribeToStream(() => {
      void loadUnreadCount();
    });

    return () => {
      unsubscribe();
    };
  }, []);

  if (isAuthLoading || isPermissionsLoading || isResolving) {
    return (
      <div className="h-screen w-full bg-white dark:bg-black flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-gray-500 dark:text-zinc-400" />
      </div>
    );
  }

  return (
    <div className="as-shell h-screen w-full bg-white dark:bg-black text-gray-900 dark:text-white flex flex-col overflow-hidden relative">
      {/* Top Bar: Logo | Team Name | Active Module | Tabs | Icons | User Dropdown */}
      <header className="as-header h-12 flex items-center shrink-0">
        {/* Logo / Hamburger Menu - Aligned with sidebar width */}
        <div className={`as-hair ${railExpanded ? "md:w-60" : "md:w-16"} w-12 flex items-center justify-center shrink-0 border-r h-full transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]`}>
          {/* Mobile: Hamburger Menu */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="md:hidden text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 h-7 w-7"
          >
            <Menu className="w-4 h-4" />
          </Button>
          {/* Desktop: Logo */}
          <div className="hidden md:block w-8 h-8 rounded-md">
            <BrandMark className="w-full h-full" />
          </div>
        </div>

        {/* Brand Name & Active Module Name with Dropdown */}
        <div className="ml-3 mr-3 flex items-center gap-1.5">
          <span className="as-mono whitespace-nowrap text-gray-500 dark:text-zinc-400">
            {appName}
          </span>
          {hasVisibleSidebar && (
            <>
              <span className="as-mono whitespace-nowrap text-gray-400 dark:text-zinc-600">
                /
              </span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="as-slide flex items-center gap-0.5 px-1.5 py-1">
                    <span className="as-mono text-[11px]! font-semibold whitespace-nowrap text-gray-900 dark:text-white">
                      {currentModule?.label ?? "Dashboard"}
                    </span>
                    <ChevronDown className="w-3 h-3 text-gray-600 dark:text-zinc-400" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-56 bg-white dark:bg-black border-gray-300 dark:border-zinc-800"
                >
                  <DropdownMenuLabel className="text-gray-900 dark:text-white">
                    Modules
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator className="border-gray-300 dark:border-zinc-800" />
                  {effectiveSidebarModules.map((module) => {
                    const Icon = module.icon;
                    const isActive = currentModule?.id === module.id;
                    return (
                      <DropdownMenuItem
                        key={module.id}
                        onClick={() => handleModuleChange(module)}
                        className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800"
                        style={
                          isActive
                            ? {
                                backgroundColor:
                                  "color-mix(in srgb, var(--brand-primary) 10%, transparent)",
                                color: "var(--brand-primary)",
                                cursor: "pointer",
                              }
                            : { cursor: "pointer" }
                        }
                      >
                        <Icon className="mr-2 h-4 w-4" />
                        {module.label}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>

        {/* Spacer for mobile - pushes icons to right */}
        <div className="flex-1 md:hidden"></div>

        {/* Tabs - Desktop Only */}
        {hasVisibleSidebar && (
        <div className="hidden md:flex flex-1 items-center gap-0 overflow-x-auto overflow-y-hidden">
          {currentModule?.tabs?.map((tab: any, index: number) => {
            // ... Logic for dropdown tabs ...
            if (tab.type === "dropdown" && tab.items) {
              return (
                <DropdownMenu key={`${tab.id}-${index}`}>
                  <DropdownMenuTrigger asChild>
                    <button className="as-tab flex items-center gap-1">
                      <MoreHorizontal className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="w-48 bg-white dark:bg-black border-gray-300 dark:border-zinc-800"
                  >
                    {tab.items.map((item: any) => (
                      <DropdownMenuItem
                        key={item.id}
                        onClick={() => handleTabChange(item)}
                        className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        {item.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              );
            }

            const isTabActive = currentTab?.id === tab.id;
            return (
              <button
                key={`${tab.id}-${index}`}
                onClick={() => handleTabChange(tab)}
                className="as-tab"
                data-active={isTabActive ? "true" : "false"}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        )}

        {/* Icons */}
        <div className="flex items-center gap-0.5 ml-2 mr-3">
          <TooltipProvider>
            {showHeaderShortcuts && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 h-7 w-7"
                      onClick={() => setIsSearchModalOpen(true)}
                    >
                      <Search className="w-4 h-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Search</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 h-7 w-7"
                      onClick={() => setIsBookmarkOpen(!isBookmarkOpen)}
                    >
                      <Bookmark className="w-4 h-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Bookmarks</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 relative h-7 w-7"
                      onClick={() => setIsNotificationOpen(!isNotificationOpen)}
                    >
                      <Bell className="w-4 h-4" />
                      {unreadCount > 0 && (
                        <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[0.625rem] font-semibold leading-4 text-center">
                          {unreadCount > 99 ? "99+" : unreadCount}
                        </span>
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Notifications</TooltipContent>
                </Tooltip>
              </>
            )}

          </TooltipProvider>

          {/* User Dropdown */}
          <DropdownMenu>
            {/* ... User Dropdown Content ... */}
            <DropdownMenuTrigger asChild>
              <button className="as-slide flex items-center gap-0.5 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white px-1 py-1">
                <Avatar className="w-6 h-6">
                  <AvatarFallback
                    className="text-white text-xs"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                  >
                    AD
                  </AvatarFallback>
                </Avatar>
                <ChevronDown className="w-3 h-3" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-56 bg-white dark:bg-black border-gray-300 dark:border-zinc-800"
            >
              <DropdownMenuLabel className="text-gray-900 dark:text-white">
                Admin User
              </DropdownMenuLabel>
              <DropdownMenuSeparator className="border-gray-300 dark:border-zinc-800" />
              {!isTenantView && (
                <DropdownMenuItem
                  onClick={() => router.push(profilePath)}
                  className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <User className="mr-2 h-4 w-4" />
                  Profile
                </DropdownMenuItem>
              )}
              {!isTenantView && canOpenSettings && (
                <DropdownMenuItem
                  onClick={() => router.push("/settings/branding")}
                  className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Settings className="mr-2 h-4 w-4" />
                  Settings
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator className="border-gray-300 dark:border-zinc-800" />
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

      {/* Mobile Tabs Bar - Separate row below header */}
      {hasVisibleSidebar && (
        <div className="as-hair md:hidden h-12 border-b flex items-center overflow-x-auto flex-shrink-0">
        {currentModule?.tabs?.map((tab: any, index: number) => {
          // Handle dropdown tabs
          if (tab.isDropdown && tab.items) {
            const activeDropdownItem = tab.items.find(
              (item: any) => item.id === currentTab?.id,
            );
            const isDropdownActive = !!activeDropdownItem;

            return (
              <button
                key={`${tab.id}-${index}`}
                onClick={() => setIsMobileMoreOpen(true)}
                className="px-2.5 py-1 text-xs whitespace-nowrap transition-colors h-12 flex items-center gap-0.5 flex-shrink-0"
                style={
                  isDropdownActive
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
                {activeDropdownItem ? activeDropdownItem.label : tab.label}
              </button>
            );
          }

          // Regular tab
          const isTabActive = currentTab?.id === tab.id;
          return (
            <button
              key={`${tab.id}-${index}`}
              onClick={() => handleTabChange(tab)}
              className="px-2.5 py-1 text-xs whitespace-nowrap transition-colors h-12 flex-shrink-0"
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
            className="fixed inset-0 bg-black/50 z-40 md:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
          />
        )}

        {/* Mobile Drawer Sidebar */}
        {hasVisibleSidebar && (
        <aside
          className={`as-hair fixed top-0 left-0 h-full w-64 bg-white dark:bg-black border-r z-50 transform transition-transform duration-300 ease-in-out md:hidden ${
            isMobileMenuOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          {/* ... Drawer Content ... */}
          <div className="as-hair h-12 flex items-center justify-between px-4 border-b">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-md">
                <BrandMark className="w-full h-full" />
              </div>
              <span className="as-mono text-[11px]! font-semibold text-gray-900 dark:text-white">
                {appName}
              </span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
          <nav className="p-2 space-y-1">
            {effectiveSidebarModules.map((module) => {
              const Icon = module.icon;
              const isModuleActive = currentModule?.id === module.id;
              return (
                <button
                  key={module.id}
                  onClick={() => handleModuleChange(module)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 ${
                    isModuleActive ? "as-active" : "as-slide"
                  }`}
                >
                  <Icon className="w-4 h-4" strokeWidth={1.75} />
                  <span className="text-[13px] font-medium">{module.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>
        )}

        {/* Desktop Sidebar */}
        {hasVisibleSidebar && (
        <aside
          className={`as-hair hidden md:flex flex-col shrink-0 border-r transition-[width,padding] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] overflow-y-auto ${
            railExpanded ? "w-60 p-3" : "w-16 p-2"
          }`}
        >
          <div className={`flex items-center pt-1 mb-3 ${railExpanded ? "justify-between px-2" : "justify-center"}`}>
            {railExpanded && (
              <span className="as-mono text-stone-400">Administration</span>
            )}
            <button
              type="button"
              onClick={() => setRailExpanded((v) => !v)}
              title={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
              aria-label={railExpanded ? "Collapse sidebar" : "Expand sidebar"}
              className="p-1.5 rounded-sm text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-white/10 transition-colors"
            >
              {railExpanded ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
          <TooltipProvider>
            <nav className="space-y-0.5">
              {effectiveSidebarModules.map((module) => {
                const Icon = module.icon;
                const isModuleActive = currentModule?.id === module.id;
                return (
                  <Tooltip key={module.id}>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => handleModuleChange(module)}
                        className={`group w-full flex items-center rounded-sm text-[13px] relative ${
                          railExpanded ? "gap-2.5 px-3 py-2 text-left" : "justify-center p-2.5"
                        } ${
                          isModuleActive
                            ? "as-active font-medium"
                            : "as-slide text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white"
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                        {railExpanded && <span className="truncate">{module.label}</span>}
                      </button>
                    </TooltipTrigger>
                    {!railExpanded && <TooltipContent side="right">{module.label}</TooltipContent>}
                  </Tooltip>
                );
              })}
            </nav>
          </TooltipProvider>
          <div className="mt-auto pt-3 border-t as-hair">
            {railExpanded ? (
              <div className="px-3 py-2 text-xs text-stone-500">
                <div className="flex items-center gap-2 text-stone-900 dark:text-white font-medium mb-1">
                  <span className="relative flex w-2 h-2">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-green-500 opacity-60 animate-ping" />
                    <span className="relative inline-flex w-2 h-2 rounded-full bg-green-500" />
                  </span>
                  <span>All systems operational</span>
                </div>
                <p className="as-mono text-stone-400">{appName || "Admin"}</p>
              </div>
            ) : (
              <div className="flex justify-center py-2" title="All systems operational">
                <span className="w-2 h-2 rounded-full bg-green-500" />
              </div>
            )}
          </div>
        </aside>
        )}

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 overflow-y-auto bg-white dark:bg-black">
          {children}
        </main>
      </div>

      {/* Mobile More Sheet - For dropdown tabs */}
      <Sheet open={isMobileMoreOpen} onOpenChange={setIsMobileMoreOpen}>
        <SheetContent
          side="bottom"
          className="bg-white dark:bg-black border-gray-300 dark:border-zinc-800 h-[50vh] gap-0"
        >
          <SheetHeader>
            <SheetTitle className="text-gray-900 dark:text-white">
              More Options
            </SheetTitle>
            <SheetDescription className="text-sm text-gray-500 dark:text-gray-400">
              Select a tab from the dropdown menu.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-1">
            {currentModule?.tabs?.map((tab: any) => {
              if (tab.isDropdown && tab.items) {
                return tab.items.map((item: any, itemIndex: number) => {
                  const isItemActive = currentTab?.id === item.id;
                  return (
                    <button
                      key={`${item.id}-${itemIndex}`}
                      onClick={() => handleTabChange(item)}
                      className="w-full flex items-center px-4 py-3 rounded-md transition-colors hover:bg-gray-200 dark:hover:bg-zinc-800"
                      style={
                        isItemActive
                          ? {
                              backgroundColor:
                                "color-mix(in srgb, var(--brand-primary) 10%, transparent)",
                              color: "var(--brand-primary)",
                            }
                          : undefined
                      }
                    >
                      <span className="text-sm font-medium">{item.label}</span>
                    </button>
                  );
                });
              }
              return null;
            })}
          </div>
        </SheetContent>
      </Sheet>

      {/* Mobile Sheets & Modals */}
      <NotificationSidebar
        isOpen={isNotificationOpen}
        onClose={() => setIsNotificationOpen(false)}
      />
      <SearchModal
        isOpen={isSearchModalOpen}
        onClose={() => setIsSearchModalOpen(false)}
        hideSubscriptions={isTenantView}
      />
      <BookmarkSidebar
        isOpen={isBookmarkOpen}
        onClose={() => setIsBookmarkOpen(false)}
        hideSubscriptions={isTenantView}
      />
      {isResolving && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-white dark:bg-black">
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="h-8 w-8 animate-spin text-[var(--brand-primary)]" />
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Loading...
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

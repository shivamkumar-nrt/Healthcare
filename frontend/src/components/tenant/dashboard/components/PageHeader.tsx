"use client";

/* eslint-disable react-hooks/static-components */
import {
  ArrowLeft,
  ChevronRight,
  MoreHorizontal,
  SlidersHorizontal,
  Pin,
  PinOff,
  RefreshCw,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { useOptionalTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useRouteModalShell } from "@/components/tenant/dashboard/route-modal-shell";
import {
  FILTER_PANEL_PREFERENCE_KEY,
  readFilterPanelPreference,
} from "@/components/tenant/dashboard/header-pin-preferences";

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

export interface ActionButton {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  variant?: "default" | "outline" | "ghost" | "primary";
  disabled?: boolean;
}

interface PageHeaderProps {
  title: string;
  breadcrumbs?: BreadcrumbItem[];
  actions?: ActionButton[] | React.ReactNode;
  maxVisibleBreadcrumbs?: number;
  layout?: "breadcrumb-left" | "default";
  filterPanel?: React.ReactNode;
  isPinned?: boolean;
  onPinToggle?: () => void;
  onTogglePin?: () => void;
  description?: string;
  onReload?: () => void | Promise<void>;
  isReloading?: boolean;
  reloadTooltip?: string;
  /** Hides the back button on screens that are a workspace root. */
  showBack?: boolean;
  /** Overrides the default "one step back in the app" behaviour. */
  onBack?: () => void;
}

export function PageHeader({
  title,
  breadcrumbs = [],
  actions = [],
  maxVisibleBreadcrumbs = 4,
  filterPanel,
  isPinned = true,
  onPinToggle,
  onTogglePin,
  onReload,
  isReloading = false,
  reloadTooltip = "Refresh data",
  showBack = true,
  onBack,
}: PageHeaderProps) {
  // Filters start open by default; the default itself is a preference
  // (Administration → General → Filters). Toggling here only affects the
  // current screen.
  const [isFilterOpen, setIsFilterOpen] = useState(() =>
    readFilterPanelPreference(
      typeof window === "undefined" ? null : window.localStorage,
    ),
  );
  const pinToggleHandler = onPinToggle ?? onTogglePin;
  const dashboard = useOptionalTenantDashboardContext();
  const routeModal = useRouteModalShell();

  // Apply the preference the moment it is changed in settings, without a reload.
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== FILTER_PANEL_PREFERENCE_KEY) return;
      setIsFilterOpen(event.newValue !== "false");
    };

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const handleBack = useCallback(() => {
    if (onBack) {
      onBack();
      return;
    }

    // Opened directly (deep link / new tab)? Then there is nothing to pop, so
    // fall back to the nearest clickable breadcrumb — this page's parent.
    const parentBreadcrumb = breadcrumbs
      .slice(0, -1)
      .reverse()
      .find((item) => Boolean(item.onClick));

    if (dashboard) {
      dashboard.goBack(parentBreadcrumb?.onClick);
      return;
    }

    // Rendered outside the dashboard shell: the parent breadcrumb is the only
    // sensible target, otherwise fall back to the browser's own history.
    if (parentBreadcrumb?.onClick) {
      parentBreadcrumb.onClick();
      return;
    }
    window.history.back();
  }, [breadcrumbs, dashboard, onBack]);

  const BackButton = ({ compact }: { compact?: boolean }) =>
    showBack ? (
      <Button
        onClick={handleBack}
        variant="ghost"
        size="icon"
        className="h-7 w-7 flex-shrink-0 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white"
        title="Back"
        aria-label="Back"
      >
        <ArrowLeft className={compact ? "w-3.5 h-3.5" : "w-4 h-4"} />
      </Button>
    ) : null;

  const ActionButtons = () => {
    // If actions is a React node (JSX), render it directly
    if (!Array.isArray(actions)) {
      return <>{actions}</>;
    }

    // If actions is an empty array, return null
    if (actions.length === 0) return null;

    // Desktop: Show all buttons
    const DesktopActions = () => (
      <div className="hidden lg:flex items-center gap-4">
        {actions.map((action, index) => {
          const Icon = action.icon;
          // Inside a route modal the band styles the actions itself (the
          // primary as a white pill); the inline brand colour would beat it.
          const isPrimary = action.variant === "primary" && !routeModal;

          return (
            <Button
              key={index}
              onClick={action.onClick}
              variant={
                action.variant === "primary"
                  ? "default"
                  : action.variant || "outline"
              }
              size="sm"
              disabled={action.disabled}
              className={`flex items-center justify-center uppercase text-xs ${
                isPrimary
                  ? ""
                  : ""
              }`}
              style={
                isPrimary
                  ? {
                      backgroundColor: "var(--brand-primary)",
                      color: "white",
                    }
                  : undefined
              }
              onMouseEnter={(e) => {
                if (isPrimary) {
                  (e.currentTarget as HTMLElement).style.backgroundColor =
                    "var(--brand-primary-hover)";
                }
              }}
              onMouseLeave={(e) => {
                if (isPrimary) {
                  (e.currentTarget as HTMLElement).style.backgroundColor =
                    "var(--brand-primary)";
                }
              }}
            >
              {Icon && <Icon className="w-3.5 h-3.5" />}
              <span className="leading-none">{action.label}</span>
            </Button>
          );
        })}
      </div>
    );

    // Mobile: Show primary button + overflow menu
    const MobileActions = () => {
      const primaryAction = actions.find((a) => a.variant === "primary");
      const otherActions = actions.filter((a) => a.variant !== "primary");

      return (
        <div className="lg:hidden flex items-center gap-2">
          {/* Primary button - always visible */}
          {primaryAction && (
            <Button
              onClick={primaryAction.onClick}
              variant="default"
              size="sm"
              disabled={primaryAction.disabled}
              className="flex items-center justify-center uppercase text-xs"
              // In a route modal the band styles this as a white pill.
              style={
                routeModal
                  ? undefined
                  : {
                      backgroundColor: "var(--brand-primary)",
                      color: "white",
                    }
              }
              onMouseEnter={(e) => {
                if (routeModal) return;
                (e.currentTarget as HTMLElement).style.backgroundColor =
                  "var(--brand-primary-hover)";
              }}
              onMouseLeave={(e) => {
                if (routeModal) return;
                (e.currentTarget as HTMLElement).style.backgroundColor =
                  "var(--brand-primary)";
              }}
            >
              {primaryAction.icon && (
                <primaryAction.icon className="w-3.5 h-3.5" />
              )}
              <span className="leading-none">{primaryAction.label}</span>
            </Button>
          )}

          {/* Overflow menu for other actions */}
          {otherActions.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center justify-center w-8 h-8 rounded hover:bg-gray-200 dark:hover:bg-zinc-800 text-gray-600 dark:text-zinc-400 transition-colors cursor-pointer">
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-48 bg-white dark:bg-black border-gray-300 dark:border-zinc-800"
              >
                {otherActions.map((action, index) => {
                  const Icon = action.icon;
                  return (
                    <DropdownMenuItem
                      key={index}
                      onClick={action.onClick}
                      disabled={action.disabled}
                      className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 text-sm flex items-center gap-2 cursor-pointer"
                    >
                      {Icon && <Icon className="w-3.5 h-3.5" />}
                      {action.label}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      );
    };

    return (
      <>
        <DesktopActions />
        <MobileActions />
      </>
    );
  };

  const Breadcrumbs = () => {
    if (breadcrumbs.length === 0) return null;

    const shouldCollapse =
      breadcrumbs.length > maxVisibleBreadcrumbs;

    if (!shouldCollapse) {
      // Show all breadcrumbs
      return (
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          {breadcrumbs.map((item, index) => {
            const isLast = index === breadcrumbs.length - 1;

            return (
              <div
                key={index}
                className="flex items-center gap-1.5 min-w-0"
              >
                {index > 0 && (
                  <ChevronRight
                    className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400 flex-shrink-0"
                  />
                )}
                {isLast ? (
                  <span
                    className="text-sm text-gray-900 dark:text-white font-medium truncate max-w-[200px]"
                    title={item.label}
                  >
                    {item.label}
                  </span>
                ) : (
                  <button
                    onClick={item.onClick}
                    className="text-sm text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white px-1.5 py-0.5 rounded hover:bg-gray-200 dark:hover:bg-zinc-800 transition-colors truncate max-w-[160px] cursor-pointer"
                    title={item.label}
                  >
                    {item.label}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    // Collapse middle breadcrumbs
    const firstItem = breadcrumbs[0];
    const lastTwoItems = breadcrumbs.slice(-2);
    const hiddenItems = breadcrumbs.slice(1, -2);

    return (
      <div className="flex items-center gap-1.5">
        {/* First breadcrumb */}
        <button
          onClick={firstItem.onClick}
          className="text-sm text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white px-1.5 py-0.5 rounded hover:bg-gray-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
        >
          {firstItem.label}
        </button>

        {/* Collapsed dropdown */}
        {hiddenItems.length > 0 && (
          <>
            <ChevronRight
              className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400"
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="flex items-center justify-center w-7 h-7 rounded hover:bg-gray-200 dark:hover:bg-zinc-800 text-gray-600 dark:text-zinc-400 transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-56 bg-white dark:bg-black border-gray-300 dark:border-zinc-800"
              >
                {hiddenItems.map((item, index) => (
                  <DropdownMenuItem
                    key={index}
                    onClick={item.onClick}
                    className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 text-sm cursor-pointer"
                  >
                    {item.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}

        {/* Last two breadcrumbs */}
        {lastTwoItems.map((item, index) => {
          const isLast = index === lastTwoItems.length - 1;

          return (
            <div
              key={index}
              className="flex items-center gap-1.5"
            >
              <ChevronRight
                className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400"
              />
              {isLast ? (
                <span
                  className="text-sm text-gray-900 dark:text-white font-medium"
                >
                  {item.label}
                </span>
              ) : (
                <button
                  onClick={item.onClick}
                  className="text-sm text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white px-1.5 py-0.5 rounded hover:bg-gray-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  {item.label}
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  /*
   * Inside a dialog this same header is the dialog's header.
   *
   * The screen underneath is untouched: it still asks for a title, breadcrumbs
   * and its Save/Reset actions, and still gets them. What it must not carry
   * into a dialog is page furniture — a sticky bar pinned to a viewport it does
   * not own, and a pin toggle for a preference about full pages. Back becomes
   * the way out of the dialog, which is what Back means here.
   */
  if (routeModal) {
    return (
      <div
        data-page-header
        data-in-route-modal
        // One bar carrying the title, the screen's actions and the way out,
        // rather than a strip of modal chrome stacked on top of a second one.
        // It wears the teal band every modal shares (MODAL_HEADER_BAND_CLASS's
        // look), inset on a background strip so it stays put while scrolling.
        className="sticky top-0 z-40 bg-background px-4 pt-4 pb-2"
      >
        <div className="flex items-center justify-between gap-3 rounded-xl bg-[linear-gradient(135deg,var(--procedure),var(--consult))] px-5 py-3.5 text-white max-sm:flex-wrap">
          <div className="flex min-w-0 items-center gap-2 max-sm:order-1 max-sm:flex-1">
            {routeModal.depth > 1 ? (
              <button
                type="button"
                onClick={() => routeModal.back()}
                className="inline-flex size-8 flex-shrink-0 items-center justify-center rounded-full border border-white/40 bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden"
                title="Back"
                aria-label="Back"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : null}
            <h2 className="truncate text-lg font-semibold tracking-tight text-white">
              {title}
            </h2>
          </div>
          {/* The screen's own actions, in the band's palette: the primary one
              (Save / Create) as a white pill so it still reads as the action,
              the rest as translucent pills. */}
          <div className="ml-auto flex flex-shrink-0 items-center gap-2 max-sm:order-3 max-sm:basis-full max-sm:justify-end [&_button]:rounded-full [&_button]:shadow-none [&_button[data-variant=default]]:border-transparent [&_button[data-variant=default]]:bg-white [&_button[data-variant=default]]:text-[var(--consult)] [&_button[data-variant=default]:hover]:bg-white/90 [&_button:not([data-variant=default])]:border-white/40 [&_button:not([data-variant=default])]:bg-white/15 [&_button:not([data-variant=default])]:text-white [&_button:not([data-variant=default]):hover]:bg-white/25">
            <ActionButtons />
            {onReload ? (
              <Button
                onClick={() => void onReload()}
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                title={reloadTooltip}
                disabled={isReloading}
              >
                <RefreshCw
                  className={`h-4 w-4 ${isReloading ? "animate-spin" : ""}`}
                />
              </Button>
            ) : null}
          </div>
          {/* The close sits last, apart from the actions, so the control that
              discards the screen is never the one next to Save. */}
          <button
            type="button"
            onClick={() => routeModal.close()}
            aria-label="Close"
            title="Close"
            className="ml-1 inline-flex size-8 flex-shrink-0 items-center justify-center rounded-full border border-white/40 bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden max-sm:order-2"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div data-page-header className={`${isPinned ? 'sticky top-0 border-b border-gray-200 dark:border-zinc-800' : 'relative'} z-30 bg-white dark:bg-black py-2`}>
      {/* Desktop Layout */}
      <div className="hidden lg:flex items-center justify-between px-4 min-w-0">
        <div className="flex items-center gap-4 min-w-0 flex-1 overflow-hidden">
          <BackButton />

          {/* Pin/Unpin Toggle */}
          <Button
            onClick={() => {
              pinToggleHandler?.();
            }}
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white flex-shrink-0"
            title={isPinned ? "Unpin header" : "Pin header"}
          >
            {isPinned ? (
              <Pin className="w-4 h-4" />
            ) : (
              <PinOff className="w-4 h-4" />
            )}
          </Button>

          <h1 className="text-xl font-bold text-gray-900 dark:text-white whitespace-nowrap flex-shrink-0">
            {title}
          </h1>
          {breadcrumbs.length > 0 && (
            <>
              <div className="w-px h-5 bg-gray-300 dark:bg-zinc-700 flex-shrink-0" />
              <div className="min-w-0 overflow-hidden">
                <Breadcrumbs />
              </div>
            </>
          )}
        </div>
        <div className="flex items-center gap-4 flex-shrink-0 ml-4">
          {filterPanel && (
            <Button
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              variant="outline"
              size="sm"
              className="flex items-center justify-center"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </Button>
          )}
          {onReload && (
            <Button
              onClick={() => {
                void onReload();
              }}
              variant="outline"
              size="icon"
              className="h-8 w-8"
              disabled={isReloading}
              title={reloadTooltip}
              aria-label={reloadTooltip}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isReloading ? "animate-spin" : ""}`}
              />
            </Button>
          )}
          <ActionButtons />
        </div>
      </div>

      {/* Mobile Layout - Stacked */}
      <div className="lg:hidden px-4">
        {/* Title Row with Breadcrumb Menu */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <BackButton compact />

            {/* Pin/Unpin Toggle */}
            <Button
              onClick={() => {
                pinToggleHandler?.();
              }}
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white"
              title={isPinned ? "Unpin header" : "Pin header"}
            >
              {isPinned ? (
                <Pin className="w-3.5 h-3.5" />
              ) : (
                <PinOff className="w-3.5 h-3.5" />
              )}
            </Button>

            <h1 className="min-w-0 text-lg font-bold text-gray-900 dark:text-white">
              {title}
            </h1>
            {/* Breadcrumb Menu */}
            {breadcrumbs.length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center justify-center w-7 h-7 rounded hover:bg-gray-200 dark:hover:bg-zinc-800 text-gray-600 dark:text-zinc-400 transition-colors cursor-pointer">
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-56 bg-white dark:bg-black border-gray-300 dark:border-zinc-800"
                >
                  {breadcrumbs.map((item, index) => {
                    const isLast = index === breadcrumbs.length - 1;
                    return (
                      <DropdownMenuItem
                        key={index}
                        onClick={item.onClick}
                        disabled={isLast}
                        className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 text-sm cursor-pointer"
                        style={
                          isLast
                            ? {
                                color: "var(--brand-primary)",
                                fontWeight: "500",
                              }
                            : undefined
                        }
                      >
                        {item.label}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
          <div className="ml-auto flex items-center gap-2">
            {filterPanel && (
              <Button
                onClick={() => setIsFilterOpen(!isFilterOpen)}
                variant="outline"
                size="sm"
                className="flex items-center justify-center h-8 w-8 p-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </Button>
            )}
            {onReload && (
              <Button
                onClick={() => {
                  void onReload();
                }}
                variant="outline"
                size="icon"
                className="h-8 w-8"
                disabled={isReloading}
                title={reloadTooltip}
                aria-label={reloadTooltip}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isReloading ? "animate-spin" : ""}`}
                />
              </Button>
            )}
            <ActionButtons />
          </div>
        </div>
      </div>

      {/* Filter Panel */}
      {filterPanel && isFilterOpen && (
        <div className="mt-4 px-4">{filterPanel}</div>
      )}
    </div>
  );
}



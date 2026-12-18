"use client";

import {
  ChevronRight,
  MoreHorizontal,
  SlidersHorizontal,
  Pin,
  PinOff,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useState } from "react";
import { cn } from "@/components/ui/utils";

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
  iconOnly?: boolean;
  tooltip?: string;
}

interface PageHeaderProps {
  title: string;
  breadcrumbs?: BreadcrumbItem[];
  actions?: ActionButton[] | React.ReactNode;
  maxVisibleBreadcrumbs?: number;
  layout?: "breadcrumb-left" | "default";
  filterPanel?: React.ReactNode;
  filterTooltip?: string;
  isPinned?: boolean;
  onPinToggle?: () => void;
  description?: string;
}

export function PageHeader({
  title,
  breadcrumbs = [],
  actions = [],
  maxVisibleBreadcrumbs = 4,
  filterPanel,
  filterTooltip = "Filters",
  isPinned = true,
  onPinToggle,
}: PageHeaderProps) {
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  // Render Actions Helper
  const renderActions = (isMobile: boolean) => {
    if (!Array.isArray(actions)) {
      return actions;
    }

    if (actions.length === 0) return null;

    if (!isMobile) {
      return (
        <div className="hidden md:flex items-center gap-4">
          {actions.map((action, index) => {
            const Icon = action.icon;
            const isPrimary = action.variant === "primary";
            const showIconOnly = Boolean(action.iconOnly && Icon);

            if (showIconOnly && Icon) {
              return (
                <Tooltip key={index}>
                  <TooltipTrigger asChild>
                    <Button
                      onClick={action.onClick}
                      variant={
                        action.variant === "primary"
                          ? "default"
                          : action.variant || "ghost"
                      }
                      size="icon"
                      disabled={action.disabled}
                      className="h-8 w-8"
                      aria-label={action.tooltip || action.label}
                    >
                      <Icon className="w-4 h-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{action.tooltip || action.label}</TooltipContent>
                </Tooltip>
              );
            }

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
                className={cn(
                  "flex items-center justify-center uppercase text-[11px] font-mono tracking-wide rounded-sm",
                  isPrimary && "bg-primary hover:bg-primary-hover text-white",
                )}
              >
                {Icon && <Icon className="w-3.5 h-3.5" />}
                <span className="leading-none">{action.label}</span>
              </Button>
            );
          })}
        </div>
      );
    }

    const primaryAction = actions.find((a) => a.variant === "primary");
    const otherActions = actions.filter((a) => a.variant !== "primary");

    return (
      <div className="md:hidden flex items-center gap-2">
        {primaryAction && (
          <Button
            onClick={primaryAction.onClick}
            variant="default"
            size="sm"
            disabled={primaryAction.disabled}
            className="flex items-center justify-center uppercase text-[11px] font-mono rounded-sm bg-primary hover:bg-primary-hover text-white"
          >
            {primaryAction.icon && (
              <primaryAction.icon className="w-3.5 h-3.5" />
            )}
            <span className="leading-none">{primaryAction.label}</span>
          </Button>
        )}

        {otherActions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="flex items-center justify-center w-8 h-8 rounded hover:bg-gray-200 dark:hover:bg-zinc-800 text-gray-600 dark:text-zinc-400 transition-colors">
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
                    className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 text-sm flex items-center gap-2"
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

  // Render Breadcrumbs Helper
  const renderBreadcrumbs = () => {
    if (breadcrumbs.length === 0) return null;

    const shouldCollapse = breadcrumbs.length > maxVisibleBreadcrumbs;

    if (!shouldCollapse) {
      return (
        <div className="flex items-center gap-1.5">
          {breadcrumbs.map((item, index) => {
            const isLast = index === breadcrumbs.length - 1;

            return (
              <div key={index} className="flex items-center gap-1.5">
                {index > 0 && (
                  <ChevronRight className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400" />
                )}
                {isLast ? (
                  <span className="text-[11px] uppercase font-mono text-stone-900 dark:text-white">
                    {item.label}
                  </span>
                ) : (
                  <button
                    onClick={item.onClick}
                    className="text-[11px] uppercase font-mono text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white px-1.5 py-0.5 rounded-sm hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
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

    const firstItem = breadcrumbs[0];
    const lastTwoItems = breadcrumbs.slice(-2);
    const hiddenItems = breadcrumbs.slice(1, -2);

    return (
      <div className="flex items-center gap-1.5">
        <button
          onClick={firstItem.onClick}
          className="text-[11px] uppercase font-mono text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white px-1.5 py-0.5 rounded-sm hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
        >
          {firstItem.label}
        </button>

        {hiddenItems.length > 0 && (
          <>
            <ChevronRight className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center justify-center w-7 h-7 rounded hover:bg-gray-200 dark:hover:bg-zinc-800 text-gray-600 dark:text-zinc-400 transition-colors">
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
                    className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 text-sm"
                  >
                    {item.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}

        {lastTwoItems.map((item, index) => {
          const isLast = index === lastTwoItems.length - 1;

          return (
            <div key={index} className="flex items-center gap-1.5">
              <ChevronRight className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400" />
              {isLast ? (
                <span className="text-[11px] uppercase font-mono text-stone-900 dark:text-white">
                  {item.label}
                </span>
              ) : (
                <button
                  onClick={item.onClick}
                  className="text-[11px] uppercase font-mono text-stone-500 dark:text-zinc-400 hover:text-stone-900 dark:hover:text-white px-1.5 py-0.5 rounded-sm hover:bg-stone-100 dark:hover:bg-zinc-800 transition-colors"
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

  return (
    <div
      className={`${isPinned ? "sticky top-0 border-b border-stone-200 dark:border-white/10" : "relative"} z-10 bg-white/90 dark:bg-black/90 backdrop-blur py-4`}
    >
      {/* Desktop Layout */}
      <div className="hidden md:flex items-center justify-between px-4">
        <div className="flex items-center gap-4">
          {/* Pin/Unpin Toggle */}
          <Button
            onClick={() => {
              if (onPinToggle) {
                onPinToggle();
              }
            }}
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white"
            title={isPinned ? "Unpin header" : "Pin header"}
          >
            {isPinned ? (
              <Pin className="w-4 h-4" />
            ) : (
              <PinOff className="w-4 h-4" />
            )}
          </Button>

          <h1 className="font-display text-xl font-medium tracking-tight text-stone-900 dark:text-white">
            {title}
          </h1>
          {breadcrumbs.length > 0 && (
            <>
              <div className="w-px h-5 bg-gray-300 dark:bg-zinc-700" />
              {renderBreadcrumbs()}
            </>
          )}
        </div>
        <div className="flex items-center gap-4">
          {filterPanel && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  onClick={() => setIsFilterOpen(!isFilterOpen)}
                  variant="outline"
                  size="sm"
                  className="flex items-center justify-center"
                  aria-label={filterTooltip}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{filterTooltip}</TooltipContent>
            </Tooltip>
          )}
          {renderActions(false)}
        </div>
      </div>

      {/* Mobile Layout - Stacked */}
      <div className="md:hidden px-4">
        {/* Title Row with Breadcrumb Menu */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {/* Pin/Unpin Toggle */}
            <Button
              onClick={() => {
                if (onPinToggle) {
                  onPinToggle();
                }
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

            <h1 className="font-display text-lg font-medium tracking-tight text-stone-900 dark:text-white">
              {title}
            </h1>
            {/* Breadcrumb Menu */}
            {breadcrumbs.length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center justify-center w-7 h-7 rounded hover:bg-gray-200 dark:hover:bg-zinc-800 text-gray-600 dark:text-zinc-400 transition-colors">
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
                        className="text-gray-900 dark:text-white hover:bg-gray-200 dark:hover:bg-zinc-800 text-sm"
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
          <div className="flex items-center gap-2">
            {filterPanel && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    onClick={() => setIsFilterOpen(!isFilterOpen)}
                    variant="outline"
                    size="sm"
                    className="flex items-center justify-center h-8 w-8 p-0"
                    aria-label={filterTooltip}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{filterTooltip}</TooltipContent>
              </Tooltip>
            )}
            {renderActions(true)}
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

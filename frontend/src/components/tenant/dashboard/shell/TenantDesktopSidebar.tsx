"use client";

import { ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { topBarSubmenuSections } from "./top-bar-module-fit";

/**
 * The desktop sidebar of the tenant (EMR) dashboard (lg and up).
 *
 * Mirrors the admin shell sidebar: 240px, collapsing to a 64px icon rail with
 * tooltips; mono eyebrow, sliding hover highlight and an accent bar on the
 * open item (`.ts-nav`, see styles/tenant-shell.css). It draws only what it is
 * given - the modules and each module's tabs are already filtered by the
 * layout's permission, plan, sub-clinic and menu-visibility rules.
 */

type SidebarModule = {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
};
type SidebarTab = {
  id: string;
  label: string;
  group?: string;
  externalApp?: unknown;
};
type SidebarSubmenu<Tab extends SidebarTab> = {
  tabs: Tab[];
  groups: { id: string; label: string }[];
};

const ITEM_BASE =
  "ts-nav w-full flex items-center gap-2.5 text-left text-[13px] cursor-pointer";

export function TenantDesktopSidebar<
  M extends SidebarModule,
  Tab extends SidebarTab = SidebarTab,
>({
  modules,
  activeModuleId,
  activeTabId,
  submenus,
  expanded,
  onToggle,
  onSelectModule,
  onSelectTab,
}: {
  modules: M[];
  /** The open module, or null on pages outside the modules. */
  activeModuleId: string | null;
  activeTabId: string | null;
  submenus: Record<string, SidebarSubmenu<Tab>>;
  expanded: boolean;
  onToggle: () => void;
  onSelectModule: (module: M) => void;
  onSelectTab: (module: M, tab: Tab) => void;
}) {
  return (
    <aside
      aria-label="Sidebar"
      data-expanded={expanded}
      className={`hidden lg:flex flex-col flex-shrink-0 h-full border-r border-stone-200 bg-white transition-[width] duration-200 ease-out ${
        expanded ? "w-60" : "w-16"
      }`}
    >
      <nav
        aria-label="Modules"
        className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-3"
      >
        {expanded && (
          <div className="px-2.5 pb-2 font-mono text-[10px] uppercase tracking-[0.08em] text-stone-500">
            Modules
          </div>
        )}
        <ul className="space-y-0.5">
          {modules.map((module) => {
            const Icon = module.icon;
            const isActive = module.id === activeModuleId;
            const submenu = submenus[module.id];
            const showSub =
              expanded && isActive && !!submenu && submenu.tabs.length > 1;
            const button = (
              <button
                type="button"
                onClick={() => onSelectModule(module)}
                aria-current={isActive && !showSub ? "page" : undefined}
                aria-expanded={showSub ? true : undefined}
                aria-label={module.label}
                className={`${ITEM_BASE} h-9 ${
                  expanded ? "px-2.5" : "justify-center"
                } ${isActive ? "font-semibold" : "text-stone-500 hover:text-stone-900"}`}
                style={isActive ? { color: "var(--brand-primary)" } : undefined}
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                {expanded && <span className="truncate">{module.label}</span>}
              </button>
            );
            return (
              <li key={module.id}>
                {expanded ? (
                  button
                ) : (
                  <Tooltip>
                    <TooltipTrigger asChild>{button}</TooltipTrigger>
                    <TooltipContent side="right">{module.label}</TooltipContent>
                  </Tooltip>
                )}
                {showSub && (
                  <div
                    aria-label={`${module.label} pages`}
                    className="ml-4 mt-0.5 mb-1.5 pl-2 border-l border-stone-200"
                  >
                    {topBarSubmenuSections(submenu.tabs, submenu.groups).map(
                      (section) => (
                        <div key={section.id} className="mb-1">
                          {section.label && (
                            <div className="px-2.5 pt-2 pb-1 font-mono text-[10px] uppercase tracking-[0.08em] text-stone-500">
                              {section.label}
                            </div>
                          )}
                          {section.tabs.map((tab) => {
                            const isTabActive = tab.id === activeTabId;
                            return (
                              <button
                                key={`${module.id}-${tab.id}`}
                                type="button"
                                onClick={() => onSelectTab(module, tab)}
                                aria-current={isTabActive ? "page" : undefined}
                                className={`${ITEM_BASE} h-8 px-2.5 ${
                                  isTabActive
                                    ? "font-semibold"
                                    : "text-stone-500 hover:text-stone-900"
                                }`}
                                style={
                                  isTabActive
                                    ? { color: "var(--brand-primary)" }
                                    : undefined
                                }
                              >
                                <span className="truncate">{tab.label}</span>
                                {Boolean(tab.externalApp) && (
                                  <>
                                    <ExternalLink
                                      className="w-3 h-3 flex-shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span className="sr-only">
                                      {" "}
                                      (opens in a new tab)
                                    </span>
                                  </>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ),
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="flex-shrink-0 border-t border-stone-200 p-2">
        <button
          type="button"
          onClick={onToggle}
          aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
          aria-expanded={expanded}
          className={`ts-nav w-full h-9 flex items-center gap-2.5 text-[13px] text-stone-500 hover:text-stone-900 cursor-pointer ${
            expanded ? "px-2.5" : "justify-center"
          }`}
        >
          {expanded ? (
            <>
              <ChevronLeft className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
              <span>Collapse</span>
            </>
          ) : (
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          )}
        </button>
      </div>
    </aside>
  );
}

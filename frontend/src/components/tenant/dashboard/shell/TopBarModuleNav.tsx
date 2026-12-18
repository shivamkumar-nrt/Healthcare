"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, ExternalLink } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import {
  fitTopBarModules,
  hasTopBarSubmenu,
  shortModuleLabel,
  topBarSubmenuSections,
  type TopBarModuleFit,
} from "./top-bar-module-fit";

/**
 * The modules in the top bar, by name, always on one line (12-11-2026).
 *
 * The row measures itself: full names when they fit, short names
 * ("Lab & Diagnostics" -> "Lab") when they do not, and when even those do not
 * fit, the rest go into a "More" menu. It never wraps or scrolls. The open
 * module is always on the bar. Phones use the drawer instead (`hidden lg:flex`).
 *
 * Submenus on hover (18-11-2026): every module stays on the bar on every page,
 * and a module's tabs open in a dropdown when it is hovered. Choosing a tab
 * opens its page. Only the open module is lit on the bar; its open tab is lit
 * inside the dropdown. Modules in "More" carry the same tabs as a submenu.
 */

type TopBarModule = { id: string; label: string };
type TopBarTab = { id: string; label: string; group?: string; externalApp?: unknown };
type TopBarGroup = { id: string; label: string };

export type TopBarSubmenu<Tab extends TopBarTab> = {
  tabs: Tab[];
  /** Declared groups that still have tabs; empty for an ungrouped module. */
  groups: TopBarGroup[];
};

// Matches `gap-0.5` on the row.
const ROW_GAP = 2;
// Hover intent: open quickly, close slowly enough to cross into the menu.
const OPEN_DELAY = 80;
const CLOSE_DELAY = 150;
// Ungrouped menus longer than this split into two columns.
const SINGLE_COLUMN_MAX = 10;

const ITEM_CLASS =
  "h-9 px-2.5 flex-shrink-0 flex items-center justify-center gap-1 rounded-md text-sm font-medium whitespace-nowrap transition-colors cursor-pointer";
const IDLE_CLASS =
  "text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-zinc-200 hover:bg-gray-200 dark:hover:bg-zinc-800";
const ACTIVE_STYLE = {
  backgroundColor: "color-mix(in srgb, var(--brand-primary) 20%, transparent)",
  color: "var(--brand-primary)",
};
const SUBMENU_ITEM_CLASS =
  "w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-sm text-left whitespace-nowrap transition-colors cursor-pointer";
const SUBMENU_IDLE_CLASS =
  "text-gray-700 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 hover:text-gray-900 dark:hover:text-white";
// The open tab inside the dropdown: same tint as the open module on the bar.
const SUBMENU_ACTIVE_STYLE = { ...ACTIVE_STYLE, fontWeight: 600 };

function TabLabel({ tab }: { tab: TopBarTab }) {
  return (
    <>
      {tab.label}
      {Boolean(tab.externalApp) && (
        <>
          <ExternalLink className="w-3 h-3" aria-hidden="true" />
          {/* The icon is decorative; this is the only cue a screen reader
              gets that the tab leaves the app. */}
          <span className="sr-only"> (opens in a new tab)</span>
        </>
      )}
    </>
  );
}

/** A module's submenu is worth drawing only when it offers a choice. */
function hasSubmenu<Tab extends TopBarTab>(
  submenu: TopBarSubmenu<Tab> | undefined,
): submenu is TopBarSubmenu<Tab> {
  return hasTopBarSubmenu(submenu?.tabs);
}

const submenuSections = <Tab extends TopBarTab>(submenu: TopBarSubmenu<Tab>) =>
  topBarSubmenuSections(submenu.tabs, submenu.groups);

export function TopBarModuleNav<
  T extends TopBarModule,
  Tab extends TopBarTab = TopBarTab,
>({
  modules,
  activeModuleId,
  onSelect,
  submenus,
  activeTabId,
  onSelectTab,
}: {
  modules: T[];
  /** The open module, or null on pages outside the modules. */
  activeModuleId: string | null;
  onSelect: (module: T) => void;
  /** Each module's tabs, keyed by module id, shown on hover. */
  submenus?: Record<string, TopBarSubmenu<Tab>>;
  /** The open tab of the open module. */
  activeTabId?: string | null;
  onSelectTab?: (module: T, tab: Tab) => void;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<TopBarModuleFit>({
    mode: "full",
    visible: modules.map((_, index) => index),
  });
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const activeIndex = modules.findIndex(
    (module) => module.id === activeModuleId,
  );
  const modulesKey = modules.map((module) => module.id).join("|");

  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;

    const widthsOf = (group: string) =>
      Array.from(
        measure.querySelectorAll<HTMLElement>(`[data-measure="${group}"]`),
      ).map((element) => element.offsetWidth);

    const update = () => {
      const moreWidth =
        measure.querySelector<HTMLElement>('[data-measure="more"]')
          ?.offsetWidth ?? 0;

      const next = fitTopBarModules({
        available: row.clientWidth,
        fullWidths: widthsOf("full"),
        shortWidths: widthsOf("short"),
        gap: ROW_GAP,
        moreWidth,
        activeIndex,
      });
      setFit((previous) =>
        previous.mode === next.mode &&
        previous.visible.join() === next.visible.join()
          ? previous
          : next,
      );
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(row);
    // Web fonts load after first paint and change every width.
    void document.fonts?.ready.then(update);
    return () => observer.disconnect();
  }, [modulesKey, activeIndex]);

  const labelOf = (module: T) =>
    fit.mode === "full" ? module.label : shortModuleLabel(module.label);
  const visibleSet = new Set(fit.visible);
  const overflow = modules.filter((_, index) => !visibleSet.has(index));

  const isTabActive = (module: T, tab: Tab) =>
    module.id === activeModuleId && tab.id === activeTabId;

  const selectTab = (module: T, tab: Tab) => {
    setOpenMenuId(null);
    if (onSelectTab) {
      onSelectTab(module, tab);
    } else {
      onSelect(module);
    }
  };

  const renderSubmenu = (module: T, submenu: TopBarSubmenu<Tab>) => {
    const sections = submenuSections(submenu);
    const grouped = submenu.groups.length > 0;
    const twoColumns = !grouped && submenu.tabs.length > SINGLE_COLUMN_MAX;
    return (
      <div
        aria-label={`${module.label} pages`}
        className={grouped ? "flex items-start gap-3" : undefined}
      >
        {sections.map((section) => (
          <div key={section.id} className="min-w-40">
            {section.label && (
              <div className="px-2.5 pt-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                {section.label}
              </div>
            )}
            <div className={twoColumns ? "grid grid-cols-2 gap-x-2" : undefined}>
              {section.tabs.map((tab) => {
                const isActive = isTabActive(module, tab);
                return (
                  <button
                    key={`submenu-${module.id}-${tab.id}`}
                    type="button"
                    onClick={() => selectTab(module, tab)}
                    aria-current={isActive ? "page" : undefined}
                    className={`${SUBMENU_ITEM_CLASS} ${isActive ? "" : SUBMENU_IDLE_CLASS}`}
                    style={isActive ? SUBMENU_ACTIVE_STYLE : undefined}
                  >
                    <TabLabel tab={tab} />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <nav
      aria-label="Modules"
      className="hidden lg:flex relative flex-1 min-w-0 h-full items-center pl-2 border-l border-gray-300 dark:border-zinc-800 overflow-hidden"
    >
      <div ref={rowRef} className="flex flex-1 min-w-0 items-center gap-0.5">
        {modules.map((module, index) => {
          if (!visibleSet.has(index)) return null;
          const isModuleActive = module.id === activeModuleId;
          const submenu = submenus?.[module.id];
          const isMenuOpen = openMenuId === module.id;
          const button = (
            <button
              key={module.id}
              type="button"
              onClick={() => {
                setOpenMenuId(null);
                onSelect(module);
              }}
              title={fit.mode === "full" ? undefined : module.label}
              // Short names ("Lab") still announce the full module name.
              aria-label={module.label}
              aria-current={isModuleActive ? "page" : undefined}
              aria-expanded={hasSubmenu(submenu) ? isMenuOpen : undefined}
              className={`${ITEM_CLASS} ${isModuleActive ? "" : IDLE_CLASS} ${
                isMenuOpen && !isModuleActive
                  ? "bg-gray-200 dark:bg-zinc-800 text-gray-900 dark:text-zinc-200"
                  : ""
              }`}
              style={isModuleActive ? ACTIVE_STYLE : undefined}
            >
              {labelOf(module)}
            </button>
          );

          if (!hasSubmenu(submenu)) return button;

          return (
            <HoverCard
              key={module.id}
              open={isMenuOpen}
              onOpenChange={(open) =>
                setOpenMenuId((current) =>
                  open ? module.id : current === module.id ? null : current,
                )
              }
              openDelay={OPEN_DELAY}
              closeDelay={CLOSE_DELAY}
            >
              <HoverCardTrigger asChild>{button}</HoverCardTrigger>
              <HoverCardContent
                align="start"
                sideOffset={6}
                className="w-auto max-w-[90vw] max-h-[70vh] overflow-y-auto p-1.5"
              >
                {renderSubmenu(module, submenu)}
              </HoverCardContent>
            </HoverCard>
          );
        })}

        {overflow.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={`${ITEM_CLASS} ${IDLE_CLASS}`}>
                More
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-48">
              {overflow.map((module) => {
                const submenu = submenus?.[module.id];
                if (!hasSubmenu(submenu)) {
                  return (
                    <DropdownMenuItem
                      key={module.id}
                      onClick={() => onSelect(module)}
                      className="cursor-pointer"
                    >
                      {module.label}
                    </DropdownMenuItem>
                  );
                }
                return (
                  <DropdownMenuSub key={module.id}>
                    <DropdownMenuSubTrigger className="cursor-pointer">
                      {module.label}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="min-w-48 max-h-[70vh] overflow-y-auto">
                      {submenuSections(submenu).map((section) => (
                        <div key={section.id}>
                          {section.label && (
                            <DropdownMenuLabel className="text-xs text-gray-500 dark:text-zinc-500">
                              {section.label}
                            </DropdownMenuLabel>
                          )}
                          {section.tabs.map((tab) => (
                            <DropdownMenuItem
                              key={`more-${module.id}-${tab.id}`}
                              onClick={() => selectTab(module, tab)}
                              className="cursor-pointer"
                            >
                              <TabLabel tab={tab} />
                            </DropdownMenuItem>
                          ))}
                        </div>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Off-screen copy of every label, full and short, so the row can be
          sized without first drawing it the wrong way. */}
      <div
        ref={measureRef}
        aria-hidden="true"
        className="absolute left-0 top-0 flex invisible pointer-events-none"
      >
        {modules.map((module) => (
          <span key={`full-${module.id}`} data-measure="full" className={ITEM_CLASS}>
            {module.label}
          </span>
        ))}
        {modules.map((module) => (
          <span key={`short-${module.id}`} data-measure="short" className={ITEM_CLASS}>
            {shortModuleLabel(module.label)}
          </span>
        ))}
        <span data-measure="more" className={`${ITEM_CLASS} gap-1`}>
          More
          <ChevronDown className="w-3.5 h-3.5" />
        </span>
      </div>
    </nav>
  );
}

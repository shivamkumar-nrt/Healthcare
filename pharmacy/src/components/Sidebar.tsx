'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowDownWideNarrow,
  ArrowLeftRight,
  BarChart2,
  Bell,
  BellRing,
  Boxes,
  FileMinus,
  FileText,
  Filter,
  LayoutDashboard,
  LayoutGrid,
  Receipt,
  RotateCcw,
  Settings,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Stethoscope,
  Truck,
  Undo2,
  Users,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { activeLeafHref, DASHBOARD_LEAF, visibleGroups } from '@/lib/navMenu';
import {
  financialYearLabel,
  resolveSidebar,
  sidebarEntryActive,
  type ResolvedSidebarEntry,
  type ShellIcon,
} from '@/lib/moduleNav';
import LocationSwitcher from './LocationSwitcher';
import MoreShortcutsModal from './MoreShortcutsModal';

const ICONS: Partial<Record<ShellIcon, React.ComponentType<{ className?: string }>>> = {
  'layout-dashboard': LayoutDashboard,
  'shopping-cart': ShoppingCart,
  'rotate-ccw': RotateCcw,
  'file-text': FileText,
  'bell-ring': BellRing,
  'shopping-bag': ShoppingBag,
  undo: Undo2,
  'file-minus': FileMinus,
  'arrow-left-right': ArrowLeftRight,
  sliders: SlidersHorizontal,
  filter: Filter,
  'alert-circle': AlertCircle,
  'arrow-down-wide': ArrowDownWideNarrow,
  users: Users,
  stethoscope: Stethoscope,
  'layout-grid': LayoutGrid,
  truck: Truck,
  receipt: Receipt,
  'bar-chart': BarChart2,
  bell: Bell,
  settings: Settings,
};

/**
 * The sidebar of the 23-11-2026 design: the everyday screens in short
 * sections, and the branch, session year and connection at the foot. Every
 * screen is also in the top bar's modules; this is the quick way in.
 */
export default function Sidebar() {
  const { isSidebarCollapsed } = useRBAC();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  return (
    <aside
      className={`${
        isSidebarCollapsed ? 'w-16' : 'w-56'
      } pharmacy-sidebar fixed left-0 top-14 bottom-0 bg-card border-r border-border flex flex-col z-30 select-none transition-[width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]`}
    >
      {/* `useSearchParams` needs a Suspense boundary in Next 16; the fallback
          is the same menu matched on the path alone. */}
      <Suspense fallback={<SidebarMenu search="" onShortcuts={() => setShortcutsOpen(true)} />}>
        <SidebarMenuFromUrl onShortcuts={() => setShortcutsOpen(true)} />
      </Suspense>

      {!isSidebarCollapsed && <SidebarFoot />}

      <MoreShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </aside>
  );
}

function SidebarMenuFromUrl({ onShortcuts }: { onShortcuts: () => void }) {
  const searchParams = useSearchParams();
  return <SidebarMenu search={searchParams.toString()} onShortcuts={onShortcuts} />;
}

function SidebarMenu({ search, onShortcuts }: { search: string; onShortcuts: () => void }) {
  const pathname = usePathname();
  const { hasAccess, isSidebarCollapsed, stockSupplyMode } = useRBAC();
  const sections = useMemo(
    () => resolveSidebar(visibleGroups(hasAccess, undefined, stockSupplyMode)),
    [hasAccess, stockSupplyMode],
  );
  const activeHref = activeLeafHref(pathname, search);
  const dashboardActive = activeHref === DASHBOARD_LEAF.href;

  const linkClass = (active: boolean) =>
    `group relative flex items-center gap-2.5 rounded-sm text-[13px] ${
      isSidebarCollapsed ? 'justify-center px-2 py-2.5' : 'px-3 py-2'
    } ${active ? 'bg-muted text-foreground font-medium' : 'rd-slide text-muted-foreground hover:text-foreground'}`;

  const renderEntry = (entry: ResolvedSidebarEntry) => {
    const Icon = ICONS[entry.icon] ?? Boxes;
    const active = sidebarEntryActive(entry, activeHref, pathname, search);
    const icon = (
      <>
        {active && (
          <span aria-hidden className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-primary" />
        )}
        <Icon
          strokeWidth={1.75}
          className={`w-4 h-4 shrink-0 transition-colors ${
            active ? 'text-primary-emphasis' : 'text-muted-foreground group-hover:text-foreground'
          }`}
        />
      </>
    );
    const label = !isSidebarCollapsed && <span className="truncate">{entry.label}</span>;
    if (entry.action === 'more-shortcuts') {
      return (
        <button
          key={entry.key}
          type="button"
          onClick={onShortcuts}
          title={isSidebarCollapsed ? entry.label : undefined}
          className={`w-full text-left ${linkClass(false)}`}
        >
          {icon}
          {label}
        </button>
      );
    }
    return (
      <Link
        key={entry.key}
        href={entry.href!}
        aria-current={active ? 'page' : undefined}
        title={isSidebarCollapsed ? entry.label : undefined}
        className={linkClass(active)}
      >
        {icon}
        {label}
      </Link>
    );
  };

  return (
    <nav aria-label="Main menu" className="flex-1 overflow-y-auto overflow-x-hidden py-3 px-2 space-y-0.5 text-xs">
      <Link
        href={DASHBOARD_LEAF.href}
        aria-current={dashboardActive ? 'page' : undefined}
        title={isSidebarCollapsed ? DASHBOARD_LEAF.label : undefined}
        className={linkClass(dashboardActive)}
      >
        {dashboardActive && (
          <span aria-hidden className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-full bg-primary" />
        )}
        <LayoutDashboard
          strokeWidth={1.75}
          className={`w-4 h-4 shrink-0 ${dashboardActive ? 'text-primary-emphasis' : 'text-muted-foreground'}`}
        />
        {!isSidebarCollapsed && <span>{DASHBOARD_LEAF.label}</span>}
      </Link>

      {sections.map((section) => (
        <div key={section.label} className="space-y-0.5">
          {isSidebarCollapsed ? (
            <div className="mx-2 my-2 border-t border-border" />
          ) : (
            <div className="px-3 pt-4 pb-1 text-[10px] uppercase text-muted-foreground">
              {section.label}
            </div>
          )}
          {section.entries.map(renderEntry)}
        </div>
      ))}
    </nav>
  );
}

/** Branch and pharmacy, the financial year, and whether the browser is online. */
function SidebarFoot() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  return (
    <div className="p-3 border-t border-border space-y-2 text-xs">
      <LocationSwitcher />
      <div className="flex justify-between items-center text-[10px] text-muted-foreground font-mono">
        <span>
          Session : <strong className="text-foreground">{financialYearLabel()}</strong>
        </span>
        <span className={`flex items-center gap-1.5 ${online ? 'text-success-emphasis' : 'text-danger-emphasis'}`}>
          <span className="relative flex w-2 h-2">
            {online && <span className="absolute inline-flex h-full w-full rounded-full bg-success opacity-60 animate-ping" />}
            <span className={`relative inline-flex w-2 h-2 rounded-full ${online ? 'bg-success' : 'bg-danger'}`} />
          </span>
          {online ? 'Online' : 'Offline'}
        </span>
      </div>
    </div>
  );
}

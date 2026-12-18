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
  type ShellTint,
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

/** The design's icon tints: the 400 shades, which read on the navy ground. */
const TINTS: Record<ShellTint, string> = {
  emerald: 'text-emerald-400',
  amber: 'text-amber-400',
  violet: 'text-violet-400',
  teal: 'text-teal-400',
  blue: 'text-blue-400',
  rose: 'text-rose-400',
  cyan: 'text-cyan-400',
  indigo: 'text-indigo-400',
  purple: 'text-purple-400',
  slate: 'text-muted-foreground',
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
      } pharmacy-sidebar fixed left-0 top-14 bottom-0 bg-card border-r border-border flex flex-col z-30 select-none transition-all duration-300 ease-in-out`}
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
    `flex items-center gap-2.5 rounded-lg text-xs transition-colors ${
      isSidebarCollapsed ? 'justify-center px-2 py-2' : 'px-3 py-1.5'
    } ${active ? 'bg-primary text-primary-foreground font-bold shadow-sm' : 'font-medium text-foreground hover:bg-muted'}`;

  const renderEntry = (entry: ResolvedSidebarEntry) => {
    const Icon = ICONS[entry.icon] ?? Boxes;
    const active = sidebarEntryActive(entry, activeHref, pathname, search);
    const icon = <Icon className={`w-4 h-4 shrink-0 ${active ? '' : TINTS[entry.tint]}`} />;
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
    <nav aria-label="Main menu" className="flex-1 overflow-y-auto overflow-x-hidden py-3 px-2 space-y-1 text-xs">
      <Link
        href={DASHBOARD_LEAF.href}
        aria-current={dashboardActive ? 'page' : undefined}
        title={isSidebarCollapsed ? DASHBOARD_LEAF.label : undefined}
        className={`${linkClass(dashboardActive)} py-2`}
      >
        <LayoutDashboard className="w-4 h-4 shrink-0" />
        {!isSidebarCollapsed && <span>{DASHBOARD_LEAF.label}</span>}
      </Link>

      {sections.map((section) => (
        <div key={section.label} className="space-y-1">
          {isSidebarCollapsed ? (
            <div className="mx-2 my-2 border-t border-border" />
          ) : (
            <div className="px-3 pt-3 pb-1 text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-mono">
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
    <div className="p-3 bg-muted border-t border-border space-y-2 text-xs">
      <LocationSwitcher />
      <div className="flex justify-between items-center text-[10px] text-muted-foreground font-mono">
        <span>
          Session : <strong className="text-foreground">{financialYearLabel()}</strong>
        </span>
        <span className={`font-bold ${online ? 'text-emerald-400' : 'text-rose-400'}`}>
          {online ? 'Online' : 'Offline'}
        </span>
      </div>
    </div>
  );
}

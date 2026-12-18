'use client';

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  ChevronDown,
  Cross,
  HelpCircle,
  Lock,
  Moon,
  PanelLeft,
  Receipt,
  ShieldCheck,
  Sun,
  Users,
  Wallet,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useTheme } from '@/lib/themeContext';
import { activeLeafHref, visibleGroups } from '@/lib/navMenu';
import { moduleOfHref, resolveModules, type ModuleId, type ResolvedModule, type ShellIcon } from '@/lib/moduleNav';
import { isOutsidePopup } from '@/lib/outsideClick';
import NotificationTray from './NotificationTray';
import GlobalSearch from './GlobalSearch';
import { HoverInfo } from './ui/HoverInfo';
import LocationSwitcher, { useCounterLabel } from './LocationSwitcher';

const MODULE_ICONS: Partial<Record<ShellIcon, React.ComponentType<{ className?: string }>>> = {
  users: Users,
  'arrow-left-right': ArrowLeftRight,
  wallet: Wallet,
  'book-open': BookOpen,
  receipt: Receipt,
  boxes: Boxes,
  'bar-chart': BarChart3,
};

const MODULE_TEXT: Record<ModuleId, string> = {
  masters: 'text-[var(--module-masters)]',
  transactions: 'text-[var(--module-transactions)]',
  accounts: 'text-[var(--module-accounts)]',
  books: 'text-[var(--module-books)]',
  gst: 'text-[var(--module-gst)]',
  stocks: 'text-[var(--module-stocks)]',
  reports: 'text-[var(--module-reports)]',
};

/**
 * The top bar of the 23-11-2026 design: the pharmacy's mark, a colour-coded
 * button per module with every screen of it in a drop-down, then search,
 * alerts and the signed-in user. Full width, over the sidebar.
 */
export default function TwachaTopNav() {
  const pathname = usePathname();
  const { currentUser, activeBranch, logout, hasCounter, usesCounters, toggleSidebar, isSidebarCollapsed } =
    useRBAC();
  const { theme, toggleTheme, identity } = useTheme();
  const counterLabel = useCounterLabel();
  const [logoFailed, setLogoFailed] = useState(false);
  // What the bar shows under the user's name: where bills are being made.
  const locationLine = usesCounters ? (hasCounter ? counterLabel(activeBranch) : 'No pharmacy') : null;

  const [isRoleDropdownOpen, setIsRoleDropdownOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  // The menu belongs to the page it was opened on: moving to another module
  // closes it, as a click outside it or Escape does.
  const [menuPath, setMenuPath] = useState(pathname);
  if (pathname !== menuPath) {
    setMenuPath(pathname);
    setIsRoleDropdownOpen(false);
  }

  useEffect(() => {
    if (!isRoleDropdownOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (isOutsidePopup(event.target as Element, profileMenuRef.current)) setIsRoleDropdownOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsRoleDropdownOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [isRoleDropdownOpen]);

  const roleLabel = useMemo(() => (currentUser?.role ?? '').replace(/_/g, ' ') || 'STAFF', [currentUser]);

  return (
    <header className="pharmacy-topbar h-14 fixed top-0 inset-x-0 bg-card/85 backdrop-blur-md border-b border-border flex items-center justify-between gap-3 px-3 z-40 select-none">
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={toggleSidebar}
          title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="p-1.5 rounded-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <Link href="/" className="flex items-center gap-2 pr-1 shrink-0" title={identity.appName}>
          <span className="w-8 h-8 rounded-sm bg-brand-secondary flex items-center justify-center overflow-hidden">
            {identity.logoUrl && !logoFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={identity.logoUrl}
                alt=""
                className="w-full h-full object-contain bg-white"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <Cross className="w-5 h-5 text-white stroke-[2.5]" />
            )}
          </span>
          <span className="hidden sm:block leading-none max-w-44 border-l border-border pl-2.5">
            <span className="block font-display font-medium text-sm text-foreground truncate">
              {identity.appName}
            </span>
            <span className="block text-[10px] uppercase text-muted-foreground mt-1">Pharmacy</span>
          </span>
        </Link>

        <div className="h-6 w-px bg-border hidden lg:block shrink-0" />

        <Suspense fallback={<ModuleBar search="" />}>
          <ModuleBarFromUrl />
        </Suspense>
      </div>

      <div className="flex items-center justify-end gap-3 flex-1 min-w-0">
        <GlobalSearch />

        <button
          type="button"
          onClick={toggleTheme}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          className="p-2 rounded-sm border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <NotificationTray />

        {/* Signed-in user */}
        <div className="relative" ref={profileMenuRef}>
          <button
            onClick={() => setIsRoleDropdownOpen(!isRoleDropdownOpen)}
            className="flex items-center gap-2 pl-3 border-l border-border hover:opacity-90 transition-all text-left"
          >
            <div className="w-7 h-7 rounded-full bg-muted text-brand-secondary flex items-center justify-center font-bold text-xs">
              {currentUser?.avatarText ?? '··'}
            </div>
            <div className="hidden 2xl:block max-w-48">
              <div className="text-xs font-bold text-foreground leading-tight flex items-center gap-1">
                <span className="truncate">{currentUser?.name ?? 'Signed out'}</span>
                <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" />
              </div>
              <div className="text-[10px] text-muted-foreground truncate" title={locationLine ?? roleLabel}>
                {locationLine ?? roleLabel}
              </div>
            </div>
          </button>

          {isRoleDropdownOpen && (
            <div className="pharmacy-popup absolute right-0 top-11 w-80 bg-card border border-border rounded-sm shadow-2xl p-2.5 z-50">
              <div className="px-3 py-2 border-b border-border">
                <div className="flex items-center justify-between">
                  <div className="text-[11px] uppercase text-muted-foreground">Active session</div>
                  <HoverInfo
                    width={260}
                    className="no-underline"
                    content={
                      <p className="leading-relaxed text-muted-foreground">
                        Your pharmacy rights come from your Klinivate role. To work as somebody else, sign out and sign
                        in as them - the counter records who dispensed each bill.
                      </p>
                    }
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-muted-foreground" aria-label="About your access" />
                  </HoverInfo>
                </div>
                <div className="mt-1.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {/* A user with no name on file is shown by e-mail: once, not twice. */}
                    <div className="truncate text-xs font-bold text-primary-emphasis">{currentUser?.name}</div>
                    {currentUser?.email && currentUser.email !== currentUser.name && (
                      <div className="truncate text-[11px] text-muted-foreground mt-0.5">{currentUser.email}</div>
                    )}
                  </div>
                  <span className="shrink-0 px-2 py-0.5 text-[11px] font-black rounded-sm border bg-muted text-foreground border-border">
                    {roleLabel}
                  </span>
                </div>
              </div>

              {/* Where this session works. */}
              <div className="px-3 py-3 border-b border-border">
                <LocationSwitcher />
              </div>

              <div className="px-1 pt-1.5">
                <div className="text-[11px] uppercase text-muted-foreground px-2 py-1">Quick actions</div>

                <Link
                  href="/settings"
                  onClick={() => setIsRoleDropdownOpen(false)}
                  className="w-full px-3 py-2 rounded-sm flex items-center gap-2.5 text-xs text-foreground hover:bg-muted transition-all font-medium"
                >
                  <ShieldCheck className="w-4 h-4 text-info-emphasis" />
                  <span>Pharmacy settings &amp; access</span>
                </Link>

                <button
                  onClick={() => {
                    toggleTheme();
                    setIsRoleDropdownOpen(false);
                  }}
                  className="w-full px-3 py-2 rounded-sm flex items-center justify-between text-xs text-warning-emphasis hover:bg-muted transition-all font-bold text-left"
                >
                  <div className="flex items-center gap-2.5">
                    {theme === 'dark' ? (
                      <Sun className="w-4 h-4 text-warning-emphasis" />
                    ) : (
                      <Moon className="w-4 h-4 text-info-emphasis" />
                    )}
                    <span>Switch to {theme === 'dark' ? 'light' : 'dark'} mode</span>
                  </div>
                  <span className="text-[11px] px-1.5 py-0.2 rounded-sm bg-muted text-primary-emphasis border border-border tabular-nums">
                    {theme}
                  </span>
                </button>

                <button
                  onClick={() => {
                    setIsRoleDropdownOpen(false);
                    void logout();
                  }}
                  className="w-full px-3 py-2 rounded-sm flex items-center gap-2.5 text-xs text-danger-emphasis hover:bg-danger/10 transition-all font-medium text-left"
                >
                  <Lock className="w-4 h-4 text-danger-emphasis" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

function ModuleBarFromUrl() {
  const searchParams = useSearchParams();
  return <ModuleBar search={searchParams.toString()} />;
}

/** The colour-coded module buttons; the one holding the open page is underlined. */
function ModuleBar({ search }: { search: string }) {
  const pathname = usePathname();
  const { hasAccess, stockSupplyMode } = useRBAC();
  const modules = useMemo(
    () => resolveModules(visibleGroups(hasAccess, undefined, stockSupplyMode)),
    [hasAccess, stockSupplyMode],
  );
  const activeHref = activeLeafHref(pathname, search);
  const activeModule = moduleOfHref(activeHref, modules);

  return (
    <nav aria-label="Modules" className="hidden md:flex items-center gap-0.5 text-xs min-w-0">
      {modules.map((module) => (
        <ModuleButton
          key={module.id}
          module={module}
          active={module.id === activeModule}
          activeHref={activeHref}
          pathname={pathname}
        />
      ))}
    </nav>
  );
}

function ModuleButton({
  module,
  active,
  activeHref,
  pathname,
}: {
  module: ResolvedModule;
  active: boolean;
  activeHref: string | null;
  pathname: string;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const Icon = MODULE_ICONS[module.icon] ?? Boxes;
  const columns = module.sections.length;

  // Opening another page closes the drop-down it was picked from.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (isOutsidePopup(event.target as Element, boxRef.current)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div
      ref={boxRef}
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={module.label}
        style={active ? { boxShadow: `inset 0 -2px 0 0 var(--module-${module.id})` } : undefined}
        className={`px-2.5 xl:px-3 py-1.5 text-[13px] rounded-sm flex items-center gap-1.5 transition-colors hover:bg-muted ${
          active ? 'text-foreground font-medium' : 'text-muted-foreground hover:text-foreground font-normal'
        }`}
      >
        <Icon className={`w-3.5 h-3.5 shrink-0 ${MODULE_TEXT[module.id]}`} />
        <span className="hidden xl:inline whitespace-nowrap">{module.label}</span>
        <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
      </button>

      {open && (
        // The top padding bridges the gap to the button, so the pointer can
        // travel down without the menu closing under it.
        <div className="absolute left-0 top-full pt-1 z-50">
          <div
            role="menu"
            className={`pharmacy-popup bg-card border border-border rounded-sm shadow-xl py-2 text-xs grid gap-x-2 ${
              columns >= 3 ? 'grid-cols-3 w-[38rem]' : columns === 2 ? 'grid-cols-2 w-[26rem]' : 'grid-cols-1 w-56'
            } max-w-[calc(100vw-2rem)] max-h-[75vh] overflow-y-auto`}
          >
            {module.sections.map((section) => (
              <div key={section.label} className="px-1.5 pb-1.5">
                {columns > 1 && (
                  <div
                    className={`px-2 pt-1 pb-1 text-[10px] uppercase ${MODULE_TEXT[module.id]}`}
                  >
                    {section.label}
                  </div>
                )}
                {section.items.map((leaf) => {
                  const isActive = leaf.href === activeHref;
                  return (
                    <Link
                      key={leaf.href}
                      href={leaf.href}
                      role="menuitem"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => setOpen(false)}
                      className={`block px-2 py-1.5 rounded-sm truncate transition-colors ${
                        isActive ? `bg-muted font-medium ${MODULE_TEXT[module.id]}` : 'text-foreground hover:bg-muted'
                      }`}
                    >
                      {leaf.label}
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

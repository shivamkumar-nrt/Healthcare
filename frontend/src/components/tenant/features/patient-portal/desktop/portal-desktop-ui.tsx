"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  FileText,
  FolderHeart,
  PhoneCall,
  Sparkles,
  LayoutList,
  MessageCircle,
  Pill,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
} from "lucide-react";
import { getDefaultClassNames } from "react-day-picker";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  buildPortalHeaderChips,
  buildPortalIdentityMeta,
  resolveGreeting,
} from "@/components/tenant/features/patient-portal/patient-home.helpers";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { usePatientStorefront } from "@/components/tenant/features/patient-portal/use-patient-storefront";
import { portalSlotState } from "@/components/tenant/features/patient-portal/patient-book.helpers";
import {
  PortalJourneyPanel,
  PortalSideRail,
} from "@/components/tenant/features/patient-portal/desktop/portal-rail";
import {
  formatUnreadBadge,
  useLiveChatUnreadCount,
} from "@/hooks/useLiveChatUnreadCount";


/**
 * The portal's one row of chips. Home is the single screen: every chip is a
 * view of it - the first five filter its register, EMR and Messages open in
 * its right-hand column - so the URL and the layout stay put. The separate
 * Appointments / Invoices / Records chips are gone: they repeated
 * Consultations, Payments and Reports.
 */
export const PORTAL_VIEWS = [
  { id: "all", label: "All", icon: LayoutList },
  { id: "consultation", label: "Consultations", icon: CalendarDays },
  { id: "prescription", label: "Prescriptions", icon: Pill },
  { id: "report", label: "Reports", icon: FolderHeart },
  { id: "document", label: "Documents", icon: FileText },
  // From the clinic's own register (its Patient Detail).
  { id: "procedure", label: "Procedures", icon: Sparkles },
  { id: "communication", label: "Communication", icon: PhoneCall },
  { id: "payment", label: "Payments", icon: Receipt },
  { id: "emr", label: "EMR", icon: Activity },
  { id: "messages", label: "Messages", icon: MessageCircle },
] as const;

export type PortalViewId = (typeof PORTAL_VIEWS)[number]["id"];

export function isPortalViewId(value: unknown): value is PortalViewId {
  return PORTAL_VIEWS.some((view) => view.id === value);
}

export const PORTAL_CHIP_CLASS =
  "inline-flex items-center gap-1.5 rounded-[20px] border-[1.5px] px-3.5 py-1.5 text-[0.71875rem] transition-colors";
export const PORTAL_CHIP_ACTIVE =
  "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white";
export const PORTAL_CHIP_IDLE =
  "border-gray-200 bg-white text-gray-500 hover:border-[var(--brand-primary)] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400";

/** Home with a view open, keeping `?tenantSlug` so the clinic context survives. */
export function portalViewHref(
  view: PortalViewId,
  tenantSlug: string | null,
): string {
  const params = new URLSearchParams();
  if (tenantSlug) params.set("tenantSlug", tenantSlug);
  if (view !== "all") params.set("view", view);
  const query = params.toString();
  return query
    ? `${patientPortalRoutes.home}?${query}`
    : patientPortalRoutes.home;
}

/** Which chip a page other than Home belongs to, for highlighting. */
function viewForPath(pathname: string): PortalViewId | null {
  if (pathname.startsWith(patientPortalRoutes.appointments))
    return "consultation";
  if (pathname.startsWith(patientPortalRoutes.prescriptions))
    return "prescription";
  if (pathname.startsWith(patientPortalRoutes.records)) return "report";
  if (pathname.startsWith(patientPortalRoutes.invoices)) return "payment";
  if (pathname.startsWith(patientPortalRoutes.emr)) return "emr";
  if (pathname.startsWith(patientPortalRoutes.chat)) return "messages";
  return null;
}

/** A tab that is a page of its own, highlighted while it is open. */
function PortalPageTab({
  path,
  label,
  icon: Icon,
}: {
  path: string;
  label: string;
  icon: typeof ShoppingBag;
}) {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const tenantSlug = searchParams.get("tenantSlug");
  const active = pathname.startsWith(path);
  const href = tenantSlug
    ? `${path}?tenantSlug=${encodeURIComponent(tenantSlug)}`
    : path;
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`${PORTAL_CHIP_CLASS} ${active ? PORTAL_CHIP_ACTIVE : PORTAL_CHIP_IDLE}`}
      style={{ fontWeight: 500 }}
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </Link>
  );
}

/** The clinic's medicine store - a shop, not a view - while it is open. */
export function PortalPharmacyLink() {
  const searchParams = useSearchParams();
  const storefront = usePatientStorefront(searchParams.get("tenantSlug"));
  if (!(storefront.status === "ready" && storefront.storefront.enabled)) {
    return null;
  }
  return (
    <PortalPageTab
      path={patientPortalRoutes.pharmacy}
      label="Pharmacy"
      icon={ShoppingBag}
    />
  );
}

/**
 * The row the tabs sit in, under the health journey. Sticks under the band on
 * wide screens, offset by exactly its height so rows never show through.
 */
export function PortalTabBar({
  children,
  sticky = true,
}: {
  children: React.ReactNode;
  /** Off when the page does not scroll the window (Messages fills it). */
  sticky?: boolean;
}) {
  return (
    <nav
      aria-label="Portal sections"
      className={`z-20 mb-3 hidden flex-wrap gap-[7px] bg-[#f8f9fb] pb-2 pt-2.5 lg:flex dark:bg-zinc-950 ${sticky ? "min-[940px]:sticky" : ""}`}
      style={{
        top: "calc(var(--portal-chrome-h, 0px) + var(--portal-page-topbar-h, 0px))",
      }}
    >
      {children}
    </nav>
  );
}

const dayPickerDefaults = getDefaultClassNames();

/**
 * Day cells for the portal date pickers (booking, reschedule). The shared
 * calendar packs cells edge to edge and paints "today" on the whole cell, so
 * today and the selected day ran into each other. A small gap round each day,
 * with today drawn on the button, keeps every box separate.
 */
export const PORTAL_CALENDAR_CLASSNAMES = {
  day: `group/day relative aspect-square h-full w-full p-[3px] text-center select-none ${dayPickerDefaults.day}`,
  today: `[&>button]:rounded-md [&>button]:bg-gray-100 [&>button]:text-gray-900 dark:[&>button]:bg-zinc-800 dark:[&>button]:text-white ${dayPickerDefaults.today}`,
};

/**
 * The line under a slot time: "Booked" once every place is taken, "Passed"
 * for a time already gone today, and "1 of 3 left" once a slot a doctor
 * shares between several patients is partly taken.
 */
export function PortalSlotNote({
  slot,
}: {
  slot: Parameters<typeof portalSlotState>[0] & { maxPatientsPerSlot?: number };
}) {
  const { state, placesLeft } = portalSlotState(slot);
  const text =
    state === "full"
      ? "Booked"
      : state === "passed"
        ? "Passed"
        : placesLeft !== null
          ? `${placesLeft} of ${slot.maxPatientsPerSlot} left`
          : null;
  if (!text) {
    return null;
  }
  return (
    <span className="text-[0.5625rem] uppercase tracking-wide opacity-80">
      {text}
    </span>
  );
}

/** The width every portal section shares with the header. */
export const PORTAL_CONTAINER_CLASS = "mx-auto max-w-7xl px-4 sm:px-6 lg:px-8";

/**
 * The band at the top of a page opened from Home (profile, an appointment,
 * support): the theme gradient of the patient strip, a way back, and the
 * page's title and actions - so these pages read as part of the portal.
 */
export function PortalPageBand({
  title,
  eyebrow,
  subtitle,
  leading,
  actions,
  children,
  backLabel = "Back to Home",
  backHref,
}: {
  title: React.ReactNode;
  eyebrow?: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Avatar or icon left of the title. */
  leading?: React.ReactNode;
  actions?: React.ReactNode;
  /** Extra rows under the title (chips, a search box). */
  children?: React.ReactNode;
  backLabel?: string;
  /** Defaults to Home, keeping `?tenantSlug`. */
  backHref?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const href =
    backHref ?? portalViewHref("all", searchParams.get("tenantSlug"));
  return (
    <div className="bg-gradient-to-r from-[var(--brand-primary-hover)] via-[var(--brand-primary)] to-[#4b8fa6] text-white shadow-[0_2px_14px_rgba(30,80,100,0.18)]">
      <div className={`${PORTAL_CONTAINER_CLASS} pb-6 pt-4`}>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[0.75rem] text-white/90 transition-colors hover:bg-white/20 hover:text-white"
          style={{ fontWeight: 500 }}
          onClick={() => router.push(href)}
        >
          <ArrowLeft className="h-3.5 w-3.5" /> {backLabel}
        </button>
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
          {leading ? <div className="shrink-0">{leading}</div> : null}
          <div className="min-w-0 flex-1">
            {eyebrow ? (
              <div
                className="text-[0.65625rem] uppercase tracking-[1.4px] opacity-80"
                style={{ fontWeight: 600 }}
              >
                {eyebrow}
              </div>
            ) : null}
            <h1
              className="text-[1.375rem] leading-tight"
              style={{ fontWeight: 600 }}
            >
              {title}
            </h1>
            {subtitle ? (
              <div className="mt-1 text-[0.8125rem] opacity-90">{subtitle}</div>
            ) : null}
            {children}
          </div>
          {actions ? (
            <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** A chip on the page band. */
export function PortalBandChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="whitespace-nowrap rounded-[20px] border border-white/30 bg-white/15 px-2.5 py-1 text-[0.6875rem]">
      {children}
    </span>
  );
}

/**
 * The same row on the pages reached from Home's detail links (an invoice, an
 * appointment): each chip takes the patient back to Home with that view.
 */
function PortalViewLinks() {
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const tenantSlug = searchParams.get("tenantSlug");
  const current = viewForPath(pathname);
  const unreadMessages = useLiveChatUnreadCount("patient");
  return (
    <>
      {PORTAL_VIEWS.map((view) => {
        const active = view.id === current;
        return (
          <Link
            key={view.id}
            href={portalViewHref(view.id, tenantSlug)}
            aria-current={active ? "page" : undefined}
            className={`${PORTAL_CHIP_CLASS} ${active ? PORTAL_CHIP_ACTIVE : PORTAL_CHIP_IDLE}`}
            style={{ fontWeight: 500 }}
          >
            <view.icon className="h-3.5 w-3.5" />
            {view.label}
            <PortalUnreadBadge
              count={view.id === "messages" ? unreadMessages : 0}
              onBrand={active}
            />
          </Link>
        );
      })}
      <PortalPharmacyLink />
    </>
  );
}

/**
 * Unread chat messages on whatever opens the chat. Nothing at zero; "9+" past
 * nine. On a filled brand chip it turns white so it still reads.
 */
export function PortalUnreadBadge({
  count,
  onBrand = false,
  className = "",
}: {
  count: number;
  onBrand?: boolean;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <span
      aria-label={`${count} unread ${count === 1 ? "message" : "messages"}`}
      className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[0.5625rem] leading-none ${
        onBrand
          ? "bg-white text-[var(--brand-primary)]"
          : "bg-rose-500 text-white"
      } ${className}`}
      style={{ fontWeight: 700 }}
    >
      {formatUnreadBadge(count)}
    </span>
  );
}

/**
 * The portal's desktop design system, extracted from Home so every tab is the
 * same screen with different contents: one identity band, one page background,
 * one card, one chip, one row. Home used to own all of this inline, which is
 * why the other tabs drifted into a different look.
 *
 * Mobile is untouched by anything here — each page keeps its own `lg:hidden`
 * block, and every piece below is desktop-only.
 */

const CHIP_TONE_CLASS: Record<string, string> = {
  ok: "bg-emerald-400/25 border-emerald-200/55",
  warn: "bg-rose-400/25 border-rose-200/55",
  gold: "bg-amber-400/30 border-amber-200/60",
  plain: "bg-white/16 border-white/30",
};

/**
 * The identity band, the page background, the footer and the message button.
 *
 * `eyebrow` names the tab above the patient's name — the band is otherwise
 * identical on every page, so without it a patient landing deep in the portal
 * has nothing telling them which tab they are on. Home passes none: its band is
 * the patient, not a section of the record.
 *
 * The band's height is published as `--portal-page-topbar-h` because pages
 * stack their own sticky layers under it (Home's rail and filter bar), and the
 * band wraps to two or three rows depending on how many chips a patient has.
 */
export function PortalDesktopShell({
  eyebrow,
  actions,
  children,
  desktopOnly = true,
  contentClassName,
  showBook = true,
  sectionNav = true,
  fill = false,
  bare = false,
  bareClassName,
  rail = true,
}: {
  /**
   * Home's two columns: the left rail and the health journey, with the tabs
   * and the page under the journey. Every page keeps it so the portal reads
   * as one screen; false only for a page that needs the full width.
   */
  rail?: boolean;
  eyebrow?: string;
  /** Page-level actions shown beside Book, e.g. an export button. */
  actions?: React.ReactNode;
  children: React.ReactNode;
  /** The booking screen itself drops it — it is already what Book opens. */
  showBook?: boolean;
  /**
   * The row of view chips under the strip. Home passes false: it draws the
   * same chips itself, as in-place filters rather than links.
   */
  sectionNav?: boolean;
  /**
   * Render the page's content alone, with no strip, row or footer - for a
   * page shown inside Home (EMR, Messages) rather than on its own route.
   */
  bare?: boolean;
  bareClassName?: string;
  /**
   * Fill the viewport instead of scrolling the page - for Messages, whose
   * conversation pane scrolls on its own. Drops the footer.
   */
  fill?: boolean;
  /**
   * Pages that render their own `lg:hidden` mobile screen keep this true, so
   * the desktop chrome never reaches a phone. Pages with a single responsive
   * layout (Invoices, EMR) pass false — the band and footer stay desktop-only
   * on their own.
   */
  desktopOnly?: boolean;
  contentClassName?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { portalData, refresh } = usePatientPortalData();
  const { patient, clinics } = portalData;
  const [refreshing, setRefreshing] = useState(false);

  const topbarRef = useRef<HTMLElement | null>(null);
  const [topbarHeight, setTopbarHeight] = useState(82);

  useEffect(() => {
    const node = topbarRef.current;
    if (!node || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      const height =
        entry.borderBoxSize?.[0]?.blockSize ??
        entry.target.getBoundingClientRect().height;
      setTopbarHeight(Math.round(height));
    });

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  /**
   * Below the two-column breakpoint the band wraps to ~180px, which would eat a
   * quarter of the viewport if it stayed pinned — so the page's own sticky layer
   * is wide-desktop only. Defaults to true so SSR and the first client render
   * agree.
   */
  const [isWideLayout, setIsWideLayout] = useState(true);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 940px)");
    const update = () => setIsWideLayout(query.matches);

    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const preferredTenantSlug = searchParams.get("tenantSlug");
  const preferredClinicName =
    clinics.find((clinic) => clinic.slug === preferredTenantSlug)?.name ?? null;
  const bookPath = preferredTenantSlug
    ? `${patientPortalRoutes.book}?tenantSlug=${encodeURIComponent(preferredTenantSlug)}`
    : patientPortalRoutes.book;

  const metaParts = buildPortalIdentityMeta(patient);
  const chips = buildPortalHeaderChips(portalData, preferredClinicName);

  if (bare) {
    return <div className={bareClassName}>{children}</div>;
  }

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div
      className={`${fill ? (rail ? "flex h-full flex-col lg:block lg:h-auto lg:min-h-full" : "flex h-full flex-col") : "min-h-full"} bg-[#f8f9fb] dark:bg-zinc-950 ${desktopOnly ? "hidden lg:block" : ""}`}
      style={
        {
          "--portal-page-topbar-h": `${topbarHeight}px`,
        } as React.CSSProperties
      }
    >
      <header
        ref={topbarRef}
        className={`z-30 hidden shrink-0 bg-gradient-to-r from-[var(--brand-primary-hover)] via-[var(--brand-primary)] to-[#4b8fa6] py-4 text-white shadow-[0_2px_14px_rgba(30,80,100,0.18)] lg:block ${isWideLayout && !fill ? "sticky" : ""}`}
        style={
          isWideLayout && !fill
            ? { top: "var(--portal-chrome-h, 0px)" }
            : undefined
        }
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-[18px] px-4 sm:px-6 lg:px-8">
          <Avatar className="h-[50px] w-[50px] shrink-0 border-[2.5px] border-white/65">
            {patient.avatarUrl ? (
              <AvatarImage
                src={patient.avatarUrl}
                alt={patient.name}
                className="object-cover"
              />
            ) : null}
            <AvatarFallback
              className="bg-[#e0a938] text-[1.125rem] text-[#1a4a5c]"
              style={{ fontWeight: 700 }}
            >
              {patient.avatar}
            </AvatarFallback>
          </Avatar>

          <div className="min-w-0">
            {eyebrow ? (
              <div
                className="text-[0.65625rem] uppercase tracking-[1.4px] opacity-80"
                style={{ fontWeight: 600 }}
              >
                {eyebrow}
              </div>
            ) : null}
            <h1
              className="text-[1.1875rem] leading-tight"
              style={{ fontWeight: 600 }}
            >
              {patient.name || resolveGreeting()}
            </h1>
            <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[0.75rem] opacity-85">
              {metaParts.map((part) => (
                <span key={part}>{part}</span>
              ))}
            </div>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-[7px]">
            {chips.map((chip) => (
              <span
                key={chip.label}
                className={`whitespace-nowrap rounded-[20px] border px-2.5 py-1 text-[0.6875rem] ${CHIP_TONE_CLASS[chip.tone]}`}
              >
                {chip.label}
              </span>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {actions}
            <button
              className="flex h-[26px] w-[26px] items-center justify-center rounded-full border border-white/40 bg-white/14 text-white transition-colors hover:bg-white/25 disabled:opacity-50"
              onClick={() => {
                void handleRefresh();
              }}
              disabled={refreshing}
              title="Refresh"
              aria-label="Refresh portal data"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>
            {showBook ? (
              <button
                className="whitespace-nowrap rounded-[20px] border border-white bg-white px-2.5 py-1 text-[0.6875rem] text-[var(--brand-primary-hover)] transition-colors hover:bg-white/90"
                style={{ fontWeight: 600 }}
                onClick={() => router.push(bookPath)}
              >
                <Plus className="mr-0.5 inline h-3 w-3 align-[-2px]" />
                Book
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {rail ? (
        <div
          className={`mx-auto w-full max-w-7xl lg:grid lg:grid-cols-[320px_1fr] lg:items-start lg:gap-5 lg:px-8 lg:py-5 ${fill ? "flex min-h-0 flex-1 flex-col" : ""}`}
        >
          <PortalSideRail sticky={!fill} />
          <main
            className={`min-w-0 ${fill ? "flex min-h-0 flex-1 flex-col lg:block" : ""}`}
          >
            <PortalJourneyPanel />
            {sectionNav ? (
              <PortalTabBar sticky={!fill}>
                <PortalViewLinks />
              </PortalTabBar>
            ) : null}
            <div
              className={
                contentClassName ??
                `px-4 py-5 sm:px-6 lg:p-0 ${fill ? "min-h-0 w-full flex-1" : ""}`
              }
            >
              {children}
            </div>
          </main>
        </div>
      ) : (
        <>
          {sectionNav ? (
            <nav
              aria-label="Portal sections"
              className="hidden shrink-0 lg:block"
            >
              <div className="mx-auto flex max-w-7xl flex-wrap gap-[7px] px-4 pt-4 sm:px-6 lg:px-8">
                <PortalViewLinks />
              </div>
            </nav>
          ) : null}

          <div
            className={
              contentClassName ??
              `mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8 lg:py-5 ${fill ? "min-h-0 w-full flex-1" : ""}`
            }
          >
            {children}
          </div>
        </>
      )}

      {/* Breathing room above the portal footer, now there is no tagline. */}
      {fill ? null : <div className="hidden h-8 lg:block" />}
    </div>
  );
}

/** Home's card: a 14px panel with a small uppercase title. */
export function PortalPanel({
  title,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <div
      className={`rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 ${className ?? "px-[18px] py-4"}`}
    >
      {title ? (
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h3
            className="text-[0.65625rem] uppercase tracking-[1.4px] text-gray-500 dark:text-zinc-400"
            style={{ fontWeight: 600 }}
          >
            {title}
          </h3>
          {action}
        </div>
      ) : null}
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}

export type PortalFilterChip = {
  id: string;
  label: string;
  count?: number;
};

/** Home's filter row: a pill per filter, filled in brand when active. */
export function PortalChips({
  chips,
  activeId,
  onSelect,
  className,
}: {
  chips: PortalFilterChip[];
  activeId: string;
  onSelect: (id: string) => void;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap gap-[7px] ${className ?? "mb-3"}`}>
      {chips.map((chip) => {
        const active = chip.id === activeId;
        return (
          <button
            key={chip.id}
            type="button"
            aria-pressed={active}
            className={`rounded-[20px] border-[1.5px] px-3.5 py-1.5 text-[0.71875rem] transition-colors ${
              active
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                : "border-gray-200 bg-white text-gray-500 hover:border-[var(--brand-primary)] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400"
            }`}
            style={{ fontWeight: 500 }}
            onClick={() => onSelect(chip.id)}
          >
            {chip.label}
            {chip.count === undefined ? null : (
              <span className="ml-[3px] text-[0.625rem] opacity-70">
                {chip.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** The search box that sits beside a chip row. */
export function PortalSearch({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={`relative ${className ?? "w-full sm:w-64"}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
      <input
        type="search"
        className="h-9 w-full rounded-[20px] border-[1.5px] border-gray-200 bg-white pl-8 pr-3 text-[0.75rem] text-gray-700 outline-none transition-colors placeholder:text-gray-400 focus:border-[var(--brand-primary)] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/** Home's register: rows inside one panel rather than a card per row. */
export function PortalRegister({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      {children}
    </div>
  );
}

export function PortalRegisterEmpty({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="px-[18px] py-10 text-center">
      <p className="text-[0.8125rem] text-gray-500 dark:text-zinc-400">
        {children}
      </p>
    </div>
  );
}

/**
 * A register row. The grid matches Home's exactly — date, category chip, title,
 * a right-hand marker and the chevron column — so rows line up across tabs.
 */
export function PortalRegisterRow({
  date,
  category,
  title,
  marker,
  open = false,
  expandable = false,
  onClick,
  children,
}: {
  date: React.ReactNode;
  category?: React.ReactNode;
  title: React.ReactNode;
  marker?: React.ReactNode;
  open?: boolean;
  expandable?: boolean;
  onClick?: () => void;
  /** The expanded body, rendered only while `open`. */
  children?: React.ReactNode;
}) {
  return (
    <div className="border-t border-gray-100 first:border-t-0 dark:border-zinc-800/60">
      <button
        type="button"
        className={`grid w-full grid-cols-[74px_1fr_auto_20px] items-center gap-2.5 px-[18px] py-2.5 text-left text-[0.8125rem] transition-colors sm:grid-cols-[88px_118px_1fr_auto_22px] ${
          open
            ? "bg-[#eaf6fb] dark:bg-[var(--brand-primary)]/10"
            : "hover:bg-gray-50 dark:hover:bg-zinc-800/40"
        }`}
        onClick={onClick}
        aria-expanded={expandable ? open : undefined}
      >
        <span className="text-[0.71875rem] tabular-nums text-gray-500 dark:text-zinc-400">
          {date}
        </span>
        <span className="hidden sm:block">{category}</span>
        <span
          className="min-w-0 truncate text-gray-900 dark:text-white"
          style={{ fontWeight: 500 }}
        >
          {title}
        </span>
        <span className="whitespace-nowrap text-[0.65625rem]">{marker}</span>
        <ChevronMark open={open} hidden={!expandable && !onClick} />
      </button>

      {open && children ? (
        <div className="bg-gray-50/70 px-[18px] pb-[15px] pt-1 text-[0.8125rem] leading-[1.6] text-gray-600 sm:pl-[116px] dark:bg-zinc-800/30 dark:text-zinc-300">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function ChevronMark({ open, hidden }: { open: boolean; hidden: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={`h-3 w-3 text-gray-400 transition-transform ${open ? "rotate-180" : ""} ${hidden ? "opacity-0" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** The category tag on a register row, in Home's palette. */
export const PORTAL_CATEGORY_CHIP = {
  consult:
    "bg-[#eaf6fb] text-[var(--brand-primary-hover)] dark:bg-[var(--brand-primary)]/15 dark:text-[#7cc7e0]",
  prescription:
    "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  report: "bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
  payment:
    "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
} as const;

export function PortalCategoryTag({
  tone,
  icon: Icon,
  children,
}: {
  tone: keyof typeof PORTAL_CATEGORY_CHIP;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex w-fit items-center gap-[5px] rounded-[11px] px-2.5 py-[3px] text-[0.65625rem] ${PORTAL_CATEGORY_CHIP[tone]}`}
      style={{ fontWeight: 600 }}
    >
      <Icon className="h-2.5 w-2.5" />
      {children}
    </span>
  );
}

/** Marker tones for the right-hand column of a register row. */
export const PORTAL_MARK_TONE = {
  good: "text-emerald-600 dark:text-emerald-400",
  warning: "text-amber-700 dark:text-amber-400",
  critical: "text-rose-600 dark:text-rose-400",
  neutral: "text-gray-500 dark:text-zinc-400",
} as const;

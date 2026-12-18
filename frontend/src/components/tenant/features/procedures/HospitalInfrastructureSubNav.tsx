"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BedDouble,
  Building2,
  CircleDot,
  DoorOpen,
  Layers,
  LayoutGrid,
  ListChecks,
  Shapes,
  Sparkles,
  Tags,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/components/ui/utils";

type NavItem = { href: string; label: string; icon: LucideIcon };

/** The physical hierarchy, in containment order: each level sits inside the one above it. */
const INFRASTRUCTURE: NavItem[] = [
  { href: "/hospital-infrastructure/manage/buildings", label: "Buildings", icon: Building2 },
  { href: "/hospital-infrastructure/manage/floors", label: "Floors", icon: Layers },
  { href: "/hospital-infrastructure/manage/wards", label: "Wards", icon: LayoutGrid },
  { href: "/hospital-infrastructure/manage/rooms", label: "Rooms", icon: DoorOpen },
  { href: "/hospital-infrastructure/manage/beds", label: "Beds", icon: BedDouble },
];

/** Lookup lists the hierarchy pages pick from. */
const MASTERS: NavItem[] = [
  { href: "/hospital-infrastructure/manage/room-types", label: "Room Types", icon: Shapes },
  { href: "/hospital-infrastructure/manage/features", label: "Room Features", icon: Sparkles },
  { href: "/hospital-infrastructure/manage/room-statuses", label: "Room Statuses", icon: CircleDot },
  { href: "/hospital-infrastructure/manage/equipment-statuses", label: "Equipment Statuses", icon: Wrench },
  { href: "/hospital-infrastructure/manage/bed-categories", label: "Bed Categories", icon: Tags },
  { href: "/hospital-infrastructure/manage/bed-features", label: "Bed Features", icon: ListChecks },
];

function isActivePath(pathname: string | null, href: string) {
  // The same screens are also served under /tenant/... (path-based tenancy).
  const path = (pathname ?? "").replace(/^\/tenant(?=\/)/, "");
  return path === href || path.startsWith(`${href}/`);
}

function GroupHeading({ children }: { children: string }) {
  return (
    <p
      className="hidden lg:block px-3 pb-1.5 text-[0.6875rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
      style={{ fontWeight: 600 }}
    >
      {children}
    </p>
  );
}

/**
 * The Hospital Infrastructure left-nav, shared by the hierarchy pages and the
 * master lists. Two groups: the estate itself (Buildings → Beds, joined by a
 * line to show that each level sits inside the one above) and the masters
 * those pages draw their options from.
 *
 * Below `lg` it collapses to one horizontally scrolling row.
 */
export function HospitalInfrastructureSubNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Hospital Infrastructure" className="lg:w-56 lg:shrink-0">
      <div className="flex items-center gap-1 overflow-x-auto rounded-lg border border-gray-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-950 lg:fixed lg:block lg:overflow-visible lg:p-3 lg:[width:inherit]">
        <GroupHeading>Infrastructure</GroupHeading>
        <ul className="relative flex gap-1 lg:flex-col lg:gap-0.5">
          {/* The thread joining the hierarchy levels, drawn behind the icons. */}
          <span
            aria-hidden="true"
            className="absolute left-[1.625rem] top-5 bottom-5 hidden w-px bg-gray-200 dark:bg-zinc-800 lg:block"
          />
          {INFRASTRUCTURE.map((item) => {
            const active = isActivePath(pathname, item.href);
            const Icon = item.icon;
            return (
              <li key={item.href} className="relative">
                <Link
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group flex items-center gap-2.5 whitespace-nowrap rounded-md px-2 py-1.5 text-sm transition-colors",
                    active
                      ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                      : "text-gray-700 hover:bg-gray-50 hover:text-gray-900 dark:text-zinc-300 dark:hover:bg-zinc-900 dark:hover:text-white",
                  )}
                  style={{ fontWeight: active ? 600 : 500 }}
                >
                  <span
                    className={cn(
                      "relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
                      active
                        ? "border-transparent bg-[var(--brand-primary)] text-white"
                        : "border-gray-200 bg-white text-gray-500 group-hover:text-gray-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>

        <div
          aria-hidden="true"
          className="mx-1 h-6 w-px shrink-0 bg-gray-200 dark:bg-zinc-800 lg:mx-0 lg:my-3 lg:h-px lg:w-full"
        />

        <GroupHeading>Masters</GroupHeading>
        <ul className="flex gap-1 lg:flex-col lg:gap-0.5">
          {MASTERS.map((item) => {
            const active = isActivePath(pathname, item.href);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-1.5 text-[0.8125rem] transition-colors",
                    active
                      ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                      : "text-gray-600 hover:bg-gray-50 hover:text-gray-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white",
                  )}
                  style={{ fontWeight: active ? 600 : 500 }}
                >
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1.5 bottom-1.5 hidden w-0.5 rounded-full bg-[var(--brand-primary)] lg:block"
                    />
                  ) : null}
                  <Icon
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      active ? "text-[var(--brand-primary)]" : "text-gray-400 dark:text-zinc-500",
                    )}
                  />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

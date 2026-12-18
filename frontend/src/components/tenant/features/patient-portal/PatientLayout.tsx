"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import {
  Home,
  CalendarDays,
  FolderHeart,
  User,
  Bell,
  LogOut,
  HelpCircle,
  ChevronDown,
  MessageCircle,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PatientNotificationSheet } from "@/components/tenant/features/patient-portal/PatientNotificationSheet";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { resolveGreeting } from "@/components/tenant/features/patient-portal/patient-home.helpers";
import { patientNotificationsService } from "@/services/patient-notifications.service";
import { logoutPatientSession } from "@/services/patient-auth.service";
// The portal is the clinic's own front door, so it wears the clinic's brand
// from Settings › General rather than the product's.
import { useTheme as useBranding } from "@/contexts/ThemeContext";
import { useLiveChatUnreadCount } from "@/hooks/useLiveChatUnreadCount";
import { PortalUnreadBadge } from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";

/*
 * Desktop has no tab bar: the portal is one screen - header, the patient
 * strip, then one row of chips (All, Consultations, ... Appointments,
 * Invoices, Prescriptions, Records, EMR, Messages) from the desktop shell.
 */

/**
 * Mobile tab bar. Four destinations, matching the approved patient-portal
 * mockup's bottom nav — booking is reached from Home and from Bookings rather
 * than a centre action, and Records covers the reports / medication group.
 */
const bottomNavItems = [
  { label: "Home", path: patientPortalRoutes.home, icon: Home },
  {
    label: "Bookings",
    path: patientPortalRoutes.appointments,
    icon: CalendarDays,
  },
  { label: "Records", path: patientPortalRoutes.records, icon: FolderHeart },
  { label: "Chat", path: patientPortalRoutes.chat, icon: MessageCircle },
];

/**
 * A tab stays lit for the whole group it owns, so drilling into Prescriptions or
 * Invoices from Home does not leave the bar with nothing selected.
 */
const bottomNavGroups: Record<string, string[]> = {
  [patientPortalRoutes.records]: [
    patientPortalRoutes.records,
    patientPortalRoutes.prescriptions,
    patientPortalRoutes.emr,
    patientPortalRoutes.invoices,
    patientPortalRoutes.pharmacy,
  ],
};

/**
 * Account menu shared by the desktop header and the mobile greeting bar, so the
 * two chromes cannot drift apart on what a patient can reach from their avatar.
 */
function PatientAccountMenu({
  name,
  email,
  onNavigate,
  onSignOut,
}: {
  name: string;
  email: string;
  onNavigate: (path: string) => void;
  onSignOut: () => void;
}) {
  return (
    <div className="absolute right-0 mt-1.5 w-52 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-lg shadow-lg shadow-black/10 z-50 py-1 overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
      <div className="px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800">
        <p
          className="text-[0.75rem] text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {name}
        </p>
        <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-0.5">
          {email}
        </p>
      </div>
      <div className="py-0.5">
        <button
          className="w-full flex items-center gap-2 px-3 py-2 text-[0.75rem] text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
          onClick={() => onNavigate(patientPortalRoutes.profile)}
        >
          <User className="w-3.5 h-3.5" /> My Profile
        </button>
        <button
          className="w-full flex items-center gap-2 px-3 py-2 text-[0.75rem] text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
          onClick={() => onNavigate(patientPortalRoutes.support)}
        >
          <HelpCircle className="w-3.5 h-3.5" /> Help & Support
        </button>
      </div>
      <div className="border-t border-gray-100 dark:border-zinc-800 py-0.5">
        <button
          className="w-full flex items-center gap-2 px-3 py-2 text-[0.75rem] text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 transition-colors"
          onClick={onSignOut}
        >
          <LogOut className="w-3.5 h-3.5" /> Sign Out
        </button>
      </div>
    </div>
  );
}

export function PatientLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { portalData } = usePatientPortalData();
  const { logoUrl: logoImage, appName: brandName } = useBranding();
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [hasUnreadNotifications, setHasUnreadNotifications] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const mobileProfileRef = useRef<HTMLDivElement>(null);
  const chromeRef = useRef<HTMLDivElement>(null);
  const [chromeHeight, setChromeHeight] = useState(0);
  const { patient, clinics } = portalData;

  /**
   * The mockup's clinic chip. The portal is already scoped to one tenant per
   * session, so this labels the current context rather than switching it —
   * cross-clinic switching needs patient identity to span tenants, which the
   * backend does not model yet.
   */
  const activeClinic = clinics[0] ?? null;

  /**
   * The sticky header group's height changes between breakpoints (the sub-nav is
   * desktop-only) and when the mobile menu opens. Pages stacking their own sticky
   * elements underneath need that height, so publish it as a CSS variable rather
   * than having each page hardcode an offset.
   */
  useEffect(() => {
    const node = chromeRef.current;
    if (!node || typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      const height =
        entry.borderBoxSize?.[0]?.blockSize ??
        entry.target.getBoundingClientRect().height;
      setChromeHeight(Math.round(height));
    });

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const isActive = (path: string) => {
    if (path === patientPortalRoutes.home)
      return pathname === patientPortalRoutes.home;
    return pathname.startsWith(path);
  };

  const isChatPage = pathname.startsWith(patientPortalRoutes.chat);
  const unreadMessages = useLiveChatUnreadCount("patient");

  // Close profile dropdown on outside click. Both chromes render an avatar
  // button, so a click counts as "outside" only when it misses them both.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      const insideDesktop = profileRef.current?.contains(target) ?? false;
      const insideMobile = mobileProfileRef.current?.contains(target) ?? false;
      if (!insideDesktop && !insideMobile) {
        setProfileOpen(false);
      }
    };
    if (profileOpen) document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [profileOpen]);

  // Close transient overlays on route change
  useEffect(() => {
    setIsNotificationOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  useEffect(() => {
    let isMounted = true;

    const refreshUnreadState = async () => {
      try {
        const response = await patientNotificationsService.getNotifications(
          1,
          20,
        );
        if (!isMounted) {
          return;
        }

        setHasUnreadNotifications(
          response.data.some((notification) => !notification.isRead),
        );
      } catch {
        if (isMounted) {
          setHasUnreadNotifications(false);
        }
      }
    };

    void refreshUnreadState();
    const unsubscribe = patientNotificationsService.subscribeToStream(() => {
      void refreshUnreadState();
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const handlePatientLogout = async () => {
    try {
      await logoutPatientSession();
    } finally {
      router.push(patientPortalRoutes.login);
    }
  };

  return (
    <div
      className={`${isChatPage ? "h-screen overflow-hidden" : "min-h-screen"} bg-[#f8f9fb] dark:bg-zinc-950 flex flex-col`}
      style={
        { "--portal-chrome-h": `${chromeHeight}px` } as React.CSSProperties
      }
    >
      {/* ── Sticky Header Group ── */}
      <div
        ref={chromeRef}
        className={`${isChatPage ? "" : "sticky top-0"} z-50 shrink-0`}
      >
        {/* ── Top Bar: Logo + Actions (ALWAYS visible) ── */}
        <header className="bg-white dark:bg-[#161b22] border-b border-gray-100 dark:border-zinc-800/60 lg:bg-white lg:dark:bg-[#161b22]">
          {/* ── Mobile greeting bar (mockup .top) ──
              Greeting + name on the left, clinic context and the two account
              affordances on the right. Replaces the logo row below `lg`, where
              the four-tab bar carries navigation instead of a hamburger. */}
          <div className="lg:hidden flex items-center gap-2.5 px-[18px] pt-3.5 pb-3">
            <div className="min-w-0">
              <div className="text-[0.78125rem] leading-none text-[var(--journey-ink-soft)]">
                {resolveGreeting()}
              </div>
              <div
                className="mt-1 truncate text-[1.0625rem] leading-tight text-[var(--journey-ink)]"
                style={{ fontWeight: 600 }}
              >
                {patient.name || "Patient"}
              </div>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              {activeClinic && (
                <span className="flex max-w-[132px] items-center gap-1.5 rounded-[24px] border border-[var(--journey-line)] bg-white px-2.5 py-1.5 text-[0.75rem] dark:bg-zinc-900">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--brand-primary)]" />
                  <span
                    className="truncate text-[var(--journey-ink)]"
                    style={{ fontWeight: 600 }}
                  >
                    {activeClinic.name}
                  </span>
                </span>
              )}

              <button
                className="relative flex h-8 w-8 items-center justify-center rounded-md text-gray-400 dark:text-zinc-500"
                onClick={() => setIsNotificationOpen(true)}
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {hasUnreadNotifications && (
                  <span className="absolute top-1 right-1 w-[7px] h-[7px] bg-[var(--brand-primary)] rounded-full ring-[1.5px] ring-white dark:ring-[#161b22]" />
                )}
              </button>

              <div className="relative" ref={mobileProfileRef}>
                <button
                  onClick={() => setProfileOpen(!profileOpen)}
                  aria-label="Account menu"
                >
                  <Avatar className="w-8 h-8">
                    {patient.avatarUrl ? (
                      <AvatarImage
                        src={patient.avatarUrl}
                        alt={patient.name}
                        className="object-cover"
                      />
                    ) : null}
                    <AvatarFallback
                      className="text-white text-[0.625rem]"
                      style={{
                        backgroundColor: "var(--brand-primary)",
                        fontWeight: 600,
                      }}
                    >
                      {patient.avatar}
                    </AvatarFallback>
                  </Avatar>
                </button>

                {profileOpen && (
                  <PatientAccountMenu
                    name={patient.name}
                    email={patient.email}
                    onNavigate={(path) => router.push(path)}
                    onSignOut={() => {
                      void handlePatientLogout();
                    }}
                  />
                )}
              </div>
            </div>
          </div>

          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="hidden lg:flex items-center justify-between h-13">
              {/* Left: Logo */}
              <div className="flex items-center gap-3">
                <Link
                  href={patientPortalRoutes.home}
                  className="flex items-center gap-2.5 shrink-0"
                >
                  <img
                    src={logoImage}
                    alt={brandName}
                    className="w-7 h-7 object-contain"
                  />
                  <div className="hidden sm:flex flex-col">
                    <span
                      className="text-gray-900 dark:text-white leading-none"
                      style={{ fontWeight: 700, fontSize: "0.9rem" }}
                    >
                      {brandName}
                    </span>
                    <span
                      className="text-[0.5625rem] text-[var(--brand-primary)] tracking-wider uppercase leading-none mt-0.5"
                      style={{ fontWeight: 600 }}
                    >
                      Patient Portal
                    </span>
                  </div>
                </Link>
              </div>

              {/* Right: Actions */}
              <div className="flex items-center gap-1.5">
                {/* Notification */}
                <button
                  className="relative w-8 h-8 rounded-md flex items-center justify-center text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors"
                  onClick={() => setIsNotificationOpen(true)}
                >
                  <Bell className="w-4 h-4" />
                  {hasUnreadNotifications && (
                    <span className="absolute top-1 right-1 w-[7px] h-[7px] bg-[var(--brand-primary)] rounded-full ring-[1.5px] ring-white dark:ring-[#161b22]" />
                  )}
                </button>

                {/* Divider */}
                <div className="hidden sm:block w-px h-6 bg-gray-200 dark:bg-zinc-700 mx-1" />

                {/* Profile */}
                <div className="relative" ref={profileRef}>
                  <button
                    className="flex items-center gap-2 px-1.5 py-1 rounded-md hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors"
                    onClick={() => setProfileOpen(!profileOpen)}
                  >
                    <Avatar className="w-7 h-7">
                      {patient.avatarUrl ? (
                        <AvatarImage
                          src={patient.avatarUrl}
                          alt={patient.name}
                          className="object-cover"
                        />
                      ) : null}
                      <AvatarFallback
                        className="text-white text-[0.625rem]"
                        style={{
                          backgroundColor: "var(--brand-primary)",
                          fontWeight: 600,
                        }}
                      >
                        {patient.avatar}
                      </AvatarFallback>
                    </Avatar>
                    <div className="hidden md:flex flex-col items-start">
                      <span
                        className="text-[0.75rem] text-gray-800 dark:text-zinc-200 leading-none"
                        style={{ fontWeight: 600 }}
                      >
                        {patient.name.split(" ")[0]}
                      </span>
                      <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 leading-none mt-0.5">
                        Patient
                      </span>
                    </div>
                    <ChevronDown className="w-3 h-3 text-gray-400 hidden md:block" />
                  </button>

                  {profileOpen && (
                    <PatientAccountMenu
                      name={patient.name}
                      email={patient.email}
                      onNavigate={(path) => router.push(path)}
                      onSignOut={() => {
                        void handlePatientLogout();
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        </header>

      </div>

      {/* ── Main Content ── */}
      {/* Non-chat pages scroll the document, not this element — the outer wrapper is
          min-h-screen so `main` grows instead of overflowing. Declaring overflow here
          would still make it the scroll container for `position: sticky` descendants,
          which then have nothing to stick to; chat keeps overflow-hidden by design. */}
      <main
        className={`flex-1 min-h-0 ${isChatPage ? "overflow-hidden" : "pb-20 lg:pb-0"}`}
      >
        {children}
      </main>

      {/* ── Footer (desktop, hidden on chat) ── */}
      {!isChatPage && (
        <footer className="hidden lg:block border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-[#161b22] py-4">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between">
            <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
              &copy; {new Date().getFullYear()} Klinivate Healthcare. All rights
              reserved.
            </span>
            <div className="flex items-center gap-4">
              <button
                className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300 transition-colors"
                onClick={() => router.push(patientPortalRoutes.support)}
              >
                Help
              </button>
              <button
                className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300 transition-colors"
                onClick={() => router.push(patientPortalRoutes.privacy)}
              >
                Privacy
              </button>
              <button
                className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300 transition-colors"
                onClick={() => router.push(patientPortalRoutes.terms)}
              >
                Terms
              </button>
            </div>
          </div>
        </footer>
      )}

      {/* ── Mobile Bottom Nav (hidden on chat) ── */}
      {!isChatPage && (
        <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-50 border-t border-[var(--journey-line)] bg-white dark:bg-[#161b22]">
          <div className="mx-auto flex max-w-md justify-around px-1.5 pt-2.5 pb-[calc(12px+env(safe-area-inset-bottom))]">
            {bottomNavItems.map((item) => {
              const group = bottomNavGroups[item.path] ?? [item.path];
              const active = group.some((path) => isActive(path));
              return (
                <Link
                  key={item.path}
                  href={item.path}
                  className={`flex w-16 flex-col items-center gap-[3px] transition-colors ${
                    active
                      ? "text-[var(--brand-primary)]"
                      : "text-[var(--journey-ink-soft)]"
                  }`}
                >
                  <span className="relative">
                    <item.icon
                      className={`h-[22px] w-[22px] ${active ? "stroke-[2.2px]" : "stroke-[1.8px]"}`}
                    />
                    {item.path === patientPortalRoutes.chat ? (
                      <PortalUnreadBadge
                        count={unreadMessages}
                        className="absolute -right-2 -top-1.5"
                      />
                    ) : null}
                  </span>

                  <span className="text-[0.65625rem]" style={{ fontWeight: 600 }}>
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      <PatientNotificationSheet
        isOpen={isNotificationOpen}
        onClose={() => setIsNotificationOpen(false)}
        onUnreadChange={setHasUnreadNotifications}
      />
    </div>
  );
}

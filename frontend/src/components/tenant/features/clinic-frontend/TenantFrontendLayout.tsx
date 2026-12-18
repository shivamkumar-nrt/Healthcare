"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarHeart,
  Clock,
  Mail,
  MapPin,
  Menu,
  Phone,
  X,
} from "lucide-react";
import { PublicReveal } from "@/components/marketing/PublicReveal";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import "@/styles/clinic-site.css";
import { useTheme } from "@/contexts/ThemeContext";
import { brandInitials, isCustomBrandLogo } from "@/lib/brand-assets";
import {
  useClinicBranches,
  useClinicPublic,
} from "@/components/tenant/features/clinic-frontend/clinic-public-context";
import {
  buildPatientPortalLoginUrl,
  resolveTenantSlugFromHost,
} from "@/lib/patient-portal-url";
import { pickPrimaryBranch } from "@/services/clinic-public.service";
import {
  DEFAULT_CMS_NAVIGATION,
  type CmsNavigationItem,
  type CmsNavigationResponse,
} from "@/services/cms-landing.service";

/**
 * The tagline every new tenant starts with. It names the staff app, not the
 * clinic, so the public site leaves it out until the clinic writes its own.
 */
const PLACEHOLDER_TAGLINES = new Set(["admin dashboard"]);

/** Warm, brand-tinted surfaces shared by the top bar and footer. */
const TINT_SOFT = "color-mix(in srgb, var(--brand-primary) 7%, #fffaf5)";
const TINT_TEXT = "color-mix(in srgb, var(--brand-primary) 70%, #1f2937)";

export function useClinicInfo() {
  const { appName } = useTheme();
  const settings = useClinicPublic();
  const branches = useClinicBranches();
  const primaryBranch = pickPrimaryBranch(branches);
  const tagline = settings.tagline?.trim() ?? "";

  return {
    name: settings.clinicName || appName,
    tagline: PLACEHOLDER_TAGLINES.has(tagline.toLowerCase()) ? "" : tagline,
    description: settings.description || "",
    phone: settings.phoneNumber || primaryBranch?.phone || "",
    email: settings.emailAddress || primaryBranch?.email || "",
    address: primaryBranch?.address || "",
    hours: primaryBranch?.operatingHours || "",
    branches,
  };
}

/** The clinic's logo, or its initials on the brand colour until one is uploaded. */
function ClinicMark({ name, size }: { name: string; size: "sm" | "md" }) {
  const settings = useClinicPublic();
  const { logoUrl } = useTheme();
  // The CMS may set its own site logo; failing that the clinic's brand logo.
  const logo = settings.logoUrl || (isCustomBrandLogo(logoUrl) ? logoUrl : "");
  const box = size === "md" ? "h-10 w-10 text-sm" : "h-8 w-8 text-xs";

  if (logo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logo} alt={name} className={`${box} rounded-sm object-contain`} />
    );
  }
  return (
    <span
      aria-hidden
      className={`${box} inline-flex shrink-0 items-center justify-center rounded-sm font-bold text-white`}
      style={{ backgroundColor: "var(--brand-primary)" }}
    >
      {brandInitials(name)}
    </span>
  );
}

export function TenantFrontendLayout({
  children,
  navigation = DEFAULT_CMS_NAVIGATION,
}: {
  children: React.ReactNode;
  navigation?: CmsNavigationResponse;
}) {
  const router = useRouter();
  const [mobileMenu, setMobileMenu] = useState(false);
  const clinicInfo = useClinicInfo();

  const navigationItems = navigation.items?.length
    ? navigation.items
    : DEFAULT_CMS_NAVIGATION.items;
  const navLinks = navigationItems
    .filter((item) => item.enabled && item.area === "header")
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const footerQuickLinks = navigationItems
    .filter((item) => item.enabled && item.area === "footer_quick_links")
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const footerDepartmentLinks = navigationItems
    .filter((item) => item.enabled && item.area === "footer_departments")
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const renderPublicLink = (
    item: CmsNavigationItem,
    className: string,
    onClick?: () => void,
    keyPrefix?: string,
  ) => {
    const fallbackKey = `${item.area}-${item.url}-${item.label}`;
    const baseKey = item.id || fallbackKey;
    const key = keyPrefix ? `${keyPrefix}-${baseKey}` : baseKey;
    return (
      <Link
        key={key}
        href={item.url}
        target={item.openInNewTab ? "_blank" : undefined}
        rel={item.openInNewTab ? "noreferrer" : undefined}
        className={className}
        onClick={onClick}
      >
        {item.label}
      </Link>
    );
  };

  const openPatientLogin = () => {
    const tenantSlug = resolveTenantSlugFromHost(
      window.location.host,
      process.env.NEXT_PUBLIC_ROOT_DOMAIN,
    );
    window.location.href = buildPatientPortalLoginUrl({
      protocol: window.location.protocol,
      port: window.location.port,
      rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN,
      tenantSlug,
      next: "/",
      forceLogin: true,
    });
  };

  const bookAppointment = () => router.push("/book-appointment?restart=1");
  const hasTopBar = Boolean(clinicInfo.phone || clinicInfo.email || clinicInfo.hours);

  return (
    <div className="clinic-site min-h-screen flex flex-col bg-white dark:bg-gray-950">
      {/* Top bar: only what the clinic has actually filled in */}
      {hasTopBar && (
        <div className="text-xs" style={{ backgroundColor: TINT_SOFT, color: TINT_TEXT }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between h-9 gap-4">
            <div className="hidden sm:flex items-center gap-5">
              {clinicInfo.phone && (
                <a href={`tel:${clinicInfo.phone}`} className="flex items-center gap-1.5 hover:underline">
                  <Phone className="w-3 h-3" />
                  {clinicInfo.phone}
                </a>
              )}
              {clinicInfo.email && (
                <a href={`mailto:${clinicInfo.email}`} className="flex items-center gap-1.5 hover:underline">
                  <Mail className="w-3 h-3" />
                  {clinicInfo.email}
                </a>
              )}
            </div>
            {clinicInfo.hours && (
              <span className="flex items-center gap-1.5 truncate">
                <Clock className="w-3 h-3 shrink-0" />
                <span className="truncate">{clinicInfo.hours}</span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Nav */}
      <nav className="ps-header sticky top-0 z-50 border-b border-gray-100 bg-white/90 backdrop-blur-md dark:bg-gray-950 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between h-[4.5rem]">
          <Link href="/" className="flex min-w-0 items-center gap-3">
            <ClinicMark name={clinicInfo.name} size="md" />
            <div className="min-w-0">
              <div className="truncate text-lg font-bold text-gray-900 dark:text-white">
                {clinicInfo.name}
              </div>
              {clinicInfo.tagline && (
                <div className="truncate text-xs text-gray-500 dark:text-zinc-400 -mt-0.5">
                  {clinicInfo.tagline}
                </div>
              )}
            </div>
          </Link>

          {/* Desktop Nav */}
          <div className="hidden lg:flex items-center gap-1">
            {navLinks.map((link) =>
              renderPublicLink(
                link,
                "cs-navlink px-3 py-2 text-[13px] font-medium text-gray-600 transition-colors hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white",
              ),
            )}
          </div>

          <div className="hidden lg:flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={openPatientLogin}
              className="rounded-sm text-gray-700 dark:text-zinc-200"
            >
              Patient Login
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => router.push("/login")}
              className="rounded-sm text-gray-500 dark:text-zinc-400"
            >
              Staff
            </Button>
            <Button
              size="sm"
              onClick={bookAppointment}
              className="rounded-sm bg-stone-900 px-5 text-white hover:bg-[var(--brand-primary)]"
            >
              <CalendarHeart className="mr-1.5 h-4 w-4" />
              Book Appointment
            </Button>
          </div>

          {/* Mobile toggle */}
          <button
            className="lg:hidden p-2 text-gray-700 dark:text-zinc-300"
            aria-label={mobileMenu ? "Close menu" : "Open menu"}
            onClick={() => setMobileMenu(!mobileMenu)}
          >
            {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Mobile Menu */}
        {mobileMenu && (
          <div className="lg:hidden border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-gray-950 px-4 pb-5">
            {navLinks.map((link) =>
              renderPublicLink(
                link,
                "block rounded-lg px-2 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:text-zinc-300",
                () => setMobileMenu(false),
                "mobile",
              ),
            )}
            <div className="grid grid-cols-2 gap-2 mt-3">
              <Button
                size="sm"
                variant="outline"
                className="rounded-sm"
                onClick={() => {
                  openPatientLogin();
                  setMobileMenu(false);
                }}
              >
                Patient Login
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-sm"
                onClick={() => {
                  router.push("/login");
                  setMobileMenu(false);
                }}
              >
                Staff Login
              </Button>
              <Button
                size="sm"
                className="col-span-2 rounded-sm bg-stone-900 text-white hover:bg-[var(--brand-primary)]"
                onClick={() => {
                  bookAppointment();
                  setMobileMenu(false);
                }}
              >
                Book Appointment
              </Button>
            </div>
          </div>
        )}
      </nav>

      {/* Page Content */}
      <main className="flex-1">{children}</main>
      <PublicReveal />

      {/* Footer */}
      <footer style={{ backgroundColor: TINT_SOFT }} className="text-gray-700 dark:bg-gray-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
          <div className="grid gap-10 md:grid-cols-4">
            <div>
              <div className="flex items-center gap-3 mb-4">
                <ClinicMark name={clinicInfo.name} size="sm" />
                <span className="text-lg font-bold text-gray-900">{clinicInfo.name}</span>
              </div>
              {clinicInfo.description && (
                <p className="text-sm leading-relaxed text-gray-600">{clinicInfo.description}</p>
              )}
              <Button
                size="sm"
                onClick={bookAppointment}
                className="mt-5 rounded-sm bg-stone-900 text-white hover:bg-[var(--brand-primary)]"
              >
                Book Appointment
              </Button>
            </div>

            {footerQuickLinks.length > 0 && (
              <div>
                <h4 className="mb-4 font-mono text-[11px] font-medium uppercase tracking-wider text-gray-500">Quick Links</h4>
                <ul className="space-y-2.5">
                  {footerQuickLinks.map((link) => (
                    <li key={link.id || `${link.area}-${link.url}-${link.label}`}>
                      {renderPublicLink(
                        link,
                        "text-sm text-gray-600 transition-colors hover:text-[var(--brand-primary)]",
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {footerDepartmentLinks.length > 0 && (
              <div>
                <h4 className="mb-4 font-mono text-[11px] font-medium uppercase tracking-wider text-gray-500">Departments</h4>
                <ul className="space-y-2.5">
                  {footerDepartmentLinks.map((link) => (
                    <li key={link.id || `${link.area}-${link.url}-${link.label}`}>
                      {renderPublicLink(
                        link,
                        "text-sm text-gray-600 transition-colors hover:text-[var(--brand-primary)]",
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(clinicInfo.address || clinicInfo.phone || clinicInfo.email || clinicInfo.hours) && (
              <div>
                <h4 className="mb-4 font-mono text-[11px] font-medium uppercase tracking-wider text-gray-500">Visit Us</h4>
                <div className="space-y-3 text-sm text-gray-600">
                  {clinicInfo.address && (
                    <div className="flex items-start gap-2.5">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                      <span>{clinicInfo.address}</span>
                    </div>
                  )}
                  {clinicInfo.hours && (
                    <div className="flex items-start gap-2.5">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                      <span>{clinicInfo.hours}</span>
                    </div>
                  )}
                  {clinicInfo.phone && (
                    <a href={`tel:${clinicInfo.phone}`} className="flex items-center gap-2.5 hover:text-[var(--brand-primary)]">
                      <Phone className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                      <span>{clinicInfo.phone}</span>
                    </a>
                  )}
                  {clinicInfo.email && (
                    <a href={`mailto:${clinicInfo.email}`} className="flex items-center gap-2.5 hover:text-[var(--brand-primary)]">
                      <Mail className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                      <span className="break-all">{clinicInfo.email}</span>
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="mt-12 border-t border-[var(--cs-line)] pt-6 text-center text-xs text-gray-500 md:text-left">
            &copy; {new Date().getFullYear()} {clinicInfo.name}. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
}

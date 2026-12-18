"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { ArrowRight, Menu, Monitor, Moon, Sun, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WordmarkBand } from "@/components/admin/landing/WordmarkBand";
import { ScrollReveal } from "@/components/admin/landing/ScrollReveal";
import { BrandMark } from "@/components/shared/BrandMark";
import { useTheme } from "@/contexts/ThemeContext";
import { Routes } from "@/config/routes";
import { EASE_OUT } from "@/components/admin/landing/MarketingPrimitives";
import {
  MARKETING_NAV,
  MODULES,
  moduleHref,
} from "@/components/admin/landing/marketing-content";

/*
 * Header and footer of the platform (root-domain) site. Lives in the landing
 * route group's layout, so it stays mounted while visitors move between the
 * home page, features, pricing and the hospital/doctor directory.
 */

const THEME_KEY = "rt-theme";
type ThemeMode = "system" | "light" | "dark";

const THEME_BOOT = `(function(){try{var m=localStorage.getItem("${THEME_KEY}");var d=m==="dark"||(m!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("rt-dark",d)}catch(e){}})()`;

function applyThemeMode(mode: ThemeMode) {
  const dark =
    mode === "dark" ||
    (mode === "system" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("rt-dark", dark);
}

const themeListeners = new Set<() => void>();
function subscribeTheme(listener: () => void) {
  themeListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    themeListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
function readThemeMode(): ThemeMode {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

/** Light / Dark / System switch for the public site. */
function ThemeToggle({ className = "" }: { className?: string }) {
  const mode = useSyncExternalStore<ThemeMode>(
    subscribeTheme,
    readThemeMode,
    () => "system",
  );

  useEffect(() => {
    applyThemeMode(mode);
    if (mode !== "system") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyThemeMode("system");
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [mode]);

  const choose = (next: ThemeMode) => {
    if (next === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, next);
    themeListeners.forEach((listener) => listener());
  };

  const options: { value: ThemeMode; label: string; icon: typeof Sun }[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "System", icon: Monitor },
  ];

  return (
    <div
      role="group"
      aria-label="Colour mode"
      className={`inline-flex h-9 items-center gap-0.5 rounded-[3px] border border-gray-300 p-0.5 ${className}`}
    >
      {options.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          title={label}
          aria-label={`${label} mode`}
          aria-pressed={mode === value}
          onClick={() => choose(value)}
          className="flex h-7 w-7 items-center justify-center rounded-[2px] text-gray-500 transition-colors duration-200 hover:text-gray-900 aria-pressed:bg-gray-100 aria-pressed:text-gray-900"
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}

function isActive(pathname: string, href: string): boolean {
  // The proxy serves these pages under /admin internally; compare the
  // visitor-facing path.
  const path = pathname.replace(/^\/admin(?=\/|$)/, "") || "/";
  return path === href || path.startsWith(`${href}/`);
}

export function MarketingShell({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="render-theme min-h-screen bg-white text-gray-900">
        <script
          // Sets the saved colour mode before first paint, so there is no flash.
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_BOOT }}
        />
        <MarketingHeader />
        <ScrollReveal />
        <main id="top" className="marketing-main">
          {children}
        </main>
        <WordmarkBand />
        <MarketingFooter />
      </div>
    </MotionConfig>
  );
}

/** Render's slim announcement strip above the header. */
function PromoBar() {
  const { appName } = useTheme();
  return (
    <div className="flex w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rpromo px-3 py-1.5 text-xs">
      <p className="leading-snug">
        {appName}: the whole hospital on one patient record.
      </p>
      <Link href="/features" className="rpromo-link">
        <span>Learn more</span>
      </Link>
    </div>
  );
}

function MarketingHeader() {
  const { appName } = useTheme();
  const pathname = usePathname() ?? "/";
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 border-b bg-white transition-colors duration-300 ${
        scrolled || menuOpen ? "border-gray-100" : "border-gray-100/0"
      }`}
    >
      <PromoBar />
      <div className="mx-auto flex h-[60px] max-w-screen-2xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <BrandMark className="h-8 w-8" />
          <span className="text-lg font-semibold tracking-tight">{appName}</span>
        </Link>

        <nav
          aria-label="Main"
          className="mr-auto ml-12 hidden items-center gap-12 lg:flex"
        >
          {MARKETING_NAV.map((link) => {
            const active = isActive(pathname, link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`group relative text-sm font-medium transition-colors hover:text-gray-900 ${
                  active ? "text-gray-900" : "text-gray-600"
                }`}
              >
                <span
                  className={`bg-[linear-gradient(currentColor,currentColor)] bg-[length:0%_1px] bg-[position:0_100%] bg-no-repeat transition-[background-size] duration-300 ease-[cubic-bezier(0.8,0.01,0.11,0.98)] group-hover:bg-[length:100%_1px] ${
                    active ? "bg-[length:100%_1px]" : ""
                  }`}
                >
                  {link.label}
                </span>
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-3 lg:flex">
          <ThemeToggle />
          <Link href={Routes.Login} className="rbtn rbtn--outline">
            <span>Sign in</span>
          </Link>
          <Link href={Routes.Register} className="rbtn rbtn--solid">
            <span>Get started</span>
          </Link>
        </div>

        <button
          type="button"
          className="rounded-md p-2 text-gray-700 lg:hidden"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      <AnimatePresence initial={false}>
        {menuOpen && (
          <motion.div
            key="mobile-menu"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: EASE_OUT }}
            className="overflow-hidden border-t border-gray-200 bg-white lg:hidden"
          >
            <div className="flex flex-col gap-1 px-4 py-4">
              {MARKETING_NAV.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  className={`rounded-md px-3 py-2 text-sm font-medium hover:bg-gray-50 ${
                    isActive(pathname, link.href)
                      ? "bg-gray-50 text-gray-900"
                      : "text-gray-700"
                  }`}
                >
                  {link.label}
                </Link>
              ))}
              <ThemeToggle className="mt-3 self-start" />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Link
                  href={Routes.Login}
                  onClick={() => setMenuOpen(false)}
                  className="rbtn rbtn--outline justify-center"
                >
                  <span>Sign in</span>
                </Link>
                <Link
                  href={Routes.Register}
                  onClick={() => setMenuOpen(false)}
                  className="rbtn rbtn--solid justify-center"
                >
                  <span>Get started</span>
                </Link>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

/**
 * Dark footer that ends every page on the platform's name, set huge. The
 * name's letters rise in once they scroll into view, and a brand-coloured
 * light follows the pointer across them.
 */
function MarketingFooter() {
  const { appName } = useTheme();
  const footerRef = useRef<HTMLElement>(null);

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const footer = footerRef.current;
    if (!footer) return;
    const rect = footer.getBoundingClientRect();
    footer.style.setProperty("--fx", `${event.clientX - rect.left}px`);
    footer.style.setProperty("--fy", `${event.clientY - rect.top}px`);
  };

  const linkClass =
    "text-sm font-normal text-gray-400 transition-colors hover:text-white";

  return (
    <footer
      ref={footerRef}
      onPointerMove={onPointerMove}
      className="relative overflow-hidden border-t border-white/10 bg-gray-950 text-white"
      style={{ "--fx": "50%", "--fy": "120%" } as CSSProperties}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(600px circle at var(--fx) var(--fy), color-mix(in srgb, var(--brand-primary) 12%, transparent), transparent 70%)",
        }}
      />

      <div className="relative mx-auto max-w-7xl px-4 pt-20 sm:px-6 lg:px-8">
        <div className="grid gap-12 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
          <div className="sm:col-span-2 lg:col-span-1">
            <div className="flex items-center gap-3">
              <BrandMark className="h-10 w-10" />
              <span className="text-xl font-semibold">{appName}</span>
            </div>
            <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-gray-400">
              Hospital information management for OPD, IPD, pharmacy, lab,
              billing and insurance, on one patient record.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button className="group" asChild>
                <Link href={Routes.Register}>
                  Create your workspace
                  <ArrowRight className="ml-1.5 h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              </Button>
              <Button
                variant="outline"
                className="border-white/15 bg-white/5 text-white hover:bg-white/10 hover:text-white"
                asChild
              >
                <Link href={Routes.Login}>Sign in</Link>
              </Button>
            </div>
          </div>

          <FooterColumn title="Product">
            <FooterLink href="/features" className={linkClass}>
              All features
            </FooterLink>
            <FooterLink href="/pricing" className={linkClass}>
              Plans & pricing
            </FooterLink>
            <FooterLink href="/security" className={linkClass}>
              Security
            </FooterLink>
            <FooterLink href={Routes.Register} className={linkClass}>
              Create workspace
            </FooterLink>
          </FooterColumn>

          <FooterColumn title="Modules">
            {MODULES.slice(0, 6).map((item) => (
              <FooterLink
                key={item.slug}
                href={moduleHref(item)}
                className={linkClass}
              >
                {item.title}
              </FooterLink>
            ))}
          </FooterColumn>

          <FooterColumn title="For patients">
            <FooterLink href="/hospitals" className={linkClass}>
              Find a hospital
            </FooterLink>
            <FooterLink href="/doctors" className={linkClass}>
              Find a doctor
            </FooterLink>
          </FooterColumn>

          <FooterColumn title="Company">
            <FooterLink href="/about" className={linkClass}>
              About
            </FooterLink>
            <FooterLink href="/contact" className={linkClass}>
              Contact
            </FooterLink>
            <FooterLink href={Routes.Login} className={linkClass}>
              Sign in
            </FooterLink>
          </FooterColumn>
        </div>

        <div className="mt-16 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-6 text-sm text-gray-500 sm:flex-row sm:items-center">
          <p>
            © {new Date().getFullYear()} {appName}. All rights reserved.
          </p>
          <a
            href="#top"
            className="group inline-flex items-center gap-2 text-gray-400 transition-colors hover:text-white"
          >
            Back to top
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 transition-transform duration-300 group-hover:-translate-y-0.5">
              <ArrowRight className="h-3.5 w-3.5 -rotate-90" />
            </span>
          </a>
        </div>
      </div>

    </footer>
  );
}

function FooterColumn({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
        {title}
      </p>
      <ul className="mt-5 space-y-3">{children}</ul>
    </div>
  );
}

function FooterLink({
  href,
  className,
  children,
}: {
  href: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <li>
      <Link href={href} className={`${className} link-sweep`}>
        {children}
      </Link>
    </li>
  );
}

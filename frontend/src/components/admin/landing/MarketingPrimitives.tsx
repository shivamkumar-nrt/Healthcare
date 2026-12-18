"use client";

import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Check, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  HillsBackdrop,
  MedicalArt,
  PhotoBackdrop,
  TopoBackdrop,
} from "@/components/admin/landing/Backdrops";
import { InteractiveGridBackground } from "@/components/admin/landing/InteractiveGridBackground";
import { useTheme } from "@/contexts/ThemeContext";
import { Routes } from "@/config/routes";

/*
 * Building blocks shared by every page of the platform site, so inner pages
 * look exactly like the home page: same reveal motion, cards, headings, hero
 * grid and closing call to action.
 */

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** Fades and lifts its children in once they scroll into view. */
export function Reveal({
  children,
  delay = 0,
  className = "h-full",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px 20% 0px" }}
      transition={{ duration: 0.4, delay: Math.min(delay, 0.18), ease: EASE_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** A card with a brand-tinted light that follows the mouse across it. */
export function SpotlightCard({
  children,
  className = "p-6",
}: {
  children: ReactNode;
  className?: string;
}) {
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--x", `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty("--y", `${event.clientY - rect.top}px`);
  };
  return (
    <div
      onPointerMove={onMove}
      className={`group relative h-full overflow-hidden rounded-md border border-gray-200 bg-white transition-colors duration-300 hover:border-gray-900/40 ${className}`}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{
          background:
            "radial-gradient(320px circle at var(--x) var(--y), color-mix(in srgb, var(--brand-primary) 10%, transparent), transparent 70%)",
        }}
      />
      <div className="relative h-full">{children}</div>
    </div>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  description,
  tone = "light",
  align = "center",
  as: Tag = "h2",
}: {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  tone?: "light" | "dark";
  align?: "center" | "left";
  as?: "h1" | "h2";
}) {
  return (
    <div
      className={
        align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-2xl"
      }
    >
      <p
        className="text-sm font-semibold uppercase tracking-wider"
        style={{ color: "var(--brand-primary)" }}
      >
        {eyebrow}
      </p>
      <Tag
        className={`mt-3 text-3xl font-bold tracking-tight sm:text-4xl ${
          tone === "dark" ? "text-white" : ""
        }`}
      >
        {title}
      </Tag>
      {description && (
        <p
          className={`mt-4 text-lg ${tone === "dark" ? "text-gray-400" : "text-gray-600"}`}
        >
          {description}
        </p>
      )}
    </div>
  );
}

export interface Crumb {
  href?: string;
  label: string;
}

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-gray-500">
        {items.map((item, i) => (
          <li key={`${item.label}-${i}`} className="flex items-center gap-1">
            {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-gray-400" />}
            {item.href ? (
              <Link
                href={item.href}
                className="transition-colors hover:text-gray-900"
              >
                {item.label}
              </Link>
            ) : (
              <span aria-current="page" className="font-medium text-gray-700">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Opening band of an inner page: the home hero's interactive grid and brand
 * glow, an eyebrow, the page's single h1 and an optional slot (search, CTA).
 */
export function PageHero({
  eyebrow,
  title,
  description,
  crumbs,
  children,
  align = "center",
}: {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  crumbs?: Crumb[];
  children?: ReactNode;
  align?: "center" | "left";
}) {
  const centered = align === "center";
  return (
    <section className="relative overflow-hidden border-b border-gray-100 pt-28 pb-16 sm:pt-36 sm:pb-20">
      <PhotoBackdrop slot="pageHero" />
      <TopoBackdrop />
      <MedicalArt kind="dna" className="med-dna--right" />
      <MedicalArt kind="ecg" className="med-ecg--band" />
      <InteractiveGridBackground />
      <div aria-hidden className="render-aurora" />
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -top-48 left-1/2 h-[420px] w-[860px] -translate-x-1/2 rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(closest-side, var(--brand-primary), transparent)",
        }}
        initial={{ opacity: 0.12 }}
        animate={{ opacity: [0.12, 0.2, 0.12] }}
        transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }}
      />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {crumbs && crumbs.length > 0 && (
          <div className={centered ? "flex justify-center" : ""}>
            <Breadcrumbs items={crumbs} />
          </div>
        )}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: EASE_OUT }}
          className={`${crumbs?.length ? "mt-6" : ""} ${
            centered ? "mx-auto max-w-3xl text-center" : "max-w-3xl"
          }`}
        >
          <span className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white/90 px-3 py-1 text-xs font-medium text-gray-600 shadow-sm backdrop-blur">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: "var(--brand-primary)" }}
            />
            {eyebrow}
          </span>
          <h1 className="mt-5 text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
            {title}
          </h1>
          {description && (
            <p
              className={`mt-5 text-lg leading-relaxed text-gray-600 ${
                centered ? "mx-auto max-w-2xl" : "max-w-2xl"
              }`}
            >
              {description}
            </p>
          )}
        </motion.div>
        {children && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.12, ease: EASE_OUT }}
            className="mt-10"
          >
            {children}
          </motion.div>
        )}
      </div>
    </section>
  );
}

/** Brand-coloured tick list item, as used across the site. */
export function TickItem({
  children,
  tone = "light",
}: {
  children: ReactNode;
  tone?: "light" | "dark";
}) {
  return (
    <li
      className={`flex items-start gap-3 text-sm ${
        tone === "dark" ? "text-gray-300" : "text-gray-700"
      }`}
    >
      <Check
        className="mt-0.5 h-4 w-4 shrink-0"
        style={{ color: "var(--brand-primary)" }}
      />
      <span>{children}</span>
    </li>
  );
}

/** Full-bleed dark closing band, identical on every page. */
export function CtaBand({
  eyebrow = "Get started today",
  title,
  description = "Set up your workspace in minutes. Add branches, departments and staff, and start admitting patients the same day.",
}: {
  eyebrow?: string;
  title?: ReactNode;
  description?: string;
}) {
  const { appName } = useTheme();
  return (
    <section className="relative overflow-hidden bg-gray-950 py-24 text-white sm:py-32">
      <PhotoBackdrop slot="cta" />
      <HillsBackdrop className="hills--dark" />
      <MedicalArt kind="skyline" className="text-white" />
      <InteractiveGridBackground tone="dark" />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-56 left-1/2 h-[460px] w-[1000px] -translate-x-1/2 rounded-full opacity-40 blur-3xl"
        style={{
          background:
            "radial-gradient(closest-side, var(--brand-primary), transparent)",
        }}
      />
      <div className="relative mx-auto max-w-5xl px-4 text-center sm:px-6 lg:px-8">
        <Reveal>
          <p
            className="text-sm font-semibold uppercase tracking-wider"
            style={{ color: "var(--brand-primary)" }}
          >
            {eyebrow}
          </p>
          <h2 className="mt-5 text-4xl font-semibold tracking-tight sm:text-6xl">
            {title ?? (
              <>
                Bring your hospital onto{" "}
                <span style={{ color: "var(--brand-primary)" }}>{appName}</span>
              </>
            )}
          </h2>
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-gray-400">
            {description}
          </p>
          <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row">
            <Button
              size="lg"
              className="group shadow-lg shadow-[color-mix(in_srgb,var(--brand-primary)_35%,transparent)]"
              asChild
            >
              <Link href={Routes.Register}>
                Create your workspace
                <ArrowRight className="ml-1.5 h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white"
              asChild
            >
              <Link href="/pricing">See pricing</Link>
            </Button>
          </div>
          <ul className="mx-auto mt-12 flex max-w-3xl flex-wrap justify-center gap-x-8 gap-y-3 text-sm text-gray-400">
            {[
              "No servers to install",
              "Every department on one record",
              "Add branches as you grow",
            ].map((point) => (
              <li key={point} className="flex items-center gap-2">
                <Check
                  className="h-4 w-4"
                  style={{ color: "var(--brand-primary)" }}
                />
                {point}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

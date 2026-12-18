"use client";

import Link from "next/link";
import {
  ArrowRight,
  Building2,
  CalendarCheck,
  Database,
  Eye,
  FileLock2,
  Fingerprint,
  KeyRound,
  Mail,
  Phone,
  Search,
  ServerCog,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/contexts/ThemeContext";
import { Routes } from "@/config/routes";
import { ModuleVisual } from "@/components/admin/landing/ModuleVisuals";
import {
  RolesScroller,
  SecuritySection,
  StatementReveal,
} from "@/components/admin/landing/LandingSections";
import {
  CtaBand,
  PageHero,
  Reveal,
  SectionHeading,
  SpotlightCard,
  TickItem,
} from "@/components/admin/landing/MarketingPrimitives";
import {
  PricingBackdrop,
  PricingPlans,
} from "@/components/admin/landing/PricingPlans";
import {
  MODULES,
  moduleHref,
  type ModuleCard,
} from "@/components/admin/landing/marketing-content";

/*
 * Bodies of the platform's marketing pages. Each route's page.tsx is a server
 * component that owns the SEO metadata and renders one of these.
 */

// ── /features ───────────────────────────────────────────────────────────────

export function FeaturesOverview() {
  return (
    <>
      <PageHero
        eyebrow={`${MODULES.length} connected modules`}
        title={
          <>
            Every department,{" "}
            <span style={{ color: "var(--brand-primary)" }}>one system</span>
          </>
        }
        description="Start with the modules you need and switch on more as you grow. Every module shares the same patient, billing and staff data."
        crumbs={[{ href: "/", label: "Home" }, { label: "Features" }]}
      >
        <div className="flex flex-col justify-center gap-3 sm:flex-row">
          <Button size="lg" className="group" asChild>
            <Link href={Routes.Register}>
              Get started
              <ArrowRight className="ml-1.5 h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Link>
          </Button>
          <Button size="lg" variant="outline" className="bg-white/80" asChild>
            <Link href="/pricing">See pricing</Link>
          </Button>
        </div>
      </PageHero>

      <section className="bg-gray-50/60 py-20 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((feature, i) => (
              <Reveal key={feature.slug} delay={0.05 * (i % 3)}>
                <ModuleTile feature={feature} />
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <StatementReveal />
      <CtaBand />
    </>
  );
}

function ModuleTile({ feature }: { feature: ModuleCard }) {
  return (
    <Link href={moduleHref(feature)} className="block h-full">
      <SpotlightCard className="flex flex-col p-6">
        <div className="flex h-full flex-col">
          <div
            className="flex h-12 w-12 items-center justify-center rounded-xl text-white shadow-lg shadow-[color-mix(in_srgb,var(--brand-primary)_35%,transparent)] transition-transform duration-300 group-hover:scale-110"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            <feature.icon className="h-5 w-5" />
          </div>
          <h2 className="mt-6 text-lg font-semibold">{feature.title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-gray-600">
            {feature.description}
          </p>
          <ul className="mt-5 space-y-2.5">
            {feature.points.map((point) => (
              <TickItem key={point}>{point}</TickItem>
            ))}
          </ul>
          <div className="min-h-6 flex-1" />
          <span
            className="inline-flex items-center gap-1.5 text-sm font-semibold"
            style={{ color: "var(--brand-primary)" }}
          >
            Explore {feature.title}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </span>
        </div>
      </SpotlightCard>
    </Link>
  );
}

// ── /features/[slug] ────────────────────────────────────────────────────────

export function FeatureDetail({ slug }: { slug: string }) {
  const { currencySymbol } = useTheme();
  const index = MODULES.findIndex((item) => item.slug === slug);
  const feature = MODULES[index];
  if (!feature) return null;
  const related = [1, 2, 3].map(
    (offset) => MODULES[(index + offset) % MODULES.length],
  );

  return (
    <>
      <PageHero
          align="left"
          eyebrow={feature.title}
          crumbs={[
            { href: "/", label: "Home" },
            { href: "/features", label: "Features" },
            { label: feature.title },
          ]}
          title={feature.seoTitle}
          description={feature.overview}
        >
          <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <ul className="space-y-3">
                {feature.points.map((point) => (
                  <TickItem key={point}>{point}</TickItem>
                ))}
              </ul>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button size="lg" className="group" asChild>
                  <Link href={Routes.Register}>
                    Get started
                    <ArrowRight className="ml-1.5 h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </Link>
                </Button>
                <Button size="lg" variant="outline" className="bg-white/80" asChild>
                  <Link href="/pricing">See pricing</Link>
                </Button>
              </div>
            </div>
            <div aria-hidden className="relative flex justify-center lg:justify-end">
              <div
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "radial-gradient(closest-side, color-mix(in srgb, var(--brand-primary) 12%, transparent), transparent)",
                }}
              />
              <div className="relative scale-105">
                <ModuleVisual title={feature.title} currency={currencySymbol} />
              </div>
            </div>
          </div>
        </PageHero>

      <section className="py-20 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <SectionHeading
              eyebrow="What it does"
              title={`Inside ${feature.title}`}
              description="Built around how the department actually works, and connected to every other desk."
            />
          </Reveal>
          <div className="mt-14 grid gap-6 md:grid-cols-2">
            {feature.capabilities.map((capability, i) => (
              <Reveal key={capability.title} delay={0.08 * i}>
                <SpotlightCard className="p-7">
                  <span
                    className="text-xs font-semibold tabular-nums"
                    style={{ color: "var(--brand-primary)" }}
                  >
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-3 text-lg font-semibold">{capability.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">
                    {capability.detail}
                  </p>
                </SpotlightCard>
              </Reveal>
            ))}
          </div>

          <Reveal className="mt-14">
            <div className="flex flex-col items-center justify-center gap-3 text-center sm:flex-row">
              <span className="text-sm font-medium text-gray-500">Used by</span>
              <div className="flex flex-wrap justify-center gap-2">
                {feature.usedBy.map((role) => (
                  <span
                    key={role}
                    className="rounded-full border border-gray-200 bg-white px-3 py-1 text-sm font-medium text-gray-700"
                  >
                    {role}
                  </span>
                ))}
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="border-t border-gray-100 bg-gray-50/60 py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <SectionHeading
              eyebrow="Works with"
              title="Connected to the rest of the hospital"
              description="Data entered once flows to every module that needs it."
            />
          </Reveal>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {related.map((item, i) => (
              <Reveal key={item.slug} delay={0.08 * i}>
                <ModuleTile feature={item} />
              </Reveal>
            ))}
          </div>
          <div className="mt-10 text-center">
            <Link
              href="/features"
              className="inline-flex items-center gap-1.5 text-sm font-semibold"
              style={{ color: "var(--brand-primary)" }}
            >
              See all {MODULES.length} modules
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      <CtaBand />
    </>
  );
}

// ── /pricing ────────────────────────────────────────────────────────────────

const PRICING_FAQ: Array<{ q: string; a: string }> = [
  {
    q: "Is there anything to install?",
    a: "No. Everything runs in the browser, and your hospital gets its own secure address the moment you sign up.",
  },
  {
    q: "Can I change plans later?",
    a: "Yes. Move to a bigger plan as you add users and branches; the change applies from your next billing cycle.",
  },
  {
    q: "Do longer terms cost less?",
    a: "Yes. Plans billed for longer terms cost less per month. The lowest monthly price is shown on each plan.",
  },
  {
    q: "Is my hospital's data kept separate?",
    a: "Every hospital's data is isolated from every other's, and staff only see what their role allows.",
  },
  {
    q: "Does every plan include a public website?",
    a: "Every hospital gets a public website with its doctors and online booking, and is listed in the hospital and doctor directory.",
  },
  {
    q: "How do we get started?",
    a: "Create your workspace, add your branches, departments and staff, and you can start seeing patients the same day.",
  },
];

export function PricingPageContent() {
  return (
    <>
      <PageHero
        eyebrow="Pricing"
        title={
          <>
            Simple plans that{" "}
            <span style={{ color: "var(--brand-primary)" }}>scale</span> with
            your hospital
          </>
        }
        description="Pick a plan to start. Longer terms cost less per month, and you can add users and branches as you grow."
        crumbs={[{ href: "/", label: "Home" }, { label: "Pricing" }]}
      />
      <section className="relative overflow-hidden bg-gray-50/60 py-20 sm:py-24">
        <PricingBackdrop />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <PricingPlans />
        </div>
      </section>

      <section className="border-t border-gray-100 py-20 sm:py-28">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <SectionHeading
              eyebrow="FAQ"
              title="Questions about plans"
              description="Anything else? Get in touch and we will help you choose."
            />
          </Reveal>
          <div className="mt-14 divide-y divide-gray-200 border-y border-gray-200">
            {PRICING_FAQ.map((item) => (
              <details key={item.q} className="group py-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 text-left text-base font-semibold text-gray-900">
                  <h3>{item.q}</h3>
                  <span
                    aria-hidden
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-gray-200 text-lg leading-none transition-transform duration-300 group-open:rotate-45"
                    style={{ color: "var(--brand-primary)" }}
                  >
                    +
                  </span>
                </summary>
                <p className="mt-3 pr-12 text-sm leading-relaxed text-gray-600">
                  {item.a}
                </p>
              </details>
            ))}
          </div>
          <p className="mt-10 text-center text-sm text-gray-600">
            Still deciding?{" "}
            <Link
              href="/contact"
              className="font-semibold underline-offset-4 hover:underline"
              style={{ color: "var(--brand-primary)" }}
            >
              Talk to us
            </Link>
          </p>
        </div>
      </section>
      <CtaBand />
    </>
  );
}

// ── /about ──────────────────────────────────────────────────────────────────

const VALUES: Array<{ icon: LucideIcon; title: string; text: string }> = [
  {
    icon: Stethoscope,
    title: "Built around the patient record",
    text: "Every desk works on the same record, so nothing is typed twice and nothing gets lost between departments.",
  },
  {
    icon: Users,
    title: "Made for every role",
    text: "Doctors, nurses, front desk, pharmacy, lab and accounts each get the screens they need and nothing they don't.",
  },
  {
    icon: Building2,
    title: "Grows with the hospital",
    text: "Start as a single clinic, add departments, beds and branches, and keep one account the whole way.",
  },
  {
    icon: ShieldCheck,
    title: "Secure by default",
    text: "Each hospital's data is isolated, access follows roles, and important changes are recorded.",
  },
];

export function AboutContent() {
  const { appName } = useTheme();
  return (
    <>
      <PageHero
        eyebrow={`About ${appName}`}
        title={
          <>
            Software that lets hospitals{" "}
            <span style={{ color: "var(--brand-primary)" }}>focus on care</span>
          </>
        }
        description={`${appName} connects the front desk, wards, OT, pharmacy, lab, billing and insurance desk, so every department works from the same patient record.`}
        crumbs={[{ href: "/", label: "Home" }, { label: "About" }]}
      />
      <section className="py-20 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <SectionHeading
              eyebrow="What we believe"
              title="Principles behind the product"
            />
          </Reveal>
          <div className="mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {VALUES.map((value, i) => (
              <Reveal key={value.title} delay={0.08 * i}>
                <SpotlightCard>
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-xl text-white shadow-lg shadow-[color-mix(in_srgb,var(--brand-primary)_35%,transparent)]"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                  >
                    <value.icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-6 text-lg font-semibold">{value.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">
                    {value.text}
                  </p>
                </SpotlightCard>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      <StatementReveal />
      <RolesScroller />
      <CtaBand />
    </>
  );
}

// ── /security ───────────────────────────────────────────────────────────────

const SECURITY_POINTS: Array<{ icon: LucideIcon; title: string; text: string }> = [
  {
    icon: Database,
    title: "Hospital-level isolation",
    text: "Each hospital's records are separated from every other hospital's at every request, not just in the interface.",
  },
  {
    icon: UserCheck,
    title: "Role-based access",
    text: "Staff see and change only what their role and branch allow, from the front desk to management.",
  },
  {
    icon: Fingerprint,
    title: "Strong sign-in",
    text: "One-time codes and authenticator apps protect every staff login, with sessions bound to the hospital's own address.",
  },
  {
    icon: Eye,
    title: "Activity log",
    text: "Important changes are recorded with who made them and when, with sensitive values masked.",
  },
  {
    icon: KeyRound,
    title: "Protected credentials",
    text: "Passwords are hashed with modern algorithms and session tokens never reach browser scripts.",
  },
  {
    icon: FileLock2,
    title: "Private documents",
    text: "Reports and documents are only served to signed-in users of the hospital that owns them.",
  },
  {
    icon: ServerCog,
    title: "Hardened by default",
    text: "Rate limiting on sign-in, strict input validation and no internal details in error messages.",
  },
  {
    icon: ShieldCheck,
    title: "Patient in control",
    text: "Patients see their own records on their own login, and nothing from other patients or hospitals.",
  },
];

export function SecurityContent() {
  return (
    <>
      <PageHero
        eyebrow="Security"
        title={
          <>
            Patient data,{" "}
            <span style={{ color: "var(--brand-primary)" }}>
              kept where it belongs
            </span>
          </>
        }
        description="Security is built into every layer, from how hospitals are kept apart to how each staff member signs in."
        crumbs={[{ href: "/", label: "Home" }, { label: "Security" }]}
      />
      <section className="py-20 sm:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {SECURITY_POINTS.map((point, i) => (
              <Reveal key={point.title} delay={0.05 * (i % 4)}>
                <SpotlightCard>
                  <point.icon
                    className="h-6 w-6"
                    style={{ color: "var(--brand-primary)" }}
                  />
                  <h2 className="mt-5 text-base font-semibold">{point.title}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">
                    {point.text}
                  </p>
                </SpotlightCard>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      <SecuritySection />
      <CtaBand />
    </>
  );
}

// ── /contact ────────────────────────────────────────────────────────────────

export function ContactContent({
  email,
  phone,
}: {
  email: string | null;
  phone: string | null;
}) {
  const cards: Array<{
    icon: LucideIcon;
    title: string;
    text: string;
    action: { href: string; label: string; external?: boolean } | null;
  }> = [
    {
      icon: Mail,
      title: "Email us",
      text: "Questions about plans, setup or moving from another system.",
      action: email ? { href: `mailto:${email}`, label: email, external: true } : null,
    },
    {
      icon: Phone,
      title: "Call us",
      text: "Talk to someone who can help you get your hospital set up.",
      action: phone ? { href: `tel:${phone}`, label: phone, external: true } : null,
    },
    {
      icon: CalendarCheck,
      title: "Start now",
      text: "Create your workspace and set up your hospital in minutes.",
      action: { href: Routes.Register, label: "Create your workspace" },
    },
    {
      icon: Search,
      title: "Looking for a doctor?",
      text: "Patients: find a hospital or doctor and book with them directly.",
      action: { href: "/doctors", label: "Find a doctor" },
    },
  ];

  return (
    <>
      <PageHero
        eyebrow="Contact"
        title={
          <>
            Let&apos;s talk about{" "}
            <span style={{ color: "var(--brand-primary)" }}>your hospital</span>
          </>
        }
        description="Whether you run a single clinic or a multi-branch hospital, we will help you get started."
        crumbs={[{ href: "/", label: "Home" }, { label: "Contact" }]}
      />
      <section className="bg-gray-50/60 py-20 sm:py-28">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 sm:px-6 md:grid-cols-2 lg:px-8">
          {cards
            .filter((card) => card.action)
            .map((card, i) => (
              <Reveal key={card.title} delay={0.08 * i}>
                <SpotlightCard className="p-8">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-xl text-white shadow-lg shadow-[color-mix(in_srgb,var(--brand-primary)_35%,transparent)]"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                  >
                    <card.icon className="h-5 w-5" />
                  </div>
                  <h2 className="mt-6 text-xl font-semibold">{card.title}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">
                    {card.text}
                  </p>
                  {card.action &&
                    (card.action.external ? (
                      <a
                        href={card.action.href}
                        className="mt-6 inline-flex items-center gap-1.5 break-all text-sm font-semibold"
                        style={{ color: "var(--brand-primary)" }}
                      >
                        {card.action.label}
                        <ArrowRight className="h-4 w-4 shrink-0" />
                      </a>
                    ) : (
                      <Link
                        href={card.action.href}
                        className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold"
                        style={{ color: "var(--brand-primary)" }}
                      >
                        {card.action.label}
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    ))}
                </SpotlightCard>
              </Reveal>
            ))}
        </div>
      </section>
      <CtaBand />
    </>
  );
}

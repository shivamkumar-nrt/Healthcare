"use client";

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import Link from "next/link";
import {
  AnimatePresence,
  animate,
  motion,
  useInView,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
  type Variants,
} from "motion/react";
import {
  Activity,
  ArrowRight,
  BedDouble,
  Building2,
  Check,
  ClipboardList,
  FlaskConical,
  HeartPulse,
  Rocket,
  Settings2,
  ShieldCheck,
  Stethoscope,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  HillsBackdrop,
  MedicalArt,
  MeshBackdrop,
  PhotoBackdrop,
  TopoBackdrop,
} from "@/components/admin/landing/Backdrops";
import { InteractiveGridBackground } from "@/components/admin/landing/InteractiveGridBackground";
import { ModuleVisual } from "@/components/admin/landing/ModuleVisuals";
import {
  RolesScroller,
  SecuritySection,
  StatementReveal,
} from "@/components/admin/landing/LandingSections";
import {
  CtaBand,
  EASE_OUT,
  Reveal,
  SectionHeading,
  SpotlightCard,
} from "@/components/admin/landing/MarketingPrimitives";
import {
  PricingBackdrop,
  PricingPlans,
} from "@/components/admin/landing/PricingPlans";
import {
  MODULES,
  moduleHref,
} from "@/components/admin/landing/marketing-content";
import { useTheme } from "@/contexts/ThemeContext";
import { Routes } from "@/config/routes";

/*
 * Platform landing page (root domain).
 *
 * Every brand value — name, mark, colours — comes from Settings › Branding
 * through ThemeContext and the --brand-* variables, and pricing is read live
 * from the plans the platform admin publishes, so nothing here has to be edited
 * when the platform is renamed or re-priced.
 */

const HERO_POINTS = ["OPD + IPD", "Pharmacy & Lab", "Insurance & TPA"];

const STEPS: Array<{ icon: LucideIcon; title: string; description: string }> = [
  {
    icon: Rocket,
    title: "Create your workspace",
    description:
      "Pick a plan and get your hospital's own secure address in a few minutes.",
  },
  {
    icon: Settings2,
    title: "Set up your hospital",
    description:
      "Add branches, departments, wards and beds, then invite doctors and staff by role.",
  },
  {
    icon: HeartPulse,
    title: "Start seeing patients",
    description:
      "Register, consult, admit, bill and discharge from day one, all on one record.",
  },
];

const JOURNEY: Array<{ icon: LucideIcon; title: string; detail: string }> = [
  {
    icon: UserRound,
    title: "Registration",
    detail: "UHID, visit and token created at the front desk.",
  },
  {
    icon: Stethoscope,
    title: "Consultation",
    detail: "Vitals, diagnosis and e-prescription by the doctor.",
  },
  {
    icon: FlaskConical,
    title: "Lab & Pharmacy",
    detail: "Orders reach the lab and pharmacy counter instantly.",
  },
  {
    icon: BedDouble,
    title: "Admission",
    detail: "Bed, rounds, nursing and OT on the same record.",
  },
  {
    icon: ShieldCheck,
    title: "Billing & TPA",
    detail: "Running bill, packages and cashless claims.",
  },
  {
    icon: ClipboardList,
    title: "Discharge",
    detail: "Summary, final bill and follow-up, ready together.",
  },
];


const heroContainer: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.09, delayChildren: 0.05 } },
};

const fadeUp: Variants = {
  hidden: { opacity: 0, y: 22 },
  show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: EASE_OUT } },
};

export default function Landing() {
  const { appName, currencySymbol } = useTheme();
  const reduceMotion = useReducedMotion();

  // Pointer position over the hero, -0.5..0.5, tilts the product mockup.
  const heroX = useMotionValue(0);
  const heroY = useMotionValue(0);
  const tiltX = useSpring(useTransform(heroY, [-0.5, 0.5], [7, -7]), {
    stiffness: 120,
    damping: 18,
  });
  const tiltY = useSpring(useTransform(heroX, [-0.5, 0.5], [-9, 9]), {
    stiffness: 120,
    damping: 18,
  });

  const onHeroPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (reduceMotion || event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    heroX.set((event.clientX - rect.left) / rect.width - 0.5);
    heroY.set((event.clientY - rect.top) / rect.height - 0.5);
  };

  const onHeroPointerLeave = () => {
    heroX.set(0);
    heroY.set(0);
  };

  return (
    <>
  {/* ── Hero ───────────────────────────────────────────────── */}
  <section
    className="relative overflow-hidden pt-28 sm:pt-32"
    onPointerMove={onHeroPointerMove}
    onPointerLeave={onHeroPointerLeave}
  >
    <InteractiveGridBackground />
    <div className="relative mx-auto grid max-w-screen-2xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:px-8">
      <motion.div
        variants={heroContainer}
        initial="hidden"
        animate="show"
      >
        <motion.span
          variants={fadeUp}
          className="inline-flex items-center gap-2 rounded-[3px] border border-gray-200 px-2.5 py-1 text-[11px] uppercase tracking-wider text-gray-600"
        >
          <span className="relative flex h-2 w-2">
            <span
              className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 motion-reduce:animate-none"
              style={{ backgroundColor: "var(--brand-primary)" }}
            />
            <span
              className="relative inline-flex h-2 w-2 rounded-full"
              style={{ backgroundColor: "var(--brand-primary)" }}
            />
          </span>
          Hospital Information Management System
        </motion.span>
        <motion.h1
          variants={fadeUp}
          className="mt-7 text-5xl font-medium leading-[1.04] tracking-[-0.045em] sm:text-6xl xl:text-7xl"
        >
          Run your entire hospital on one platform.
        </motion.h1>
        <motion.p
          variants={fadeUp}
          className="mt-6 max-w-xl text-lg leading-relaxed text-gray-600"
        >
          {appName} connects the front desk, wards, OT, pharmacy, lab,
          billing and insurance desk, so every department works from the
          same patient record.
        </motion.p>
        <motion.div
          variants={fadeUp}
          className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center"
        >
          <Button size="lg" className="group" asChild>
            <Link href={Routes.Register}>
              Get started
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Link>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <a href="#pricing">See pricing</a>
          </Button>
          <Link
            href="/hospitals"
            className="link-sweep inline-flex items-center gap-2 px-2 py-2 text-sm font-medium text-gray-600 hover:text-gray-900"
          >
            <Building2 className="h-4 w-4" />
            Browse hospitals
          </Link>
        </motion.div>
        <motion.ul
          variants={fadeUp}
          className="mt-8 flex flex-wrap gap-x-6 gap-y-2"
        >
          {HERO_POINTS.map((point) => (
            <li
              key={point}
              className="flex items-center gap-2 text-sm text-gray-600"
            >
              <Check
                className="h-4 w-4"
                style={{ color: "var(--brand-primary)" }}
              />
              {point}
            </li>
          ))}
        </motion.ul>
      </motion.div>

      {/* Product panel: the aurora "hills" with the live overview on top. */}
      <div className="hero-panel relative flex items-center overflow-hidden rounded-md border border-gray-200 lg:min-h-[560px]">
        <PhotoBackdrop slot="hero" />
        <HillsBackdrop />
        <div aria-hidden className="render-aurora render-aurora--panel" />
        <MedicalArt kind="pattern" className="text-gray-900" />
        <MedicalArt kind="ecg" className="med-ecg--hero" />
        <div className="relative w-full px-4 py-10 sm:px-8 sm:py-14">
          <div className="mx-auto max-w-xl">
            <DashboardMockup appName={appName} tiltX={tiltX} tiltY={tiltY} />
          </div>
        </div>
      </div>
    </div>
    <div className="h-14 sm:h-20" />
  </section>

  {/* ── Module marquee ─────────────────────────────────────── */}
  <section className="overflow-hidden border-y border-gray-100 bg-gray-50/60 py-8">
    <p className="mb-5 text-center text-xs font-medium uppercase tracking-[0.08em] text-gray-500">
      Every department, one patient record
    </p>
    <div
      className="relative"
      style={{
        maskImage:
          "linear-gradient(to right, transparent, black 12%, black 88%, transparent)",
        WebkitMaskImage:
          "linear-gradient(to right, transparent, black 12%, black 88%, transparent)",
      }}
    >
      <motion.div
        className="flex w-max gap-12 pr-12 text-sm font-medium text-gray-500"
        animate={{ x: ["0%", "-50%"] }}
        transition={{ duration: 38, repeat: Infinity, ease: "linear" }}
      >
        {[...MODULES, ...MODULES].map((module, i) => (
          <span
            key={`${module.title}-${i}`}
            aria-hidden={i >= MODULES.length}
            className="flex shrink-0 items-center gap-2"
          >
            <module.icon
              className="h-4 w-4"
              style={{ color: "var(--brand-primary)" }}
            />
            {module.title}
          </span>
        ))}
      </motion.div>
    </div>
  </section>

  {/* ── How it works ───────────────────────────────────────── */}
  <section id="how-it-works" className="relative scroll-mt-20 py-20 sm:py-32">
    <TopoBackdrop />
    <div className="relative mx-auto max-w-screen-2xl px-4 sm:px-6 lg:px-8">
      <h2 className="max-w-3xl text-5xl font-medium sm:text-6xl lg:text-7xl">
        Live in three steps.
      </h2>
      <p className="mt-6 max-w-xl text-lg leading-relaxed text-gray-600">
        No servers to install. Sign up, set up and start the same day.
      </p>
      <ol className="mt-16 grid gap-14 md:grid-cols-3 md:gap-12 lg:mt-24 lg:gap-20">
        {STEPS.map((step, i) => (
          <li key={step.title} className="flex flex-col gap-6">
            <div className="flex items-center gap-4">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] text-sm font-medium text-white"
                style={{ backgroundColor: "var(--brand-primary)" }}
              >
                {i + 1}
              </span>
              <span
                aria-hidden
                className="step-line h-px flex-1 bg-gray-200 md:last:hidden"
              />
            </div>
            <div className="flex flex-col gap-3">
              <h3 className="text-2xl font-medium">{step.title}</h3>
              <p className="leading-relaxed text-gray-600">
                {step.description}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  </section>

  {/* ── Statement (scroll-lit words) ───────────────────────── */}
  <StatementReveal />

  {/* ── Patient journey (dark) ─────────────────────────────── */}
  <JourneySection />

  {/* ── Modules ────────────────────────────────────────────── */}
  <section
    id="modules"
    className="relative scroll-mt-20 border-t border-gray-100 bg-gray-50/40 pt-20 pb-10 sm:pt-28"
  >
    <MeshBackdrop />
    <MedicalArt kind="pattern" className="text-gray-900" />
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <Reveal>
        <SectionHeading
          eyebrow="Modules"
          title="Every department, one connected system"
          description="Start with what you need and switch on more as you grow. Every module shares the same patient, billing and staff data."
        />
      </Reveal>
    </div>
    <ModuleShowcase currencySymbol={currencySymbol} />
  </section>

  {/* ── Roles (pinned sideways scroll) + security ──────────── */}
  <RolesScroller />
  <SecuritySection />

      {/* ── Pricing (live from Plans) ──────────────────────────── */}
      <section
        id="pricing"
        className="relative scroll-mt-20 overflow-hidden border-t border-gray-100 bg-gray-50/60 py-20 sm:py-28"
      >
        <PricingBackdrop />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <Reveal>
            <SectionHeading
              eyebrow="Pricing"
              title="Simple plans that scale with your hospital"
              description="Pick a plan to start. Longer terms cost less per month."
            />
          </Reveal>
          <div className="mt-14">
            <PricingPlans limit={3} />
          </div>
          <p className="mt-10 text-center text-sm text-gray-500">
            <Link
              href="/pricing"
              className="font-medium underline-offset-4 hover:underline"
              style={{ color: "var(--brand-primary)" }}
            >
              See all plans, compare and read the pricing FAQ
            </Link>
          </p>
        </div>
      </section>

      {/* ── Directory teaser ───────────────────────────────────── */}
      <DirectoryTeaser />

      {/* ── Closing CTA: full-bleed dark band ─────────────────── */}
      <CtaBand />
    </>
  );
}

/** Points patients to the public hospital and doctor directory. */
function DirectoryTeaser() {
  const cards = [
    {
      href: "/hospitals",
      icon: Building2,
      title: "Find a hospital",
      text: "Search hospitals and clinics by city and specialty, see their departments and doctors, and book on their own website.",
      cta: "Browse hospitals",
    },
    {
      href: "/doctors",
      icon: Stethoscope,
      title: "Find a doctor",
      text: "Search doctors by specialty, city or hospital, compare experience and fees, and see when they consult.",
      cta: "Browse doctors",
    },
  ];
  return (
    <section className="border-t border-gray-100 py-20 sm:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <SectionHeading
            eyebrow="For patients"
            title="Looking for care, not software?"
            description="Every hospital on the platform can be found here, with its doctors, specialties and timings."
          />
        </Reveal>
        <div className="mx-auto mt-14 grid max-w-5xl gap-6 md:grid-cols-2">
          {cards.map((card, i) => (
            <Reveal key={card.href} delay={0.1 * i}>
              <Link href={card.href} className="block h-full">
                <SpotlightCard className="p-8">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-xl text-white shadow-lg shadow-[color-mix(in_srgb,var(--brand-primary)_35%,transparent)] transition-transform duration-300 group-hover:scale-110"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                  >
                    <card.icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-6 text-xl font-semibold">{card.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-gray-600">
                    {card.text}
                  </p>
                  <span
                    className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold"
                    style={{ color: "var(--brand-primary)" }}
                  >
                    {card.cta}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </SpotlightCard>
              </Link>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}


/** Counts up from zero the first time it scrolls into view. */
function CountUp({ value, suffix = "" }: { value: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const node = ref.current;
    if (!inView || !node) return;
    if (reduceMotion) {
      node.textContent = `${value}${suffix}`;
      return;
    }
    const controls = animate(0, value, {
      duration: 1.4,
      delay: 0.5,
      ease: EASE_OUT,
      onUpdate: (latest) => {
        node.textContent = `${Math.round(latest)}${suffix}`;
      },
    });
    return () => controls.stop();
  }, [inView, reduceMotion, suffix, value]);

  return <span ref={ref}>0{suffix}</span>;
}

/**
 * Dark band showing one patient moving through the hospital. The track fills
 * as the section scrolls past, and each stage lights up when the fill reaches
 * it. Shares the hero's interactive box grid, in its dark tone.
 */
function JourneySection() {
  const trackRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: trackRef,
    offset: ["start 80%", "end 55%"],
  });
  const progress = useSpring(scrollYProgress, { stiffness: 90, damping: 24 });

  return (
    <section className="relative overflow-hidden bg-gray-950 py-20 text-white sm:py-28">
      <PhotoBackdrop slot="journey" />
      <HillsBackdrop className="hills--dark" />
      <MedicalArt kind="skyline" className="text-white" />
      <MedicalArt kind="ecg" className="med-ecg--band" />
      <InteractiveGridBackground tone="dark" />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-48 left-1/2 h-[420px] w-[820px] -translate-x-1/2 rounded-full opacity-30 blur-3xl"
        style={{
          background:
            "radial-gradient(closest-side, var(--brand-primary), transparent)",
        }}
      />
      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <Reveal>
          <SectionHeading
            tone="dark"
            eyebrow="Patient journey"
            title="One record, from registration to discharge"
            description="Every desk picks up where the last one left off. No re-entering details, no paper files chasing the patient."
          />
        </Reveal>

        <div ref={trackRef} className="relative mt-16">
          {/* desktop track */}
          <div className="absolute left-[8.33%] right-[8.33%] top-7 hidden h-0.5 rounded-full bg-white/10 lg:block" />
          <motion.div
            className="absolute left-[8.33%] right-[8.33%] top-7 hidden h-0.5 origin-left rounded-full lg:block"
            style={{
              scaleX: progress,
              backgroundColor: "var(--brand-primary)",
              boxShadow: "0 0 12px var(--brand-primary)",
            }}
          />
          {/* mobile track */}
          <div className="absolute bottom-7 left-7 top-7 w-0.5 rounded-full bg-white/10 lg:hidden" />
          <motion.div
            className="absolute bottom-7 left-7 top-7 w-0.5 origin-top rounded-full lg:hidden"
            style={{
              scaleY: progress,
              backgroundColor: "var(--brand-primary)",
            }}
          />

          <ol className="relative grid gap-10 lg:grid-cols-6 lg:gap-4">
            {JOURNEY.map((stage, i) => (
              <JourneyStage
                key={stage.title}
                stage={stage}
                threshold={i / (JOURNEY.length - 1)}
                progress={progress}
              />
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function JourneyStage({
  stage,
  threshold,
  progress,
}: {
  stage: (typeof JOURNEY)[number];
  threshold: number;
  progress: MotionValue<number>;
}) {
  const lit = useTransform(
    progress,
    [Math.max(0, threshold - 0.08), Math.max(0.0001, threshold)],
    [0, 1],
  );
  return (
    <li className="flex items-start gap-5 lg:flex-col lg:items-center lg:text-center">
      <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/15 bg-gray-900">
        <motion.span
          aria-hidden
          className="absolute inset-0 rounded-2xl"
          style={{
            opacity: lit,
            backgroundColor: "var(--brand-primary)",
            boxShadow: "0 0 28px var(--brand-primary)",
          }}
        />
        <stage.icon className="relative h-6 w-6" />
      </div>
      <div className="lg:mt-5">
        <h3 className="text-base font-semibold">{stage.title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-gray-400">
          {stage.detail}
        </p>
      </div>
    </li>
  );
}

/**
 * The modules, one at a time, without cards. On large screens the section
 * pins to the viewport and scrolling steps through the modules: an index on
 * the left marks the current one, its copy swaps in the middle and its product
 * preview slides in on the right, over open space. Smaller screens get a
 * plain list, divided by hairlines.
 */
function ModuleShowcase({ currencySymbol }: { currencySymbol: string }) {
  return (
    <>
      <ModuleScroller currencySymbol={currencySymbol} />
      <ModuleList currencySymbol={currencySymbol} />
    </>
  );
}

function ModuleScroller({ currencySymbol }: { currencySymbol: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const { scrollYProgress } = useScroll({
    target: trackRef,
    offset: ["start start", "end end"],
  });

  useMotionValueEvent(scrollYProgress, "change", (value) => {
    const next = Math.min(
      MODULES.length - 1,
      Math.floor(value * MODULES.length),
    );
    setActive((current) => (current === next ? current : next));
  });

  /** Scroll so module `index` is the one shown. */
  const goTo = (index: number) => {
    const track = trackRef.current;
    if (!track) return;
    const top = track.getBoundingClientRect().top + window.scrollY;
    const travel = track.offsetHeight - window.innerHeight;
    window.scrollTo({
      top: top + ((index + 0.5) / MODULES.length) * travel,
      behavior: "smooth",
    });
  };

  const current = MODULES[active];
  const number = String(active + 1).padStart(2, "0");
  const total = String(MODULES.length).padStart(2, "0");

  return (
    <div
      ref={trackRef}
      className="relative hidden lg:block"
      style={{ height: `${MODULES.length * 55 + 45}vh` }}
    >
      <div className="sticky top-0 flex h-screen items-center overflow-hidden pt-16">
        <InteractiveGridBackground />
        <div className="relative mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] items-center gap-20 px-8">
          {/* copy */}
          <div className="relative min-h-[340px]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={current.title}
                initial={{ opacity: 0, y: 28 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -28 }}
                transition={{ duration: 0.4, ease: EASE_OUT }}
              >
                <p className="text-sm font-medium tabular-nums text-gray-400">
                  <span style={{ color: "var(--brand-primary)" }}>
                    {number}
                  </span>
                  <span className="mx-2">/</span>
                  {total}
                </p>
                <h3 className="mt-4 text-4xl font-semibold tracking-tight text-gray-900 xl:text-5xl">
                  {current.title}
                </h3>
                <p className="mt-5 text-lg leading-relaxed text-gray-600">
                  {current.description}
                </p>
                <ul className="mt-8 space-y-3">
                  {current.points.map((point) => (
                    <li
                      key={point}
                      className="flex items-start gap-3 text-[15px] text-gray-700"
                    >
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0"
                        style={{ color: "var(--brand-primary)" }}
                      />
                      {point}
                    </li>
                  ))}
                </ul>
                <Link
                  href={moduleHref(current)}
                  className="group mt-8 inline-flex items-center gap-1.5 text-sm font-semibold"
                  style={{ color: "var(--brand-primary)" }}
                >
                  More about {current.title}
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* preview, over open space */}
          <div className="relative flex h-[460px] items-center justify-center">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(closest-side, color-mix(in srgb, var(--brand-primary) 10%, transparent), transparent)",
              }}
            />
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={current.title}
                aria-hidden
                className="relative flex w-full scale-110 justify-center"
                initial={{ opacity: 0, y: 70 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -70 }}
                transition={{ duration: 0.55, ease: EASE_OUT }}
              >
                <ModuleVisual title={current.title} currency={currencySymbol} />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* progress through the modules: one dot each, the current one stretched */}
        <div className="absolute inset-x-0 bottom-10 flex justify-center">
          <div className="flex items-center gap-2 rounded-full border border-gray-200/80 bg-white/80 px-3 py-2 backdrop-blur">
            {MODULES.map((item, i) => (
              <button
                key={item.title}
                type="button"
                onClick={() => goTo(i)}
                aria-label={`Show ${item.title}`}
                aria-current={i === active ? "true" : undefined}
                className="group flex h-4 items-center"
              >
                <motion.span
                  className="block h-2 rounded-full"
                  initial={false}
                  animate={{
                    width: i === active ? 28 : 8,
                    backgroundColor:
                      i <= active ? "var(--brand-primary)" : "rgb(209 213 219)",
                    opacity: i < active ? 0.45 : 1,
                  }}
                  transition={{ duration: 0.35, ease: EASE_OUT }}
                />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ModuleList({ currencySymbol }: { currencySymbol: string }) {
  return (
    <div
      className="relative lg:hidden"
      style={{
        backgroundImage:
          "linear-gradient(to right, rgb(15 23 42 / 0.05) 1px, transparent 1px), linear-gradient(to bottom, rgb(15 23 42 / 0.05) 1px, transparent 1px)",
        backgroundSize: "40px 40px",
      }}
    >
      <div className="mx-auto mt-12 max-w-2xl divide-y divide-gray-200 px-4 sm:px-6">
        {MODULES.map((module, i) => (
          <Reveal key={module.title}>
            <div className="py-12">
              <p className="text-sm font-medium tabular-nums text-gray-400">
                <span style={{ color: "var(--brand-primary)" }}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="mx-2">/</span>
                {String(MODULES.length).padStart(2, "0")}
              </p>
              <h3 className="mt-3 text-2xl font-semibold tracking-tight text-gray-900">
                {module.title}
              </h3>
              <p className="mt-3 text-base leading-relaxed text-gray-600">
                {module.description}
              </p>
              <ul className="mt-5 space-y-2.5">
                {module.points.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-3 text-sm text-gray-700"
                  >
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: "var(--brand-primary)" }}
                    />
                    {point}
                  </li>
                ))}
              </ul>
              <Link
                href={moduleHref(module)}
                className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold"
                style={{ color: "var(--brand-primary)" }}
              >
                More about {module.title}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <div aria-hidden className="mt-8 flex justify-center">
                <ModuleVisual title={module.title} currency={currencySymbol} />
              </div>
            </div>
          </Reveal>
        ))}
      </div>
    </div>
  );
}

/**
 * An illustrative product window drawn with markup, so it picks up the brand
 * colour and needs no screenshot to be kept up to date. The figures are
 * decoration, not data.
 */
function DashboardMockup({
  appName,
  tiltX,
  tiltY,
}: {
  appName: string;
  tiltX: MotionValue<number>;
  tiltY: MotionValue<number>;
}) {
  const bars = [42, 64, 50, 78, 58, 88, 70];
  const float = (delay: number) => ({
    animate: { y: [0, -8, 0] },
    transition: {
      duration: 4.5,
      repeat: Infinity,
      ease: "easeInOut" as const,
      delay,
    },
  });

  return (
    <motion.div
      data-window
      className="relative [perspective:1400px]"
      aria-hidden
      initial={{ opacity: 0, y: 40 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.9, delay: 0.25, ease: EASE_OUT }}
    >
      <motion.div
        className="rounded-2xl border border-gray-200 bg-white p-2 shadow-2xl shadow-gray-300/50"
        style={{
          rotateX: tiltX,
          rotateY: tiltY,
          transformStyle: "preserve-3d",
        }}
      >
        {/* window chrome */}
        <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-gray-200" />
          <span className="h-2.5 w-2.5 rounded-full bg-gray-200" />
          <span className="h-2.5 w-2.5 rounded-full bg-gray-200" />
          <span className="ml-3 truncate text-xs text-gray-400">
            {appName} · Hospital overview
          </span>
          <span className="ml-2 flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-600">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
            </span>
            Live
          </span>
        </div>

        <div className="grid gap-3 p-4 sm:grid-cols-3">
          {[
            { label: "OPD today", value: 128, suffix: "", icon: Stethoscope },
            { label: "Beds occupied", value: 86, suffix: "%", icon: BedDouble },
            {
              label: "Claims pending",
              value: 14,
              suffix: "",
              icon: ShieldCheck,
            },
          ].map((stat, i) => (
            <motion.div
              key={stat.label}
              className="rounded-xl border border-gray-100 bg-gray-50/70 p-3"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.5,
                delay: 0.45 + i * 0.1,
                ease: EASE_OUT,
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-gray-500">
                  {stat.label}
                </span>
                <stat.icon
                  className="h-3.5 w-3.5"
                  style={{ color: "var(--brand-primary)" }}
                />
              </div>
              <p className="mt-1.5 text-xl font-bold tabular-nums">
                <CountUp value={stat.value} suffix={stat.suffix} />
              </p>
            </motion.div>
          ))}
        </div>

        <div className="grid gap-3 px-4 pb-4 sm:grid-cols-5">
          <div className="rounded-xl border border-gray-100 p-3 sm:col-span-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">
                Admissions this week
              </span>
              <Activity className="h-3.5 w-3.5 text-gray-400" />
            </div>
            <div className="mt-4 flex h-28 items-end gap-2">
              {bars.map((height, i) => (
                <motion.div
                  key={i}
                  className="flex-1 origin-bottom rounded-t-md"
                  style={{
                    height: `${height}%`,
                    backgroundColor:
                      i === bars.length - 2
                        ? "var(--brand-primary)"
                        : "color-mix(in srgb, var(--brand-primary) 22%, transparent)",
                  }}
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{
                    duration: 0.7,
                    delay: 0.6 + i * 0.07,
                    ease: EASE_OUT,
                  }}
                />
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-gray-100 p-3 sm:col-span-2">
            <span className="text-xs font-semibold">Ward status</span>
            <div className="mt-3 space-y-3">
              {[
                { ward: "General", pct: 82 },
                { ward: "ICU", pct: 95 },
                { ward: "Private", pct: 64 },
              ].map((row, i) => (
                <div key={row.ward}>
                  <div className="flex justify-between text-[11px] text-gray-500">
                    <span>{row.ward}</span>
                    <span>{row.pct}%</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100">
                    <motion.div
                      className="h-1.5 origin-left rounded-full"
                      style={{
                        width: `${row.pct}%`,
                        backgroundColor: "var(--brand-primary)",
                      }}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{
                        duration: 0.9,
                        delay: 0.8 + i * 0.12,
                        ease: EASE_OUT,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </motion.div>

      {/* floating cards */}
      <motion.div
        className="absolute -bottom-6 -left-4 hidden sm:block"
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.6, delay: 1.1, ease: EASE_OUT }}
      >
        <motion.div
          {...float(0)}
          className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-xl"
        >
          <div
            className="flex h-9 w-9 items-center justify-center rounded-lg text-white"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            <Check className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-semibold">Discharge summary ready</p>
            <p className="text-[11px] text-gray-500">Bed 204 · Ward B</p>
          </div>
        </motion.div>
      </motion.div>

      <motion.div
        className="absolute -right-4 -top-8 hidden sm:block"
        initial={{ opacity: 0, x: 20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.6, delay: 1.35, ease: EASE_OUT }}
      >
        <motion.div
          {...float(1.2)}
          className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 shadow-xl"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500 text-white">
            <UserRound className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-semibold">New OPD registration</p>
            <p className="text-[11px] text-gray-500">
              Token A-42 · General Medicine
            </p>
          </div>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

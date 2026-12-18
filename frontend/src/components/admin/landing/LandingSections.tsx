"use client";

import { useEffect, useRef, useState } from "react";
import {
  motion,
  useScroll,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";
import {
  BarChart3,
  Building2,
  Check,
  ConciergeBell,
  FlaskConical,
  HeartPulse,
  KeyRound,
  LockKeyhole,
  Pill,
  Receipt,
  ShieldCheck,
  Stethoscope,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

/*
 * Scroll-driven sections for the platform landing page. Each one is moved by
 * the reader's scroll position rather than by timers, so it runs exactly as
 * fast as they scroll and stops when they stop.
 */

const EASE_OUT = [0.22, 1, 0.36, 1] as const;
const BRAND = "var(--brand-primary)";

function Eyebrow({ children }: { children: string }) {
  return (
    <p
      className="text-sm font-semibold uppercase tracking-wider"
      style={{ color: BRAND }}
    >
      {children}
    </p>
  );
}

/* ── Statement: words light up as the reader scrolls ─────────────────────── */

const STATEMENT =
  "Less paperwork. Faster discharges. Every bill, report and claim on one record, so your team spends its time on patients.";
/** Words drawn in the brand colour once lit. */
const STATEMENT_ACCENTS = new Set(["paperwork.", "discharges.", "patients."]);

export function StatementReveal() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 0.85", "end 0.45"],
  });
  const words = STATEMENT.split(" ");

  return (
    <section className="relative py-24 sm:py-36">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgb(15 23 42 / 0.045) 1px, transparent 1px), linear-gradient(to bottom, rgb(15 23 42 / 0.045) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
          maskImage:
            "radial-gradient(ellipse 70% 70% at 50% 50%, black, transparent)",
          WebkitMaskImage:
            "radial-gradient(ellipse 70% 70% at 50% 50%, black, transparent)",
        }}
      />
      <div
        ref={ref}
        className="relative mx-auto max-w-5xl px-4 sm:px-6 lg:px-8"
      >
        <Eyebrow>Why hospitals switch</Eyebrow>
        <p className="mt-6 flex flex-wrap text-3xl font-semibold leading-[1.25] tracking-tight sm:text-5xl lg:text-6xl">
          {words.map((word, i) => (
            <StatementWord
              key={`${word}-${i}`}
              word={word}
              accent={STATEMENT_ACCENTS.has(word)}
              progress={scrollYProgress}
              range={[i / words.length, (i + 1) / words.length]}
            />
          ))}
        </p>
      </div>
    </section>
  );
}

function StatementWord({
  word,
  accent,
  progress,
  range,
}: {
  word: string;
  accent: boolean;
  progress: MotionValue<number>;
  range: [number, number];
}) {
  const opacity = useTransform(progress, range, [0.14, 1]);
  return (
    <motion.span
      className={accent ? "mr-[0.25em]" : "mr-[0.25em] text-gray-900"}
      style={accent ? { opacity, color: BRAND } : { opacity }}
    >
      {word}
    </motion.span>
  );
}

/* ── Roles: a pinned row that scrolls sideways ───────────────────────────── */

const ROLES: Array<{
  icon: LucideIcon;
  title: string;
  summary: string;
  uses: [string, string, string];
}> = [
  {
    icon: Stethoscope,
    title: "Doctors",
    summary:
      "See the day's patients and their full history before they walk in.",
    uses: [
      "Queue and appointments",
      "E-prescriptions and orders",
      "AI-drafted consultation notes",
    ],
  },
  {
    icon: HeartPulse,
    title: "Nurses",
    summary: "Every admitted patient's care plan, on the ward's own screen.",
    uses: ["Medication charts", "Vitals and nursing notes", "Shift handover"],
  },
  {
    icon: ConciergeBell,
    title: "Front desk",
    summary: "Register, book and bill without making patients wait twice.",
    uses: [
      "Registration and tokens",
      "Appointments",
      "Counter billing and receipts",
    ],
  },
  {
    icon: Pill,
    title: "Pharmacists",
    summary: "Prescriptions arrive on screen the moment the doctor saves them.",
    uses: ["Dispense and bill", "Batches and expiry", "Issue to wards"],
  },
  {
    icon: FlaskConical,
    title: "Lab team",
    summary: "Orders from OPD and wards land in one worklist.",
    uses: ["Sample tracking", "Result entry", "Verified, printable reports"],
  },
  {
    icon: Receipt,
    title: "Accounts",
    summary: "Every charge reaches the bill, and every bill reaches the books.",
    uses: ["IPD running bills", "TPA claims", "GST-ready reports"],
  },
  {
    icon: BarChart3,
    title: "Management",
    summary: "Know how every department and branch is doing, today.",
    uses: ["Bed census", "Daily collections", "Branch-wise dashboards"],
  },
];

export function RolesScroller() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [distance, setDistance] = useState(0);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start start", "end end"],
  });
  const smooth = useSpring(scrollYProgress, { stiffness: 140, damping: 30 });
  const x = useTransform(smooth, (value) => -value * distance);
  const bar = useTransform(smooth, [0, 1], [0.08, 1]);

  // How far the row has to travel: its width beyond the viewport.
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const measure = () =>
      setDistance(Math.max(0, track.scrollWidth - window.innerWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      className="relative"
      style={{ height: `${ROLES.length * 45 + 60}vh` }}
    >
      <div className="sticky top-0 flex h-screen flex-col justify-center overflow-hidden pt-16">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(rgb(15 23 42 / 0.08) 1px, transparent 1px)",
            backgroundSize: "22px 22px",
            maskImage:
              "linear-gradient(to bottom, transparent, black 25%, black 75%, transparent)",
            WebkitMaskImage:
              "linear-gradient(to bottom, transparent, black 25%, black 75%, transparent)",
          }}
        />
        <motion.div
          ref={trackRef}
          className="relative flex w-max items-stretch"
          style={{ x }}
        >
          {/* intro panel */}
          <div className="flex w-[85vw] shrink-0 flex-col justify-center px-6 sm:w-[560px] sm:pl-[max(2rem,calc((100vw-80rem)/2+2rem))] sm:pr-16">
            <Eyebrow>Built for every desk</Eyebrow>
            <h2 className="mt-4 text-4xl font-semibold tracking-tight text-gray-900 sm:text-5xl">
              One system, a screen for each role
            </h2>
            <p className="mt-5 text-lg leading-relaxed text-gray-600">
              Everyone signs in to the same record and sees the part of it their
              job needs. Keep scrolling.
            </p>
          </div>

          {ROLES.map((role, i) => (
            <div
              key={role.title}
              className="relative flex w-[80vw] shrink-0 flex-col justify-center overflow-hidden border-l border-gray-200 px-8 py-6 sm:w-[400px] sm:px-12"
            >
              {/* illustration tinted with the brand colour (mask) */}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 right-0 w-full opacity-[0.16]"
                style={{
                  backgroundColor: BRAND,
                  WebkitMaskImage: `url(/marketing/roles/${role.title.toLowerCase().replace(/\s+/g, "-")}.svg)`,
                  maskImage: `url(/marketing/roles/${role.title.toLowerCase().replace(/\s+/g, "-")}.svg)`,
                  WebkitMaskRepeat: "no-repeat",
                  maskRepeat: "no-repeat",
                  WebkitMaskPosition: "right center",
                  maskPosition: "right center",
                  WebkitMaskSize: "auto 85%",
                  maskSize: "auto 85%",
                }}
              />
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-white via-white/75 to-transparent"
              />
              <div className="relative flex items-center gap-3">
                <span
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-white"
                  style={{ backgroundColor: BRAND }}
                >
                  <role.icon className="h-5 w-5" />
                </span>
                <span className="text-xs font-medium tabular-nums text-gray-400">
                  {String(i + 1).padStart(2, "0")}
                </span>
              </div>
              <h3 className="relative mt-8 text-3xl font-semibold tracking-tight text-gray-900">
                {role.title}
              </h3>
              <p className="relative mt-3 text-[15px] leading-relaxed text-gray-600">
                {role.summary}
              </p>
              <ul className="relative mt-8 space-y-3">
                {role.uses.map((use) => (
                  <li
                    key={use}
                    className="flex items-start gap-2.5 text-sm text-gray-700"
                  >
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: BRAND }}
                    />
                    {use}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="w-[10vw] shrink-0" />
        </motion.div>

        {/* progress */}
        <div className="relative mx-auto mt-14 w-full max-w-7xl px-6 sm:px-8">
          <div className="h-1 w-40 overflow-hidden rounded-full bg-gray-200">
            <motion.div
              className="h-full origin-left rounded-full"
              style={{ scaleX: bar, backgroundColor: BRAND }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Security: layered composition moving at different speeds ─────────────── */

const SAFEGUARDS: Array<{ icon: LucideIcon; title: string; detail: string }> = [
  {
    icon: Building2,
    title: "A separate workspace for each hospital",
    detail:
      "Every hospital gets its own address, and its records are kept apart from everyone else's.",
  },
  {
    icon: UsersRound,
    title: "Access by role",
    detail:
      "Doctors, nurses, front desk and accounts each see only what their role allows.",
  },
  {
    icon: KeyRound,
    title: "Two-step sign-in",
    detail: "Protect accounts with an authenticator app or a one-time code.",
  },
  {
    icon: LockKeyhole,
    title: "Branch-level control",
    detail: "Staff and data can be limited to the branches they work in.",
  },
];

const CHIPS: Array<{ label: string; className: string; speed: number }> = [
  { label: "Role-based access", className: "left-[4%] top-[16%]", speed: 90 },
  { label: "Authenticator 2FA", className: "right-[2%] top-[24%]", speed: -70 },
  { label: "One-time codes", className: "left-[8%] bottom-[20%]", speed: -110 },
  {
    label: "Isolated workspaces",
    className: "right-[6%] bottom-[12%]",
    speed: 120,
  },
  { label: "Branch scope", className: "left-[38%] top-[2%]", speed: 50 },
];

const BRAND_LIGHT =
  "color-mix(in srgb, var(--brand-primary) 55%, #ffffff)";

export function SecuritySection() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "end start"],
  });
  const ringRotate = useTransform(scrollYProgress, [0, 1], [-40, 40]);
  const shieldY = useTransform(scrollYProgress, [0, 1], [30, -30]);

  return (
    <section ref={ref} className="relative py-12 sm:py-16">
      <div className="mx-auto max-w-screen-2xl px-4 sm:px-6 lg:px-8">
        {/* Dark showcase panel, as on render.com's feature bands. */}
        <div
          className="relative overflow-hidden rounded-md border border-white/10 bg-[#07070b] text-white"
          style={{
            backgroundImage:
              "radial-gradient(55% 90% at 82% 50%, color-mix(in srgb, var(--brand-primary) 22%, transparent), transparent 70%)",
          }}
        >
          <div className="relative grid items-center gap-10 px-6 py-12 sm:px-12 lg:grid-cols-2 lg:gap-10 lg:px-14 lg:py-14">
            <div>
              <span
                className="text-xs font-medium uppercase tracking-[0.08em]"
                style={{ color: BRAND_LIGHT }}
              >
                Security
              </span>
              <h2 className="mt-3 text-4xl font-medium tracking-[-0.03em] text-white lg:text-5xl">
                Patient data, kept where it belongs
              </h2>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-neutral-400">
                Access is decided by hospital, branch and role, and every
                account can be protected with a second step at sign-in.
              </p>
              <ul className="mt-7 border-t border-white/10">
                {SAFEGUARDS.map((item, i) => (
                  <motion.li
                    key={item.title}
                    className="sec-item group relative flex gap-5 border-b border-white/10 py-3.5 pl-4 transition-colors duration-300 hover:bg-white/[0.04]"
                    initial={{ opacity: 0, x: -24 }}
                    whileInView={{ opacity: 1, x: 0 }}
                    viewport={{ once: true, margin: "0px 0px 20% 0px" }}
                    transition={{
                      duration: 0.6,
                      delay: Math.min(i, 3) * 0.05,
                      ease: EASE_OUT,
                    }}
                  >
                    <span
                      aria-hidden
                      className="absolute inset-y-0 left-0 w-px origin-top scale-y-0 transition-transform duration-500 group-hover:scale-y-100"
                      style={{ backgroundColor: BRAND_LIGHT }}
                    />
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[2px] border border-white/15 bg-white/[0.06] transition-colors duration-300 group-hover:border-white/30">
                      <item.icon
                        className="h-4 w-4"
                        style={{ color: BRAND_LIGHT }}
                      />
                    </span>
                    <div>
                      <p className="flex items-baseline gap-3 font-medium text-white">
                        <span className="text-xs tabular-nums text-neutral-500">
                          0{i + 1}
                        </span>
                        {item.title}
                      </p>
                      <p className="mt-1 text-sm leading-relaxed text-neutral-400">
                        {item.detail}
                      </p>
                    </div>
                  </motion.li>
                ))}
              </ul>
            </div>

            {/* animated shield: radar sweep, orbiting dots, pulse rings */}
            <div
              aria-hidden
              className="relative mx-auto aspect-square w-full max-w-[420px]"
            >
              <motion.div
                className="absolute inset-[4%] rounded-full border border-dashed border-white/20"
                style={{ rotate: ringRotate }}
              />
              <div className="absolute inset-[4%] animate-[spin_38s_linear_infinite] motion-reduce:animate-none">
                <span
                  className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full"
                  style={{
                    backgroundColor: BRAND_LIGHT,
                    boxShadow: `0 0 14px ${BRAND_LIGHT}`,
                  }}
                />
              </div>
              <div
                className="absolute inset-[18%] rounded-full border"
                style={{
                  borderColor:
                    "color-mix(in srgb, var(--brand-primary) 55%, transparent)",
                }}
              />
              <div className="absolute inset-[18%] animate-[spin_16s_linear_infinite_reverse] motion-reduce:animate-none">
                <span
                  className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full"
                  style={{
                    backgroundColor: BRAND_LIGHT,
                    boxShadow: `0 0 18px ${BRAND_LIGHT}`,
                  }}
                />
              </div>
              {/* radar sweep */}
              <div
                className="absolute inset-[18%] animate-[spin_6s_linear_infinite] rounded-full motion-reduce:animate-none"
                style={{
                  background:
                    "conic-gradient(from 0deg, transparent 0deg 285deg, color-mix(in srgb, var(--brand-primary) 45%, transparent) 360deg)",
                  opacity: 0.55,
                }}
              />
              {/* pulse rings */}
              <span className="sec-pulse absolute inset-[30%] rounded-full border border-white/30" />
              <span className="sec-pulse sec-pulse--late absolute inset-[30%] rounded-full border border-white/30" />
              <motion.div
                className="absolute inset-[34%] flex items-center justify-center rounded-[28%] border border-white/20 bg-white/[0.07]"
                style={{
                  y: shieldY,
                  boxShadow: `0 0 60px color-mix(in srgb, var(--brand-primary) 40%, transparent)`,
                }}
              >
                <ShieldCheck
                  className="h-1/2 w-1/2"
                  style={{ color: BRAND_LIGHT }}
                  strokeWidth={1.5}
                />
              </motion.div>
              {CHIPS.map((chip) => (
                <SecurityChip
                  key={chip.label}
                  chip={chip}
                  progress={scrollYProgress}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function SecurityChip({
  chip,
  progress,
}: {
  chip: (typeof CHIPS)[number];
  progress: MotionValue<number>;
}) {
  const y = useTransform(progress, [0, 1], [chip.speed, -chip.speed]);
  return (
    <motion.span
      className={`absolute flex items-center gap-1.5 whitespace-nowrap rounded-[3px] border border-white/15 bg-[#0d0d14]/90 px-3 py-1.5 text-xs font-medium text-neutral-200 ${chip.className}`}
      style={{ y }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: BRAND_LIGHT }}
      />
      {chip.label}
    </motion.span>
  );
}

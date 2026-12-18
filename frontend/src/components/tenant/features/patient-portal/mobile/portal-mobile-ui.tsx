"use client";

/**
 * Mobile presentation primitives for the patient portal.
 *
 * These mirror the approved `klinivate-patient-portal.html` mockup's component
 * vocabulary (.card, .eyebrow, .kv, .badge, .dots, .steps, .tabs, .tile, .hero,
 * .note, .pagehead). Every colour is taken from the existing `--brand-*` /
 * `--journey-*` tokens rather than the mockup's literal hexes, so a tenant that
 * picks its own palette in Settings › Branding repaints these too, and dark mode
 * keeps working. The mockup's fallback palette happens to be the same plum /
 * slate / gold already declared in `globals.css`, so the rendered result matches.
 *
 * Desktop keeps its existing layout — everything here is rendered inside
 * `lg:hidden` wrappers by the pages that use it.
 */

import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";

/* ── Page chrome ─────────────────────────────────────────────────────────── */

export function PortalPageHead({
  title,
  backHref,
  action,
}: {
  title: string;
  backHref?: string;
  action?: React.ReactNode;
}) {
  const router = useRouter();

  return (
    <div className="flex items-center gap-2.5 px-[18px] pb-1 pt-4">
      <button
        type="button"
        aria-label="Go back"
        onClick={() => (backHref ? router.push(backHref) : router.back())}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--journey-line)] bg-white text-[var(--journey-ink-soft)] transition-colors active:bg-[var(--journey-plum-tint)] dark:bg-zinc-900"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <h2
        className="min-w-0 flex-1 truncate text-[1.3125rem] text-[var(--journey-ink)]"
        style={{ fontWeight: 600 }}
      >
        {title}
      </h2>
      {action}
    </div>
  );
}

/** The scrollable body under a page head. Bottom padding clears the tab bar. */
export function PortalBody({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex-1 px-[18px] pt-[18px] pb-[calc(96px+env(safe-area-inset-bottom))] ${className}`}
    >
      {children}
    </div>
  );
}

/* ── Surfaces ────────────────────────────────────────────────────────────── */

export function PortalCard({
  children,
  className = "",
  accent = false,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  /** Left rule used by the mockup to mark the confirmed/next item. */
  accent?: boolean;
  onClick?: () => void;
}) {
  const base = `mb-3 rounded-[16px] border border-[var(--journey-line)] bg-white p-4 dark:bg-zinc-900 ${
    accent ? "border-l-4 border-l-[var(--brand-primary)]" : ""
  } ${className}`;

  if (!onClick) {
    return <div className={base}>{children}</div>;
  }

  return (
    <button type="button" onClick={onClick} className={`${base} w-full text-left`}>
      {children}
    </button>
  );
}

export function Eyebrow({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`mb-2 text-[0.6875rem] uppercase tracking-[0.09em] text-[var(--journey-ink-soft)] ${className}`}
      style={{ fontWeight: 600 }}
    >
      {children}
    </div>
  );
}

/** Label / value row. Values are tabular so dates and amounts align. */
export function KvRow({
  label,
  value,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-[5px] text-[0.84375rem]">
      <span className="min-w-0 truncate text-[var(--journey-ink-soft)]">
        {label}
      </span>
      <span className="shrink-0 text-[0.78125rem] tabular-nums text-[var(--journey-ink)]">
        {value}
      </span>
    </div>
  );
}

export function NoteBanner({
  children,
  icon,
}: {
  children: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="mb-3.5 flex gap-2.5 rounded-[12px] bg-[var(--journey-slate-tint)] px-[13px] py-[11px] text-[0.78125rem] leading-[1.5] text-[var(--brand-secondary)] dark:text-[var(--journey-slate)]">
      {icon ? <span className="mt-px shrink-0">{icon}</span> : null}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/* ── Badges ──────────────────────────────────────────────────────────────── */

export type PortalBadgeTone = "internal" | "external" | "review" | "ok";

/**
 * `--gold-soft` is a 14% tint of the accent on white, which is barely separable
 * from the cream canvas the cards sit on — so the gold chip carries a ring to
 * keep its chip shape readable.
 *
 * Dark mode swaps the two brand-derived foregrounds. `--gold-foreground` and
 * `--brand-secondary` are both dark by construction, and their tints go dark
 * too, so keeping them would put dark text on a dark chip. `--gold` and
 * `--journey-slate` are the variants that lighten under `.dark`.
 */
const badgeToneClass: Record<PortalBadgeTone, string> = {
  internal:
    "bg-[var(--journey-slate-tint)] text-[var(--brand-secondary)] dark:text-[var(--journey-slate)]",
  external:
    "bg-[var(--gold-soft)] text-[var(--gold-foreground)] ring-1 ring-[var(--brand-accent)]/35 dark:text-[var(--gold)]",
  /* Good / bad are semantic, not brand — globals.css keeps those fixed too.
     These are the same pairs PatientHomePage already uses for its status pills,
     and unlike the journey red/green tints they clear AA at chip size. */
  review:
    "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  ok: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
};

export function PortalBadge({
  tone = "internal",
  children,
}: {
  tone?: PortalBadgeTone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`shrink-0 rounded-[20px] px-[9px] py-[3px] text-[0.65625rem] uppercase tracking-[0.04em] ${badgeToneClass[tone]}`}
      style={{ fontWeight: 600 }}
    >
      {children}
    </span>
  );
}

/* ── Package session dots (mockup .dots) ─────────────────────────────────── */

export function SessionDots({
  total,
  done,
}: {
  total: number;
  done: number;
}) {
  return (
    <div className="my-2 flex flex-wrap gap-1.5">
      {Array.from({ length: total }).map((_, index) => (
        <span
          key={index}
          className={`h-3.5 w-3.5 rounded-full border-2 border-[var(--brand-accent)] ${
            index < done ? "bg-[var(--brand-accent)]" : ""
          }`}
        />
      ))}
    </div>
  );
}

/* ── Status stepper (mockup .steps) ──────────────────────────────────────── */

export function StatusSteps({
  steps,
}: {
  steps: { label: string; done: boolean }[];
}) {
  return (
    <div className="mt-2.5 flex items-start">
      {steps.map((step, index) => (
        <div
          key={step.label}
          className="relative flex flex-1 flex-col items-center"
        >
          {index > 0 && (
            <span
              className={`absolute left-[-50%] top-[7px] h-0.5 w-full ${
                step.done
                  ? "bg-[var(--brand-accent)]"
                  : "bg-[var(--journey-line)]"
              }`}
            />
          )}
          <span
            className={`z-[1] h-[15px] w-[15px] rounded-full border-2 ${
              step.done
                ? "border-[var(--brand-accent)] bg-[var(--brand-accent)]"
                : "border-[var(--journey-line)] bg-white dark:bg-zinc-900"
            }`}
          />
          <span className="mt-1.5 text-center text-[0.625rem] leading-tight text-[var(--journey-ink-soft)]">
            {step.label}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ── Segmented tabs (mockup .tabs) ───────────────────────────────────────── */

export function SegmentTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="mb-3.5 flex rounded-[12px] bg-[var(--journey-canvas-deep)] p-1"
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`flex-1 rounded-[9px] px-2 py-2.5 text-[0.8125rem] transition-colors ${
              active
                ? "bg-white text-[var(--journey-ink)] shadow-[0_1px_3px_rgba(0,0,0,0.08)] dark:bg-zinc-800"
                : "text-[var(--journey-ink-soft)]"
            }`}
            style={{ fontWeight: 600 }}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/* ── Home tiles + hero (mockup .tile / .hero) ────────────────────────────── */

export function PortalTile({
  icon,
  title,
  subtitle,
  tone = "plum",
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  tone?: "plum" | "slate" | "gold" | "green";
  onClick: () => void;
}) {
  const toneClass = {
    plum: "bg-[var(--journey-plum-tint)] text-[var(--brand-primary)] dark:text-[var(--journey-plum)]",
    slate:
      "bg-[var(--journey-slate-tint)] text-[var(--brand-secondary)] dark:text-[var(--journey-slate)]",
    gold: "bg-[var(--gold-soft)] text-[var(--gold-foreground)] dark:text-[var(--gold)]",
    green: "bg-[var(--journey-green-tint)] text-[var(--journey-green)]",
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col gap-2.5 rounded-[16px] border border-[var(--journey-line)] bg-white p-4 text-left transition-colors active:border-[var(--brand-primary)] dark:bg-zinc-900"
    >
      <span
        className={`flex h-[38px] w-[38px] items-center justify-center rounded-[11px] ${toneClass}`}
      >
        {icon}
      </span>
      <span
        className="text-[0.84375rem] text-[var(--journey-ink)]"
        style={{ fontWeight: 600 }}
      >
        {title}
      </span>
      <span className="text-[0.71875rem] leading-[1.35] text-[var(--journey-ink-soft)]">
        {subtitle}
      </span>
    </button>
  );
}

export function HeroCard({
  eyebrow,
  title,
  subtitle,
  meta,
  pill,
  onClick,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  meta?: string;
  pill?: string;
  onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "div";

  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className="mb-3 block w-full rounded-[20px] bg-gradient-to-br from-[var(--brand-primary)] to-[var(--brand-primary-hover)] p-[18px] text-left text-white"
    >
      <div
        className="mb-2 text-[0.6875rem] uppercase tracking-[0.09em] text-white/75"
        style={{ fontWeight: 600 }}
      >
        {eyebrow}
      </div>
      <div className="text-[1.0625rem] leading-snug" style={{ fontWeight: 600 }}>
        {title}
      </div>
      {subtitle ? (
        <div className="mt-0.5 text-[0.78125rem] text-white/85">{subtitle}</div>
      ) : null}
      {(meta || pill) && (
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-[0.75rem] tabular-nums text-white/90">{meta}</span>
          {pill ? (
            <span
              className="shrink-0 rounded-[20px] bg-white/20 px-3 py-1.5 text-[0.75rem]"
              style={{ fontWeight: 600 }}
            >
              {pill}
            </span>
          ) : null}
        </div>
      )}
    </Tag>
  );
}

/* ── Empty state ─────────────────────────────────────────────────────────── */

export function PortalEmpty({ children }: { children: React.ReactNode }) {
  return (
    <p className="py-6 text-center text-[0.84375rem] text-[var(--journey-ink-soft)]">
      {children}
    </p>
  );
}

/* The mockup's upload dropzone is intentionally absent: the patient portal has
   no document-upload endpoint yet (`uploadPatientDocument` is the staff-side
   `/patients/:id/documents` route and a patient JWT cannot call it). Add the
   primitive back alongside a `/patient-portal/documents` endpoint. */

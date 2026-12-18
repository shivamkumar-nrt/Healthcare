'use client';

import React, { useEffect, useRef } from 'react';
import { AlertTriangle, Check, Info, X } from 'lucide-react';
import { Select, optionsFromChildren } from './Select';
import { unitWord } from '@/lib/format';

/**
 * The pharmacy app's form and dialog vocabulary, in one place.
 *
 * Started as the New item form's redesign and lifted here so every dialog and
 * form in the app reads the same: one field style, one label style, one
 * dropdown, one notice, one modal frame, one set of buttons. A screen that
 * needs something these do not cover should add it here rather than style
 * a one-off, or the app drifts back to twenty looks for the same control.
 *
 * Sizes are set explicitly on purpose. The base layer in globals.css gives
 * `<label>` the body size, and without a size of their own the inputs inside a
 * label inherited it - which is how field text came to be larger than the
 * headings above it.
 */

// ---------------------------------------------------------------------------
// Field styles
// ---------------------------------------------------------------------------

/** The standard field: 36px (md), 14px text, soft focus ring. */
export const inputClass =
  'h-9 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground shadow-xs transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 hover:border-muted-foreground/40 focus:border-primary focus:outline-hidden focus:ring-4 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60';

/** The compact field (sm) for table rows and dense toolbars: 32px, 13px text. */
export const compactInputClass =
  'h-8 w-full rounded-md border border-border bg-card px-2.5 text-[13px] text-foreground transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 hover:border-muted-foreground/40 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60';

/** A multi-line field, same look as `inputClass`. */
export const textareaClass =
  'min-h-[5rem] w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground shadow-xs transition-[border-color,box-shadow] placeholder:text-muted-foreground/70 hover:border-muted-foreground/40 focus:border-primary focus:outline-hidden focus:ring-4 focus:ring-primary/15';

/** The label text above a field. */
export const labelTextClass =
  'mb-1.5 flex items-center gap-1 text-[13px] font-medium leading-none text-foreground';

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

/** Buttons share the field heights: md 36px here, sm 32px in `smallButtonClass`. */
const buttonBase =
  'inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm transition-all disabled:cursor-not-allowed disabled:opacity-60';

/**
 * One colour per job, across the app: `primary` for the main action of a page
 * or dialog (Add, Save, Receive, Post, Confirm...), `secondary` for the rest
 * (Export, Edit, Back), `ghost` for Cancel, and `danger` only for an action
 * that removes or undoes something (Delete, Write off, Cancel the delivery).
 * There is deliberately no green or blue button: a confirmation is primary.
 */
export const buttonClass = {
  primary: `${buttonBase} bg-primary font-semibold text-primary-foreground shadow-sm hover:shadow-md hover:brightness-110`,
  secondary: `${buttonBase} border border-border bg-card font-medium text-foreground hover:bg-muted`,
  ghost: `${buttonBase} font-medium text-muted-foreground hover:bg-muted hover:text-foreground`,
  danger: `${buttonBase} bg-danger font-semibold text-danger-foreground shadow-sm hover:brightness-110`,
} as const;

/** A smaller button for toolbars and table rows. */
export const smallButtonClass = {
  primary:
    'inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground shadow-xs transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60',
  secondary:
    'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 text-[13px] font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60',
} as const;

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

export function Field({
  label,
  required,
  span,
  hint,
  error,
  className = '',
  children,
}: {
  label: React.ReactNode;
  required?: boolean;
  /** Columns taken in a `FormGrid`. */
  span?: 2 | 3 | 4;
  hint?: React.ReactNode;
  /** What is wrong with the value, shown in place of the hint. */
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const spanClass =
    span === 2
      ? 'sm:col-span-2'
      : span === 3
        ? 'sm:col-span-2 lg:col-span-3'
        : span === 4
          ? 'sm:col-span-2 lg:col-span-4'
          : '';
  return (
    <label className={`block text-sm font-normal ${spanClass} ${className}`}>
      <span className={labelTextClass}>
        {label}
        {required && (
          <span className="text-danger-emphasis" aria-hidden="true">
            *
          </span>
        )}
      </span>
      {children}
      {error ? (
        <span role="alert" className="mt-1.5 block text-xs leading-snug text-danger-emphasis">
          {error}
        </span>
      ) : (
        hint && <span className="mt-1.5 block text-xs leading-snug text-muted-foreground">{hint}</span>
      )}
    </label>
  );
}

/** A grid of fields: 1 column on phones, 2 on tablets, `columns` on desktop. */
export function FormGrid({
  columns = 4,
  children,
}: {
  columns?: 1 | 2 | 3 | 4;
  children: React.ReactNode;
}) {
  const desktop =
    columns === 1 ? '' : columns === 2 ? 'sm:grid-cols-2' : columns === 3 ? 'sm:grid-cols-2 lg:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4';
  return <div className={`grid grid-cols-1 gap-x-4 gap-y-5 ${desktop}`}>{children}</div>;
}

/**
 * The form dropdown: the app's searchable `Select`, written like a native
 * select (`<option>` / `<optgroup>` children) so every screen keeps its markup.
 * `compact` is the 32px size used in table rows and dense toolbars.
 */
export function SelectBox({
  value,
  onChange,
  children,
  compact,
  className = '',
  disabled,
  id,
  title,
  placeholder,
  searchable,
  onClick,
  onBlur,
  required,
  onKeyDown,
  'aria-label': ariaLabel,
}: {
  value: string | number;
  onChange: (value: string) => void;
  children: React.ReactNode;
  compact?: boolean;
  className?: string;
  disabled?: boolean;
  id?: string;
  title?: string;
  placeholder?: string;
  searchable?: boolean;
  /** Kept for rows that open on click: a pick inside must not open the row. */
  onClick?: (event: React.MouseEvent<HTMLElement>) => void;
  /** Announced to screen readers; the form's own check still decides. */
  required?: boolean;
  /**
   * Keys pressed on the closed dropdown, seen before it reacts (a screen's
   * Enter-to-continue shortcut). Keys typed in the open list are not passed.
   */
  onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
  onBlur?: () => void;
  'aria-label'?: string;
}) {
  const options = optionsFromChildren(children);
  return (
    <span
      className="block"
      onClick={onClick}
      onKeyDownCapture={(event) => {
        // The open list is in a portal; its keys bubble here through React
        // but are not inside this span on the page.
        if (onKeyDown && event.currentTarget.contains(event.target as Node)) onKeyDown(event);
      }}
    >
      <Select
        value={value}
        onChange={onChange}
        options={options}
        size={compact ? 'sm' : 'md'}
        disabled={disabled}
        id={id}
        title={title}
        placeholder={placeholder}
        searchable={searchable}
        onBlur={onBlur}
        required={required}
        aria-label={ariaLabel}
        className={className}
      />
    </span>
  );
}

/**
 * A quantity field with what it counts inside it, as a postfix:
 * "[ 100 strips ]". Every purchase-side quantity uses it, so nobody has to
 * guess whether a figure is strips or tablets. The field is padded on the
 * right by the word's own length, and widened to fit it, so a long unit never
 * covers the number. With no unit known it is just the field.
 */
export function QtyUnit({
  unit,
  qty,
  children,
}: {
  /** The unit label as the item has it, e.g. "Strip". */
  unit: string | null | undefined;
  qty: unknown;
  children: React.ReactNode;
}) {
  const word = unitWord(unit, qty === '' || qty == null ? 2 : qty);
  if (!word) return <>{children}</>;
  const room = {
    '--unit-pad': `calc(${word.length}ch + 1.25rem)`,
    minWidth: `calc(${word.length}ch + 4.5rem)`,
  } as React.CSSProperties;
  return (
    <span className="relative block w-full [&_input]:w-full! [&_input]:pr-(--unit-pad)!" style={room}>
      {children}
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
        {word}
      </span>
    </span>
  );
}

/**
 * A ₹ or % mark inside the field, so the unit is never typed or guessed. Give
 * the input `pl-8` for a prefix or `pr-8` for a suffix.
 */
export function Affix({
  prefix,
  suffix,
  children,
}: {
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <span className="relative block">
      {prefix && (
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          {prefix}
        </span>
      )}
      {children}
      {suffix && (
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          {suffix}
        </span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Notices and toggles
// ---------------------------------------------------------------------------

const NOTICE_TONES = {
  info: 'border-info/25 bg-info/5 text-foreground [&>svg]:text-info',
  success: 'border-success/25 bg-success/5 text-foreground [&>svg]:text-success',
  warning: 'border-warning/35 bg-warning/10 text-foreground [&>svg]:text-warning',
  danger: 'border-danger/35 bg-danger/10 text-danger-emphasis [&>svg]:text-danger-emphasis',
  muted: 'border-border bg-muted/40 text-muted-foreground [&>svg]:text-muted-foreground',
} as const;

export type NoticeTone = keyof typeof NOTICE_TONES;

export function Notice({
  tone,
  icon,
  className = '',
  children,
}: {
  tone: NoticeTone;
  icon?: React.ComponentType<{ className?: string }>;
  className?: string;
  children: React.ReactNode;
}) {
  const Icon = icon ?? (tone === 'warning' || tone === 'danger' ? AlertTriangle : Info);
  return (
    <div
      className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-[13px] leading-snug ${NOTICE_TONES[tone]} ${className}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A yes/no flag as a pill with a check, for rows of options. */
export function Toggle({
  label,
  on,
  onChange,
  disabled,
}: {
  label: React.ReactNode;
  on: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      aria-pressed={on}
      disabled={disabled}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition-all disabled:cursor-not-allowed disabled:opacity-60 ${
        on
          ? 'border-primary/40 bg-primary/10 text-primary ring-1 ring-primary/20'
          : 'border-border bg-card text-muted-foreground hover:border-muted-foreground/40 hover:text-foreground'
      }`}
    >
      <span
        className={`flex h-4 w-4 items-center justify-center rounded-full border transition-colors ${
          on ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40'
        }`}
      >
        {on && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
      </span>
      {label}
    </button>
  );
}

/** A choice between a few options, as one segmented control. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: ReadonlyArray<{ value: T; label: React.ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex h-9 w-full items-center gap-0.5 rounded-lg border border-border bg-muted/50 p-0.5">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={`h-full flex-1 rounded-md px-3 text-[13px] font-medium transition-all ${
              selected ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sections and modals
// ---------------------------------------------------------------------------

/** A card with an icon, a title and a one-line hint above its fields. */
export function FormSection({
  id,
  title,
  hint,
  icon: Icon,
  actions,
  children,
}: {
  id?: string;
  title: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6 rounded-xl border border-border bg-card shadow-xs">
      <div className="flex items-start gap-3 border-b border-border px-5 py-4">
        {Icon && (
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="h-4 w-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h4 className="text-[15px] font-semibold leading-tight text-foreground">{title}</h4>
          {hint && <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{hint}</p>}
        </div>
        {actions}
      </div>
      <div className="px-5 py-5">{children}</div>
    </section>
  );
}

const MODAL_WIDTHS = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-3xl',
  xl: 'max-w-5xl',
  full: 'max-w-6xl',
} as const;

const ICON_TONES = {
  primary: 'bg-primary/10 text-primary ring-primary/20',
  success: 'bg-success/10 text-success-emphasis ring-success/20',
  warning: 'bg-warning/15 text-warning-emphasis ring-warning/25',
  danger: 'bg-danger/10 text-danger-emphasis ring-danger/20',
  info: 'bg-info/10 text-info ring-info/20',
} as const;

/**
 * The frame every dialog uses: dimmed backdrop, card, header with an icon
 * tile and a title, a scrolling body, and an optional footer for actions.
 * Escape closes it, unless `onClose` is omitted.
 */
/** Open dialogs, oldest first; only the last one answers Escape. */
const OPEN_MODALS: symbol[] = [];

export function Modal({
  title,
  description,
  icon: Icon,
  tone = 'primary',
  size = 'md',
  onClose,
  footer,
  bodyClassName = '',
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: keyof typeof ICON_TONES;
  size?: keyof typeof MODAL_WIDTHS;
  onClose?: () => void;
  footer?: React.ReactNode;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  // Escape closes only the dialog on top: a popup opened from a form must not
  // take the form, and what was typed in it, down with it.
  const [id] = React.useState(() => Symbol('modal'));
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    OPEN_MODALS.push(id);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && OPEN_MODALS[OPEN_MODALS.length - 1] === id) closeRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const at = OPEN_MODALS.indexOf(id);
      if (at >= 0) OPEN_MODALS.splice(at, 1);
    };
  }, [id]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        className={`flex max-h-[94vh] w-full ${MODAL_WIDTHS[size]} flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl`}
      >
        <ModalHeader title={title} description={description} icon={Icon} tone={tone} onClose={onClose} />
        <div className={`min-h-0 flex-1 overflow-y-auto px-6 py-5 text-sm ${bodyClassName}`}>{children}</div>
        {footer && <ModalFooter>{footer}</ModalFooter>}
      </div>
    </div>
  );
}

export function ModalHeader({
  title,
  description,
  icon: Icon,
  tone = 'primary',
  onClose,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: keyof typeof ICON_TONES;
  onClose?: () => void;
}) {
  return (
    <header className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
      <div className="flex min-w-0 items-center gap-3.5">
        {Icon && (
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${ICON_TONES[tone]}`}>
            <Icon className="h-5 w-5" />
          </span>
        )}
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold leading-tight tracking-tight text-foreground">{title}</h3>
          {description && (
            <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{description}</p>
          )}
        </div>
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-5 w-5" />
        </button>
      )}
    </header>
  );
}

export function ModalFooter({ children, start }: { children: React.ReactNode; start?: React.ReactNode }) {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-3.5">
      <div className="min-w-0 text-[13px] text-muted-foreground">{start}</div>
      <div className="flex items-center gap-2">{children}</div>
    </footer>
  );
}

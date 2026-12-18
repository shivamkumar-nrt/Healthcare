'use client';

import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

/**
 * The app's dropdown, in place of the browser's native `<select>`: a button
 * that opens a searchable list. Type to narrow it, arrow keys to move,
 * Enter to pick, Escape to close.
 *
 * The list is drawn in a portal with fixed positioning, so a table's
 * sideways scroller or a modal's overflow cannot clip it.
 */

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  /** Options with the same group are listed under one heading. */
  group?: string;
  /** Indent in the list, for a tree (a shelf under its rack). */
  depth?: number;
  /** Quiet text at the right, also searched: a code, a count. */
  hint?: string;
}

export type SelectSize = 'md' | 'sm';

/** Field heights shared with `inputClass` (md) and `compactInputClass` (sm). */
const TRIGGER: Record<SelectSize, string> = {
  md: 'h-9 rounded-lg px-3 text-sm',
  sm: 'h-8 rounded-md px-2.5 text-[13px]',
};

const LIST_MAX_HEIGHT = 280;

export interface SelectProps {
  value: string | number | null | undefined;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  size?: SelectSize;
  disabled?: boolean;
  /** Screen-reader name when there is no visible label pointing at `id`. */
  'aria-label'?: string;
  id?: string;
  title?: string;
  className?: string;
  /** Show the search box. On by default; off for lists of two or three. */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** The list's minimum width, when the trigger is narrower than its options. */
  minListWidth?: number;
  /**
   * `field` looks like the inputs beside it; `ghost` is borderless text with a
   * chevron, for selects sitting inside another control (the top bar's
   * location switcher).
   */
  variant?: 'field' | 'ghost';
  onBlur?: () => void;
  required?: boolean;
}

export function Select({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  size = 'md',
  disabled = false,
  'aria-label': ariaLabel,
  id,
  title,
  className = '',
  searchable = true,
  searchPlaceholder = 'Search…',
  minListWidth = 200,
  onBlur,
  variant = 'field',
  required,
}: SelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(
    null,
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const current = value === null || value === undefined ? '' : String(value);
  const selected = options.find((option) => option.value === current);

  const shown = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(term) ||
        (option.hint ?? '').toLowerCase().includes(term) ||
        (option.group ?? '').toLowerCase().includes(term),
    );
  }, [options, query]);

  const open = useCallback(() => {
    if (disabled) return;
    setQuery('');
    const at = options.findIndex((option) => option.value === current);
    setActive(Math.max(0, at));
    setIsOpen(true);
  }, [disabled, options, current]);

  // In a ref, so a parent passing a new `onBlur` each render does not rebuild
  // `close` and re-run the open effect (which would steal focus back).
  const onBlurRef = useRef(onBlur);
  useEffect(() => {
    onBlurRef.current = onBlur;
  }, [onBlur]);

  const close = useCallback((refocus = false) => {
    setIsOpen(false);
    if (refocus) triggerRef.current?.focus();
    onBlurRef.current?.();
  }, []);

  const pick = (option: SelectOption | undefined) => {
    if (!option || option.disabled) return;
    if (option.value !== current) onChange(option.value);
    close(true);
  };

  // Under the trigger, as wide as it (or `minListWidth`); flipped above when
  // the window has no room below.
  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.max(rect.width, minListWidth);
    const height = panelRef.current?.offsetHeight ?? LIST_MAX_HEIGHT;
    const below = rect.bottom + 4;
    const top =
      below + height > window.innerHeight - 8 && rect.top - height - 4 > 8
        ? rect.top - height - 4
        : below;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    setPosition({ top, left, width });
  }, [isOpen, minListWidth, shown.length]);

  useEffect(() => {
    if (!isOpen) return;
    (searchable ? searchRef.current : listRef.current)?.focus();
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close();
    };
    const onScroll = (event: Event) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      close();
    };
    const onResize = () => close();
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [isOpen, searchable, close]);

  // Keep the highlighted option in view while the arrow keys move it.
  useEffect(() => {
    if (!isOpen) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active, isOpen]);

  const move = (step: number) => {
    if (shown.length === 0) return;
    let next = active;
    for (let i = 0; i < shown.length; i += 1) {
      next = (next + step + shown.length) % shown.length;
      if (!shown[next]?.disabled) break;
    }
    setActive(next);
  };

  const onPanelKey = (event: React.KeyboardEvent) => {
    // Ctrl/Cmd+arrows belong to the screen (the POS moves between cart lines
    // with them): the list closes and lets them through.
    if ((event.ctrlKey || event.metaKey) && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      close(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      pick(shown[active]);
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      close(true);
    }
  };

  const onTriggerKey = (event: React.KeyboardEvent) => {
    // A screen's own shortcut (the POS tray's Enter) already took this key.
    if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };

  let lastGroup: string | undefined;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-required={required || undefined}
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        title={title}
        disabled={disabled}
        onClick={() => (isOpen ? close() : open())}
        onKeyDown={onTriggerKey}
        className={`${
          variant === 'ghost'
            ? 'inline-flex w-full min-w-0 items-center justify-between gap-1 bg-transparent text-left font-semibold text-foreground focus:outline-hidden focus-visible:text-primary-emphasis disabled:cursor-not-allowed disabled:opacity-60'
            : `${TRIGGER[size]} inline-flex w-full items-center justify-between gap-2 border border-border bg-card text-left text-foreground shadow-xs transition-[border-color,box-shadow] hover:border-muted-foreground/40 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60 ${
                isOpen ? 'border-primary ring-2 ring-primary/20' : ''
              }`
        } ${className}`}
      >
        <span className={`truncate ${selected ? '' : 'text-muted-foreground/70'}`}>
          {selected ? selected.label : placeholder}
          {selected?.hint && <span className="ml-2 font-normal text-muted-foreground">{selected.hint}</span>}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={panelRef}
            onKeyDown={onPanelKey}
            style={{
              position: 'fixed',
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
              width: position?.width ?? minListWidth,
            }}
            className="z-[110] overflow-hidden rounded-lg border border-border bg-card text-foreground shadow-lg"
          >
            {searchable && (
              <div className="relative border-b border-border p-1.5">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                  }}
                  placeholder={searchPlaceholder}
                  aria-label={searchPlaceholder.replace(/…$/, '')}
                  aria-controls={listId}
                  className="h-8 w-full rounded-md bg-muted/50 pl-7 pr-2 text-[13px] text-foreground placeholder:text-muted-foreground/70 focus:outline-hidden"
                />
              </div>
            )}
            <div
              ref={listRef}
              id={listId}
              role="listbox"
              tabIndex={-1}
              aria-label={ariaLabel}
              style={{ maxHeight: LIST_MAX_HEIGHT }}
              className="overflow-y-auto p-1 outline-hidden"
            >
              {shown.length === 0 ? (
                <div className="px-2 py-3 text-center text-[13px] text-muted-foreground">
                  No match
                </div>
              ) : (
                shown.map((option, index) => {
                  const heading =
                    option.group && option.group !== lastGroup ? option.group : null;
                  lastGroup = option.group;
                  const isSelected = option.value === current;
                  return (
                    <React.Fragment key={`${option.group ?? ''}|${option.value}`}>
                      {heading && (
                        <div className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          {heading}
                        </div>
                      )}
                      <div
                        role="option"
                        data-index={index}
                        aria-selected={isSelected}
                        aria-disabled={option.disabled || undefined}
                        onMouseEnter={() => !option.disabled && setActive(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => pick(option)}
                        className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
                          option.disabled
                            ? 'cursor-not-allowed opacity-50'
                            : index === active
                              ? 'bg-muted'
                              : ''
                        } ${isSelected ? 'font-semibold' : ''}`}
                        style={option.depth ? { paddingLeft: 8 + option.depth * 16 } : undefined}
                      >
                        <span className="min-w-0 flex-1 truncate">{option.label}</span>
                        {option.hint && (
                          <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{option.hint}</span>
                        )}
                        {isSelected && <Check className="h-4 w-4 shrink-0 text-primary-emphasis" />}
                      </div>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** The text of an `<option>`'s children: "Within 30 days", `{count} items`... */
function textOf(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

/**
 * Reads `<option>` / `<optgroup>` children into options, so a screen written
 * for a native select keeps its markup: `<SelectBox><option value="">All</option>…`.
 */
export function optionsFromChildren(children: React.ReactNode, group?: string): SelectOption[] {
  const options: SelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as {
      value?: string | number;
      label?: string;
      disabled?: boolean;
      children?: React.ReactNode;
      'data-depth'?: number;
      'data-hint'?: string;
    };
    if (child.type === React.Fragment) {
      options.push(...optionsFromChildren(props.children, group));
    } else if (child.type === 'optgroup') {
      options.push(...optionsFromChildren(props.children, props.label ?? group));
    } else if (child.type === 'option') {
      const label = textOf(props.children);
      options.push({
        value: props.value === undefined ? label : String(props.value),
        label,
        disabled: props.disabled,
        group,
        depth: props['data-depth'],
        hint: props['data-hint'],
      });
    }
  });
  return options;
}

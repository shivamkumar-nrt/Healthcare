'use client';

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';

/**
 * A row's actions behind one "⋯" button, as on the EMR's lists: the menu
 * opens under the button, right-aligned, and closes on a pick, a click
 * elsewhere, Escape or a scroll.
 *
 * Drawn in a portal with fixed positioning: inside the table's sideways
 * scroller an absolute menu would be clipped at the table's edge.
 */

export interface RowAction {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onSelect?: () => void;
  /** A link instead of a handler. */
  href?: string;
  disabled?: boolean;
  /** Shown as a tooltip: why it is disabled, or what it does. */
  title?: string;
  tone?: 'default' | 'danger';
  /** Draws a divider above this item. */
  separatorBefore?: boolean;
  /** Left out of the menu entirely. */
  hidden?: boolean;
}

const MENU_WIDTH = 200;

const ITEM =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors outline-hidden focus-visible:bg-muted hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent';

export function RowActions({
  actions,
  label = 'Row actions',
}: {
  actions: RowAction[];
  /** Read by screen readers on the trigger: "Actions for MedLine". */
  label?: string;
}) {
  const shown = actions.filter((action) => !action.hidden);
  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const close = useCallback((refocus = false) => {
    setIsOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  // Under the button, right edges aligned; flipped above when there is no
  // room below, and kept inside the window either way.
  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuHeight = menuRef.current?.offsetHeight ?? 0;
    const below = rect.bottom + 4;
    const top =
      below + menuHeight > window.innerHeight - 8 && rect.top - menuHeight - 4 > 8
        ? rect.top - menuHeight - 4
        : below;
    const left = Math.min(
      Math.max(8, rect.right - MENU_WIDTH),
      window.innerWidth - MENU_WIDTH - 8,
    );
    setPosition({ top, left });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close();
    };
    const onScroll = (event: Event) => {
      if (menuRef.current?.contains(event.target as Node)) return;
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
  }, [isOpen, close]);

  const onMenuKey = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
    );
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
  };

  if (shown.length === 0) {
    return <span className="text-[11px] text-muted-foreground">—</span>;
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        title="Actions"
        onClick={() => setIsOpen((open) => !open)}
        className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground ${
          isOpen ? 'bg-muted text-foreground' : ''
        }`}
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={label}
            onKeyDown={onMenuKey}
            style={{
              position: 'fixed',
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
              width: MENU_WIDTH,
            }}
            className="z-[100] rounded-lg border border-border bg-card p-1 text-foreground shadow-lg"
          >
            {shown.map((action, index) => {
              const Icon = action.icon;
              const tone = action.tone === 'danger' ? 'text-danger-emphasis' : 'text-foreground';
              const content = (
                <>
                  {Icon && (
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        action.tone === 'danger' ? '' : 'text-muted-foreground'
                      }`}
                    />
                  )}
                  <span className="truncate">{action.label}</span>
                </>
              );
              return (
                <React.Fragment key={action.label}>
                  {action.separatorBefore && index > 0 && (
                    <div role="separator" className="-mx-1 my-1 h-px bg-border" />
                  )}
                  {action.href && !action.disabled ? (
                    <Link
                      role="menuitem"
                      href={action.href}
                      title={action.title}
                      onClick={() => close()}
                      className={`${ITEM} ${tone}`}
                    >
                      {content}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={action.disabled}
                      title={action.title}
                      onClick={() => {
                        close();
                        action.onSelect?.();
                      }}
                      className={`${ITEM} ${tone}`}
                    >
                      {content}
                    </button>
                  )}
                </React.Fragment>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}

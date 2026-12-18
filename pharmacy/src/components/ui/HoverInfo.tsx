'use client';

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A figure that explains itself on hover: the cell shows only the number,
 * the breakdown opens in a small card above it (below when there is no room)
 * while the pointer is on it, or while it has keyboard focus.
 *
 * In a portal with fixed positioning, so the table's sideways scroller
 * cannot clip it.
 */
export function HoverInfo({
  children,
  content,
  width = 240,
  className = '',
}: {
  /** What the cell shows. */
  children: React.ReactNode;
  /** The card. Nothing to explain: pass null and the figure shows plain. */
  content: React.ReactNode | null;
  width?: number;
  className?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number | null>(null);
  const cardId = useId();

  const show = useCallback(() => {
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    hideTimer.current = null;
    setIsOpen(true);
  }, []);
  // A short grace period, so the pointer can cross from the figure to the card.
  const hide = useCallback(() => {
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setIsOpen(false), 120);
  }, []);

  useEffect(
    () => () => {
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    },
    [],
  );

  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const height = cardRef.current?.offsetHeight ?? 0;
    const above = rect.top - height - 6;
    const top = above > 8 ? above : rect.bottom + 6;
    const left = Math.min(
      Math.max(8, rect.left + rect.width / 2 - width / 2),
      window.innerWidth - width - 8,
    );
    setPosition({ top, left });
  }, [isOpen, width]);

  useEffect(() => {
    if (!isOpen) return;
    const close = () => setIsOpen(false);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  if (content === null) return <span className={className}>{children}</span>;

  return (
    <>
      <span
        ref={triggerRef}
        tabIndex={0}
        aria-describedby={isOpen ? cardId : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        className={`cursor-help underline decoration-dotted decoration-muted-foreground/60 underline-offset-4 outline-hidden focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-primary/30 ${className}`}
      >
        {children}
      </span>
      {isOpen &&
        createPortal(
          <div
            ref={cardRef}
            id={cardId}
            role="tooltip"
            onMouseEnter={show}
            onMouseLeave={hide}
            style={{
              position: 'fixed',
              top: position?.top ?? -9999,
              left: position?.left ?? -9999,
              width,
            }}
            className="z-[100] rounded-lg border border-border bg-card p-3 text-left text-xs font-normal text-foreground shadow-lg"
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}

/** One "label ..... figure" line of a HoverInfo card. */
export function InfoRow({
  label,
  value,
  strong = false,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  strong?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 py-0.5 tabular-nums ${
        strong ? 'mt-1 border-t border-border pt-1.5 font-bold' : ''
      }`}
    >
      <span className={strong ? 'text-foreground' : 'text-muted-foreground'}>{label}</span>
      <span className="text-foreground">{value}</span>
    </div>
  );
}

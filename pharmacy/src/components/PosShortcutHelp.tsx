'use client';

import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { POS_SHORTCUTS } from '@/lib/posShortcuts';

/**
 * Every counter key on one card (Ctrl+/).
 *
 * Read from the same table the key handler uses, so the card can't list a
 * key that does something else.
 *
 * Drawn in the shared modal frame (ui/form), but kept hand-assembled: the
 * close button takes focus on open and a click outside closes the card,
 * neither of which the shared `Modal` does.
 */
export default function PosShortcutHelp({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="Keyboard shortcuts"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <header className="flex items-center justify-between gap-4 border-b border-border px-6 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/20">
              <Keyboard className="h-5 w-5" />
            </span>
            <h3 className="truncate text-lg font-semibold leading-tight tracking-tight text-foreground">
              Counter shortcuts
            </h3>
          </div>
          <button
            autoFocus
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <ul className="grid grid-cols-1 gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2">
            {POS_SHORTCUTS.map((shortcut) => (
              <li key={shortcut.keys} className="flex items-center gap-2.5">
                <kbd className="min-w-14 rounded-md border border-border bg-muted/50 px-1.5 py-0.5 text-center text-[11px] font-semibold text-primary-emphasis">
                  {shortcut.keys}
                </kbd>
                <span className="text-foreground">{shortcut.label}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            Single keys (arrows, letters, + / −, Del) work on the cart when the cursor is not in a field; Esc leaves a field.
          </p>
        </div>
      </div>
    </div>
  );
}

'use client';

import { Lock } from 'lucide-react';

/**
 * The line a screen shows in place of an action its role may not take.
 *
 * Same look as the voucher note on Expenses, so a withheld action reads the
 * same everywhere; the text comes from `permissionHelp` and names the
 * checkbox that grants it.
 */
export function PermissionNote({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="note"
      className="glass-panel p-3 rounded-xl border border-warning/40 bg-warning/5 text-xs flex gap-2"
    >
      <Lock className="w-4 h-4 text-warning-emphasis shrink-0 mt-0.5" />
      <span className="text-foreground">{children}</span>
    </div>
  );
}

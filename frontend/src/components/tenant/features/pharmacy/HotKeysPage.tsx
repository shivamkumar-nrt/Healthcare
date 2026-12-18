"use client";

import { useMemo, useState } from "react";
import { Keyboard, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  COUNTER_SHORTCUTS,
  formatChord,
} from "@/components/tenant/features/pharmacy/pharmacy-counter-keys";

import { NoteBlock, StatCard } from "./accounting/accounting-ui";

/**
 * Hot Keys (§10 Shortcut / Hot Keys).
 *
 * A reference sheet, not a settings screen, and one rule shapes it: every key
 * listed must be one the application actually binds. A sheet that documents a
 * key which does nothing is worse than no sheet, because somebody at a busy
 * counter will press it and lose their place.
 *
 * So the counter section is **generated from `COUNTER_SHORTCUTS`** — the same
 * array the till binds — rather than transcribed. Transcribing it is how a
 * printed card ends up saying F6 holds the bill six months after F6 became
 * "pay by card", and nobody notices until a pharmacist takes a payment they
 * meant to park.
 */

const SCANNER_NOTES = [
  {
    label: "Scan",
    action: "Adds the scanned pack to the bill",
    detail:
      "Recognised by how fast the characters arrive — a scanner emits a whole code in tens of milliseconds, a person cannot. No mode has to be switched on.",
  },
  {
    label: "Scan → no match",
    action: "The code is left in the search box",
    detail:
      "Keystrokes are never swallowed, so an unrecognised barcode is visible rather than silently discarded.",
  },
];

export function HotKeysPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const [searchQuery, setSearchQuery] = useState("");

  const counterShortcuts = useMemo(
    () =>
      COUNTER_SHORTCUTS.map((binding) => ({
        keys: formatChord(binding.chord),
        action: binding.label,
        detail: binding.worksWhileTyping
          ? "Works even while typing a medicine name."
          : "Only when the caret is not in a field.",
      })),
    [],
  );

  const visibleCounter = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return counterShortcuts;
    return counterShortcuts.filter(
      (row) =>
        row.action.toLowerCase().includes(term) ||
        row.keys.toLowerCase().includes(term),
    );
  }, [counterShortcuts, searchQuery]);

  const visibleScanner = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return SCANNER_NOTES;
    return SCANNER_NOTES.filter(
      (row) =>
        row.action.toLowerCase().includes(term) ||
        row.label.toLowerCase().includes(term) ||
        row.detail.toLowerCase().includes(term),
    );
  }, [searchQuery]);

  const filterPanel = (
    <div className="flex-1">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <Input
          placeholder="Search shortcuts..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="pl-9 h-9 text-sm"
        />
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Hot Keys"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/pos-settings"),
          },
          { label: "POS" },
          { label: "Hot Keys" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard label="Counter shortcuts" value={COUNTER_SHORTCUTS.length} />
          <StatCard label="Scanner" value="Auto-detected" />
          <StatCard
            label="Usable while typing"
            value={
              COUNTER_SHORTCUTS.filter((binding) => binding.worksWhileTyping)
                .length
            }
          />
        </div>

        <NoteBlock>
          This list is generated from the bindings the till registers, so it
          cannot drift from them. Function keys carry the mid-flow actions
          because they are the only keys guaranteed not to collide with typing a
          drug name — a pharmacist must be able to type the letter
          &ldquo;c&rdquo; without paying for the bill.
        </NoteBlock>

        <Section
          title="At the counter"
          context="Inside the POS till — the full-screen billing view. These do not fire elsewhere in the workspace."
        >
          {visibleCounter.map((row) => (
            <Row
              key={row.keys + row.action}
              keys={row.keys}
              action={row.action}
              detail={row.detail}
            />
          ))}
        </Section>

        <Section
          title="Barcode scanner"
          context="A USB or Bluetooth scanner is a keyboard that types very fast and presses Enter. The till tells the two apart by timing, so a scan works wherever the caret happens to be."
        >
          {visibleScanner.map((row) => (
            <Row
              key={row.label}
              keys={row.label}
              action={row.action}
              detail={row.detail}
            />
          ))}
        </Section>

        {visibleCounter.length === 0 && visibleScanner.length === 0 ? (
          <div className="py-10 text-center">
            <Keyboard className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
            <p className="text-sm text-gray-500 dark:text-zinc-400">
              No shortcut matches that search.
            </p>
          </div>
        ) : null}
      </div>
    </>
  );
}

function Section({
  title,
  context,
  children,
}: {
  title: string;
  context: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
      <div className="px-4 py-3 bg-gray-50 dark:bg-zinc-900 border-b border-gray-200 dark:border-zinc-800">
        <p
          className="text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {title}
        </p>
        <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
          {context}
        </p>
      </div>
      <table className="w-full">
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Row({
  keys,
  action,
  detail,
}: {
  keys: string;
  action: string;
  detail?: string;
}) {
  return (
    <tr className="border-b border-gray-100 dark:border-zinc-900">
      <td className="px-4 py-2.5 w-48 align-top">
        <div className="flex flex-wrap gap-1">
          {keys.split(" + ").map((key, index) => (
            <span
              key={`${key}-${index}`}
              className="inline-flex items-center px-2 py-0.5 rounded border border-gray-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs text-gray-700 dark:text-zinc-300 font-mono"
            >
              {key}
            </span>
          ))}
        </div>
      </td>
      <td className="px-4 py-2.5">
        <p className="text-sm text-gray-900 dark:text-white">{action}</p>
        {detail ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">{detail}</p>
        ) : null}
      </td>
    </tr>
  );
}

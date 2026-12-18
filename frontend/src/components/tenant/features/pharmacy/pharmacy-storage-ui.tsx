"use client";

import { useMemo, useState } from "react";
import { Boxes, MapPin, Snowflake, X } from "lucide-react";
import { type ColumnDef } from "@tanstack/react-table";
import {
  type PharmacyStorageLocation,
  type PharmacyStorageNodeType,
} from "@/services/pharmacy.service";
import {
  allowedChildTypes,
  previewFullCode,
  type PickingSheetGroup,
  type StorageTreeRow,
} from "./pharmacy-storage.helpers";

/**
 * The storage screen's pieces.
 *
 * Split out of the page for the same reason the other pharmacy screens are:
 * the page owns loading and mutation, these own how a row reads.
 */

const NODE_TYPE_COLOR: Record<PharmacyStorageNodeType, string> = {
  Room: "#6366f1",
  Rack: "#0ea5e9",
  Shelf: "#10b981",
  Bin: "#a855f7",
};

export const formatInr = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);

export function createStorageColumns({
  onAddChild,
  onEdit,
  onToggleActive,
  canEdit,
  busyId,
}: {
  onAddChild: (parent: PharmacyStorageLocation) => void;
  onEdit: (node: PharmacyStorageLocation) => void;
  onToggleActive: (node: PharmacyStorageLocation) => void;
  canEdit: boolean;
  busyId: string | null;
}): ColumnDef<StorageTreeRow>[] {
  return [
    {
      accessorKey: "node.fullCode",
      header: "Code",
      cell: ({ row }) => {
        const { node, depth } = row.original;
        return (
          // Indented rather than nested, so the table stays a table and the
          // shape of the tree is still readable at a glance.
          <div
            className="flex items-center gap-2"
            style={{ paddingLeft: depth * 16 }}
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: NODE_TYPE_COLOR[node.nodeType] }}
              aria-hidden
            />
            <span
              className="font-mono text-xs text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {node.fullCode}
            </span>
            {node.isRefrigerated ? (
              <Snowflake
                className="w-3 h-3 text-sky-500"
                aria-label="Cold chain"
              />
            ) : null}
            {!node.isActive ? (
              <span className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Retired
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      accessorKey: "node.name",
      header: "Name",
      cell: ({ row }) => (
        <span className="text-xs text-gray-700 dark:text-zinc-300">
          {row.original.node.name}
        </span>
      ),
    },
    {
      accessorKey: "node.nodeType",
      header: "Type",
      cell: ({ row }) => (
        <span
          className="text-[0.625rem] uppercase tracking-wider"
          style={{ color: NODE_TYPE_COLOR[row.original.node.nodeType] }}
        >
          {row.original.node.nodeType}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const { node } = row.original;
        const canHaveChildren = allowedChildTypes(node).length > 0;
        if (!canEdit) return null;

        return (
          <div className="flex items-center justify-end gap-2">
            {canHaveChildren ? (
              <button
                type="button"
                onClick={() => onAddChild(node)}
                className="text-[0.6875rem] text-[var(--brand-primary)] hover:underline"
              >
                Add inside
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onEdit(node)}
              className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 hover:underline"
            >
              Edit
            </button>
            <button
              type="button"
              disabled={busyId === node.id}
              onClick={() => onToggleActive(node)}
              className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 hover:underline disabled:opacity-50"
            >
              {node.isActive ? "Retire" : "Restore"}
            </button>
          </div>
        );
      },
    },
  ];
}

export function StorageMobileCard({ row }: { row: StorageTreeRow }) {
  return (
    <div className="space-y-1" style={{ paddingLeft: row.depth * 12 }}>
      <div className="flex items-center gap-2">
        <span
          className="font-mono text-xs text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {row.node.fullCode}
        </span>
        <span
          className="text-[0.625rem] uppercase tracking-wider"
          style={{ color: NODE_TYPE_COLOR[row.node.nodeType] }}
        >
          {row.node.nodeType}
        </span>
      </div>
      <div className="text-xs text-gray-500 dark:text-zinc-400">
        {row.node.name}
      </div>
    </div>
  );
}

export function StorageEmptyState({ canEdit }: { canEdit: boolean }) {
  return (
    <div className="text-center py-10">
      <MapPin className="w-8 h-8 mx-auto text-gray-300 dark:text-zinc-700" />
      <p className="mt-2 text-sm text-gray-900 dark:text-white">
        Nothing is laid out yet
      </p>
      <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400 max-w-md mx-auto">
        {canEdit
          ? "Start with a room, then add the racks and shelves inside it. Items keep working without this — a picking sheet just cannot put them in walking order until they have somewhere to be."
          : "Ask someone with inventory access to lay out the rooms and racks."}
      </p>
    </div>
  );
}

/**
 * Add or edit a node.
 *
 * The composed code is shown as it is typed, because the code is built from
 * the parent rather than entered — and somebody typing `S2` deserves to see
 * that it will print as `DW1-R3-S2` before they commit to a sticker.
 */
export function StorageNodeDialog({
  parent,
  editing,
  branchName,
  onCancel,
  onSubmit,
  submitting,
}: {
  parent: PharmacyStorageLocation | null;
  editing: PharmacyStorageLocation | null;
  branchName: string;
  onCancel: () => void;
  onSubmit: (payload: {
    nodeType: PharmacyStorageNodeType;
    code: string;
    name: string;
    isRefrigerated: boolean;
    minCelsius?: number | null;
    maxCelsius?: number | null;
    notes?: string;
  }) => void;
  submitting: boolean;
}) {
  const typeOptions = useMemo(
    () => (editing ? [editing.nodeType] : allowedChildTypes(parent)),
    [editing, parent],
  );

  const [nodeType, setNodeType] = useState<PharmacyStorageNodeType>(
    editing?.nodeType ?? typeOptions[0] ?? "Room",
  );
  const [code, setCode] = useState(editing?.code ?? "");
  const [name, setName] = useState(editing?.name ?? "");
  const [isRefrigerated, setIsRefrigerated] = useState(
    editing?.isRefrigerated ?? false,
  );
  /**
   * Kept as text, not numbers.
   *
   * Empty is a meaningful answer here — it means "not monitored" — and a
   * numeric input that coerces an empty box to 0 would silently enrol every
   * shelf in the fridge register at nought degrees.
   */
  const [minCelsius, setMinCelsius] = useState(
    editing?.minCelsius === null || editing?.minCelsius === undefined
      ? ""
      : String(editing.minCelsius),
  );
  const [maxCelsius, setMaxCelsius] = useState(
    editing?.maxCelsius === null || editing?.maxCelsius === undefined
      ? ""
      : String(editing.maxCelsius),
  );
  const [notes, setNotes] = useState(editing?.notes ?? "");

  // Mirrors the server's rule: the hyphen separates levels in the printed
  // code, so it cannot appear inside one.
  const codeValid = /^[A-Za-z0-9.]+$/.test(code.trim());
  const nameValid = name.trim().length > 0;

  // Mirrors the server, so the person is told here rather than after a save.
  const minEntered = minCelsius.trim() !== "";
  const maxEntered = maxCelsius.trim() !== "";
  const bandFault =
    minEntered !== maxEntered
      ? "Set both ends of the band, or neither."
      : minEntered && maxEntered && Number(minCelsius) > Number(maxCelsius)
        ? "The lower end cannot be above the upper end."
        : Number.isNaN(Number(minCelsius)) || Number.isNaN(Number(maxCelsius))
          ? "A temperature has to be a number."
          : null;
  const preview = previewFullCode(parent, code);

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {editing
              ? `Edit ${editing.fullCode}`
              : parent
                ? `Add inside ${parent.fullCode}`
                : `Add a room in ${branchName}`}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
            {editing
              ? "Renaming the code rewrites every code beneath it, and re-labels the items placed there."
              : "The printed code is built from where this sits, so it cannot claim a place it does not have."}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel"
          className="text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4 mt-3">
        <label className="block">
          <span className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
            Type
          </span>
          <select
            value={nodeType}
            disabled={Boolean(editing)}
            onChange={(event) =>
              setNodeType(event.target.value as PharmacyStorageNodeType)
            }
            className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)] disabled:opacity-60"
          >
            {typeOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
            Code
          </span>
          <input
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="R3"
            className="mt-1 w-full h-8 px-2 text-xs font-mono border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          />
        </label>

        <label className="block sm:col-span-2">
          <span className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
            Name
          </span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Dispensing room, rack 3"
            className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          />
        </label>

        <label className="block sm:col-span-4">
          <span className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
            Notes
          </span>
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          />
        </label>
      </div>

      <label className="flex items-center gap-2 mt-3">
        <input
          type="checkbox"
          checked={isRefrigerated}
          onChange={(event) => setIsRefrigerated(event.target.checked)}
        />
        <span className="text-xs text-gray-700 dark:text-zinc-300">
          Cold chain — not every fridge is one, so it needs saying
        </span>
      </label>

      {isRefrigerated ? (
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs text-gray-500 dark:text-zinc-400">
              Lowest safe °C
            </span>
            <input
              value={minCelsius}
              onChange={(event) => setMinCelsius(event.target.value)}
              inputMode="decimal"
              placeholder="2"
              className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
            />
          </label>
          <label className="block">
            <span className="text-xs text-gray-500 dark:text-zinc-400">
              Highest safe °C
            </span>
            <input
              value={maxCelsius}
              onChange={(event) => setMaxCelsius(event.target.value)}
              inputMode="decimal"
              placeholder="8"
              className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
            />
          </label>
          <p className="col-span-2 text-xs text-gray-500 dark:text-zinc-400">
            {/* Without this the register cannot be started at all, which is
                how the whole cold-chain log stayed empty. */}
            Until a band is set here, this location cannot accept a temperature
            reading and will not appear in the cold chain register.
          </p>
          {bandFault ? (
            <p className="col-span-2 text-xs text-red-500">{bandFault}</p>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between gap-3 mt-4">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          Will print as{" "}
          <span className="font-mono text-gray-900 dark:text-white">
            {preview || "—"}
          </span>
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={
              !codeValid || !nameValid || Boolean(bandFault) || submitting
            }
            onClick={() =>
              onSubmit({
                nodeType,
                code: code.trim(),
                name: name.trim(),
                isRefrigerated,
                // Clearing the checkbox clears the band, so a location that
                // stops being a fridge stops being asked for readings.
                minCelsius:
                  isRefrigerated && minEntered ? Number(minCelsius) : null,
                maxCelsius:
                  isRefrigerated && maxEntered ? Number(maxCelsius) : null,
                notes: notes.trim() || undefined,
              })
            }
            className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white disabled:opacity-50"
          >
            {submitting ? "Saving…" : editing ? "Save" : "Add"}
          </button>
        </div>
      </div>

      {code.trim() && !codeValid ? (
        <p className="text-xs text-red-500 mt-2">
          Use letters, digits or a dot. The hyphen separates levels in the
          printed code, so it cannot appear inside one.
        </p>
      ) : null}
    </div>
  );
}

/** The picking sheet as it reads on screen, grouped the way it prints. */
export function PickingSheetPreview({
  groups,
  withinDays,
}: {
  groups: PickingSheetGroup[];
  withinDays: number;
}) {
  if (groups.length === 0) {
    return (
      <div className="text-center py-10">
        <Boxes className="w-8 h-8 mx-auto text-gray-300 dark:text-zinc-700" />
        <p className="mt-2 text-sm text-gray-900 dark:text-white">
          Nothing expires within {withinDays} days
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <div
          key={group.storageFullCode ?? "unplaced"}
          className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden"
        >
          <div className="flex items-center justify-between gap-3 px-3 py-2 bg-gray-50 dark:bg-zinc-900">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="font-mono text-xs text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {group.storageFullCode ?? "Not placed on any shelf"}
              </span>
              {group.storageName ? (
                <span className="text-xs text-gray-500 dark:text-zinc-400 truncate">
                  {group.storageName}
                </span>
              ) : null}
              {group.isRefrigerated ? (
                <Snowflake
                  className="w-3 h-3 text-sky-500 shrink-0"
                  aria-label="Cold chain"
                />
              ) : null}
            </div>
            <span className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums shrink-0">
              {group.rows.length} · {formatInr(group.stockValue)}
            </span>
          </div>
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {group.rows.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-3 px-3 py-1.5"
              >
                <span className="text-xs text-gray-700 dark:text-zinc-300 truncate">
                  {row.medicineName}
                  <span className="text-gray-400 dark:text-zinc-500">
                    {" "}
                    · {row.batchNo}
                  </span>
                </span>
                <span className="text-xs text-gray-500 dark:text-zinc-400 tabular-nums shrink-0">
                  {row.stockQty} · {row.daysToExpiry}d
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

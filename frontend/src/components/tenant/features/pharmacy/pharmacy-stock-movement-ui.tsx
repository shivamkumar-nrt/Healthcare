"use client";

import {
  ArrowDownRight,
  ArrowUpRight,
  Minus,
  Package,
  RotateCcw,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { type ColumnDef } from "@tanstack/react-table";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { type PharmacyStockTransaction } from "@/services/pharmacy.service";
import { displayRef, joinRefs } from "@/lib/display-ref";

const txTypeConfig: Record<
  string,
  { color: string; icon: typeof TrendingUp; label: string }
> = {
  "Stock In": { color: "#10b981", icon: ArrowUpRight, label: "Stock In" },
  "Stock Out": { color: "#ef4444", icon: ArrowDownRight, label: "Stock Out" },
  Dispensed: { color: "#f59e0b", icon: Minus, label: "Dispensed" },
  Returned: { color: "var(--brand-primary)", icon: RotateCcw, label: "Returned" },
  "Expired Removal": {
    color: "#6b7280",
    icon: Trash2,
    label: "Expired Removal",
  },
  Adjustment: { color: "#8b5cf6", icon: TrendingUp, label: "Adjustment" },
};

function getTransactionConfig(type: string) {
  return txTypeConfig[type] || txTypeConfig.Adjustment;
}

export function formatStockMovementDate(value: string) {
  const parsed = new Date(value.includes("T") ? value : `${value}T00:00:00`);

  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }

  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function createStockMovementColumns({
  canSelect = false,
}: {
  canSelect?: boolean;
} = {}): ColumnDef<PharmacyStockTransaction, unknown>[] {
  return [
    ...(canSelect
      ? [
          {
            id: "select",
            enableSorting: false,
            header: ({ table }) => (
              <Checkbox
                aria-label="Select all stock movements"
                checked={
                  table.getIsAllPageRowsSelected()
                    ? true
                    : table.getIsSomePageRowsSelected()
                      ? "indeterminate"
                      : false
                }
                onCheckedChange={(value) =>
                  table.toggleAllPageRowsSelected(Boolean(value))
                }
              />
            ),
            cell: ({ row }) => (
              <Checkbox
                aria-label={`Select ${row.original.medicineName}`}
                checked={row.getIsSelected()}
                onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
                onClick={(event) => event.stopPropagation()}
              />
            ),
            meta: {
              headerClassName: "w-10",
              className: "w-10",
            },
          } satisfies ColumnDef<PharmacyStockTransaction, unknown>,
        ]
      : []),
    {
      accessorKey: "date",
      header: "Date",
      cell: ({ row }) => (
        <span className="text-xs text-gray-600 dark:text-zinc-300 whitespace-nowrap">
          {formatStockMovementDate(row.original.date)}
        </span>
      ),
    },
    {
      accessorKey: "type",
      header: "Type",
      cell: ({ row }) => {
        const tx = row.original;
        const cfg = getTransactionConfig(tx.type);
        const Icon = cfg.icon;
        return (
          <div className="flex items-center gap-2">
            <Icon
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: cfg.color }}
            />
            <span
              className="text-xs"
              style={{ fontWeight: 500, color: cfg.color }}
            >
              {tx.type}
            </span>
          </div>
        );
      },
    },
    {
      accessorKey: "medicineName",
      header: "Medicine",
      cell: ({ row }) => {
        const tx = row.original;
        return (
          <div>
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 500 }}
            >
              {tx.medicineName}
            </p>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {joinRefs([tx.medicineId, `Batch: ${tx.batchNo}`], " - ")}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "qty",
      header: "Qty",
      cell: ({ row }) => {
        const tx = row.original;
        const isPositive = tx.type === "Stock In" || tx.type === "Returned";
        return (
          <span
            className="text-sm"
            style={{
              fontWeight: 600,
              color: isPositive ? "#10b981" : "#ef4444",
            }}
          >
            {isPositive ? "+" : "-"}
            {tx.qty}
          </span>
        );
      },
    },
    {
      id: "stockChange",
      header: "Stock Change",
      cell: ({ row }) => {
        const tx = row.original;
        return (
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            {tx.previousQty} -{" "}
            <span style={{ fontWeight: 500 }}>{tx.newQty}</span>
          </span>
        );
      },
    },
    {
      accessorKey: "referenceId",
      header: "Reference",
      cell: ({ row }) => {
        const tx = row.original;
        return (
          <div>
            <p className="text-xs text-gray-700 dark:text-zinc-300 font-mono">
              {displayRef(tx.referenceId)}
            </p>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {tx.referenceType}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "performedBy",
      header: "By",
      cell: ({ row }) => (
        <span className="text-xs text-gray-600 dark:text-zinc-400">
          {row.original.performedBy}
        </span>
      ),
    },
    {
      accessorKey: "notes",
      header: "Notes",
      cell: ({ row }) => (
        <span className="text-xs text-gray-500 dark:text-zinc-400 line-clamp-1 max-w-[200px]">
          {row.original.notes}
        </span>
      ),
    },
  ];
}

export function StockMovementMobileCard({
  transaction,
  selected = false,
  selectable = false,
  onSelectedChange,
}: {
  transaction: PharmacyStockTransaction;
  selected?: boolean;
  selectable?: boolean;
  onSelectedChange?: (selected: boolean) => void;
}) {
  const cfg = getTransactionConfig(transaction.type);
  const TxIcon = cfg.icon;
  const isStockOut =
    transaction.type === "Stock Out" ||
    transaction.type === "Dispensed" ||
    transaction.type === "Expired Removal";

  return (
    <Card
      className={`p-3 transition-colors ${
        selected ? "bg-[var(--brand-primary)]/10" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className="w-7 h-7 rounded flex items-center justify-center shrink-0"
            style={{ backgroundColor: `color-mix(in srgb, ${cfg.color} 9%, transparent)` }}
          >
            <TxIcon className="w-3.5 h-3.5" style={{ color: cfg.color }} />
          </div>
          <div className="min-w-0">
            <p
              className="text-sm text-gray-900 dark:text-white truncate"
              style={{ fontWeight: 500 }}
            >
              {transaction.medicineName}
            </p>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
              {transaction.batchNo} - {transaction.performedBy}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className="text-sm"
            style={{ fontWeight: 600, color: cfg.color }}
          >
            {isStockOut ? "-" : "+"}
            {transaction.qty}
          </span>
          {selectable ? (
            <Checkbox
              aria-label={`Select ${transaction.medicineName}`}
              checked={selected}
              onCheckedChange={(value) => onSelectedChange?.(Boolean(value))}
            />
          ) : null}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
        <span style={{ color: cfg.color, fontWeight: 500 }}>{cfg.label}</span>
        <span>{formatStockMovementDate(transaction.date)}</span>
      </div>
    </Card>
  );
}

export function StockMovementEmptyState() {
  return (
    <div className="text-center py-12">
      <Package className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
      <p className="text-sm text-gray-500 dark:text-zinc-400">
        No stock transactions found
      </p>
      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
        Transactions appear here when stock moves
      </p>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Undo2, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacySaleReturnNote,
} from "@/services/pharmacy.service";

import {
  NoteBlock,
  StatCard,
  defaultRange,
  errorMessage,
  formatINR,
} from "../accounting/accounting-ui";

/**
 * Sales Returns (§1 Sale Return → Credit Note).
 *
 * The register of everything taken back over the counter. The credit note
 * itself has always been raised — from the sale, in Sales Records, which is
 * where the batch and the tax split are known — but there was no list of them,
 * so "what did we take back this month, and what did it cost us" could only be
 * answered by opening bills one at a time.
 *
 * Creation deliberately stays where the sale is. A return raised from a blank
 * form asks somebody to type a batch from memory, and a credit note against
 * the wrong batch puts expired stock back on the shelf.
 */
export function SaleReturnsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  // A return is raised as a credit note: POST /pharmacy/credit-notes.
  const canRaiseReturn = can("pharmacy.dispensing", "issue");

  const [range, setRange] = useState(defaultRange());
  const [notes, setNotes] = useState<PharmacySaleReturnNote[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setNotes(
        await pharmacyService.listSaleReturns({
          dateFrom: range.from,
          dateTo: range.to,
        }),
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load sales returns"));
    } finally {
      setIsLoading(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return notes;
    return notes.filter(
      (row) =>
        row.noteNumber.toLowerCase().includes(term) ||
        (row.reason ?? "").toLowerCase().includes(term),
    );
  }, [notes, searchQuery]);

  const columns = useMemo<ColumnDef<PharmacySaleReturnNote>[]>(
    () => [
      {
        accessorKey: "noteNumber",
        header: "Credit note",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.noteNumber}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.noteDate} · {row.original.financialYear}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "reason",
        header: "Reason",
        cell: ({ row }) => (
          <p className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.reason ?? "—"}
          </p>
        ),
      },
      {
        id: "lines",
        header: "Lines",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {row.original.items?.length ?? 0}
          </div>
        ),
      },
      {
        accessorKey: "taxableValue",
        header: "Taxable",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-600 dark:text-zinc-400">
            {formatINR(row.original.taxableValue)}
          </div>
        ),
      },
      {
        accessorKey: "totalAmount",
        header: "Credited",
        cell: ({ row }) => (
          <div
            className="text-right text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {formatINR(row.original.totalAmount)}
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          row.original.saleId ? (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => navigateTo("/pharmacy/sales-records")}
              >
                Open sale
              </Button>
            </div>
          ) : null,
      },
    ],
    [navigateTo],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by note number or reason..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Input
        type="date"
        value={range.from}
        onChange={(event) =>
          setRange((current) => ({ ...current, from: event.target.value }))
        }
        className="h-9 w-full md:w-[150px] text-sm"
      />
      <Input
        type="date"
        value={range.to}
        onChange={(event) =>
          setRange((current) => ({ ...current, to: event.target.value }))
        }
        className="h-9 w-full md:w-[150px] text-sm"
      />
    </div>
  );

  const credited = visible.reduce((sum, row) => sum + row.totalAmount, 0);

  return (
    <>
      <PageHeader
        title="Sales Returns"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/sales-records"),
          },
          { label: "Sales" },
          { label: "Sales Returns" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
        actions={
          canRaiseReturn ? (
            <Button
              variant="outline"
              size="sm"
              className="h-9 text-xs"
              onClick={() => navigateTo("/pharmacy/sales-records")}
            >
              Raise from a sale
            </Button>
          ) : undefined
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard label="Credit notes" value={visible.length} />
          <StatCard label="Value credited" value={formatINR(credited)} />
          <StatCard
            label="Taxable value"
            value={formatINR(
              visible.reduce((sum, row) => sum + row.taxableValue, 0),
            )}
          />
        </div>

        <NoteBlock>
          A sale return is a GST credit note, numbered gap-free per financial
          year with the tax split out — it is a tax document before it is an
          inventory movement. Raise one from the sale itself in Sales Records,
          where the batch is known; this is the register of what has been taken
          back.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Undo2 className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Nothing was taken back in this period.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}

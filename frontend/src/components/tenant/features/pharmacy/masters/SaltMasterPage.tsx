"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FlaskRound, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { pharmacyService } from "@/services/pharmacy.service";

import {
  NoteBlock,
  StatCard,
  errorMessage,
} from "../accounting/accounting-ui";

/**
 * Salt / Molecule Master (§7 Masters → Inventory Master).
 *
 * The list §7 calls "crucial for pharmacy substitute/generic lookups", and it
 * is: a substitution is only safe to *offer* when the two products share a
 * molecule, and the only way to know which products those are is to have the
 * molecule recorded on both.
 *
 * Which makes the count that matters here the last one — items with no salt at
 * all. Those can never be found by a generic lookup, so a pharmacist offering
 * a cheaper equivalent will simply be told none exists. That is a silent
 * failure, and the only way to see it is to count it.
 */

type SaltRow = { value: string; count: number };

export function SaltMasterPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [salts, setSalts] = useState<SaltRow[]>([]);
  const [unsalted, setUnsalted] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [multiOnly, setMultiOnly] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const facets = await pharmacyService.listMedicineFacets();
      setSalts(facets.salts ?? []);
      setUnsalted(facets.unsaltedCount ?? 0);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load the salt master"));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return salts.filter((row) => {
      if (multiOnly && row.count < 2) return false;
      if (!term) return true;
      return row.value.toLowerCase().includes(term);
    });
  }, [salts, searchQuery, multiOnly]);

  const substitutable = useMemo(
    () => salts.filter((row) => row.count > 1).length,
    [salts],
  );

  const columns = useMemo<ColumnDef<SaltRow>[]>(
    () => [
      {
        accessorKey: "value",
        header: "Salt / molecule",
        cell: ({ row }) => (
          <p className="text-sm text-gray-900 dark:text-white">
            {row.original.value}
          </p>
        ),
      },
      {
        accessorKey: "count",
        header: "Brands",
        cell: ({ row }) => (
          <div className="text-right">
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.count}
            </p>
            {row.original.count > 1 ? (
              <p className="text-xs text-emerald-600 dark:text-emerald-400">
                substitutable
              </p>
            ) : (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                single brand
              </p>
            )}
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() =>
                navigateTo(
                  `/pharmacy/medicines?search=${encodeURIComponent(
                    row.original.value,
                  )}`,
                )
              }
            >
              View brands
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={() => navigateTo("/pharmacy/substitutions")}
            >
              Substitutions
            </Button>
          </div>
        ),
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
            placeholder="Search molecules..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Button
        variant={multiOnly ? "default" : "outline"}
        size="sm"
        className="h-9 text-xs"
        onClick={() => setMultiOnly((current) => !current)}
      >
        Substitutable only
      </Button>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Salts & Molecules"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Masters" },
          { label: "Salts & Molecules" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard label="Molecules in use" value={salts.length} />
          <StatCard
            label="With more than one brand"
            value={substitutable}
            hint="a generic swap is possible"
          />
          <StatCard
            label="Items with no salt"
            value={unsalted}
            color={unsalted > 0 ? "#f59e0b" : undefined}
          />
        </div>

        <NoteBlock>
          A generic substitute can only be offered where both products carry the
          same molecule.
          {unsalted > 0 ? (
            <>
              {" "}
              {unsalted} item{unsalted === 1 ? "" : "s"} have no salt recorded,
              so a lookup against them returns nothing and the pharmacist is
              told no equivalent exists — which is not the same as there being
              none.
            </>
          ) : (
            " Every item carries one, so every possible swap is findable."
          )}{" "}
          Sharing a molecule is necessary but not sufficient: strength and
          release profile still differ, which is why substitutions are approved
          as a pair rather than as a rule about salts.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <FlaskRound className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No molecules recorded on any item yet.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}

"use client";
import { useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacyImportResult,
} from "@/services/pharmacy.service";

/**
 * §13's cutover, as a screen somebody can actually run.
 *
 * Every one of these importers already existed and was Marg-aware — and four
 * of the five had no way to reach them. The endpoint was declared, nothing
 * called it, and a clinic leaving Marg had a migration engine it could not
 * start. So this is deliberately not a new engine: it is the missing front
 * door to the one that was already built.
 *
 * The order is the order a cutover has to run in, and it is numbered rather
 * than merely listed because the dependencies are real: a batch cannot be
 * imported against an item that does not exist yet, and an unpaid bill cannot
 * be recorded against a supplier who is not on file. Somebody loading these
 * out of order gets a file full of row errors and no explanation.
 */

type MigrationStep = {
  key: string;
  title: string;
  detail: string;
  run: (file: File) => Promise<PharmacyImportResult>;
  /** The importer endpoint's permission, as `[feature, action]`. */
  permission: [string, string];
};

const STEPS: MigrationStep[] = [
  {
    key: "suppliers",
    title: "Suppliers",
    detail:
      "First, because a batch and a bill both have to point at a supplier that already exists.",
    run: (file) => pharmacyService.importSuppliers(file),
    permission: ["pharmacy.inventory", "purchase"],
  },
  {
    key: "medicines",
    title: "Items & opening stock",
    detail:
      "The item master, and the stock on the shelf with it — batch, expiry, cost and rack all travel on the same row.",
    run: (file) => pharmacyService.importMedicines(file),
    permission: ["pharmacy.inventory", "stock"],
  },
  {
    key: "supplier-bills",
    title: "Unpaid supplier bills",
    detail:
      "What the clinic still owes distributors on the day it switches. Part-paid bills carry their payment.",
    run: (file) => pharmacyService.importSupplierOpeningBills(file),
    permission: ["pharmacy.inventory", "purchase"],
  },
  {
    key: "patient-credit",
    title: "Patient credit balances",
    detail:
      "Advances patients have already paid. Written as ledger entries, so a migrated advance is auditable like any other.",
    run: (file) => pharmacyService.importPatientCreditBalances(file),
    permission: ["pharmacy.billing", "payment"],
  },
  {
    key: "invoices",
    title: "Distributor invoices (optional)",
    detail:
      "Recent purchase invoices as goods receipts, if the GRN register should begin before today rather than at go-live.",
    run: (file) => pharmacyService.importSupplierInvoice(file),
    permission: ["pharmacy.inventory", "purchase"],
  },
];

export function DataMigrationPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();

  const [results, setResults] = useState<
    Record<string, PharmacyImportResult | undefined>
  >({});
  const [runningKey, setRunningKey] = useState<string | null>(null);

  return (
    <>
      <PageHeader
        title="Data Migration"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Data Migration" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Column names are matched loosely, so a Marg or eVitalRx export loads
            without being reshaped first &mdash; <em>Party Name</em>,{" "}
            <em>Invoice No</em> and <em>Net Amount</em> are understood as they
            come. Run the steps in order: each one needs what the step above it
            created. A row that cannot be read fails on its own and names its
            spreadsheet line; the rest of the file still loads.
          </p>
        </div>

        {STEPS.map((step, index) => (
          <MigrationStepCard
            key={step.key}
            step={step}
            index={index + 1}
            result={results[step.key]}
            isRunning={runningKey === step.key}
            disabled={runningKey !== null && runningKey !== step.key}
            canRun={can(...step.permission)}
            onRun={async (file) => {
              setRunningKey(step.key);
              try {
                const result = await step.run(file);
                setResults((current) => ({
                  ...current,
                  [step.key]: result,
                }));
                if (result.failureCount > 0) {
                  toast.warning(
                    `${step.title}: ${result.successCount} loaded, ${result.failureCount} row(s) need attention`,
                  );
                } else {
                  toast.success(
                    `${step.title}: ${result.successCount} row(s) loaded`,
                  );
                }
              } catch (error) {
                toast.error(
                  error instanceof Error
                    ? error.message
                    : `${step.title} import failed`,
                );
              } finally {
                setRunningKey(null);
              }
            }}
          />
        ))}
      </div>
    </>
  );
}

function MigrationStepCard({
  step,
  index,
  result,
  isRunning,
  disabled,
  canRun,
  onRun,
}: {
  step: MigrationStep;
  index: number;
  result?: PharmacyImportResult;
  isRunning: boolean;
  disabled: boolean;
  canRun: boolean;
  onRun: (file: File) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800">
      <div className="flex items-start gap-3">
        <div
          className="w-6 h-6 rounded-full flex items-center justify-center text-xs shrink-0 mt-0.5"
          style={{
            background: "var(--brand-primary)",
            color: "white",
            fontWeight: 600,
          }}
        >
          {index}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-900 dark:text-white">
            {step.title}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
            {step.detail}
          </p>
        </div>
        <div className="shrink-0">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            aria-label={`${step.title} file`}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Cleared so choosing the same corrected file again still fires.
              event.target.value = "";
              if (file) onRun(file);
            }}
          />
          {canRun ? (
            <Button
              variant="outline"
              size="sm"
              disabled={isRunning || disabled}
              onClick={() => inputRef.current?.click()}
            >
              <Upload className="w-3.5 h-3.5 mr-1.5" />
              {isRunning ? "Loading..." : "Choose file"}
            </Button>
          ) : null}
        </div>
      </div>

      {result ? (
        <div className="mt-3 pl-9">
          <div className="flex items-center gap-2 text-xs">
            {result.failureCount > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            )}
            <span className="text-gray-700 dark:text-zinc-300">
              {result.successCount} loaded
              {result.createdCount > 0 ? ` · ${result.createdCount} new` : ""}
              {result.updatedCount > 0
                ? ` · ${result.updatedCount} updated`
                : ""}
              {result.failureCount > 0
                ? ` · ${result.failureCount} failed`
                : ""}
            </span>
          </div>

          {result.rowErrors.length > 0 ? (
            <div className="mt-2 max-h-40 overflow-y-auto rounded-md border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30">
              {result.rowErrors.map((rowError) => (
                <p
                  key={`${rowError.row}-${rowError.message}`}
                  className="px-3 py-1.5 text-xs text-amber-900 dark:text-amber-300 border-b border-amber-100 dark:border-amber-900/40 last:border-b-0"
                >
                  <span style={{ fontWeight: 600 }}>Row {rowError.row}</span>
                  {" — "}
                  {rowError.message}
                </p>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

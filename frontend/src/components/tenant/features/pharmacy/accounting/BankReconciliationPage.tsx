"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Landmark, Upload } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyAccountingService,
  type BankReconciliation,
  type LedgerAccount,
} from "@/services/pharmacy-accounting.service";

import {
  NoteBlock,
  StatCard,
  defaultRange,
  errorMessage,
  formatINR,
} from "./accounting-ui";

/**
 * Bank Reconciliation (§2 Accounts → Auto-Bank Sync / Manual Reconciliation).
 *
 * Two columns side by side: what the books say, and what the bank says. The
 * comparison is the whole point, so the statement is kept in its own table
 * rather than merged into the ledger — importing it into the vouchers would
 * leave nothing to disagree with.
 *
 * Suggested matches are offered, never applied. An auto-reconciler that pairs
 * two identical payments to different suppliers produces a statement that ties
 * and a ledger that is wrong, and the tie is exactly what stops anybody looking
 * again. Where two candidates share an amount and a date, neither is offered.
 */
export function BankReconciliationPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canReconcile =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.billing:payment");

  const [bankLedgers, setBankLedgers] = useState<LedgerAccount[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [range, setRange] = useState(defaultRange());
  const [data, setData] = useState<BankReconciliation | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [isImporting, setIsImporting] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const rows = await pharmacyAccountingService.listLedgers({
          group: "Bank Accounts",
        });
        setBankLedgers(rows);
        setSelectedId((current) => current || rows[0]?.id || "");
      } catch (error) {
        toast.error(errorMessage(error, "Failed to load bank ledgers"));
      }
    })();
  }, []);

  const load = useCallback(async () => {
    if (!selectedId) return;
    setIsLoading(true);
    try {
      setData(
        await pharmacyAccountingService.buildBankReconciliation({
          ledgerAccountId: selectedId,
          from: range.from,
          to: range.to,
        }),
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to build the reconciliation"));
    } finally {
      setIsLoading(false);
    }
  }, [selectedId, range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const suggestionByStatementLine = useMemo(() => {
    const map = new Map<string, { voucherLineId: string; reason: string }>();
    for (const suggestion of data?.suggestions ?? []) {
      map.set(suggestion.statementLineId, {
        voucherLineId: suggestion.voucherLineId,
        reason: suggestion.reason,
      });
    }
    return map;
  }, [data]);

  const handleImport = async () => {
    const rows = parseStatement(importText);
    if (rows.length === 0) {
      toast.error(
        "No rows could be read. Expected: date, description, withdrawal, deposit, balance — one line each, comma separated.",
      );
      return;
    }

    setIsImporting(true);
    try {
      const result = await pharmacyAccountingService.importBankStatement({
        ledgerAccountId: selectedId,
        rows,
      });
      toast.success(
        result.skippedAsDuplicate
          ? `Imported ${result.imported}; skipped ${result.skippedAsDuplicate} already present.`
          : `Imported ${result.imported} statement lines.`,
      );
      setIsImportOpen(false);
      setImportText("");
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to import the statement"));
    } finally {
      setIsImporting(false);
    }
  };

  const handleMatch = async (statementLineId: string, voucherLineId: string) => {
    try {
      await pharmacyAccountingService.matchBankLine({
        statementLineId,
        voucherLineId,
      });
      toast.success("Matched");
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to match"));
    }
  };

  const handleUnmatch = async (statementLineId: string) => {
    try {
      await pharmacyAccountingService.unmatchBankLine(statementLineId);
      toast.success("Unmatched");
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to unmatch"));
    }
  };

  const handleIgnore = async (statementLineId: string) => {
    const reason = window.prompt(
      "Why is this line being set aside? An unexplained exclusion is how a reconciliation ties without being right.",
      "",
    );
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("A reason is required.");
      return;
    }

    try {
      await pharmacyAccountingService.ignoreBankLine(
        statementLineId,
        reason.trim(),
      );
      toast.success("Set aside");
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to set the line aside"));
    }
  };

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <Select value={selectedId} onValueChange={setSelectedId}>
        <SelectTrigger className="w-full md:w-[260px] h-9 text-sm">
          <SelectValue placeholder="Pick a bank account" />
        </SelectTrigger>
        <SelectContent>
          {bankLedgers.map((ledger) => (
            <SelectItem key={ledger.id} value={ledger.id}>
              {ledger.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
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

  const summary = data?.summary;

  return (
    <>
      <PageHeader
        title="Bank Reconciliation"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/vouchers") },
          { label: "Accounts" },
          { label: "Bank Reconciliation" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
        actions={
          canReconcile && selectedId
            ? [
                {
                  label: "Import Statement",
                  icon: Upload,
                  onClick: () => setIsImportOpen(true),
                },
              ]
            : []
        }
      />

      <div className="p-4 space-y-4">
        {bankLedgers.length === 0 ? (
          <div className="py-16 text-center">
            <Landmark className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
            <p className="text-sm text-gray-500 dark:text-zinc-400">
              No bank ledgers exist yet. Create one under Bank Accounts in
              Ledger Master, then import a statement against it.
            </p>
          </div>
        ) : null}

        {summary ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard
                label="As per books"
                value={formatINR(summary.balanceAsPerBooks)}
              />
              <StatCard
                label="As per bank"
                value={
                  summary.balanceAsPerBank === null
                    ? "—"
                    : formatINR(summary.balanceAsPerBank)
                }
                hint={
                  summary.balanceAsPerBank === null
                    ? "no statement imported"
                    : undefined
                }
              />
              <StatCard
                label="Reconciled balance"
                value={formatINR(summary.reconciledBalance)}
              />
              <StatCard
                label="Difference"
                value={
                  summary.difference === null
                    ? "n/a"
                    : formatINR(Math.abs(summary.difference))
                }
                color={
                  summary.difference === null
                    ? undefined
                    : summary.difference === 0
                      ? "#059669"
                      : "#dc2626"
                }
              />
            </div>

            {summary.difference === null ? (
              <NoteBlock>
                No statement has been imported for this period, so there is
                nothing to reconcile against yet. That is not the same as
                reconciling to zero, and the difference is shown as{" "}
                <span className="text-gray-700 dark:text-zinc-300">n/a</span>{" "}
                rather than 0 for exactly that reason.
              </NoteBlock>
            ) : (
              <NoteBlock>
                {summary.unclearedPayments || summary.unclearedReceipts ? (
                  <>
                    {formatINR(summary.unclearedPayments)} paid and{" "}
                    {formatINR(summary.unclearedReceipts)} received have not
                    cleared the bank yet. A cheque written on the 29th and
                    cleared on the 3rd sits in both months depending on which
                    date you ask about — that gap is the reconciliation.
                  </>
                ) : (
                  "Everything in the books has cleared the bank for this period."
                )}
              </NoteBlock>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Panel
                title={`Bank statement · ${summary.unmatchedStatementLines} unmatched`}
              >
                {(data?.statementLines ?? []).length === 0 ? (
                  <EmptyRow text="No statement lines imported for this period." />
                ) : null}
                {(data?.statementLines ?? []).map((line) => {
                  const suggestion = suggestionByStatementLine.get(line.id);
                  return (
                    <div
                      key={line.id}
                      className="px-4 py-2.5 border-b border-gray-100 dark:border-zinc-900"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm text-gray-900 dark:text-white truncate">
                            {line.description}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-zinc-400">
                            {line.statementDate}
                            {line.referenceNo ? ` · ${line.referenceNo}` : ""}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p
                            className={`text-sm whitespace-nowrap ${
                              line.withdrawal
                                ? "text-red-600 dark:text-red-400"
                                : "text-emerald-600 dark:text-emerald-400"
                            }`}
                          >
                            {formatINR(line.withdrawal || line.deposit)}
                          </p>
                          <Badge
                            className={
                              line.matchStatus === "Matched"
                                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400"
                                : line.matchStatus === "Ignored"
                                  ? "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400"
                                  : "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400"
                            }
                          >
                            {line.matchStatus}
                          </Badge>
                        </div>
                      </div>

                      {canReconcile ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {line.matchStatus === "Unmatched" && suggestion ? (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() =>
                                void handleMatch(
                                  line.id,
                                  suggestion.voucherLineId,
                                )
                              }
                            >
                              Match — {suggestion.reason}
                            </Button>
                          ) : null}
                          {line.matchStatus === "Unmatched" ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => void handleIgnore(line.id)}
                            >
                              Set aside
                            </Button>
                          ) : null}
                          {line.matchStatus !== "Unmatched" ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => void handleUnmatch(line.id)}
                            >
                              Undo
                            </Button>
                          ) : null}
                        </div>
                      ) : null}

                      {line.ignoreReason ? (
                        <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                          Set aside: {line.ignoreReason}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </Panel>

              <Panel
                title={`Books · ${summary.unmatchedVoucherLines} unmatched`}
              >
                {(data?.bookLines ?? []).length === 0 ? (
                  <EmptyRow text="Nothing posted to this account in the period." />
                ) : null}
                {(data?.bookLines ?? []).map((line) => (
                  <div
                    key={line.voucherLineId}
                    className="px-4 py-2.5 border-b border-gray-100 dark:border-zinc-900"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm text-gray-900 dark:text-white truncate">
                          {line.narration ?? line.voucherNo ?? "—"}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-zinc-400">
                          {line.voucherDate}
                          {line.instrumentNo ? ` · ${line.instrumentNo}` : ""}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-sm whitespace-nowrap ${
                            line.credit
                              ? "text-red-600 dark:text-red-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {formatINR(line.credit || line.debit)}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-zinc-400">
                          {line.clearedDate
                            ? `cleared ${line.clearedDate}`
                            : "not cleared"}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </Panel>
            </div>
          </>
        ) : null}
      </div>

      <Dialog open={isImportOpen} onOpenChange={setIsImportOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Import bank statement</DialogTitle>
            <DialogDescription>
              One line per transaction, comma separated:{" "}
              <code className="text-xs">
                date, description, withdrawal, deposit, balance
              </code>
              . Re-importing an overlapping range is safe — lines already
              present are skipped rather than duplicated.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2">
            <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
              Statement rows
            </Label>
            <Textarea
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
              rows={12}
              placeholder={
                "2026-08-25, NEFT CIPLA LTD 884512, 15000, 0, 248500\n2026-08-26, UPI COLLECTION, 0, 4200, 252700"
              }
              className="text-sm font-mono"
            />
            <p className="mt-2 text-xs text-gray-500 dark:text-zinc-400">
              {parseStatement(importText).length} row
              {parseStatement(importText).length === 1 ? "" : "s"} read.
            </p>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsImportOpen(false)}
              disabled={isImporting}
            >
              Cancel
            </Button>
            <Button onClick={() => void handleImport()} disabled={isImporting}>
              {isImporting ? "Importing…" : "Import"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
      <div className="px-4 py-2.5 bg-gray-50 dark:bg-zinc-900 border-b border-gray-200 dark:border-zinc-800">
        <p
          className="text-xs text-gray-700 dark:text-zinc-300 uppercase tracking-wider"
          style={{ fontWeight: 600 }}
        >
          {title}
        </p>
      </div>
      <div className="max-h-[560px] overflow-y-auto">{children}</div>
    </div>
  );
}

function EmptyRow({ text }: { text: string }) {
  return (
    <div className="px-4 py-8 text-center text-sm text-gray-400 dark:text-zinc-600">
      {text}
    </div>
  );
}

/**
 * Read a pasted statement.
 *
 * Deliberately forgiving about spacing and blank lines and deliberately strict
 * about the date: a row whose first field is not an ISO date is skipped rather
 * than guessed at, because a misread date lands a transaction in the wrong
 * month and the reconciliation then fails for a reason nobody can trace back
 * to the paste.
 */
export function parseStatement(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(","))
    .filter((parts) => parts.length >= 2 && /^\d{4}-\d{2}-\d{2}$/.test(parts[0].trim()))
    .map((parts) => ({
      statementDate: parts[0].trim(),
      description: parts[1].trim(),
      withdrawal: Number(parts[2]?.trim() || 0) || 0,
      deposit: Number(parts[3]?.trim() || 0) || 0,
      runningBalance:
        parts[4]?.trim() === undefined || parts[4]?.trim() === ""
          ? undefined
          : Number(parts[4].trim()),
    }));
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BookText, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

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
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyAccountingService,
  type LedgerAccount,
  type Voucher,
  type VoucherStatus,
  type VoucherType,
} from "@/services/pharmacy-accounting.service";

import {
  NoteBlock,
  StatCard,
  ViewTabs,
  defaultRange,
  errorMessage,
  formatINR,
  todayISO,
} from "./accounting-ui";

/**
 * Voucher entry (§2 Accounts → Voucher Entry).
 *
 * Six voucher types on one screen, as in-page tabs, rather than six tabs in a
 * strip that already refuses to hold more than twelve. They are the same form
 * with a different constraint on which ledgers the money side may touch, and
 * splitting them would have meant six copies of the line editor.
 *
 * The form will not let you save an entry that does not balance — not as a
 * courtesy, but because the whole value of double entry is that the trial
 * balance ties by construction rather than by luck. The running difference is
 * shown while typing so the imbalance is visible before the save, not after it.
 */

const VOUCHER_TYPES: ReadonlyArray<{ id: VoucherType; label: string }> = [
  { id: "Receipt", label: "Receipt" },
  { id: "Payment", label: "Payment" },
  { id: "Contra", label: "Contra" },
  { id: "Journal", label: "Journal" },
  { id: "Debit Note", label: "Debit Note" },
  { id: "Credit Note", label: "Credit Note" },
];

/** What each type is for, shown on the form so nobody has to guess. */
const TYPE_HINTS: Record<VoucherType, string> = {
  Receipt: "Money coming in. One line must debit cash or a bank account.",
  Payment: "Money going out. One line must credit cash or a bank account.",
  Contra:
    "Moving money between your own cash and bank accounts. Both sides must be cash or bank.",
  Journal: "Adjustments that belong in no other book. No constraint.",
  Sales: "A sale. One line must credit a sales account.",
  Purchase: "A purchase. One line must debit a purchase account.",
  "Debit Note": "Reduces what is owed to a supplier.",
  "Credit Note": "Reduces what a customer owes.",
};

const STATUS_TONE: Record<VoucherStatus, string> = {
  Draft: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
  Posted:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
  Cancelled: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400",
};

type LineDraft = {
  ledgerAccountId: string;
  side: "debit" | "credit";
  amount: string;
  narration: string;
};

const emptyLine = (): LineDraft => ({
  ledgerAccountId: "",
  side: "debit",
  amount: "",
  narration: "",
});

export function VoucherEntryPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canPost =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.billing:payment");

  const [voucherType, setVoucherType] = useState<VoucherType>("Receipt");
  const [range, setRange] = useState(defaultRange());
  const [statusFilter, setStatusFilter] = useState<VoucherStatus | "all">(
    "all",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [ledgers, setLedgers] = useState<LedgerAccount[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [voucherDate, setVoucherDate] = useState(todayISO());
  const [narration, setNarration] = useState("");
  const [referenceNo, setReferenceNo] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([emptyLine(), emptyLine()]);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [rows, ledgerRows] = await Promise.all([
        pharmacyAccountingService.listVouchers({
          voucherType,
          from: range.from,
          to: range.to,
          status: statusFilter === "all" ? undefined : statusFilter,
        }),
        pharmacyAccountingService.listLedgers().catch(() => []),
      ]);
      setVouchers(rows);
      setLedgers(ledgerRows);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load vouchers"));
    } finally {
      setIsLoading(false);
    }
  }, [voucherType, range.from, range.to, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const visibleVouchers = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return vouchers;
    return vouchers.filter(
      (voucher) =>
        (voucher.voucherNo ?? "").toLowerCase().includes(term) ||
        (voucher.narration ?? "").toLowerCase().includes(term) ||
        (voucher.referenceNo ?? "").toLowerCase().includes(term),
    );
  }, [vouchers, searchQuery]);

  const totals = useMemo(() => {
    const debit = lines.reduce(
      (sum, line) =>
        sum + (line.side === "debit" ? Number(line.amount || 0) : 0),
      0,
    );
    const credit = lines.reduce(
      (sum, line) =>
        sum + (line.side === "credit" ? Number(line.amount || 0) : 0),
      0,
    );
    return {
      debit: Math.round(debit * 100) / 100,
      credit: Math.round(credit * 100) / 100,
      difference: Math.round((debit - credit) * 100) / 100,
    };
  }, [lines]);

  const openCreate = () => {
    setVoucherDate(todayISO());
    setNarration("");
    setReferenceNo("");
    setLines([emptyLine(), emptyLine()]);
    setIsDialogOpen(true);
  };

  const handleSave = async (post: boolean) => {
    const filled = lines.filter(
      (line) => line.ledgerAccountId && Number(line.amount || 0) > 0,
    );
    if (filled.length < 2) {
      toast.error("A voucher needs at least two lines to balance.");
      return;
    }
    if (totals.difference !== 0) {
      toast.error(
        `Debits and credits differ by ${formatINR(Math.abs(totals.difference))}. A voucher that does not balance cannot be saved.`,
      );
      return;
    }

    setIsSaving(true);
    try {
      await pharmacyAccountingService.createVoucher({
        voucherType,
        voucherDate,
        narration: narration.trim() || undefined,
        referenceNo: referenceNo.trim() || undefined,
        post,
        lines: filled.map((line) => ({
          ledgerAccountId: line.ledgerAccountId,
          debit: line.side === "debit" ? Number(line.amount) : undefined,
          credit: line.side === "credit" ? Number(line.amount) : undefined,
          narration: line.narration.trim() || undefined,
        })),
      });
      toast.success(post ? "Voucher posted" : "Draft saved");
      setIsDialogOpen(false);
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to save the voucher"));
    } finally {
      setIsSaving(false);
    }
  };

  const handlePost = async (voucher: Voucher) => {
    try {
      await pharmacyAccountingService.postVoucher(voucher.id);
      toast.success("Voucher posted");
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to post the voucher"));
    }
  };

  const handleCancel = async (voucher: Voucher) => {
    const reason = window.prompt(
      `Cancel ${voucher.voucherNo ?? "this voucher"}? The number and the lines stay on record — say why.`,
      "",
    );
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("A reason is required to cancel a voucher.");
      return;
    }

    try {
      await pharmacyAccountingService.cancelVoucher(voucher.id, reason.trim());
      toast.success("Voucher cancelled");
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to cancel the voucher"));
    }
  };

  const columns = useMemo<ColumnDef<Voucher>[]>(
    () => [
      {
        accessorKey: "voucherNo",
        header: "Voucher",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.voucherNo ?? "Draft — not yet numbered"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.voucherDate} · {row.original.bookName}
            </p>
          </div>
        ),
      },
      {
        id: "particulars",
        header: "Particulars",
        cell: ({ row }) => (
          <div className="space-y-0.5">
            {row.original.lines.slice(0, 3).map((line) => (
              <p
                key={line.id}
                className="text-xs text-gray-600 dark:text-zinc-400"
              >
                <span className="text-gray-400 dark:text-zinc-600">
                  {line.debit ? "Dr" : "Cr"}
                </span>{" "}
                {line.ledgerName ?? "—"}{" "}
                <span className="text-gray-400 dark:text-zinc-600">
                  {formatINR(line.debit || line.credit)}
                </span>
              </p>
            ))}
            {row.original.lines.length > 3 ? (
              <p className="text-xs text-gray-400 dark:text-zinc-600">
                +{row.original.lines.length - 3} more
              </p>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "narration",
        header: "Narration",
        cell: ({ row }) => (
          <p className="text-xs text-gray-600 dark:text-zinc-400 max-w-xs">
            {row.original.narration ?? "—"}
          </p>
        ),
      },
      {
        accessorKey: "totalDebit",
        header: "Amount",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {formatINR(row.original.totalDebit)}
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <div>
            <Badge className={STATUS_TONE[row.original.status]}>
              {row.original.status}
            </Badge>
            {row.original.verifiedAt ? (
              <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                Verified
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          canPost ? (
            <div className="flex justify-end gap-2">
              {row.original.status === "Draft" ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => void handlePost(row.original)}
                >
                  Post
                </Button>
              ) : null}
              {row.original.status !== "Cancelled" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-red-600 dark:text-red-400"
                  onClick={() => void handleCancel(row.original)}
                >
                  Cancel
                </Button>
              ) : null}
            </div>
          ) : null,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canPost],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by voucher number, narration or reference..."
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
      <Select
        value={statusFilter}
        onValueChange={(value) =>
          setStatusFilter(value as VoucherStatus | "all")
        }
      >
        <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Statuses</SelectItem>
          <SelectItem value="Draft">Draft</SelectItem>
          <SelectItem value="Posted">Posted</SelectItem>
          <SelectItem value="Cancelled">Cancelled</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  const posted = vouchers.filter((row) => row.status === "Posted");

  return (
    <>
      <PageHeader
        title="Voucher Entry"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/ledgers") },
          { label: "Accounts" },
          { label: "Voucher Entry" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
        actions={
          canPost
            ? [
                {
                  label: `New ${voucherType}`,
                  icon: Plus,
                  onClick: openCreate,
                },
              ]
            : []
        }
      />

      <div className="p-4 space-y-4">
        <ViewTabs
          views={VOUCHER_TYPES}
          active={voucherType}
          onChange={setVoucherType}
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Vouchers" value={vouchers.length} />
          <StatCard label="Posted" value={posted.length} />
          <StatCard
            label="Drafts"
            value={vouchers.filter((row) => row.status === "Draft").length}
            color={
              vouchers.some((row) => row.status === "Draft")
                ? "#f59e0b"
                : undefined
            }
          />
          <StatCard
            label="Value posted"
            value={formatINR(
              posted.reduce((sum, row) => sum + row.totalDebit, 0),
            )}
          />
        </div>

        <NoteBlock>{TYPE_HINTS[voucherType]}</NoteBlock>

        <DataTable
          columns={columns}
          data={visibleVouchers}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <BookText className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No {voucherType.toLowerCase()} vouchers in this period.
              </p>
            </div>
          }
        />
      </div>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New {voucherType}</DialogTitle>
            <DialogDescription>{TYPE_HINTS[voucherType]}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                  Date
                </Label>
                <Input
                  type="date"
                  value={voucherDate}
                  onChange={(event) => setVoucherDate(event.target.value)}
                  className="h-9 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                  Reference (cheque / UTR / their invoice)
                </Label>
                <Input
                  value={referenceNo}
                  onChange={(event) => setReferenceNo(event.target.value)}
                  placeholder="CHQ-884512"
                  className="h-9 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              {lines.map((line, index) => (
                <div
                  key={index}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start"
                >
                  <div className="sm:col-span-5">
                    <Select
                      value={line.ledgerAccountId}
                      onValueChange={(value) =>
                        setLines((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, ledgerAccountId: value }
                              : item,
                          ),
                        )
                      }
                    >
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue placeholder="Ledger" />
                      </SelectTrigger>
                      <SelectContent>
                        {ledgers.map((ledger) => (
                          <SelectItem key={ledger.id} value={ledger.id}>
                            {ledger.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <Select
                      value={line.side}
                      onValueChange={(value) =>
                        setLines((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, side: value as "debit" | "credit" }
                              : item,
                          ),
                        )
                      }
                    >
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="debit">Dr</SelectItem>
                        <SelectItem value="credit">Cr</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.amount}
                      placeholder="0.00"
                      onChange={(event) =>
                        setLines((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, amount: event.target.value }
                              : item,
                          ),
                        )
                      }
                      className="h-9 text-sm text-right"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      value={line.narration}
                      placeholder="Note"
                      onChange={(event) =>
                        setLines((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, narration: event.target.value }
                              : item,
                          ),
                        )
                      }
                      className="h-9 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-9 w-9 p-0"
                      disabled={lines.length <= 2}
                      onClick={() =>
                        setLines((current) =>
                          current.filter(
                            (_, itemIndex) => itemIndex !== index,
                          ),
                        )
                      }
                    >
                      <Trash2 className="w-4 h-4 text-gray-400" />
                    </Button>
                  </div>
                </div>
              ))}

              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() =>
                  setLines((current) => [...current, emptyLine()])
                }
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Add line
              </Button>
            </div>

            <div
              className={`px-4 py-3 rounded-lg border ${
                totals.difference === 0 && totals.debit > 0
                  ? "border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30"
                  : "border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30"
              }`}
            >
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
                <span className="text-gray-600 dark:text-zinc-400">
                  Debit{" "}
                  <span
                    className="text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {formatINR(totals.debit)}
                  </span>
                </span>
                <span className="text-gray-600 dark:text-zinc-400">
                  Credit{" "}
                  <span
                    className="text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {formatINR(totals.credit)}
                  </span>
                </span>
                <span
                  className={
                    totals.difference === 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-amber-700 dark:text-amber-400"
                  }
                  style={{ fontWeight: 600 }}
                >
                  {totals.difference === 0
                    ? "Balanced"
                    : `Out by ${formatINR(Math.abs(totals.difference))}`}
                </span>
              </div>
            </div>

            <div>
              <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                Narration
              </Label>
              <Textarea
                value={narration}
                onChange={(event) => setNarration(event.target.value)}
                rows={2}
                placeholder="What this entry is for. Legal to omit, unreadable in a year."
                className="text-sm"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDialogOpen(false)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button
              variant="outline"
              onClick={() => void handleSave(false)}
              disabled={isSaving}
            >
              Save draft
            </Button>
            <Button
              onClick={() => void handleSave(true)}
              disabled={isSaving || totals.difference !== 0}
            >
              {isSaving ? "Saving…" : "Post voucher"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

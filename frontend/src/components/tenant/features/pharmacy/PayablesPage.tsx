"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  AgeingTable,
  DueScheduleTable,
  formatInr,
  PayableEmptyState,
  RateVarianceTable,
  RecordBillDialog,
  RecordPaymentDialog,
  SupplierBillsTable,
  SupplierStatementTable,
} from "@/components/tenant/features/pharmacy/pharmacy-payables-ui";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  PharmacyDueSchedule,
  PharmacyPayablesAgeing,
  PharmacyPurchaseReturn,
  PharmacyUnbilledReceipt,
  PharmacyRateVariance,
  PharmacySupplierBill,
  PharmacySupplierBillStatus,
  PharmacySupplierPaymentMethod,
  PharmacySupplierStatement,
  SupplierOption,
} from "@/services/pharmacy.service";
import { toast } from "sonner";

type PayablesView =
  | "ageing"
  | "plan"
  | "bills"
  | "statement"
  | "rates";

const isoDate = (value: Date) =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(
    2,
    "0",
  )}-${String(value.getDate()).padStart(2, "0")}`;

export function PayablesPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canPay =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:purchase");

  const today = useMemo(() => isoDate(new Date()), []);
  const monthStart = useMemo(() => {
    const now = new Date();
    return isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
  }, []);

  const [view, setView] = useState<PayablesView>("ageing");
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [dateFrom, setDateFrom] = useState(monthStart);
  const [dateTo, setDateTo] = useState(today);

  const [ageing, setAgeing] = useState<PharmacyPayablesAgeing | null>(null);
  const [plan, setPlan] = useState<PharmacyDueSchedule | null>(null);
  const [horizonDays, setHorizonDays] = useState(30);
  /**
   * Debit notes still owed back, per supplier.
   *
   * Loaded alongside the payables rather than inside the dialog so that the
   * person deciding what to pay can already see the credit — the whole defect
   * was that settling a return and paying a bill were two acts nothing joined.
   */
  const [openCredits, setOpenCredits] = useState<PharmacyPurchaseReturn[]>([]);
  /**
   * Whether the bill form is open.
   *
   * Every other screen here reads bills; until now nothing could write one, so
   * the ageing, the statement, the plan and the payment dialog were all
   * permanently empty against a document the product could not create.
   */
  /**
   * Deliveries taken into stock with no bill against them.
   *
   * Loaded on every view rather than behind a tab, because its whole purpose
   * is to explain a zero somebody is looking at: an ageing of nothing is not
   * the same as owing nothing, and until this strip existed the two were
   * indistinguishable on screen.
   */
  const [unbilled, setUnbilled] = useState<{
    rows: PharmacyUnbilledReceipt[];
    totalValue: number;
    note: string;
  } | null>(null);
  /** Prefills the bill form from the delivery being billed. */
  const [billFrom, setBillFrom] = useState<PharmacyUnbilledReceipt | null>(
    null,
  );
  const [enteringBill, setEnteringBill] = useState(false);
  const [isSavingBill, setIsSavingBill] = useState(false);
  const [bills, setBills] = useState<PharmacySupplierBill[]>([]);
  const [statement, setStatement] = useState<PharmacySupplierStatement | null>(
    null,
  );
  const [rates, setRates] = useState<PharmacyRateVariance | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [payingSupplier, setPayingSupplier] = useState<{
    supplierId: string;
    supplierName: string;
  } | null>(null);
  const [isPaying, setIsPaying] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const options = await pharmacyService.listSupplierOptions();
        if (active) setSuppliers(options);
      } catch {
        // The filter falls back to "all"; the payables themselves still load.
        if (active) setSuppliers([]);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  /**
   * The credits, refreshed whenever the payables are.
   *
   * Failure here is deliberately quiet: not knowing about a debit note should
   * never stop somebody paying a supplier, it should only mean the set-off box
   * is empty this time.
   */
  const loadCredits = useCallback(async () => {
    try {
      const notes = await pharmacyService.listPurchaseReturns({});
      setOpenCredits(
        notes.filter(
          (note) =>
            note.status !== "Cancelled" &&
            note.totalAmount - (note.settledAmount ?? 0) > 0,
        ),
      );
    } catch {
      setOpenCredits([]);
    }
  }, []);

  useEffect(() => {
    void loadCredits();
  }, [loadCredits]);

  /**
   * Refreshed alongside the payables.
   *
   * Failure is quiet on purpose: not knowing about an unbilled delivery must
   * never stop somebody reading the ageing they came for.
   */
  const loadUnbilled = useCallback(async () => {
    try {
      setUnbilled(await pharmacyService.findUnbilledReceipts());
    } catch {
      setUnbilled(null);
    }
  }, []);

  useEffect(() => {
    void loadUnbilled();
  }, [loadUnbilled]);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      if (view === "ageing") {
        setAgeing(
          await pharmacyService.buildPayablesAgeing({
            supplierId: supplierFilter === "all" ? undefined : supplierFilter,
          }),
        );
      } else if (view === "plan") {
        setPlan(
          await pharmacyService.buildSupplierDueSchedule({
            withinDays: horizonDays,
          }),
        );
      } else if (view === "bills") {
        setBills(
          await pharmacyService.listSupplierBills({
            supplierId: supplierFilter === "all" ? undefined : supplierFilter,
            status:
              statusFilter === "all"
                ? undefined
                : (statusFilter as PharmacySupplierBillStatus),
          }),
        );
      } else if (view === "statement") {
        if (supplierFilter === "all") {
          setStatement(null);
          return;
        }
        setStatement(
          await pharmacyService.buildSupplierStatement(supplierFilter, {
            dateFrom,
            dateTo,
          }),
        );
      } else {
        setRates(await pharmacyService.buildRateVariance());
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load payables",
      );
    } finally {
      setIsLoading(false);
    }
  }, [dateFrom, dateTo, horizonDays, statusFilter, supplierFilter, view]);

  useEffect(() => {
    void load();
  }, [load]);

  const openBillsForSupplier = useMemo(
    () => bills.filter((bill) => bill.outstandingAmount > 0),
    [bills],
  );

  const visibleBills = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return bills;
    return bills.filter(
      (bill) =>
        bill.supplierBillNo.toLowerCase().includes(term) ||
        bill.code.toLowerCase().includes(term) ||
        (bill.supplierName ?? "").toLowerCase().includes(term),
    );
  }, [bills, search]);

  /**
   * Pay a supplier.
   *
   * With no allocation given the server clears the oldest due bills first, so
   * the ordinary case needs only an amount. The result says what it actually
   * settled and what stayed on account, because a payment that silently landed
   * somewhere unexpected is the thing that makes a ledger stop reconciling.
   */
  const handlePay = async (payload: {
    paymentDate: string;
    method: PharmacySupplierPaymentMethod;
    referenceNo?: string;
    amount: number;
    allocations?: Array<{ billId: string; amount: number }>;
    notes?: string;
  }) => {
    if (!payingSupplier) return;

    setIsPaying(true);
    try {
      const payment = await pharmacyService.createSupplierPayment({
        supplierId: payingSupplier.supplierId,
        ...payload,
      });
      toast.success(
        payment.unallocatedAmount > 0
          ? `${payment.code} recorded — ${formatInr(
              payment.allocatedAmount,
            )} applied to ${payment.allocations.length} bill(s), ${formatInr(
              payment.unallocatedAmount,
            )} left on account`
          : `${payment.code} recorded — ${formatInr(
              payment.allocatedAmount,
            )} applied to ${payment.allocations.length} bill(s)`,
      );
      setPayingSupplier(null);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record the payment",
      );
    } finally {
      setIsPaying(false);
    }
  };

  const supplierPanel = (
    <Select value={supplierFilter} onValueChange={setSupplierFilter}>
      <SelectTrigger className="w-full md:w-[230px] h-9 text-sm">
        <SelectValue placeholder="Supplier" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All Suppliers</SelectItem>
        {suppliers.map((supplier) => (
          <SelectItem key={supplier.id} value={supplier.id}>
            {supplier.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      {view === "bills" ? (
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search by bill number or supplier..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
      ) : null}

      {view !== "rates" ? supplierPanel : null}

      {view === "bills" ? (
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[170px] h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="Unpaid">Unpaid</SelectItem>
            <SelectItem value="Partially Paid">Partially Paid</SelectItem>
            <SelectItem value="Paid">Paid</SelectItem>
            <SelectItem value="Cancelled">Cancelled</SelectItem>
          </SelectContent>
        </Select>
      ) : null}

      {view === "statement" ? (
        <div className="flex items-center gap-2">
          <Input
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className="h-9 text-sm w-[150px]"
          />
          <span className="text-xs text-gray-400 dark:text-zinc-500">to</span>
          <Input
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className="h-9 text-sm w-[150px]"
          />
        </div>
      ) : null}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Purchase Bills"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Purchase Bills" },
        ]}
        actions={
          canPay
            ? [
                {
                  label: "Record bill",
                  icon: Plus,
                  onClick: () => setEnteringBill(true),
                  variant: "primary" as const,
                },
                {
                  label: "Record payment",
                  icon: Plus,
                  onClick: () => {
                    if (supplierFilter === "all") {
                      toast.error("Choose a supplier first");
                      return;
                    }
                    const supplier = suppliers.find(
                      (option) => option.id === supplierFilter,
                    );
                    setPayingSupplier({
                      supplierId: supplierFilter,
                      supplierName: supplier?.name ?? "Supplier",
                    });
                  },
                  variant: "outline" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        {unbilled && unbilled.rows.length > 0 && !enteringBill ? (
          <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 overflow-hidden">
            <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50">
              <p className="text-sm text-amber-900 dark:text-amber-300">
                <span style={{ fontWeight: 600 }}>
                  {unbilled.rows.length}{" "}
                  {unbilled.rows.length === 1 ? "delivery" : "deliveries"} not
                  on any bill —{" "}
                  {formatInr(unbilled.totalValue)}
                </span>
              </p>
              <p className="text-xs text-amber-900/80 dark:text-amber-300/80 mt-0.5">
                {/* The sentence that explains the zero somebody is staring at. */}
                {unbilled.note}
              </p>
            </div>
            <div className="max-h-56 overflow-y-auto">
              {unbilled.rows.map((row) => (
                <div
                  key={`${row.source}-${row.id}`}
                  className="flex items-center justify-between gap-3 px-4 py-2 border-b border-amber-100 dark:border-amber-900/40 last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-gray-900 dark:text-white truncate">
                      {row.code} · {row.supplierName}
                    </p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                      Received {row.receivedOn}
                      {row.supplierInvoiceNo
                        ? ` · invoice ${row.supplierInvoiceNo}`
                        : row.source === "purchase-order"
                          ? " · order marked received, no receipt document"
                          : " · no invoice number captured"}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs text-amber-900 dark:text-amber-300 tabular-nums">
                      {formatInr(row.value)}
                    </span>
                    {canPay ? (
                      <button
                        type="button"
                        onClick={() => {
                          setBillFrom(row);
                          setEnteringBill(true);
                        }}
                        className="h-7 px-2.5 text-xs rounded-md border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
                      >
                        Enter bill
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {enteringBill ? (
          <RecordBillDialog
            suppliers={suppliers}
            defaultSupplierId={
              billFrom?.supplierId ??
              (supplierFilter === "all" ? "" : supplierFilter)
            }
            defaultDate={billFrom?.receivedOn ?? today}
            /*
             * Prefilled from the delivery, but only the parts the delivery can
             * honestly supply: who it came from, when, and its invoice number
             * if one was captured. The money is left blank — what was received
             * and what was billed are different figures, and filling the value
             * in for somebody is how a receipt total quietly becomes a bill.
             */
            prefillInvoiceNo={billFrom?.supplierInvoiceNo ?? ""}
            onCancel={() => {
              setEnteringBill(false);
              setBillFrom(null);
            }}
            submitting={isSavingBill}
            onSubmit={async (payload) => {
              setIsSavingBill(true);
              try {
                const bill = await pharmacyService.createSupplierBill(payload);
                toast.success(`${bill.supplierBillNo} recorded`);
                setEnteringBill(false);
                setBillFrom(null);
                // Reload whichever view is open, so the bill appears on the
                // ageing and the plan as well as in the list — and drop the
                // delivery off the unbilled strip it was raised from.
                await Promise.all([load(), loadUnbilled()]);
              } catch (error) {
                toast.error(
                  error instanceof Error
                    ? error.message
                    : "Failed to record the bill",
                );
              } finally {
                setIsSavingBill(false);
              }
            }}
          />
        ) : null}

        <div className="flex flex-wrap overflow-hidden rounded-md border border-gray-200 dark:border-zinc-700 w-fit">
          {(
            [
              ["ageing", "Ageing"],
              ["plan", "Payment plan"],
              ["bills", "Bills"],
              ["statement", "Statement"],
              ["rates", "Rate comparison"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={`h-8 px-3.5 text-xs transition-colors ${
                view === id
                  ? "bg-[var(--brand-primary)] text-white"
                  : "bg-white text-gray-500 hover:bg-gray-50 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {payingSupplier ? (
          <RecordPaymentDialog
            supplierName={payingSupplier.supplierName}
            openBills={openBillsForSupplier}
            openCredits={openCredits
              .filter((note) => note.supplierId === payingSupplier.supplierId)
              .map((note) => ({
                id: note.id,
                noteNumber: note.noteNumber,
                noteDate: note.noteDate,
                outstandingAmount:
                  note.totalAmount - (note.settledAmount ?? 0),
              }))}
            defaultDate={today}
            onCancel={() => setPayingSupplier(null)}
            onSubmit={handlePay}
            submitting={isPaying}
          />
        ) : null}

        {isLoading ? (
          <p className="text-sm text-gray-400 dark:text-zinc-500 py-8 text-center">
            Loading&hellip;
          </p>
        ) : view === "ageing" ? (
          ageing ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <StatCard
                  label="Total outstanding"
                  value={formatInr(ageing.outstanding)}
                  color={ageing.outstanding > 0 ? "#f59e0b" : undefined}
                />
                <StatCard label="Suppliers owed" value={ageing.suppliers.length} />
                <StatCard
                  label="Overdue over 90 days"
                  value={formatInr(
                    ageing.totals.find((row) => row.bucket === "over90")
                      ?.outstanding ?? 0,
                  )}
                  color="#ef4444"
                />
              </div>
              <AgeingTable ageing={ageing} />
            </>
          ) : (
            <PayableEmptyState label="ageing" />
          )
        ) : view === "plan" ? (
          plan ? (
            <DueScheduleTable
              plan={plan}
              horizonDays={horizonDays}
              onHorizonChange={setHorizonDays}
            />
          ) : (
            <PayableEmptyState label="payment plan" />
          )
        ) : view === "bills" ? (
          <SupplierBillsTable bills={visibleBills} />
        ) : view === "statement" ? (
          supplierFilter === "all" ? (
            <p className="text-xs text-gray-400 dark:text-zinc-500 px-3 py-6 rounded-lg border border-gray-200 dark:border-zinc-800 text-center">
              Choose a supplier to see their statement.
            </p>
          ) : statement ? (
            <SupplierStatementTable statement={statement} />
          ) : (
            <PayableEmptyState label="statement" />
          )
        ) : rates ? (
          <RateVarianceTable variance={rates} />
        ) : (
          <PayableEmptyState label="rate comparison" />
        )}
      </div>
    </>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}

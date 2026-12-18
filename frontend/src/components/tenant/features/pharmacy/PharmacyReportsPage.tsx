"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Printer } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import { CashClosurePanel } from "@/components/tenant/features/pharmacy/pharmacy-cash-closure-ui";
import { RevenueSharePanel } from "@/components/tenant/features/pharmacy/pharmacy-revenue-share-ui";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  AuditTrailTable,
  ClosingStockTable,
  DayEndTable,
  PatientCreditTable,
  downloadCsv,
  formatInr,
  GrnRegisterTable,
  InventoryAgeingTable,
  MarginReportTable,
  MovementTable,
  OutstandingRefundsTable,
  printReport,
  ReportEmptyState,
  RxConversionTable,
  SalesReportTable,
  SupplierRecoveryTable,
  UnclaimedWriteOffsTable,
  ValuationTable,
} from "@/components/tenant/features/pharmacy/pharmacy-reports-ui";
import {
  pharmacyService,
  PHARMACY_SALES_GROUPINGS,
  PHARMACY_VALUATION_BASES,
  PHARMACY_VALUATION_BASIS_LABELS,
  PharmacyAuditTrailReport,
  PharmacyClosingStock,
  PharmacyGrnRegisterReport,
  PharmacyInventoryAgeingReport,
  PharmacyMarginReport,
  PharmacyMovementReport,
  PharmacyOpsKpiReport,
  PharmacyCashClosurePreview,
  PharmacyOutstandingRefundsReport,
  PharmacyRevenueShareAgreement,
  PharmacyRevenueShareStatement,
  PharmacyDayEndReport,
  PharmacyPatientCreditReport,
  PharmacyRxConversion,
  PharmacySalesGroupBy,
  PharmacySalesReport,
  PharmacySupplierRecoveryReport,
  PharmacyUnclaimedWriteOffsReport,
  PharmacyValuationReport,
} from "@/services/pharmacy.service";
import { toast } from "sonner";

/**
 * Every report §10 asks for, on one screen.
 *
 * Tabs rather than nine routes: an owner comparing what sold against what is
 * sitting still is doing one piece of work, and making them navigate away and
 * back for it loses the period they had set.
 */
type ReportView =
  | "sales"
  | "conversion"
  | "closing"
  | "valuation"
  | "movement"
  | "grn"
  | "recovery"
  | "audit"
  | "kpi"
  | "credit"
  | "dayend"
  | "margin"
  | "ageing"
  | "unclaimed"
  | "refunds"
  | "revshare";

/** Views that answer a question about a period rather than about a moment. */
const PERIOD_VIEWS: ReportView[] = [
  "sales",
  "conversion",
  "grn",
  "recovery",
  "audit",
  "kpi",
  "margin",
  "unclaimed",
  "refunds",
  "revshare",
];

/**
 * Every tab, with the permissions its endpoint will actually accept.
 *
 * Mirrored from the `@RequirePermission` decorators, which are an **or** — the
 * guard passes if the caller holds any one of them. Held here so a tab that
 * would only ever answer "Permission denied" is not offered at all: a report
 * an accountant can open and a pharmacist cannot is a legitimate difference,
 * but showing both of them the same tab and letting one of them find out by
 * clicking is not.
 */
const VIEW_TABS: Array<{
  id: ReportView;
  label: string;
  anyOf: string[];
}> = [
  {
    id: "sales",
    label: "Sales",
    anyOf: [
      "tenant:nav.pharmacy.sales-records:read",
      "tenant:pharmacy.inventory:stock",
    ],
  },
  {
    id: "conversion",
    label: "Rx conversion",
    anyOf: [
      "tenant:nav.pharmacy.sales-records:read",
      "tenant:pharmacy.dispensing:issue",
    ],
  },
  {
    id: "closing",
    label: "Closing stock",
    anyOf: ["tenant:pharmacy.inventory:stock"],
  },
  {
    id: "valuation",
    label: "Valuation",
    // Entirely cost data, so it sits behind the cost gate §11 asks for.
    anyOf: ["tenant:pharmacy.accounting:read", "tenant:pharmacy.costs:read"],
  },
  {
    id: "movement",
    label: "Movement",
    anyOf: ["tenant:pharmacy.inventory:stock"],
  },
  {
    id: "grn",
    label: "GRN register",
    anyOf: [
      "tenant:pharmacy.inventory:purchase",
      "tenant:pharmacy.accounting:read",
    ],
  },
  {
    id: "recovery",
    label: "Supplier recovery",
    anyOf: [
      "tenant:pharmacy.inventory:expiry",
      "tenant:pharmacy.accounting:read",
    ],
  },
  {
    id: "audit",
    label: "Audit trail",
    anyOf: [
      "tenant:pharmacy.accounting:read",
      "tenant:pharmacy.inventory:stock",
    ],
  },
  {
    id: "kpi",
    label: "Ops KPIs",
    anyOf: [
      "tenant:pharmacy.accounting:read",
      "tenant:pharmacy.dispensing:issue",
    ],
  },
  {
    id: "credit",
    label: "Customer credit",
    anyOf: [
      "tenant:pharmacy.billing:payment",
      "tenant:pharmacy.accounting:read",
    ],
  },
  {
    id: "dayend",
    label: "Day-end",
    anyOf: [
      "tenant:pharmacy.billing:payment",
      "tenant:pharmacy.accounting:read",
    ],
  },
  {
    id: "margin",
    label: "Margin",
    // Every column is cost-derived, so it sits behind the same cost gate the
    // valuation tab does.
    anyOf: ["tenant:pharmacy.costs:read"],
  },
  {
    id: "ageing",
    label: "Stock ageing",
    anyOf: ["tenant:pharmacy.inventory:stock", "tenant:pharmacy.costs:read"],
  },
  {
    id: "unclaimed",
    label: "Unclaimed losses",
    anyOf: [
      "tenant:pharmacy.inventory:expiry",
      "tenant:pharmacy.inventory:purchase",
    ],
  },
  {
    id: "refunds",
    label: "Refunds due",
    anyOf: [
      "tenant:pharmacy.billing:refund",
      "tenant:pharmacy.accounting:read",
    ],
  },
  {
    id: "revshare",
    label: "Revenue share",
    // Reading a settlement is an accounting question. Recording the terms is
    // not, and the panel gates that separately on the billing permission.
    anyOf: ["tenant:pharmacy.accounting:read"],
  },
];

const isoDate = (value: Date) =>
  `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(
    2,
    "0",
  )}-${String(value.getDate()).padStart(2, "0")}`;

const monthBounds = (reference: Date) => ({
  from: isoDate(new Date(reference.getFullYear(), reference.getMonth(), 1)),
  to: isoDate(new Date(reference.getFullYear(), reference.getMonth() + 1, 0)),
});

export function PharmacyReportsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();

  const { permissionSlugs, permissionsLoading } = useAuth();
  /**
   * Only the tabs this user's role can actually open.
   *
   * While permissions are still loading every tab is shown, so the strip does
   * not visibly reshuffle a moment after the page appears.
   */
  const visibleTabs = useMemo(
    () =>
      permissionsLoading
        ? VIEW_TABS
        : VIEW_TABS.filter((tab) =>
            tab.anyOf.some((slug) => hasPermissionSlug(permissionSlugs, slug)),
          ),
    [permissionSlugs, permissionsLoading],
  );

  const initial = useMemo(() => monthBounds(new Date()), []);
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [asOfDate, setAsOfDate] = useState(initial.to);
  const [view, setView] = useState<ReportView>("sales");
  const [groupBy, setGroupBy] = useState<PharmacySalesGroupBy>("item");

  const [sales, setSales] = useState<PharmacySalesReport | null>(null);
  const [conversion, setConversion] = useState<PharmacyRxConversion | null>(
    null,
  );
  const [closing, setClosing] = useState<PharmacyClosingStock | null>(null);
  const [valuation, setValuation] = useState<PharmacyValuationReport | null>(
    null,
  );
  const [movement, setMovement] = useState<PharmacyMovementReport | null>(null);
  const [grn, setGrn] = useState<PharmacyGrnRegisterReport | null>(null);
  const [recovery, setRecovery] =
    useState<PharmacySupplierRecoveryReport | null>(null);
  const [audit, setAudit] = useState<PharmacyAuditTrailReport | null>(null);
  const [kpi, setKpi] = useState<PharmacyOpsKpiReport | null>(null);
  const [credit, setCredit] = useState<PharmacyPatientCreditReport | null>(
    null,
  );
  const [dayEnd, setDayEnd] = useState<PharmacyDayEndReport | null>(null);
  /**
   * The counted drawer for the same day the settlement is showing.
   *
   * Loaded beside it rather than on its own tab, because the panel above tells
   * somebody to count the drawer against the expected figure — and sending
   * them elsewhere to write the answer is what left the count unrecorded for
   * as long as it was.
   */
  const [closure, setClosure] = useState<PharmacyCashClosurePreview | null>(
    null,
  );
  const [margin, setMargin] = useState<PharmacyMarginReport | null>(null);
  const [ageing, setAgeing] = useState<PharmacyInventoryAgeingReport | null>(
    null,
  );
  const [unclaimed, setUnclaimed] =
    useState<PharmacyUnclaimedWriteOffsReport | null>(null);
  const [refunds, setRefunds] =
    useState<PharmacyOutstandingRefundsReport | null>(null);

  const [agreements, setAgreements] = useState<
    PharmacyRevenueShareAgreement[]
  >([]);
  const [agreementId, setAgreementId] = useState("");
  const [revShare, setRevShare] =
    useState<PharmacyRevenueShareStatement | null>(null);

  /**
   * The credit note being settled, if any.
   *
   * Held here rather than inside the table so that closing the dialog and
   * reloading the report are one decision — a refund that has been paid must
   * leave the list it was paid from, or the next person reads it as still owed.
   */
  const [refundTarget, setRefundTarget] = useState<
    PharmacyOutstandingRefundsReport["rows"][number] | null
  >(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundMethod, setRefundMethod] = useState("Cash");
  const [isRefunding, setIsRefunding] = useState(false);
  const [movementWindow, setMovementWindow] = useState(90);
  const [isLoading, setIsLoading] = useState(false);

  const needsPeriod = PERIOD_VIEWS.includes(view);
  const periodValid = Boolean(dateFrom && dateTo && dateFrom <= dateTo);

  /**
   * Each view fetches only what it shows.
   *
   * Unlike the GST page — where three reports have to agree with each other and
   * so are fetched together — these answer independent questions, and closing
   * stock walks the whole movement ledger back. Loading it to render a sales
   * table would be paid for on every visit.
   */
  const load = useCallback(async () => {
    if (needsPeriod && !periodValid) return;

    setIsLoading(true);
    try {
      if (view === "sales") {
        setSales(
          await pharmacyService.buildSalesReport({
            dateFrom,
            dateTo,
            branchId: activeBranch?.id,
            groupBy,
          }),
        );
      } else if (view === "conversion") {
        setConversion(
          await pharmacyService.buildRxConversionReport({
            dateFrom,
            dateTo,
            branchId: activeBranch?.id,
          }),
        );
      } else if (view === "closing") {
        setClosing(
          await pharmacyService.buildClosingStockReport({
            asOfDate,
            branchId: activeBranch?.id,
          }),
        );
      } else if (view === "valuation") {
        setValuation(await pharmacyService.buildStockValuation());
      } else if (view === "movement") {
        setMovement(
          await pharmacyService.buildMovementReport({
            windowDays: movementWindow,
          }),
        );
      } else if (view === "grn") {
        setGrn(
          await pharmacyService.buildGrnRegisterReport({ dateFrom, dateTo }),
        );
      } else if (view === "recovery") {
        setRecovery(
          await pharmacyService.buildSupplierRecoveryReport({
            dateFrom,
            dateTo,
          }),
        );
      } else if (view === "audit") {
        setAudit(
          await pharmacyService.buildAuditTrailReport({ dateFrom, dateTo }),
        );
      } else if (view === "dayend") {
        setClosure(
          await pharmacyService.getCashClosurePreview({
            date: asOfDate,
            branchId: activeBranch?.id,
          }),
        );
        setDayEnd(
          await pharmacyService.buildDayEndReport({
            date: asOfDate,
            branchId: activeBranch?.id,
          }),
        );
      } else if (view === "margin") {
        setMargin(
          await pharmacyService.buildMarginReport({ dateFrom, dateTo }),
        );
      } else if (view === "ageing") {
        // The endpoint takes the as-at date as `dateTo`; the screen calls the
        // same thing "As at", and the two must not drift apart.
        setAgeing(
          await pharmacyService.buildInventoryAgeingReport({
            dateTo: asOfDate,
          }),
        );
      } else if (view === "unclaimed") {
        setUnclaimed(
          await pharmacyService.buildUnclaimedWriteOffsReport({
            dateFrom,
            dateTo,
          }),
        );
      } else if (view === "refunds") {
        setRefunds(
          await pharmacyService.buildOutstandingRefundsReport({
            dateFrom,
            dateTo,
          }),
        );
      } else if (view === "revshare") {
        /*
         * The terms first, then the settlement.
         *
         * A statement cannot be built without an agreement, and the agreement
         * list is also what the picker is drawn from — so a clinic that has
         * recorded nothing gets the panel explaining why there is no number,
         * rather than an error.
         */
        const list = await pharmacyService.listRevenueShareAgreements();
        setAgreements(list);
        const chosen =
          list.find((agreement) => agreement.id === agreementId) ??
          list.find((agreement) => agreement.isActive) ??
          list[0] ??
          null;
        setAgreementId(chosen?.id ?? "");
        setRevShare(
          chosen
            ? await pharmacyService.buildRevenueShareStatement({
                agreementId: chosen.id,
                dateFrom,
                dateTo,
              })
            : null,
        );
      } else if (view === "credit") {
        setCredit(
          await pharmacyService.buildPatientCreditReport({
            asOf: asOfDate,
            branchId: activeBranch?.id,
          }),
        );
      } else {
        setKpi(
          await pharmacyService.buildOpsKpiReport({
            dateFrom,
            dateTo,
            branchId: activeBranch?.id,
          }),
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to build the report",
      );
      // Only the view that failed is cleared. Wiping the others would make a
      // single permission error look like the whole screen went blank.
      if (view === "sales") setSales(null);
      if (view === "conversion") setConversion(null);
      if (view === "closing") setClosing(null);
      if (view === "valuation") setValuation(null);
      if (view === "movement") setMovement(null);
      if (view === "grn") setGrn(null);
      if (view === "recovery") setRecovery(null);
      if (view === "audit") setAudit(null);
      if (view === "kpi") setKpi(null);
      if (view === "credit") setCredit(null);
      if (view === "dayend") {
        setDayEnd(null);
        setClosure(null);
      }
      if (view === "margin") setMargin(null);
      if (view === "ageing") setAgeing(null);
      if (view === "unclaimed") setUnclaimed(null);
      if (view === "refunds") setRefunds(null);
      if (view === "revshare") setRevShare(null);
    } finally {
      setIsLoading(false);
    }
  }, [
    activeBranch?.id,
    agreementId,
    asOfDate,
    dateFrom,
    dateTo,
    groupBy,
    movementWindow,
    needsPeriod,
    periodValid,
    view,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  // If the selected tab is not one this user may open — on first load, or
  // because they arrived with it selected — move to the first they can.
  useEffect(() => {
    if (permissionsLoading || visibleTabs.length === 0) return;
    if (!visibleTabs.some((tab) => tab.id === view)) {
      setView(visibleTabs[0].id);
    }
  }, [permissionsLoading, visibleTabs, view]);

  /**
   * Export what is on screen, not what the server holds.
   *
   * The rows exported are exactly the rows shown, so a filtered view exports
   * the filtered figures — anything else invites someone to send an accountant
   * a file that does not match the screen they were reading it from.
   */
  /**
   * The rows and headers of whatever is on screen.
   *
   * Shared by the CSV and the PDF so the two cannot drift: a colleague
   * comparing a printed report against the emailed file has to see the same
   * numbers in the same order, or one of them gets believed for no reason.
   */
  const currentSheet = (): {
    title: string;
    filename: string;
    headers: string[];
    rows: Array<Array<string | number>>;
    numericColumns: number[];
    footNote?: string;
  } | null => {
    if (view === "valuation" && valuation) {
      return {
        title: "Stock valuation",
        filename: `pharmacy-valuation-${asOfDate}.csv`,
        headers: [
          "Code",
          "Item",
          "Category",
          "Qty",
          ...PHARMACY_VALUATION_BASES.map(
            (basis) => PHARMACY_VALUATION_BASIS_LABELS[basis],
          ),
        ],
        rows: valuation.rows.map((row) => [
          row.medicineCode,
          row.medicineName,
          row.category ?? "",
          row.stockQty,
          ...PHARMACY_VALUATION_BASES.map((basis) => row.values[basis]),
        ]),
        numericColumns: [3, 4, 5, 6, 7],
        footNote: valuation.uncostedItemCount
          ? `${valuation.uncostedItemCount} item(s) hold stock with no batch cost behind it, so the batch-actual column understates by an unknown amount.`
          : undefined,
      };
    }
    if (view === "movement" && movement) {
      return {
        title: "Movement analysis",
        filename: `pharmacy-movement-${movement.period.from}-to-${movement.period.to}.csv`,
        headers: [
          "Item",
          "Class",
          "Sold",
          "Per day",
          "On hand",
          "Days of cover",
          "Stock value",
        ],
        rows: movement.items.map((row) => [
          row.medicineName,
          row.movement,
          row.soldQty,
          row.dailyVelocity,
          row.onHandQty,
          row.daysOfCover ?? "",
          row.stockValue,
        ]),
        numericColumns: [2, 3, 4, 5, 6],
      };
    }
    if (view === "grn" && grn) {
      return {
        title: "Goods receipt register",
        filename: `pharmacy-grn-register-${dateFrom}-to-${dateTo}.csv`,
        headers: [
          "Receipt",
          "Date",
          "Supplier",
          "Supplier invoice",
          "Lines",
          "Charged",
          "Free",
          "Value",
        ],
        rows: grn.rows.map((row) => [
          row.code,
          row.receiptDate,
          row.supplierName,
          row.supplierInvoiceNo ?? "NOT RECORDED",
          row.lineCount,
          row.chargedQty,
          row.freeQty,
          row.totalValue,
        ]),
        numericColumns: [4, 5, 6, 7],
        footNote: grn.totals.unmatched
          ? `${grn.totals.unmatched} receipt(s) carry no supplier invoice number and cannot be matched to a bill.`
          : undefined,
      };
    }
    if (view === "recovery" && recovery) {
      return {
        title: "Supplier expiry recovery",
        filename: `pharmacy-supplier-recovery-${dateFrom}-to-${dateTo}.csv`,
        headers: [
          "Supplier",
          "Written off",
          "Written off qty",
          "Returned",
          "Credited",
          "Recovery %",
          "Settled %",
        ],
        rows: recovery.rows.map((row) => [
          row.supplierName,
          row.writtenOffValue,
          row.writtenOffQty,
          row.returnedValue,
          row.settledValue,
          row.recoveryPercent,
          row.settlementPercent,
        ]),
        numericColumns: [1, 2, 3, 4, 5, 6],
      };
    }
    if (view === "audit" && audit) {
      return {
        title: "Pharmacy audit trail",
        filename: `pharmacy-audit-trail-${dateFrom}-to-${dateTo}.csv`,
        headers: ["When", "Who", "Action", "Record", "Record id", "Fields changed"],
        rows: audit.rows.map((row) => [
          new Date(row.at).toLocaleString("en-IN"),
          row.actorName ?? "Unknown user",
          row.action,
          row.entityType,
          row.entityId ?? "",
          row.changedFields.join(" | "),
        ]),
        numericColumns: [],
        footNote: audit.truncated
          ? "This list was cut short by the row cap — narrow the period to see the rest."
          : "Field names only. What a value changed to is deliberately not exported.",
      };
    }
    if (view === "dayend" && dayEnd) {
      return {
        title: "Day-end settlement",
        filename: `pharmacy-day-end-${dayEnd.date}.csv`,
        headers: ["Line", "Collected", "Refunded", "Net"],
        rows: [
          ...dayEnd.methods.map((row) => [
            row.method,
            row.collected,
            row.refunded,
            row.net,
          ]),
          ["Expected in hand & bank", "", "", dayEnd.expectedTotal],
          ["From patient advances", "", "", dayEnd.walletSettled],
          ["Billed and unpaid", "", "", dayEnd.dueAmount],
        ],
        numericColumns: [1, 2, 3],
        footNote:
          "Advances were banked on the day they were topped up and are not part of today's drawer. Unpaid bills are revenue, not cash.",
      };
    }
    if (view === "credit" && credit) {
      return {
        title: "Customer credit ledger",
        filename: `pharmacy-customer-credit-${credit.asOf}.csv`,
        headers: [
          "Customer",
          "Mobile",
          "Bills",
          "Oldest (days)",
          "0-30",
          "31-60",
          "61-90",
          "90+",
          "Outstanding",
        ],
        rows: credit.rows.map((row) => [
          row.customerName,
          row.customerMobile ?? "",
          row.billCount,
          row.oldestDays,
          row.buckets.current,
          row.buckets.days30,
          row.buckets.days60,
          row.buckets.days90Plus,
          row.outstanding,
        ]),
        numericColumns: [2, 3, 4, 5, 6, 7, 8],
        footNote:
          "Aged from the invoice date, never from the last payment — part-paying an old debt does not make it newer.",
      };
    }
    if (view === "kpi" && kpi) {
      return {
        title: "Pharmacy operational KPIs",
        filename: `pharmacy-ops-kpi-${dateFrom}-to-${dateTo}.csv`,
        headers: ["Measure", "Value"],
        rows: [
          ["Bills", kpi.bills.count],
          ["Bills per day", kpi.bills.perDay],
          ["Average bill value", kpi.bills.averageValue],
          ["Average items per bill", kpi.bills.averageItems],
          ["Net sales", kpi.netSales],
          ["Prescription-linked %", kpi.prescriptionLinkedPercent],
          ["Reminders sent", kpi.reminderOutcome.remindersSent],
          ["Patients reminded", kpi.reminderOutcome.patientsReminded],
          ["Patients who returned", kpi.reminderOutcome.patientsReturned],
          ["Reminder return rate %", kpi.reminderOutcome.returnRatePercent],
          ["Stock-outs", kpi.stockOuts],
          ["Near-expiry value at risk", kpi.nearExpiryValueAtRisk],
        ],
        numericColumns: [1],
        footNote: `Return rate counts patients, not messages, within ${kpi.reminderOutcome.windowDays} days of the first reminder.`,
      };
    }
    return null;
  };

  const handlePrint = () => {
    const sheet = currentSheet();
    if (sheet) {
      printReport({
        title: sheet.title,
        subtitle:
          view === "closing" || view === "valuation"
            ? `As at ${asOfDate}`
            : `${dateFrom} to ${dateTo}`,
        headers: sheet.headers,
        rows: sheet.rows,
        numericColumns: sheet.numericColumns,
        footNote: sheet.footNote,
      });
      return;
    }
    if (view === "sales" && sales) {
      printReport({
        title: `Sales by ${sales.groupBy}`,
        subtitle: `${dateFrom} to ${dateTo}`,
        headers: [
          "Group",
          "Bills",
          "Qty",
          "Gross",
          "Discount",
          "Taxable",
          "Tax",
          "Net",
        ],
        rows: sales.rows.map((row) => [
          row.label,
          row.billCount,
          row.qty,
          row.grossAmount,
          row.discountAmount,
          row.taxableValue,
          row.taxAmount,
          row.netAmount,
        ]),
        numericColumns: [1, 2, 3, 4, 5, 6, 7],
      });
      return;
    }
    if (view === "conversion" && conversion) {
      printReport({
        title: "Prescription conversion",
        subtitle: `${dateFrom} to ${dateTo}`,
        headers: ["Prescriber", "Prescriptions", "Dispensed", "Conversion %"],
        rows: conversion.rows.map((row) => [
          row.doctorName,
          row.prescriptions,
          row.dispensed,
          row.conversionPercent,
        ]),
        numericColumns: [1, 2, 3],
      });
      return;
    }
    if (view === "closing" && closing) {
      printReport({
        title: "Closing stock",
        subtitle: `As at ${closing.asOfDate}`,
        headers: ["Code", "Medicine", "Category", "Qty", "Unit cost", "Value"],
        rows: closing.rows.map((row) => [
          row.medicineCode,
          row.medicineName,
          row.category ?? "",
          row.stockQty,
          row.unitCost,
          row.stockValue,
        ]),
        numericColumns: [3, 4, 5],
      });
      return;
    }
    toast.error("Nothing to print yet");
  };

  const handleExport = () => {
    const sheet = currentSheet();
    if (sheet) {
      downloadCsv(sheet.filename, sheet.headers, sheet.rows);
      return;
    }
    if (view === "sales" && sales) {
      downloadCsv(
        `pharmacy-sales-${sales.groupBy}-${dateFrom}-to-${dateTo}.csv`,
        [
          "Group",
          "Bills",
          "Qty",
          "Gross",
          "Discount",
          "Taxable",
          "Tax",
          "Net",
          "Cost",
          "Margin",
          "Margin %",
        ],
        sales.rows.map((row) => [
          row.label,
          row.billCount,
          row.qty,
          row.grossAmount,
          row.discountAmount,
          row.taxableValue,
          row.taxAmount,
          row.netAmount,
          row.cogs,
          row.margin,
          row.marginPercent,
        ]),
      );
      return;
    }
    if (view === "conversion" && conversion) {
      downloadCsv(
        `pharmacy-rx-conversion-${dateFrom}-to-${dateTo}.csv`,
        ["Prescriber", "Prescriptions", "Dispensed", "Conversion %"],
        conversion.rows.map((row) => [
          row.doctorName,
          row.prescriptions,
          row.dispensed,
          row.conversionPercent,
        ]),
      );
      return;
    }
    if (view === "closing" && closing) {
      downloadCsv(
        `pharmacy-closing-stock-${closing.asOfDate}.csv`,
        ["Code", "Medicine", "Category", "Qty", "Unit cost", "Value"],
        closing.rows.map((row) => [
          row.medicineCode,
          row.medicineName,
          row.category ?? "",
          row.stockQty,
          row.unitCost,
          row.stockValue,
        ]),
      );
      return;
    }
    toast.error("Nothing to export yet");
  };

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      {view === "movement" ? (
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-400 dark:text-zinc-500">
            Window
          </span>
          <Select
            value={String(movementWindow)}
            onValueChange={(value) => setMovementWindow(Number(value))}
          >
            <SelectTrigger className="w-[140px] h-9 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="30">30 days</SelectItem>
              <SelectItem value="90">90 days</SelectItem>
              <SelectItem value="180">180 days</SelectItem>
              <SelectItem value="365">1 year</SelectItem>
            </SelectContent>
          </Select>
        </div>
      ) : view === "valuation" ? null : view === "closing" ||
        view === "credit" ||
        view === "ageing" ||
        view === "dayend" ? (
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-400 dark:text-zinc-500">
            As at
          </span>
          <Input
            type="date"
            value={asOfDate}
            onChange={(event) => setAsOfDate(event.target.value)}
            className="h-9 text-sm w-[150px]"
          />
        </div>
      ) : (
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
      )}

      {view === "sales" ? (
        <Select
          value={groupBy}
          onValueChange={(value) =>
            setGroupBy(value as PharmacySalesGroupBy)
          }
        >
          <SelectTrigger className="w-full md:w-[190px] h-9 text-sm">
            <SelectValue placeholder="Group by" />
          </SelectTrigger>
          <SelectContent>
            {PHARMACY_SALES_GROUPINGS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );

  return (
    <>
      <PageHeader
        title="Reports"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Reports" },
        ]}
        actions={[
          {
            label: "Print / PDF",
            icon: Printer,
            onClick: handlePrint,
            variant: "outline",
          },
          {
            label: "Export CSV",
            icon: Download,
            onClick: handleExport,
            variant: "outline",
          },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        {needsPeriod && !periodValid ? (
          <div className="px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20">
            <p className="text-xs text-amber-700 dark:text-amber-300">
              The period must start on or before it ends.
            </p>
          </div>
        ) : null}

        <div className="flex flex-wrap overflow-hidden rounded-md border border-gray-200 dark:border-zinc-700 w-fit">
          {visibleTabs.map(({ id, label }) => (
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

        {isLoading ? (
          <p className="text-sm text-gray-400 dark:text-zinc-500 py-8 text-center">
            Building the report&hellip;
          </p>
        ) : view === "sales" ? (
          sales ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard label="Bills" value={sales.totals.billCount} />
                <StatCard
                  label="Net sales"
                  value={formatInr(sales.totals.netAmount)}
                />
                <StatCard
                  label="Margin"
                  value={formatInr(sales.totals.margin)}
                  subValue={`${sales.totals.marginPercent}%`}
                  color={sales.totals.margin < 0 ? "#ef4444" : "#10b981"}
                />
                <StatCard
                  label="Adjustments"
                  value={formatInr(sales.adjustmentAmount)}
                  subValue="excluded above"
                />
              </div>
              <SalesReportTable report={sales} />
            </>
          ) : (
            <ReportEmptyState label="sales" />
          )
        ) : view === "conversion" ? (
          conversion ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <StatCard
                  label="Prescriptions"
                  value={conversion.totals.prescriptions}
                />
                <StatCard
                  label="Reached the counter"
                  value={conversion.totals.dispensed}
                />
                <StatCard
                  label="Conversion"
                  value={`${conversion.totals.conversionPercent}%`}
                />
              </div>
              <RxConversionTable report={conversion} />
            </>
          ) : (
            <ReportEmptyState label="prescription conversion" />
          )
        ) : view === "closing" ? (
          closing ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <StatCard label="Lines" value={closing.totals.lineCount} />
                <StatCard label="Units" value={closing.totals.stockQty} />
                <StatCard
                  label="Value"
                  value={formatInr(closing.totals.stockValue)}
                  subValue={`at ${closing.valuationBasis}`}
                />
              </div>
              <ClosingStockTable report={closing} />
            </>
          ) : (
            <ReportEmptyState label="closing stock" />
          )
        ) : view === "valuation" ? (
          valuation ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard label="Items" value={valuation.itemCount} />
                <StatCard label="Units" value={valuation.stockQty} />
                <StatCard
                  label="Batch actual"
                  value={formatInr(valuation.totals.BatchActual)}
                />
                <StatCard
                  label="Basis spread"
                  value={`${valuation.basisSpreadPercent}%`}
                  subValue={
                    valuation.basisSpreadPercent >= 10
                      ? "the basis decides the answer"
                      : "noise"
                  }
                  color={
                    valuation.basisSpreadPercent >= 10 ? "#f59e0b" : undefined
                  }
                />
              </div>
              {valuation.uncostedItemCount > 0 ? (
                <div className="px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20">
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    {valuation.uncostedItemCount} item(s) hold stock with no
                    batch cost behind it &mdash; usually opening stock that
                    predates batch tracking. Batch actual understates those
                    rows, so the figure is said out loud rather than absorbed
                    into a total nobody can reconstruct.
                  </p>
                </div>
              ) : null}
              <ValuationTable report={valuation} />
            </>
          ) : (
            <ReportEmptyState label="stock valuation" />
          )
        ) : view === "movement" ? (
          movement ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {movement.summary.map((entry) => (
                  <StatCard
                    key={entry.movement}
                    label={entry.movement}
                    value={entry.count}
                    subValue={formatInr(entry.stockValue)}
                    color={
                      entry.movement === "non-moving" ||
                      entry.movement === "never-sold"
                        ? "#dc2626"
                        : undefined
                    }
                  />
                ))}
              </div>
              <MovementTable report={movement} />
            </>
          ) : (
            <ReportEmptyState label="movement" />
          )
        ) : view === "grn" ? (
          grn ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard label="Receipts" value={grn.totals.receipts} />
                <StatCard
                  label="Value received"
                  value={formatInr(grn.totals.totalValue)}
                />
                <StatCard
                  label="Free units"
                  value={grn.totals.freeQty}
                  subValue="scheme, not paid for"
                />
                <StatCard
                  label="No invoice no."
                  value={grn.totals.unmatched}
                  subValue="cannot match a bill"
                  color={grn.totals.unmatched > 0 ? "#dc2626" : undefined}
                />
              </div>
              <GrnRegisterTable report={grn} />
            </>
          ) : (
            <ReportEmptyState label="goods receipts" />
          )
        ) : view === "recovery" ? (
          recovery ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard
                  label="Written off"
                  value={formatInr(recovery.totals.writtenOffValue)}
                  color="#dc2626"
                />
                <StatCard
                  label="Sent back"
                  value={formatInr(recovery.totals.returnedValue)}
                />
                <StatCard
                  label="Credited"
                  value={formatInr(recovery.totals.settledValue)}
                />
                <StatCard
                  label="Recovery"
                  value={`${recovery.totals.recoveryPercent}%`}
                  subValue="of everything exposed"
                />
              </div>
              <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  The expiry screen says how much was lost. This says whose
                  stock it was lost on and whether they credited it back
                  &mdash; which is the figure that belongs in a distributor
                  negotiation rather than in a stock review.
                </p>
              </div>
              <SupplierRecoveryTable report={recovery} />
            </>
          ) : (
            <ReportEmptyState label="supplier recovery" />
          )
        ) : view === "audit" ? (
          audit ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <StatCard label="Changes" value={audit.rows.length} />
                <StatCard label="People" value={audit.byActor.length} />
                <StatCard
                  label="Record types"
                  value={audit.byEntityType.length}
                />
              </div>
              <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Field names only, never the values they changed to. The
                  ledger seal already proves nothing was tampered with; this
                  answers the different question an inspector asks, which is
                  who touched it.
                  {audit.truncated
                    ? " This list was cut short by the row cap — narrow the period to see the rest."
                    : ""}
                </p>
              </div>
              <AuditTrailTable report={audit} />
            </>
          ) : (
            <ReportEmptyState label="audit trail" />
          )
        ) : view === "dayend" ? (
          dayEnd ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard
                  label="Cash expected"
                  value={formatInr(dayEnd.expectedCash)}
                  subValue="count the drawer against this"
                />
                <StatCard
                  label="Card &amp; UPI"
                  value={formatInr(dayEnd.expectedBanked)}
                  subValue="should reach the bank"
                />
                <StatCard
                  label="Bills"
                  value={dayEnd.billCount}
                  subValue={
                    dayEnd.adjustmentCount
                      ? `${dayEnd.adjustmentCount} adjustment(s)`
                      : undefined
                  }
                />
                <StatCard
                  label="Unpaid"
                  value={formatInr(dayEnd.dueAmount)}
                  color={dayEnd.dueAmount > 0 ? "#f59e0b" : undefined}
                />
              </div>
              <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Count the drawer against <b>cash expected</b>, not against
                  the day&rsquo;s sales. Bills settled from a patient advance
                  are revenue today but were cash on the day they were topped
                  up, and unpaid bills are neither &mdash; both sit below the
                  line for exactly that reason.
                </p>
              </div>
              <DayEndTable report={dayEnd} />
              {closure ? (
                <CashClosurePanel
                  preview={closure}
                  // Reading what the drawer should hold and signing off what it
                  // did are different rights: an accountant checks the figure,
                  // and only the counter closes the day.
                  canClose={hasPermissionSlug(
                    permissionSlugs,
                    "tenant:pharmacy.billing:payment",
                  )}
                  onClosed={load}
                />
              ) : null}
            </>
          ) : (
            <ReportEmptyState label="day-end settlement" />
          )
        ) : view === "margin" ? (
          margin ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard
                  label="Revenue"
                  value={formatInr(margin.totals.revenue)}
                  subValue="taxable value"
                />
                <StatCard
                  label="Cost"
                  value={formatInr(margin.totals.cost)}
                />
                <StatCard
                  label="Margin"
                  value={formatInr(margin.totals.marginAmount)}
                  color={
                    margin.totals.marginAmount < 0 ? "#ef4444" : "#10b981"
                  }
                />
                <StatCard
                  label="Margin %"
                  value={`${margin.totals.marginPercent}%`}
                />
              </div>
              <MarginReportTable report={margin} />
            </>
          ) : (
            <ReportEmptyState label="item margins" />
          )
        ) : view === "ageing" ? (
          ageing ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <StatCard
                  label="Batches"
                  value={ageing.totals.batchCount}
                />
                <StatCard label="Units" value={ageing.totals.stockQty} />
                <StatCard
                  label="Value"
                  value={formatInr(ageing.totals.stockValue)}
                  subValue={`as at ${ageing.asOf}`}
                />
              </div>
              <InventoryAgeingTable report={ageing} />
            </>
          ) : (
            <ReportEmptyState label="stock ageing" />
          )
        ) : view === "unclaimed" ? (
          unclaimed ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <StatCard
                  label="Write-offs"
                  value={unclaimed.rows.length}
                  subValue="never claimed"
                />
                <StatCard
                  label="Lost"
                  value={formatInr(unclaimed.totalLostValue)}
                  color={unclaimed.totalLostValue > 0 ? "#ef4444" : undefined}
                />
              </div>
              <UnclaimedWriteOffsTable report={unclaimed} />
            </>
          ) : (
            <ReportEmptyState label="unclaimed losses" />
          )
        ) : view === "refunds" ? (
          refunds ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <StatCard
                  label="Credit notes"
                  value={refunds.rows.length}
                  subValue="awaiting a refund"
                />
                <StatCard
                  label="Owed to patients"
                  value={formatInr(refunds.totalOutstanding)}
                  color={refunds.totalOutstanding > 0 ? "#ef4444" : undefined}
                />
              </div>
              <OutstandingRefundsTable
                report={refunds}
                // The tab opens on accounting:read too, but recording a refund
                // is POST /credit-notes/:id/refund, which needs the refund
                // permission; without it the button is not offered.
                onRecordRefund={
                  hasPermissionSlug(
                    permissionSlugs,
                    "tenant:pharmacy.billing:refund",
                  )
                    ? (row) => {
                        setRefundTarget(row);
                        // Pre-filled with the whole outstanding amount because
                        // settling in full is the ordinary case; part-payment
                        // stays possible by editing it.
                        setRefundAmount(String(row.outstandingAmount));
                        // A note set off against the due keeps that as its
                        // method, and it pays nothing: start on Cash instead.
                        setRefundMethod(
                          row.refundMethod &&
                            row.refundMethod !== "Adjust against due"
                            ? row.refundMethod
                            : "Cash",
                        );
                      }
                    : undefined
                }
              />
            </>
          ) : (
            <ReportEmptyState label="outstanding refunds" />
          )
        ) : view === "revshare" ? (
          <RevenueSharePanel
            agreements={agreements}
            statement={revShare}
            loading={isLoading}
            // Reading what is owed and setting what is owed are different
            // rights: an accountant checks the statement, and the terms are a
            // commercial decision.
            canEditTerms={hasPermissionSlug(
              permissionSlugs,
              "tenant:pharmacy.billing:payment",
            )}
            selectedAgreementId={agreementId}
            onSelectAgreement={setAgreementId}
            onSaved={load}
          />
        ) : view === "credit" ? (
          credit ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard
                  label="Outstanding"
                  value={formatInr(credit.totals.outstanding)}
                />
                <StatCard label="Customers" value={credit.totals.customers} />
                <StatCard label="Unpaid bills" value={credit.totals.bills} />
                <StatCard
                  label="Over 90 days"
                  value={formatInr(credit.totals.days90Plus)}
                  color={credit.totals.days90Plus > 0 ? "#dc2626" : undefined}
                />
              </div>
              <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Aged from the <b>invoice date</b>, never from the last
                  payment. A customer paying a hundred rupees a month against
                  five thousand has not made the debt newer, and re-ageing on
                  payment is how a ledger quietly stops showing a problem.
                  Ordered oldest-first rather than largest-first for the same
                  reason.
                </p>
              </div>
              <PatientCreditTable report={credit} />
            </>
          ) : (
            <ReportEmptyState label="customer credit" />
          )
        ) : kpi ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard
                label="Bills"
                value={kpi.bills.count}
                subValue={`${kpi.bills.perDay}/day`}
              />
              <StatCard
                label="Average bill"
                value={formatInr(kpi.bills.averageValue)}
                subValue={`${kpi.bills.averageItems} items`}
              />
              <StatCard
                label="From a prescription"
                value={`${kpi.prescriptionLinkedPercent}%`}
              />
              <StatCard
                label="Net sales"
                value={formatInr(kpi.netSales)}
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard
                label="Reminders sent"
                value={kpi.reminderOutcome.remindersSent}
                subValue={`${kpi.reminderOutcome.patientsReminded} patients`}
              />
              <StatCard
                label="Came back"
                value={kpi.reminderOutcome.patientsReturned}
                subValue={`within ${kpi.reminderOutcome.windowDays} days`}
              />
              <StatCard
                label="Return rate"
                value={`${kpi.reminderOutcome.returnRatePercent}%`}
                color={
                  kpi.reminderOutcome.returnRatePercent < 20
                    ? "#f59e0b"
                    : "#10b981"
                }
              />
              <StatCard
                label="Stock-outs"
                value={kpi.stockOuts}
                subValue={`${formatInr(kpi.nearExpiryValueAtRisk)} near expiry`}
                color={kpi.stockOuts > 0 ? "#dc2626" : undefined}
              />
            </div>
            <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Return rate counts <b>patients, not messages</b>. Somebody
                reminded three times who comes in once has returned &mdash;
                dividing visits by reminders would make a campaign that nagged
                look better than one that worked. Only a purchase after the
                reminder counts.
              </p>
            </div>
          </>
        ) : (
          <ReportEmptyState label="operational KPIs" />
        )}
      </div>

      <Dialog
        open={Boolean(refundTarget)}
        onOpenChange={(open) => {
          if (!open) setRefundTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>
              Refund {refundTarget?.noteNumber ?? ""}
            </DialogTitle>
            <DialogDescription>
              {refundTarget
                ? `${refundTarget.customerName} is owed ${formatInr(
                    refundTarget.outstandingAmount,
                  )} against a note raised on ${refundTarget.noteDate}.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Amount handed back
              </span>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={refundAmount}
                onChange={(event) => setRefundAmount(event.target.value)}
                className="h-9 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Method
              </span>
              <Select value={refundMethod} onValueChange={setRefundMethod}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Cash">Cash</SelectItem>
                  <SelectItem value="UPI">UPI</SelectItem>
                  <SelectItem value="Card">Card</SelectItem>
                  <SelectItem value="Bank transfer">Bank transfer</SelectItem>
                  <SelectItem value="Adjusted">
                    Adjusted against a bill
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRefundTarget(null)}
                disabled={isRefunding}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={isRefunding}
                onClick={async () => {
                  if (!refundTarget) return;
                  const amount = Number(refundAmount);
                  // The server refuses these too. Catching them here means the
                  // person is told in the dialog they are standing in rather
                  // than by a toast after a round trip.
                  if (!Number.isFinite(amount) || amount <= 0) {
                    toast.error("A refund must be for some amount.");
                    return;
                  }
                  if (amount > refundTarget.outstandingAmount) {
                    toast.error(
                      `Only ${formatInr(
                        refundTarget.outstandingAmount,
                      )} is outstanding on this note.`,
                    );
                    return;
                  }
                  setIsRefunding(true);
                  try {
                    await pharmacyService.recordCreditNoteRefund(
                      refundTarget.creditNoteId,
                      { amount, refundMethod },
                    );
                    toast.success(
                      `${formatInr(amount)} recorded against ${
                        refundTarget.noteNumber
                      }`,
                    );
                    setRefundTarget(null);
                    // Reload so a note settled in full leaves the list.
                    await load();
                  } catch (error) {
                    toast.error(
                      error instanceof Error
                        ? error.message
                        : "Could not record the refund",
                    );
                  } finally {
                    setIsRefunding(false);
                  }
                }}
              >
                {isRefunding ? "Recording\u2026" : "Record refund"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function StatCard({
  label,
  value,
  subValue,
  color,
}: {
  label: string;
  value: string | number;
  subValue?: string;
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
      {subValue ? (
        <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
          {subValue}
        </div>
      ) : null}
    </div>
  );
}

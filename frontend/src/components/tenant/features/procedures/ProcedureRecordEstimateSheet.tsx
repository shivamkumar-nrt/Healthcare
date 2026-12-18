"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  discountCapFor,
  formatRupees,
} from "@/components/tenant/features/patients/journey/journey.helpers";
import {
  planName,
  planTotals,
  usablePlanItems,
  type PlanDraft,
} from "./ProcedureRecordPlanStep";
import { effectivePackagePricing } from "./procedure-record-plan.helpers";

/**
 * The cost estimate as it goes to the patient.
 *
 * It is rendered into the page and shown only by the print stylesheet, rather
 * than opened in a second window: a popup is blocked by default in most
 * browsers, and a print view built from a second render is a second place for
 * the figures to be wrong. What prints is the same numbers the screen showed.
 *
 * Nothing here is invented. The clinic line is whatever the tenant's own
 * settings hold — an address the system has not been given is not printed as a
 * placeholder on a document a patient is asked to act on.
 */
export function ProcedureRecordEstimateSheet({
  draft,
  cautions,
  clinicName,
  branchName,
  clinicContact,
  patientName,
  patientNumber,
  estimateNo,
  estimateDate,
  validTill,
}: {
  draft: PlanDraft;
  cautions: string[];
  clinicName: string | null;
  branchName: string | null;
  clinicContact: string | null;
  patientName: string;
  patientNumber: string | null;
  /** Assigned by the API on save; a draft prints as "not yet issued". */
  estimateNo: string | null;
  estimateDate: string;
  validTill: string;
}) {
  const items = usablePlanItems(draft);
  const totals = planTotals(draft);
  const discount = Number(draft.discountPercent) || 0;
  // Past the payment plan's cap (04-11-2026): a Director-approved special.
  const needsApproval = discount > discountCapFor(draft.paymentPlan);
  // Advised from a saved package: the package's price is what is charged, and
  // the lines print as what it includes.
  // With the GST picked on the plan, if any (04-11-2026).
  const packagePricing = effectivePackagePricing(draft);
  const cell = {
    padding: "9px 12px",
    textAlign: "right",
    fontFamily: "monospace",
  } as const;

  // Rendered straight into <body> (16-10-2026). Opened from the procedure
  // calendar the record sits inside a modal; the sheet was positioned and
  // clipped inside it, so only its last lines printed, followed by blank
  // pages the hidden page still took up.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) {
    return null;
  }

  return createPortal(
    <>
      <div
        data-estimate-sheet
        aria-hidden
        className="hidden"
        style={{ colorScheme: "light" }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            borderBottom: "3px solid var(--brand-primary)",
            paddingBottom: 14,
            marginBottom: 18,
          }}
        >
          <div>
            <div style={{ fontSize: 22, fontWeight: 700, color: "var(--brand-primary-hover)" }}>
              {clinicName ?? "Cost estimate"}
            </div>
            <div style={{ fontSize: 11, color: "#6b7280", marginTop: 3, lineHeight: 1.5 }}>
              {branchName ? <div>{branchName}</div> : null}
              {clinicContact ? <div>{clinicContact}</div> : null}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: "var(--brand-secondary)" }}>
              Aesthetic Treatment — Cost Estimate
            </div>
            <div
              style={{
                fontFamily: "monospace",
                fontSize: 11,
                color: "#6b7280",
                marginTop: 4,
              }}
            >
              {estimateNo ?? "Estimate number issued on save"}
            </div>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "6px 30px",
            fontSize: 12.5,
            marginBottom: 18,
          }}
        >
          <div>
            <strong>Patient:</strong> {patientName}
            {patientNumber ? ` (${patientNumber})` : ""}
          </div>
          <div>
            <strong>Date:</strong> {estimateDate}
          </div>
          <div>
            <strong>Plan:</strong> {planName(draft)} (
            {draft.planType === "PACKAGE"
              ? `Package · ${draft.packageValidity}`
              : "Single procedure"}
            )
          </div>
          <div>
            <strong>Estimate valid till:</strong> {validTill}
          </div>
          {draft.note ? (
            <div style={{ gridColumn: "1 / -1" }}>
              <strong>Note:</strong> {draft.note}
            </div>
          ) : null}
          <div style={{ gridColumn: "1 / -1" }}>
            <strong>Payment plan:</strong> {draft.paymentPlan}
          </div>
        </div>

        <table
          style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}
        >
          <thead>
            <tr style={{ background: "color-mix(in srgb, var(--brand-primary) 10%, white)", color: "var(--brand-primary-hover)" }}>
              <th style={{ textAlign: "left", padding: "9px 12px" }}>Procedure</th>
              <th style={{ textAlign: "left", padding: "9px 12px" }}>Area</th>
              <th style={{ textAlign: "right", padding: "9px 12px" }}>Sessions</th>
              <th style={{ textAlign: "right", padding: "9px 12px" }}>Rate (₹)</th>
              <th style={{ textAlign: "right", padding: "9px 12px" }}>Amount (₹)</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={index} style={{ borderBottom: "1px solid #e5e0ea" }}>
                <td style={{ padding: "9px 12px" }}>{item.name}</td>
                <td style={{ padding: "9px 12px" }}>{item.area || "—"}</td>
                <td
                  style={{
                    padding: "9px 12px",
                    textAlign: "right",
                    fontFamily: "monospace",
                  }}
                >
                  {item.sessions}
                </td>
                <td
                  style={{
                    padding: "9px 12px",
                    textAlign: "right",
                    fontFamily: "monospace",
                  }}
                >
                  {packagePricing ? (
                    <span style={{ textDecoration: "line-through", color: "#6b7280" }}>
                      {(Number(item.rate) || 0).toLocaleString("en-IN")}
                    </span>
                  ) : (
                    (Number(item.rate) || 0).toLocaleString("en-IN")
                  )}
                </td>
                <td
                  style={{
                    padding: "9px 12px",
                    textAlign: "right",
                    fontFamily: "monospace",
                  }}
                >
                  {packagePricing
                    ? "Included"
                    : (
                        (Number(item.sessions) || 0) * (Number(item.rate) || 0)
                      ).toLocaleString("en-IN")}
                </td>
              </tr>
            ))}
            {packagePricing ? (
              <>
                <tr style={{ borderBottom: "1px solid #e5e0ea" }}>
                  <td style={{ padding: "9px 12px", fontWeight: 600 }} colSpan={4}>
                    Package price
                  </td>
                  <td style={cell}>
                    {packagePricing.packagePrice.toLocaleString("en-IN")}
                  </td>
                </tr>
                <tr style={{ borderBottom: "1px solid #e5e0ea" }}>
                  <td style={{ padding: "9px 12px", fontWeight: 600 }} colSpan={4}>
                    Room charges
                  </td>
                  <td style={cell}>
                    {packagePricing.roomCharges.toLocaleString("en-IN")}
                  </td>
                </tr>
              </>
            ) : null}
          </tbody>
        </table>

        <div style={{ marginLeft: "auto", width: 340, fontSize: 13, marginTop: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}>
            <span>Subtotal</span>
            <span>{formatRupees(totals.subtotal)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "6px 0" }}>
            <span>
              Discount ({discount}%) — {draft.discountReason}
            </span>
            <span>– {formatRupees(totals.discountAmount)}</span>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              padding: "6px 0",
              fontSize: 11.5,
              color: "#6b7280",
            }}
          >
            <span>
              {packagePricing
                ? `GST (${packagePricing.gstPercent}%)`
                : "GST on taxable lines"}
            </span>
            <span>{formatRupees(totals.taxAmount)}</span>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              borderTop: "2px solid var(--brand-primary)",
              marginTop: 6,
              paddingTop: 10,
              fontWeight: 700,
              fontSize: 16,
              color: "var(--brand-primary-hover)",
            }}
          >
            <span>Payable</span>
            <span>{formatRupees(totals.payable)}</span>
          </div>
          {packagePricing && packagePricing.individualTotal > totals.payable ? (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "6px 0",
                fontSize: 11.5,
              }}
            >
              <span style={{ color: "#6b7280" }}>
                Individually{" "}
                <span style={{ textDecoration: "line-through" }}>
                  {formatRupees(packagePricing.individualTotal)}
                </span>
              </span>
              <span style={{ fontWeight: 600, color: "#15803d" }}>
                You save {formatRupees(packagePricing.individualTotal - totals.payable)}
              </span>
            </div>
          ) : null}
        </div>

        {needsApproval ? (
          <p
            style={{
              marginTop: 12,
              fontSize: 11.5,
              fontWeight: 600,
              color: "#b3541e",
            }}
          >
            Discount above this payment plan&apos;s limit — pending Director
            approval. This estimate is not payable until approved.
          </p>
        ) : null}

        {cautions.length > 0 ? (
          <div style={{ marginTop: 14, fontSize: 11.5 }}>
            <strong>Clinical cautions recorded at consultation:</strong>
            <ul style={{ margin: "6px 0 0 18px" }}>
              {cautions.map((caution) => (
                <li key={caution}>{caution}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div
          style={{
            marginTop: 18,
            fontSize: 11.5,
            color: "#6b7280",
            borderTop: "1px solid #e5e0ea",
            paddingTop: 12,
            lineHeight: 1.6,
          }}
        >
          This is a cost estimate, not an invoice. Prices are inclusive of GST at
          the applicable rate on each line. Package sessions are valid for the
          period stated from the date of the first session; unused sessions lapse
          on expiry.
        </div>
      </div>

      {/*
        Print isolation. The sheet is a direct child of <body>, so everything
        else is taken out with `display: none` - hidden content then takes no
        room and makes no blank pages - and the sheet flows in normal layout,
        breaking across pages on its own however long the plan is. The scroll
        lock an open modal puts on <html>/<body> is undone.
      */}
      <style>{`
        @media print {
          html, body { height: auto !important; overflow: visible !important; }
          body { background: #fff !important; margin: 0 !important; padding: 0 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          body > *:not([data-estimate-sheet]) { display: none !important; }
          [data-estimate-sheet] {
            display: block !important;
            position: static !important;
            width: 100% !important;
            padding: 28px 34px !important;
            background: #fff !important;
            color: #000 !important;
          }
        }
      `}</style>
    </>,
    document.body,
  );
}


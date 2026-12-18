'use client';

import React from 'react';
import { money } from '@/lib/format';
import {
  fixed2,
  gstStatementLines,
  invoiceColumns,
  modernColumns,
  retailColumns,
  tintHex,
  upiPayUri,
  type InvoiceTemplate,
  plain2,
  qtyText,
  packQtyText,
  totalQtyText,
  invoiceTitle,
  paymentModeRows,
  paymentSummary as paymentSummaryOf,
  showsRateColumn,
  taxAddedOnTop,
  rateText,
  spreadLine,
  summaryTotal,
  THERMAL_LINE_CHARS,
  thermalItemLines,
  type HsnSummaryRow,
  type InvoiceColumnKey,
  type InvoicePrintLine,
  type InvoicePrintModel,
  type PageFormat,
  type ReceiptFormat,
  type TaxSummaryRow,
} from '@/lib/invoiceLayout';
import { qrSvgPath } from '@/lib/qrSvg';

/** What Settings › POS lets a clinic print around the figures. */
export interface InvoiceReceiptText {
  /** No longer printed: the clinic's own name heads the bill. */
  headerText?: string | null;
  footerText?: string | null;
  /** "GST" unless the clinic renamed it; CGST/SGST/IGST keep their legal names. */
  taxLabel?: string | null;
}

/** Cash handed over at the counter, which the saved sale does not record. */
export interface InvoiceTender {
  tendered: number;
  change: number;
  /** "Cash ₹500 + UPI ₹237", when the bill was split across tenders. */
  summary: string | null;
}

interface InvoicePrintProps {
  model: InvoicePrintModel;
  format: ReceiptFormat;
  /** The A4 / A5 layout Settings names; the 80 mm roll has one layout. */
  template?: InvoiceTemplate;
  /** Print the HSN summary, on the layouts that carry one. */
  showHsnSummary?: boolean;
  text?: InvoiceReceiptText;
  tender?: InvoiceTender | null;
  /** The paper's root, so the caller can measure how long the roll must be. */
  paperRef?: React.Ref<HTMLDivElement>;
  /** A cancelled bill prints with CANCELLED across it, and when and why. */
  cancelled?: { at: string; reason: string | null } | null;
}

const DEFAULT_TERMS =
  'Medicines are not returnable once dispensed, except as permitted by law.';

/** The branch's terms, then the clinic's closing line when it set one. */
function termsText(model: InvoicePrintModel, text: InvoiceReceiptText): string {
  return [model.seller.terms ?? DEFAULT_TERMS, clean(text.footerText)].filter(Boolean).join('\n');
}

/** One row per payment method, and the total when the bill was split. */
function paymentRows(model: InvoicePrintModel): Array<{ label: string; amount: number }> {
  const rows = paymentModeRows(model);
  return rows.length > 1 ? [...rows, { label: 'Total paid', amount: model.payment.paid }] : rows;
}

/**
 * The bill's own stylesheet.
 *
 * Paper is measured in millimetres and points, not in this app's rem scale:
 * the rem follows Settings › Appearance, and a clinic that turns its screen
 * type up must not get an 80 mm receipt that no longer fits 80 mm. Everything
 * prints black on white - no tints, no greys - because most counters print on
 * a thermal head or a mono laser, where a grey is a dither pattern.
 *
 * Hoisted and de-duplicated by React (`href` + `precedence`), so the preview
 * and the print copy share one sheet.
 */
export const INVOICE_CSS = `
.inv-paper{background:#fff;color:#000;box-sizing:border-box;line-height:1.25;text-align:left;font-variant-numeric:tabular-nums;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.inv-paper *,.inv-paper *::before,.inv-paper *::after{box-sizing:border-box;border-color:#000}
.inv-paper table{border-collapse:collapse;width:100%}
.inv-paper th,.inv-paper td{padding:0;font-weight:inherit;text-align:left;vertical-align:top}
.inv-paper .inv-r{text-align:right;white-space:nowrap}
.inv-paper .inv-c{text-align:center}
.inv-paper .inv-b{font-weight:700}
.inv-paper .inv-up{text-transform:uppercase}
.inv-paper .inv-lines{white-space:pre-line}

.inv-thermal{width:80mm;padding:3mm max(2mm, calc((80mm - ${THERMAL_LINE_CHARS}ch) / 2)) 6mm;font-family:Consolas,'Lucida Console','DejaVu Sans Mono',ui-monospace,Menlo,'Courier New',monospace;font-size:8pt}
.inv-thermal .inv-center{text-align:center}
.inv-thermal .inv-shop{font-size:12pt;font-weight:700;line-height:1.15}
.inv-thermal .inv-title{font-size:10pt;font-weight:700;letter-spacing:.1em;text-align:center}
.inv-thermal .inv-rule{border-top:1px dashed #000;margin:1.2mm 0}
.inv-thermal .inv-rule2{border-top:3px double #000;margin:1.2mm 0}
.inv-thermal .inv-pre{white-space:pre;overflow:hidden}
.inv-thermal .inv-kv{display:flex;justify-content:space-between;gap:2mm}
.inv-thermal .inv-kv>:last-child{text-align:right;white-space:nowrap}
.inv-thermal .inv-item{padding:.5mm 0;break-inside:avoid}
.inv-thermal .inv-net{font-size:13pt;font-weight:700;line-height:1.2}
.inv-thermal .inv-sum th{font-weight:700;border-bottom:1px dashed #000}
.inv-thermal .inv-sum th,.inv-thermal .inv-sum td{padding:.2mm 0}
.inv-thermal .inv-sum th+th,.inv-thermal .inv-sum td+td{padding-left:1.5mm}
.inv-thermal .inv-sum .inv-total td{border-top:1px dashed #000;font-weight:700}

.inv-sheet{font-family:Arial,Helvetica,'Liberation Sans',sans-serif;border:1px solid #000;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.inv-a4{width:194mm;font-size:8pt}
.inv-a4 .inv-items{font-size:7.5pt}
.inv-a5{width:136mm;font-size:6.6pt}
.inv-sheet .inv-box{border-bottom:1px solid #000}
.inv-sheet .inv-split{display:flex}
.inv-sheet .inv-split>*{flex:1 1 0;min-width:0;padding:1.4mm 2mm}
.inv-sheet .inv-split>*+*{border-left:1px solid #000}
.inv-sheet .inv-tag{padding:1mm 2mm;text-align:center;font-weight:700}
.inv-sheet .inv-shop{font-size:1.9em;font-weight:700;line-height:1.1;margin-bottom:.6mm}
.inv-sheet .inv-title{font-size:1.45em;font-weight:700;letter-spacing:.08em;text-align:center;padding-bottom:1mm;margin-bottom:1mm;border-bottom:1px solid #000}
.inv-sheet .inv-label{font-weight:700;font-size:.85em;text-transform:uppercase;letter-spacing:.04em}
.inv-sheet .inv-meta td{padding:.25mm 0}
.inv-sheet .inv-meta td:first-child{white-space:nowrap;padding-right:2mm}
.inv-sheet .inv-meta td:last-child{font-weight:700;text-align:right}
.inv-items{table-layout:fixed}
.inv-items th,.inv-items td{padding:.6mm .7mm;border-left:1px solid #000;overflow-wrap:anywhere}
.inv-items th:first-child,.inv-items td:first-child{border-left:0}
.inv-items thead{display:table-header-group}
.inv-items thead th{font-weight:700;vertical-align:bottom;border-bottom:1px solid #000;white-space:normal}
.inv-items tbody tr{break-inside:avoid}
.inv-items .inv-sub{font-size:.88em}
.inv-items .inv-total td{border-top:1px solid #000;font-weight:700}
.inv-foot{break-inside:avoid;border-top:1px solid #000}
.inv-summ th,.inv-summ td{padding:.4mm .8mm;border:1px solid #000}
.inv-summ th{font-weight:700}
.inv-summ .inv-total td{font-weight:700}
.inv-caption{font-weight:700;font-size:.85em;text-transform:uppercase;letter-spacing:.04em;margin-bottom:.6mm}
.inv-totals td{padding:.3mm 0}
.inv-totals .inv-net td{border-top:1px solid #000;border-bottom:1px solid #000;font-size:1.3em;font-weight:700;padding:.9mm 0}
.inv-upi{display:flex;flex-direction:column;align-items:center;text-align:center;line-height:1.25}
.inv-upi svg{display:block}
.inv-upi-cap{font-weight:700;letter-spacing:.02em}
.inv-sign{display:flex;flex-direction:column;justify-content:space-between;align-items:flex-end;min-height:17mm;text-align:right}

.inv-retail .inv-shop{font-family:'Times New Roman',Times,serif;font-size:1.75em}
.inv-retail .inv-head-right{font-weight:700;font-size:1.05em;line-height:1.45}
.inv-retail .inv-title{font-size:1.6em;letter-spacing:.02em;border:0;margin:0;padding:1.5mm 0}
.inv-retail .inv-items thead th{background:#dff3f7}
.inv-retail .inv-items tbody td{border-bottom:0}
.inv-retail .inv-items .inv-fill td{height:5mm}
.inv-retail .inv-gstline{font-size:.95em}
.inv-retail .inv-grand td{font-weight:700;font-size:1.15em;border-top:1px solid #000;padding-top:.8mm}
.inv-retail .inv-terms-title{font-weight:700;text-decoration:underline;margin-bottom:.6mm}

.inv-modern{font-family:Arial,Helvetica,'Liberation Sans',sans-serif;padding:0 1mm}
.inv-modern .inv-shop{font-size:2em;font-weight:700;line-height:1.1;color:var(--inv-brand)}
.inv-modern .inv-muted{color:#4b5563}
.inv-modern .inv-big-title{font-size:2em;font-weight:700;text-align:right;line-height:1.1;margin-bottom:2mm}
.inv-modern .inv-meta td{padding:.35mm 0}
.inv-modern .inv-meta td:first-child{color:#4b5563;padding-right:4mm}
.inv-modern .inv-meta td:last-child{font-weight:700;text-align:right}
.inv-modern .inv-brand-rule{border-top:2px solid var(--inv-brand);margin:3mm 0}
.inv-modern .inv-panels{display:flex;gap:4mm;margin-bottom:4mm}
.inv-modern .inv-panel{flex:1 1 0;background:#f3f6f9;border-left:3px solid var(--inv-brand);border-radius:1.5mm;padding:2.5mm 3mm;min-height:15mm}
.inv-modern .inv-panel-label{color:var(--inv-brand);font-weight:700;font-size:.85em;text-transform:uppercase;letter-spacing:.03em;margin-bottom:.8mm}
.inv-modern .inv-mitems{table-layout:fixed}
.inv-modern .inv-mitems th{background:var(--inv-tint);font-weight:700;padding:1.6mm 1.2mm;border-bottom:1px solid var(--inv-brand)}
.inv-modern .inv-mitems td{padding:1.6mm 1.2mm;vertical-align:top}
.inv-modern .inv-mitems tbody tr:nth-child(even) td{background:#f8fafc}
.inv-modern .inv-mitems tbody tr:last-child td{border-bottom:1px solid var(--inv-brand)}
.inv-modern .inv-sub{font-size:.85em;color:#4b5563}
.inv-modern .inv-cap{color:var(--inv-brand);font-weight:700;font-size:.85em;text-transform:uppercase;letter-spacing:.03em;margin:3mm 0 1mm}
.inv-modern .inv-msumm th{background:var(--inv-tint);font-weight:700;padding:1mm 1.2mm}
.inv-modern .inv-msumm td{padding:1mm 1.2mm;border-bottom:1px solid #d1d5db}
.inv-modern .inv-mtotals td{padding:.8mm 0;color:#374151}
.inv-modern .inv-total-box{display:flex;justify-content:space-between;align-items:center;background:var(--inv-tint);border-left:3px solid var(--inv-brand);padding:2.5mm 3mm;margin:2mm 0;font-weight:700}
.inv-modern .inv-total-box>:last-child{font-size:1.5em}
.inv-modern .inv-sigline{border-top:1px solid #111827;width:52mm;margin:12mm 0 1mm auto}
.inv-modern .inv-footline{display:flex;justify-content:space-between;border-top:1px solid #d1d5db;margin-top:6mm;padding-top:1.5mm;color:#4b5563;font-size:.85em}
`;

export function InvoiceStyles() {
  return (
    <style href="klinivate-invoice-print" precedence="default">
      {INVOICE_CSS}
    </style>
  );
}

/** "11:42 AM" on the counter's clock, or null when the bill carries no time. */
export function timeOfDay(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date
    .toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
    .toUpperCase();
}

export const signedMoney = (value: number) =>
  `${value > 0 ? '+' : value < 0 ? '-' : ''}${money(Math.abs(value))}`;

export const clean = (value: string | null | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/**
 * The bill, for one paper size.
 *
 * The same component draws the preview in the print window and the copy the
 * printer gets, so what the operator checks is what comes out.
 */
export default function InvoicePrint({
  model,
  format,
  template = 'classic',
  showHsnSummary = true,
  text = {},
  tender = null,
  paperRef,
  cancelled = null,
}: InvoicePrintProps) {
  const paper =
    format === 'THERMAL_80' ? (
        <ThermalReceipt model={model} text={text} tender={tender} paperRef={paperRef} />
      ) : template === 'retail' ? (
        <RetailInvoice model={model} format={format} text={text} paperRef={paperRef} />
      ) : template === 'modern' ? (
        <ModernInvoice model={model} format={format} showHsnSummary={showHsnSummary} text={text} paperRef={paperRef} />
      ) : (
        <SheetInvoice model={model} format={format} showHsnSummary={showHsnSummary} text={text} paperRef={paperRef} />
      );
  return (
    <>
      <InvoiceStyles />
      {cancelled ? (
        <div style={{ position: 'relative' }}>
          {paper}
          <CancelledStamp at={cancelled.at} reason={cancelled.reason} />
        </div>
      ) : (
        paper
      )}
    </>
  );
}

/**
 * Across a cancelled bill: the word, large and faint so the bill stays
 * readable, with when and why in small type under it. Nothing sits on top of
 * the bill's own lines (a banner at the top covered the clinic's name).
 * Inline colours, so it prints the same with or without the app's theme.
 */
function CancelledStamp({ at, reason }: { at: string; reason: string | null }) {
  const when = new Date(at);
  const date = Number.isNaN(when.getTime())
    ? ''
    : when.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const detail = [date ? `on ${date}` : '', reason ?? ''].filter(Boolean).join(' — ');
  return (
    <div
      aria-label="This bill is cancelled"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden' }}
    >
      <div
        style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%) rotate(-30deg)',
          textAlign: 'center',
          color: 'rgba(185, 28, 28, 0.3)',
          border: '4px solid rgba(185, 28, 28, 0.25)',
          padding: '4px 14px',
          whiteSpace: 'nowrap',
        }}
      >
        <div style={{ fontSize: '42px', fontWeight: 900, letterSpacing: '6px', lineHeight: 1.1 }}>CANCELLED</div>
        {detail && (
          <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.5px', color: 'rgba(185, 28, 28, 0.6)' }}>
            {detail.length > 60 ? `${detail.slice(0, 57)}…` : detail}
          </div>
        )}
      </div>
    </div>
  );
}

/** "(A unit of …)": the registered company behind a trade name. */
export function unitOf(legalName: string | null): string | null {
  return legalName ? `(A unit of ${legalName})` : null;
}

/** "Ph 9350303663 · pharmacy@twacha.in" */
export function contactLine(seller: InvoicePrintModel['seller']): string | null {
  return [seller.phone ? `Ph: ${seller.phone}` : null, seller.email ? `E-mail: ${seller.email}` : null]
    .filter(Boolean)
    .join('   ') || null;
}

// ---------------------------------------------------------------- 80 mm roll

/**
 * "Scan to pay": the seller's UPI ID as a QR, with the ID and the balance due
 * beside it so it can be typed when a phone will not scan. Nothing when the
 * branch has no UPI ID.
 */
function UpiQr({ model, sizeMm }: { model: InvoicePrintModel; sizeMm: number }) {
  const uri = upiPayUri(model);
  if (!uri) return null;
  const { size, path } = qrSvgPath(uri);
  return (
    <div className="inv-upi">
      <div className="inv-upi-cap">Scan to pay</div>
      <svg
        viewBox={`0 0 ${size} ${size}`}
        style={{ width: `${sizeMm}mm`, height: `${sizeMm}mm` }}
        shapeRendering="crispEdges"
        role="img"
        aria-label={`UPI QR for ${model.seller.upiId}`}
      >
        <rect width={size} height={size} fill="#fff" />
        <path d={path} fill="#000" />
      </svg>
      <div>UPI: {model.seller.upiId}</div>
      {model.payment.due > 0 && <div className="inv-b">Pay {money(model.payment.due)}</div>}
    </div>
  );
}

export function Rule({ double = false }: { double?: boolean }) {
  return <div className={double ? 'inv-rule2' : 'inv-rule'} />;
}

const paymentSummary = (model: InvoicePrintModel) => paymentSummaryOf(model, money);

export function KeyValue({ label, value, className }: { label: React.ReactNode; value: React.ReactNode; className?: string }) {
  return (
    <div className={`inv-kv${className ? ` ${className}` : ''}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

function ThermalReceipt({
  model,
  text,
  tender,
  paperRef,
}: {
  model: InvoicePrintModel;
  text: InvoiceReceiptText;
  tender: InvoiceTender | null;
  paperRef?: React.Ref<HTMLDivElement>;
}) {
  const { seller, buyer, totals } = model;
  const tax = clean(text.taxLabel) ?? 'GST';
  const time = timeOfDay(model.issuedAt);
  const addedTax = taxAddedOnTop(model);
  // One indent for every item, wide enough for the longest serial, so the
  // detail lines of item 9 and item 10 start in the same column.
  const indent = Math.max(3, String(Math.max(0, ...model.lines.map((line) => line.serial))).length + 2);
  const inner = THERMAL_LINE_CHARS - indent;
  const pad = ' '.repeat(indent);
  const columnHead = [
    `${'#'.padEnd(indent)}Item (Pack)`,
    `${pad}HSN  Batch  Exp`,
    ...spreadLine(`Qty x Rate  Disc  ${tax}%`, 'Amount', inner).map((value) => `${pad}${value}`),
  ];

  return (
    <div ref={paperRef} className="inv-paper inv-thermal" data-format="THERMAL_80">
      <div className="inv-center inv-shop">{seller.name}</div>
      {seller.legalName && <div className="inv-center">{unitOf(seller.legalName)}</div>}
      {seller.address && <div className="inv-center">{seller.address}</div>}
      {seller.phone && <div className="inv-center">Ph: {seller.phone}</div>}
      {seller.email && <div className="inv-center">{seller.email}</div>}
      {seller.gstin && <div className="inv-center">GSTIN: {seller.gstin}</div>}
      {seller.drugLicences.length > 0 && (
        <div className="inv-center">D.L. No: {seller.drugLicences.join(', ')}</div>
      )}
      {seller.cin && <div className="inv-center">CIN: {seller.cin}</div>}

      <Rule double />
      <div className="inv-title">{invoiceTitle(model)}</div>
      <Rule />
      <KeyValue label="Bill No:" value={<span className="inv-b">{model.reference}</span>} />
      <KeyValue label={`Date: ${model.invoiceDate ?? '—'}`} value={time ? `Time: ${time}` : ''} />
      <div>
        Name: <span className="inv-b inv-up">{buyer.name}</span>
      </div>
      {(buyer.mobile || buyer.patientNumber) && (
        <KeyValue
          label={buyer.mobile ? `Mobile: ${buyer.mobile}` : ''}
          value={buyer.patientNumber ? `Pt No: ${buyer.patientNumber}` : ''}
        />
      )}
      {buyer.gstin && <div>GSTIN: {buyer.gstin}</div>}
      {model.doctor && <div>Doctor: {model.doctor}</div>}
      {model.remark && <div>Remark: {model.remark}</div>}

      <Rule />
      {columnHead.map((value) => (
        <div key={value} className="inv-pre inv-b">
          {value}
        </div>
      ))}
      <Rule />
      {model.lines.map((line) => {
        const item = thermalItemLines(line, { indent });
        return (
          <div key={`${line.serial}-${line.name}`} className="inv-item">
            {item.title.map((value, index) => (
              <div key={`t${index}`} className="inv-pre inv-b">
                {value}
              </div>
            ))}
            {item.detail.map((value, index) => (
              <div key={`d${index}`} className="inv-pre">
                {value}
              </div>
            ))}
            {item.figures.map((value, index) => (
              <div key={`f${index}`} className="inv-pre">
                {value}
              </div>
            ))}
          </div>
        );
      })}

      {model.gstSummary.length > 0 && (
        <>
          <Rule />
          <div className="inv-b">{tax} SUMMARY</div>
          <TaxSummaryTable
            className="inv-sum"
            rows={model.gstSummary}
            isInterState={model.isInterState}
            taxLabel={tax}
          />
        </>
      )}

      <Rule />
      <KeyValue label={`Items: ${totals.itemCount}`} value={totalQtyText(totals) ? `Qty: ${totalQtyText(totals)}` : ''} />
      <KeyValue label="Gross amount" value={money(totals.gross)} />
      {totals.discount !== 0 && <KeyValue label="Less discount" value={`-${money(totals.discount)}`} />}
      {/* GST added on top is a step in the sum; GST inside the price is not,
          and is stated in the GST summary above instead. */}
      {addedTax && (
        <>
          <KeyValue label="Taxable value" value={money(totals.taxable)} />
          {model.isInterState ? (
            <KeyValue label="IGST" value={money(totals.igst)} />
          ) : (
            <>
              <KeyValue label="CGST" value={money(totals.cgst)} />
              <KeyValue label="SGST" value={money(totals.sgst)} />
            </>
          )}
          {totals.cess !== 0 && <KeyValue label="Cess" value={money(totals.cess)} />}
        </>
      )}
      {totals.roundOff !== 0 && <KeyValue label="Round off" value={signedMoney(totals.roundOff)} />}
      {totals.delivery !== 0 && (
        <KeyValue
          label={totals.deliveryGst > 0 ? 'Delivery charge (incl. GST)' : 'Delivery charge'}
          value={money(totals.delivery)}
        />
      )}
      {totals.deliveryGst > 0 && (
        <KeyValue label={`of which GST @${totals.deliveryGstPercent}% (SAC 9968)`} value={money(totals.deliveryGst)} />
      )}
      <Rule double />
      <KeyValue className="inv-net" label="NET PAYABLE" value={money(totals.net)} />
      <Rule double />
      {/* Paid several ways: each method on its own line, so the drawer and
          the customer both see what went where. */}
      {paymentRows(model).map((row) => (
        <KeyValue key={row.label} label={row.label} value={money(row.amount)} />
      ))}
      {/* Only when change was given: on an exact tender it would repeat "Paid". */}
      {tender && tender.change > 0 && (
        <>
          <KeyValue label="Tendered" value={money(tender.tendered)} />
          <KeyValue label="Change returned" value={money(tender.change)} />
        </>
      )}
      {tender?.summary && <div>Tender: {tender.summary}</div>}
      {model.payment.due > 0 && (
        <KeyValue className="inv-b" label="Balance due" value={money(model.payment.due)} />
      )}

      <Rule />
      <div>{model.amountInWords}</div>
      {upiPayUri(model) && (
        <div style={{ margin: '1.5mm 0' }}>
          <UpiQr model={model} sizeMm={26} />
        </div>
      )}
      <Rule />
      <div className="inv-b">Terms &amp; conditions</div>
      <div className="inv-lines">{termsText(model, text)}</div>
      {model.isAdjusted && (
        <div className="inv-center">This bill has been adjusted since it was issued.</div>
      )}
      <div className="inv-center inv-b" style={{ marginTop: '1.5mm' }}>
        E.&amp;O.E.
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- A5 / A4 sheet

function cell(line: InvoicePrintLine, key: InvoiceColumnKey): React.ReactNode {
  switch (key) {
    case 'serial':
      return line.serial;
    case 'product':
      return line.name;
    case 'pack':
      return line.packSize ?? '';
    case 'hsn':
      return line.hsnCode ?? '—';
    case 'batch':
      return line.batchNo ?? '—';
    case 'expiry':
      return line.expiry ?? '—';
    case 'batchExpiry':
      return (
        <>
          {line.batchNo ?? '—'}
          <br />
          <span className="inv-sub">{line.expiry ?? '—'}</span>
        </>
      );
    case 'qty':
      return qtyText(line.qty);
    case 'mrp':
      return line.mrp > 0 ? plain2(line.mrp) : '';
    case 'rate':
      return plain2(line.rate);
    case 'discount':
      return plain2(line.discount);
    case 'taxable':
      return plain2(line.taxable);
    case 'gstPercent':
      return rateText(line.gstPercent);
    case 'cgst':
      return plain2(line.cgst);
    case 'sgst':
      return plain2(line.sgst);
    case 'igst':
      return plain2(line.igst);
    case 'gstAmount':
      return plain2(line.cgst + line.sgst + line.igst);
    case 'gross':
      return plain2(line.rate * line.qty);
    case 'discountPercent':
      return line.rate * line.qty > 0 ? plain2((line.discount / (line.rate * line.qty)) * 100) : '0.00';
    case 'item':
      return (
        <>
          <span className="inv-b">{line.name}</span>
          <div className="inv-sub">
            {[
              line.hsnCode ? `HSN ${line.hsnCode}` : null,
              line.packSize ? `Pack ${line.packSize}` : null,
              line.mrp > 0 ? `MRP ${plain2(line.mrp)}` : null,
              // The Qty column has the count; only packs add to it.
              packQtyText(line) ? `Qty ${packQtyText(line)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </>
      );
    case 'amount':
      return plain2(line.amount);
  }
}

/**
 * The line under a product name: the pack on A5 (which has no Pack column) and,
 * for a quantity kept in packs, the strips and tablets ("Qty: 2 strips + 5
 * tablets") the bare count in the Qty column cannot show. A plain "Qty: 15
 * pieces" repeated that column's figure and read as the quantity twice (QA P5).
 */
function productSub(line: InvoicePrintLine, compact: boolean): string | null {
  const packs = packQtyText(line);
  return (
    [
      compact && line.packSize ? `Pack: ${line.packSize}` : null,
      packs ? `Qty: ${packs}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || null
  );
}

/**
 * The item table's closing row: count, units and the lines' own total.
 *
 * The Qty column (6-9 mm) holds a bare number only, and is the one place the
 * total quantity prints: "Total (3 items · 36 pieces)" beside it said it twice
 * (QA P5). Lines in different units print no quantity total at all.
 *
 * Tax totals are left to the GST summary and the totals box below. Summed
 * here they run to five digits on a long bill, which no 11 mm column holds.
 */
function totalCell(model: InvoicePrintModel, key: InvoiceColumnKey): React.ReactNode {
  switch (key) {
    case 'product':
      return `Total (${model.totals.itemCount} item${model.totals.itemCount === 1 ? '' : 's'})`;
    case 'qty':
      return model.totals.unitsMixed ? '' : qtyText(model.totals.unitCount);
    case 'amount':
      return plain2(model.lines.reduce((total, line) => total + line.amount, 0));
    default:
      return '';
  }
}

const alignClass = (align: 'left' | 'right' | 'center') =>
  align === 'right' ? 'inv-r' : align === 'center' ? 'inv-c' : undefined;

export function TaxSummaryTable({
  rows,
  isInterState,
  taxLabel,
  className = 'inv-summ',
}: {
  rows: TaxSummaryRow[];
  isInterState: boolean;
  taxLabel: string;
  className?: string;
}) {
  const total = summaryTotal(rows);
  const hasCess = rows.some((row) => row.cess !== 0);
  return (
    <table className={className}>
      <thead>
        <tr>
          <th>Rate</th>
          <th className="inv-r">Taxable</th>
          {isInterState ? (
            <th className="inv-r">IGST</th>
          ) : (
            <>
              <th className="inv-r">CGST</th>
              <th className="inv-r">SGST</th>
            </>
          )}
          {hasCess && <th className="inv-r">Cess</th>}
          <th className="inv-r">Total {taxLabel}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.ratePercent}>
            <td>{rateText(row.ratePercent)}%</td>
            <td className="inv-r">{fixed2(row.taxable)}</td>
            {isInterState ? (
              <td className="inv-r">{fixed2(row.igst)}</td>
            ) : (
              <>
                <td className="inv-r">{fixed2(row.cgst)}</td>
                <td className="inv-r">{fixed2(row.sgst)}</td>
              </>
            )}
            {hasCess && <td className="inv-r">{fixed2(row.cess)}</td>}
            <td className="inv-r">{fixed2(row.totalTax)}</td>
          </tr>
        ))}
        {rows.length > 1 && (
          <tr className="inv-total">
            <td>Total</td>
            <td className="inv-r">{fixed2(total.taxable)}</td>
            {isInterState ? (
              <td className="inv-r">{fixed2(total.igst)}</td>
            ) : (
              <>
                <td className="inv-r">{fixed2(total.cgst)}</td>
                <td className="inv-r">{fixed2(total.sgst)}</td>
              </>
            )}
            {hasCess && <td className="inv-r">{fixed2(total.cess)}</td>}
            <td className="inv-r">{fixed2(total.totalTax)}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/**
 * HSN-wise tax. On A5 the CGST/SGST split is left to the GST summary beside
 * it - repeating it here would not fit 64 mm at a readable size.
 */
export function HsnSummaryTable({
  rows,
  isInterState,
  compact,
  className = 'inv-summ',
}: {
  rows: HsnSummaryRow[];
  isInterState: boolean;
  compact: boolean;
  className?: string;
}) {
  const total = summaryTotal(rows);
  const split = !compact;
  return (
    <table className={className}>
      <thead>
        <tr>
          <th>HSN</th>
          <th className="inv-r">Rate</th>
          <th className="inv-r">Qty</th>
          <th className="inv-r">Taxable</th>
          {split &&
            (isInterState ? (
              <th className="inv-r">IGST</th>
            ) : (
              <>
                <th className="inv-r">CGST</th>
                <th className="inv-r">SGST</th>
              </>
            ))}
          <th className="inv-r">Tax</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.hsnCode ?? '-'}|${row.ratePercent}`}>
            <td>{row.hsnCode ?? '—'}</td>
            <td className="inv-r">{rateText(row.ratePercent)}%</td>
            <td className="inv-r">{qtyText(row.qty)}</td>
            <td className="inv-r">{fixed2(row.taxable)}</td>
            {split &&
              (isInterState ? (
                <td className="inv-r">{fixed2(row.igst)}</td>
              ) : (
                <>
                  <td className="inv-r">{fixed2(row.cgst)}</td>
                  <td className="inv-r">{fixed2(row.sgst)}</td>
                </>
              ))}
            <td className="inv-r">{fixed2(row.totalTax)}</td>
          </tr>
        ))}
        {rows.length > 1 && (
          <tr className="inv-total">
            <td colSpan={3}>Total</td>
            <td className="inv-r">{fixed2(total.taxable)}</td>
            {split &&
              (isInterState ? (
                <td className="inv-r">{fixed2(total.igst)}</td>
              ) : (
                <>
                  <td className="inv-r">{fixed2(total.cgst)}</td>
                  <td className="inv-r">{fixed2(total.sgst)}</td>
                </>
              ))}
            <td className="inv-r">{fixed2(total.totalTax)}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

export function TotalRow({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <tr className={className}>
      <td>{label}</td>
      <td className="inv-r">{value}</td>
    </tr>
  );
}

function SheetInvoice({
  model,
  format,
  showHsnSummary,
  text,
  paperRef,
}: {
  model: InvoicePrintModel;
  format: PageFormat;
  showHsnSummary: boolean;
  text: InvoiceReceiptText;
  paperRef?: React.Ref<HTMLDivElement>;
}) {
  const { seller, buyer, totals } = model;
  const tax = clean(text.taxLabel) ?? 'GST';
  const time = timeOfDay(model.issuedAt);
  const compact = format === 'A5';
  const addedTax = taxAddedOnTop(model);
  const columns = invoiceColumns(format, {
    isInterState: model.isInterState,
    taxLabel: tax,
    showRate: showsRateColumn(model.lines),
  });
  const tableWidth = columns.reduce((total, column) => total + column.widthMm, 0);

  const meta: Array<[string, string]> = [
    ['Invoice No', model.reference],
    ['Date', [model.invoiceDate ?? '—', time].filter(Boolean).join('  ')],
    ...(model.placeOfSupply ? ([['Place of supply', model.placeOfSupply]] as Array<[string, string]>) : []),
    ...(model.payment.method
      ? ([['Payment', [paymentSummary(model), model.payment.status].filter(Boolean).join(' · ')]] as Array<
          [string, string]
        >)
      : []),
  ];

  return (
    <div ref={paperRef} className={`inv-paper inv-sheet inv-${format.toLowerCase()}`} data-format={format}>
      <div className="inv-box inv-split">
        <div>
          <div className="inv-shop">{seller.name}</div>
          {seller.legalName && <div>{unitOf(seller.legalName)}</div>}
          {seller.address && <div>{seller.address}</div>}
          {contactLine(seller) && <div>{contactLine(seller)}</div>}
          {(seller.gstin || seller.state) && (
            <div>
              {seller.gstin && (
                <>
                  GSTIN: <span className="inv-b">{seller.gstin}</span>
                </>
              )}
              {seller.gstin && seller.state ? '   ' : ''}
              {seller.state && <>State: {seller.state}</>}
            </div>
          )}
          {seller.drugLicences.length > 0 && <div>D.L. No: {seller.drugLicences.join(', ')}</div>}
          {seller.cin && <div>CIN: {seller.cin}</div>}
        </div>
        <div style={{ flex: `0 0 ${compact ? 44 : 38}%` }}>
          <div className="inv-title">{invoiceTitle(model)}</div>
          <table className="inv-meta">
            <tbody>
              {meta.map(([label, value]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="inv-box inv-split">
        <div>
          <div className="inv-label">Patient / Customer</div>
          <div className="inv-b inv-up">{buyer.name}</div>
          {(buyer.mobile || buyer.patientNumber) && (
            <div>
              {[buyer.mobile ? `Mobile: ${buyer.mobile}` : null, buyer.patientNumber ? `Patient No: ${buyer.patientNumber}` : null]
                .filter(Boolean)
                .join('   ')}
            </div>
          )}
          {buyer.gstin && <div>GSTIN: {buyer.gstin}</div>}
          {model.remark && <div>Remark: {model.remark}</div>}
        </div>
        <div>
          <div className="inv-label">Prescribed by</div>
          <div className="inv-b">{model.doctor ?? '—'}</div>
          {model.pharmacist && <div>Pharmacist: {model.pharmacist}</div>}
          {model.counterName && <div>Pharmacy: {model.counterName}</div>}
        </div>
      </div>

      <table className="inv-items">
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} style={{ width: `${(column.widthMm / tableWidth) * 100}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} className={alignClass(column.align)}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {model.lines.map((line) => (
            <tr key={`${line.serial}-${line.name}`}>
              {columns.map((column) => (
                <td key={column.key} className={alignClass(column.align)}>
                  {cell(line, column.key)}
                  {column.key === 'product' && productSub(line, compact) && (
                    <div className="inv-sub">{productSub(line, compact)}</div>
                  )}
                </td>
              ))}
            </tr>
          ))}
          <tr className="inv-total">
            {columns.map((column) => (
              <td key={column.key} className={alignClass(column.align)}>
                {totalCell(model, column.key)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>

      <div className="inv-foot">
        <div className="inv-box inv-split">
          <div>
            <div className="inv-caption">{tax} summary</div>
            <TaxSummaryTable rows={model.gstSummary} isInterState={model.isInterState} taxLabel={tax} />
          </div>
          {showHsnSummary && (
            <div>
              <div className="inv-caption">HSN summary</div>
              <HsnSummaryTable rows={model.hsnSummary} isInterState={model.isInterState} compact={compact} />
            </div>
          )}
        </div>

        <div className="inv-box inv-split">
          <div>
            <div className="inv-caption">Amount in words</div>
            <div className="inv-b">{model.amountInWords}</div>
            <div className="inv-caption" style={{ marginTop: '2mm' }}>
              Terms &amp; conditions
            </div>
            <div className="inv-lines">{termsText(model, text)}</div>
            {model.isAdjusted && <div style={{ marginTop: '1mm' }}>This bill has been adjusted since it was issued.</div>}
          </div>
          <div style={{ flex: `0 0 ${compact ? 42 : 36}%` }}>
            <table className="inv-totals">
              <tbody>
                <TotalRow label="Gross amount" value={money(totals.gross)} />
                {totals.discount !== 0 && <TotalRow label="Less discount" value={`-${money(totals.discount)}`} />}
                {/* GST added on top is a step in the sum; GST inside the price
                    is not, and is stated in the GST and HSN summaries. */}
                {addedTax && (
                  <>
                    <TotalRow label="Taxable value" value={money(totals.taxable)} />
                    {model.isInterState ? (
                      <TotalRow label="IGST" value={money(totals.igst)} />
                    ) : (
                      <>
                        <TotalRow label="CGST" value={money(totals.cgst)} />
                        <TotalRow label="SGST" value={money(totals.sgst)} />
                      </>
                    )}
                    {totals.cess !== 0 && <TotalRow label="Cess" value={money(totals.cess)} />}
                  </>
                )}
                {totals.roundOff !== 0 && <TotalRow label="Round off" value={signedMoney(totals.roundOff)} />}
                {totals.delivery !== 0 && (
                  <TotalRow
                    label={totals.deliveryGst > 0 ? 'Delivery charge (incl. GST)' : 'Delivery charge'}
                    value={money(totals.delivery)}
                  />
                )}
                {totals.deliveryGst > 0 && (
                  <TotalRow
                    label={`of which GST @${totals.deliveryGstPercent}% (SAC 9968)`}
                    value={money(totals.deliveryGst)}
                  />
                )}
                <TotalRow className="inv-net" label="NET PAYABLE" value={money(totals.net)} />
                {paymentRows(model).map((row) => (
                  <TotalRow key={row.label} label={row.label} value={money(row.amount)} />
                ))}
                {model.payment.due > 0 && (
                  <TotalRow className="inv-b" label="Balance due" value={money(model.payment.due)} />
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="inv-split">
          <div>
            <div className="inv-b">E.&amp;O.E.</div>
            <div>This is a computer-generated invoice.</div>
          </div>
          <UpiQr model={model} sizeMm={compact ? 18 : 22} />
          <div className="inv-sign">
            <div className="inv-b">For {seller.name}</div>
            <div>Authorised Signatory</div>
          </div>
        </div>
      </div>
    </div>
  );
}


// ---------------------------------------------------------------- Retail template

/**
 * The layout most chemists' software prints: the shop's header beside the
 * bill's particulars, an item table with the amount before discount, the
 * discount percentage and the net, and a one-line GST statement in place of
 * the summary tables.
 */
function RetailInvoice({
  model,
  format,
  text,
  paperRef,
}: {
  model: InvoicePrintModel;
  format: PageFormat;
  text: InvoiceReceiptText;
  paperRef?: React.Ref<HTMLDivElement>;
}) {
  const { seller, buyer, totals } = model;
  const tax = clean(text.taxLabel) ?? 'GST';
  const compact = format === 'A5';
  const columns = retailColumns(format, { showRate: showsRateColumn(model.lines), taxLabel: tax });
  const tableWidth = columns.reduce((total, column) => total + column.widthMm, 0);
  // The ruled body runs to a fixed depth however few lines the bill has, the
  // way a pre-printed chemist's bill does.
  const fillRows = Math.max(0, (compact ? 6 : 12) - model.lines.length);
  const gstLines = gstStatementLines(model, money);

  return (
    <div ref={paperRef} className={`inv-paper inv-sheet inv-retail inv-${format.toLowerCase()}`} data-format={format}>
      <div className="inv-box inv-split">
        <div>
          <div className="inv-shop">{seller.name}</div>
          {seller.legalName && <div>{unitOf(seller.legalName)}</div>}
          {seller.address && <div>{seller.address}</div>}
          {seller.phone && <div>Phone: {seller.phone}</div>}
          {seller.email && <div>E-Mail: {seller.email}</div>}
        </div>
        <div className="inv-head-right" style={{ flex: `0 0 ${compact ? 46 : 42}%` }}>
          <div>Date: {model.invoiceDate ?? '—'}</div>
          <div>Invoice No.: {model.reference}</div>
          <div>Patient Name: <span className="inv-up">{buyer.name}</span></div>
          {buyer.mobile && <div>Mobile: {buyer.mobile}</div>}
          <div>Prescribed By: <span className="inv-up">{model.doctor ?? '—'}</span></div>
          {model.remark && <div>Remark: {model.remark}</div>}
        </div>
      </div>

      <div className="inv-box inv-split">
        <div>
          {seller.gstin && <div>GSTIN: {seller.gstin}</div>}
          {seller.drugLicences.length > 0 && <div>D.L.No.: {seller.drugLicences.join(' / ')}</div>}
          {seller.cin && <div>CIN: {seller.cin}</div>}
          {model.placeOfSupply && <div>Place of supply: {model.placeOfSupply}</div>}
        </div>
        <div style={{ flex: `0 0 ${compact ? 46 : 42}%`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="inv-title">{invoiceTitle(model)}</div>
        </div>
      </div>

      <table className="inv-items">
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} style={{ width: `${(column.widthMm / tableWidth) * 100}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} className={alignClass(column.align)}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {model.lines.map((line) => (
            <tr key={`${line.serial}-${line.name}`}>
              {columns.map((column) => (
                <td key={column.key} className={alignClass(column.align)}>
                  {column.key === 'serial' ? `${line.serial}.` : cell(line, column.key)}
                  {column.key === 'product' && productSub(line, compact) && (
                    <div className="inv-sub">{productSub(line, compact)}</div>
                  )}
                </td>
              ))}
            </tr>
          ))}
          {Array.from({ length: fillRows }, (_, index) => (
            <tr key={`fill-${index}`} className="inv-fill">
              {columns.map((column) => (
                <td key={column.key} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="inv-foot">
        <div className="inv-box inv-split">
          <div className="inv-gstline">
            {gstLines.length > 0 ? gstLines.map((value) => <div key={value}>{value}</div>) : <div>No {tax} on this bill.</div>}
          </div>
          <div style={{ flex: `0 0 ${compact ? 42 : 36}%` }}>
            <table className="inv-totals">
              <tbody>
                <TotalRow label="Gross total" value={money(totals.gross)} />
                {totals.discount !== 0 && <TotalRow label="Discount" value={money(totals.discount)} />}
                {taxAddedOnTop(model) && <TotalRow label={`${tax} added`} value={money(totals.totalTax)} />}
                {totals.roundOff !== 0 && <TotalRow label="Round off" value={signedMoney(totals.roundOff)} />}
                {totals.delivery !== 0 && <TotalRow label="Delivery charge" value={money(totals.delivery)} />}
                <TotalRow className="inv-grand" label="GRAND TOTAL" value={money(totals.net)} />
                {paymentRows(model).map((row) => (
                  <TotalRow key={row.label} label={row.label} value={money(row.amount)} />
                ))}
                {model.payment.due > 0 && <TotalRow className="inv-b" label="Balance due" value={money(model.payment.due)} />}
              </tbody>
            </table>
          </div>
        </div>
        <div className="inv-box inv-split">
          <div>
            <div className="inv-terms-title">Terms &amp; Conditions</div>
            <div className="inv-lines">{termsText(model, text)}</div>
            {model.isAdjusted && <div style={{ marginTop: '1mm' }}>This bill has been adjusted since it was issued.</div>}
          </div>
          <UpiQr model={model} sizeMm={compact ? 18 : 22} />
          <div className="inv-sign" style={{ flex: `0 0 ${compact ? 42 : 36}%` }}>
            <div className="inv-b">For {seller.name}</div>
            <div>Authorised Signatory</div>
          </div>
        </div>
        <div style={{ padding: '1.4mm 2mm' }}>{model.amountInWords}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Modern template

/**
 * The branded layout: the clinic's colour on its name, rules and tints, the
 * bill's particulars in panels, and the taxable value and tax split on every
 * line. It was the server's PDF design; drawn here, it prints and downloads
 * from the same component as the other layouts.
 */
function ModernInvoice({
  model,
  format,
  showHsnSummary,
  text,
  paperRef,
}: {
  model: InvoicePrintModel;
  format: PageFormat;
  showHsnSummary: boolean;
  text: InvoiceReceiptText;
  paperRef?: React.Ref<HTMLDivElement>;
}) {
  const { seller, buyer, totals } = model;
  const tax = clean(text.taxLabel) ?? 'GST';
  const time = timeOfDay(model.issuedAt);
  const brand = seller.brandColor ?? '#1d4e89';
  const columns = modernColumns(format, { isInterState: model.isInterState, taxLabel: tax });
  const tableWidth = columns.reduce((total, column) => total + column.widthMm, 0);
  const meta: Array<[string, string]> = [
    ['Invoice No', model.reference],
    ['Date', [model.invoiceDate ?? '—', time].filter(Boolean).join(', ')],
    ...(model.financialYear ? ([['Financial year', model.financialYear]] as Array<[string, string]>) : []),
    ...(model.placeOfSupply ? ([['Place of supply', model.placeOfSupply]] as Array<[string, string]>) : []),
    ...(model.payment.method
      ? ([['Payment', [paymentSummary(model), model.payment.status].filter(Boolean).join(' · ')]] as Array<
          [string, string]
        >)
      : []),
  ];

  return (
    <div
      ref={paperRef}
      className={`inv-paper inv-modern inv-${format.toLowerCase()}`}
      data-format={format}
      style={{ '--inv-brand': brand, '--inv-tint': tintHex(brand, 0.12) } as React.CSSProperties}
    >
      <div className="inv-split" style={{ display: 'flex', gap: '6mm' }}>
        <div style={{ flex: '1 1 0' }}>
          <div className="inv-shop">{seller.name}</div>
          <div className="inv-muted">
            {seller.legalName && <div>{unitOf(seller.legalName)}</div>}
            {seller.address && <div>{seller.address}</div>}
            {contactLine(seller) && <div>{contactLine(seller)}</div>}
            {(seller.gstin || seller.state) && (
              <div>
                {[seller.gstin ? `GSTIN: ${seller.gstin}` : null, seller.state ? `State: ${seller.state}` : null]
                  .filter(Boolean)
                  .join('   ')}
              </div>
            )}
            {seller.drugLicences.length > 0 && <div>D.L. No: {seller.drugLicences.join(', ')}</div>}
            {seller.cin && <div>CIN: {seller.cin}</div>}
          </div>
        </div>
        <div style={{ flex: '0 0 40%' }}>
          <div className="inv-big-title">{invoiceTitle(model)}</div>
          <table className="inv-meta">
            <tbody>
              {meta.map(([label, value]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="inv-brand-rule" />

      <div className="inv-panels">
        <div className="inv-panel">
          <div className="inv-panel-label">Billed to</div>
          <div className="inv-b inv-up" style={{ fontSize: '1.15em' }}>{buyer.name}</div>
          {[buyer.mobile ? `Mobile: ${buyer.mobile}` : null, buyer.patientNumber ? `Patient No: ${buyer.patientNumber}` : null]
            .filter(Boolean)
            .map((value) => (
              <div key={value} className="inv-muted">{value}</div>
            ))}
          {buyer.gstin && <div className="inv-muted">GSTIN: {buyer.gstin}</div>}
          {model.remark && <div className="inv-muted">Remark: {model.remark}</div>}
        </div>
        <div className="inv-panel">
          <div className="inv-panel-label">Dispensed by</div>
          {model.counterName && <div className="inv-muted">Counter: {model.counterName}</div>}
          {model.doctor && <div className="inv-muted">Prescribed by: {model.doctor}</div>}
          {model.pharmacist && <div className="inv-muted">Pharmacist: {model.pharmacist}</div>}
        </div>
      </div>

      <table className="inv-mitems">
        <colgroup>
          {columns.map((column) => (
            <col key={column.key} style={{ width: `${(column.widthMm / tableWidth) * 100}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} className={alignClass(column.align)}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {model.lines.map((line) => (
            <tr key={`${line.serial}-${line.name}`}>
              {columns.map((column) => (
                <td key={column.key} className={alignClass(column.align)}>
                  {column.key === 'gstPercent'
                    ? `${rateText(line.gstPercent)}%`
                    : column.key === 'amount'
                      ? <span className="inv-b">{cell(line, column.key)}</span>
                      : cell(line, column.key)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="inv-split" style={{ display: 'flex', gap: '8mm', marginTop: '2mm', breakInside: 'avoid' }}>
        <div style={{ flex: '1 1 0' }}>
          <div className="inv-cap">Amount in words</div>
          <div className="inv-b" style={{ fontSize: '1.1em' }}>{model.amountInWords}</div>
          {model.gstSummary.length > 0 && (
            <>
              <div className="inv-cap">{tax} breakup</div>
              <TaxSummaryTable rows={model.gstSummary} isInterState={model.isInterState} taxLabel={tax} className="inv-msumm" />
            </>
          )}
          {showHsnSummary && model.hsnSummary.length > 0 && (
            <>
              <div className="inv-cap">HSN summary</div>
              <HsnSummaryTable rows={model.hsnSummary} isInterState={model.isInterState} compact={format === 'A5'} className="inv-msumm" />
            </>
          )}
          <div className="inv-cap">Terms &amp; conditions</div>
          <div className="inv-lines inv-muted">{termsText(model, text)}</div>
          {upiPayUri(model) && (
            <div style={{ display: 'flex', marginTop: '3mm' }}>
              <UpiQr model={model} sizeMm={format === 'A5' ? 18 : 22} />
            </div>
          )}
        </div>
        <div style={{ flex: '0 0 40%' }}>
          <table className="inv-mtotals">
            <tbody>
              <TotalRow label="Gross amount" value={plain2(totals.gross)} />
              {totals.discount !== 0 && <TotalRow label="Discount" value={`- ${plain2(totals.discount)}`} />}
              <TotalRow label="Taxable value" value={plain2(totals.taxable)} />
              {model.isInterState ? (
                <TotalRow label="IGST" value={plain2(totals.igst)} />
              ) : (
                <>
                  <TotalRow label="CGST" value={plain2(totals.cgst)} />
                  <TotalRow label="SGST" value={plain2(totals.sgst)} />
                </>
              )}
              {totals.cess !== 0 && <TotalRow label="Cess" value={plain2(totals.cess)} />}
              {totals.roundOff !== 0 && <TotalRow label="Round off" value={signedMoney(totals.roundOff)} />}
              {totals.delivery !== 0 && <TotalRow label="Delivery charge" value={plain2(totals.delivery)} />}
            </tbody>
          </table>
          <div className="inv-total-box">
            <span>Invoice total</span>
            <span>{money(totals.net)}</span>
          </div>
          <table className="inv-mtotals">
            <tbody>
              {paymentRows(model).map((row) => (
                <TotalRow key={row.label} label={row.label} value={plain2(row.amount)} />
              ))}
              <TotalRow label="Balance due" value={plain2(model.payment.due)} />
            </tbody>
          </table>
          <div className="inv-b" style={{ textAlign: 'right', marginTop: '6mm' }}>For {seller.name}</div>
          <div className="inv-sigline" />
          <div className="inv-muted" style={{ textAlign: 'right' }}>Authorised signatory</div>
        </div>
      </div>

      <div className="inv-footline">
        <span>This is a computer-generated invoice.</span>
        <span>{model.reference}</span>
      </div>
    </div>
  );
}

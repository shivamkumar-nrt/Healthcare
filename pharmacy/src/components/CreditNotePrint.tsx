'use client';

import React from 'react';
import { money } from '@/lib/format';
import {
  packQtyText,
  plain2,
  qtyText,
  rateText,
  thermalItemLines,
  totalQtyText,
  THERMAL_LINE_CHARS,
  spreadLine,
  type InvoicePrintLine,
  type PageFormat,
  type ReceiptFormat,
} from '@/lib/invoiceLayout';
import {
  againstInvoiceText,
  creditNoteColumns,
  creditNoteSettlementRows,
  type CreditNoteColumnKey,
  type CreditNotePrintModel,
} from '@/lib/creditNoteLayout';
import {
  clean,
  contactLine,
  HsnSummaryTable,
  InvoiceStyles,
  KeyValue,
  Rule,
  signedMoney,
  TaxSummaryTable,
  timeOfDay,
  TotalRow,
  unitOf,
  type InvoiceReceiptText,
} from './InvoicePrint';

interface CreditNotePrintProps {
  model: CreditNotePrintModel;
  format: ReceiptFormat;
  text?: InvoiceReceiptText;
  /** The paper's root, measured for the roll's length and copied for printing. */
  paperRef?: React.Ref<HTMLDivElement>;
}

/**
 * The sales-return credit note, for one paper size.
 *
 * Drawn with the tax invoice's stylesheet, letterhead and summary tables, so
 * the slip handed back with a refund reads as the same shop's paper as the
 * bill it reverses. A4 and A5 use the classic sheet whichever invoice layout
 * the clinic picked: a credit note is a statement, not a branded bill.
 */
export default function CreditNotePrint({ model, format, text = {}, paperRef }: CreditNotePrintProps) {
  return (
    <>
      <InvoiceStyles />
      {format === 'THERMAL_80' ? (
        <ThermalCreditNote model={model} text={text} paperRef={paperRef} />
      ) : (
        <SheetCreditNote model={model} format={format} text={text} paperRef={paperRef} />
      )}
    </>
  );
}

const TITLE = 'CREDIT NOTE';
const DECLARATION =
  'Issued for goods returned against the invoice above. The GST shown is reversed as charged on that invoice.';

function cell(line: InvoicePrintLine, key: CreditNoteColumnKey): React.ReactNode {
  switch (key) {
    case 'serial':
      return line.serial;
    case 'product':
      return line.name;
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
    case 'rate':
      return plain2(line.rate);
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
    case 'amount':
      return plain2(line.amount);
  }
}

/**
 * Pack, HSN and - for a quantity kept in packs - the strips and tablets, under
 * the item name. A plain count is the Qty column's figure, so it is not
 * repeated here (QA P5).
 */
function productSub(line: InvoicePrintLine): string | null {
  const packs = packQtyText(line);
  return (
    [
      line.packSize ? `Pack: ${line.packSize}` : null,
      line.hsnCode ? `HSN: ${line.hsnCode}` : null,
      packs ? `Qty: ${packs}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || null
  );
}

const alignClass = (align: 'left' | 'right' | 'center') =>
  align === 'right' ? 'inv-r' : align === 'center' ? 'inv-c' : undefined;

function SheetCreditNote({
  model,
  format,
  text,
  paperRef,
}: {
  model: CreditNotePrintModel;
  format: PageFormat;
  text: InvoiceReceiptText;
  paperRef?: React.Ref<HTMLDivElement>;
}) {
  const { sheet, totals } = model;
  const { seller, buyer } = sheet;
  const tax = clean(text.taxLabel) ?? 'GST';
  const compact = format === 'A5';
  const time = timeOfDay(sheet.issuedAt);
  const columns = creditNoteColumns(format, { isInterState: sheet.isInterState, taxLabel: tax });
  const tableWidth = columns.reduce((total, column) => total + column.widthMm, 0);
  const settlement = creditNoteSettlementRows(model);

  const meta: Array<[string, string]> = [
    ['Credit Note No', model.noteNumber],
    ['Date', [model.noteDate ?? '—', time].filter(Boolean).join('  ')],
    ['Against Invoice', model.originalInvoiceNumber ?? '—'],
    ['Invoice Date', model.originalInvoiceDate ?? '—'],
    ...(sheet.placeOfSupply ? ([['Place of supply', sheet.placeOfSupply]] as Array<[string, string]>) : []),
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
          <div className="inv-title">{TITLE}</div>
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
        </div>
        <div>
          <div className="inv-label">Reason for return</div>
          <div className="inv-b">{model.reason ?? '—'}</div>
          {model.notes && <div>{model.notes}</div>}
          {sheet.counterName && <div>Pharmacy: {sheet.counterName}</div>}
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
          {sheet.lines.map((line) => (
            <tr key={`${line.serial}-${line.name}`}>
              {columns.map((column) => (
                <td key={column.key} className={alignClass(column.align)}>
                  {cell(line, column.key)}
                  {column.key === 'product' && productSub(line) && <div className="inv-sub">{productSub(line)}</div>}
                </td>
              ))}
            </tr>
          ))}
          <tr className="inv-total">
            {columns.map((column) => (
              <td key={column.key} className={alignClass(column.align)}>
                {/* The total quantity is the Qty column's, not the label's too. */}
                {column.key === 'product'
                  ? `Total (${sheet.totals.itemCount} item${sheet.totals.itemCount === 1 ? '' : 's'})`
                  : column.key === 'qty'
                    ? sheet.totals.unitsMixed
                      ? ''
                      : qtyText(sheet.totals.unitCount)
                    : column.key === 'taxable'
                      ? plain2(totals.taxable)
                      : column.key === 'amount'
                        ? plain2(sheet.lines.reduce((total, line) => total + line.amount, 0))
                        : ''}
              </td>
            ))}
          </tr>
        </tbody>
      </table>

      <div className="inv-foot">
        <div className="inv-box inv-split">
          <div>
            <div className="inv-caption">{tax} reversed</div>
            <TaxSummaryTable rows={sheet.gstSummary} isInterState={sheet.isInterState} taxLabel={tax} />
          </div>
          <div>
            <div className="inv-caption">HSN summary</div>
            <HsnSummaryTable rows={sheet.hsnSummary} isInterState={sheet.isInterState} compact={compact} />
          </div>
        </div>

        <div className="inv-box inv-split">
          <div>
            <div className="inv-caption">Amount in words</div>
            <div className="inv-b">{sheet.amountInWords}</div>
            <div className="inv-caption" style={{ marginTop: '2mm' }}>
              Declaration
            </div>
            <div className="inv-lines">{DECLARATION}</div>
          </div>
          <div style={{ flex: `0 0 ${compact ? 42 : 36}%` }}>
            <table className="inv-totals">
              <tbody>
                <TotalRow label="Taxable value" value={money(totals.taxable)} />
                {sheet.isInterState ? (
                  <TotalRow label="IGST" value={money(totals.igst)} />
                ) : (
                  <>
                    <TotalRow label="CGST" value={money(totals.cgst)} />
                    <TotalRow label="SGST" value={money(totals.sgst)} />
                  </>
                )}
                {totals.cess !== 0 && <TotalRow label="Cess" value={money(totals.cess)} />}
                {totals.roundOff !== 0 && <TotalRow label="Round off" value={signedMoney(totals.roundOff)} />}
                <TotalRow className="inv-net" label="CREDIT TOTAL" value={money(totals.total)} />
                {settlement.map((row) => (
                  <TotalRow key={row.label} label={row.label} value={row.amount === null ? '' : money(row.amount)} />
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="inv-split">
          <div>
            <div className="inv-b">E.&amp;O.E.</div>
            <div>This is a computer-generated credit note.</div>
            {model.preparedBy && <div>Prepared by: {model.preparedBy}</div>}
          </div>
          <div className="inv-sign" style={{ alignItems: 'flex-start', textAlign: 'left' }}>
            <div className="inv-b">Received by</div>
            <div>Customer&apos;s signature</div>
          </div>
          <div className="inv-sign">
            <div className="inv-b">For {seller.name}</div>
            <div>Authorised Signatory</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ThermalCreditNote({
  model,
  text,
  paperRef,
}: {
  model: CreditNotePrintModel;
  text: InvoiceReceiptText;
  paperRef?: React.Ref<HTMLDivElement>;
}) {
  const { sheet, totals } = model;
  const { seller, buyer } = sheet;
  const tax = clean(text.taxLabel) ?? 'GST';
  const time = timeOfDay(sheet.issuedAt);
  const indent = Math.max(3, String(Math.max(0, ...sheet.lines.map((line) => line.serial))).length + 2);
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
      {seller.gstin && <div className="inv-center">GSTIN: {seller.gstin}</div>}
      {seller.drugLicences.length > 0 && <div className="inv-center">D.L. No: {seller.drugLicences.join(', ')}</div>}

      <Rule double />
      <div className="inv-title">{TITLE}</div>
      <Rule />
      <KeyValue label="CN No:" value={<span className="inv-b">{model.noteNumber}</span>} />
      <KeyValue label={`Date: ${model.noteDate ?? '—'}`} value={time ? `Time: ${time}` : ''} />
      <div>Against: {againstInvoiceText(model)}</div>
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

      <Rule />
      {columnHead.map((value) => (
        <div key={value} className="inv-pre inv-b">
          {value}
        </div>
      ))}
      <Rule />
      {sheet.lines.map((line) => {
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

      {sheet.gstSummary.length > 0 && (
        <>
          <Rule />
          <div className="inv-b">{tax} REVERSED</div>
          <TaxSummaryTable className="inv-sum" rows={sheet.gstSummary} isInterState={sheet.isInterState} taxLabel={tax} />
        </>
      )}

      <Rule />
      <KeyValue
        label={`Items: ${sheet.totals.itemCount}`}
        value={totalQtyText(sheet.totals) ? `Qty: ${totalQtyText(sheet.totals)}` : ''}
      />
      <KeyValue label="Taxable value" value={money(totals.taxable)} />
      {sheet.isInterState ? (
        <KeyValue label="IGST" value={money(totals.igst)} />
      ) : (
        <>
          <KeyValue label="CGST" value={money(totals.cgst)} />
          <KeyValue label="SGST" value={money(totals.sgst)} />
        </>
      )}
      {totals.cess !== 0 && <KeyValue label="Cess" value={money(totals.cess)} />}
      {totals.roundOff !== 0 && <KeyValue label="Round off" value={signedMoney(totals.roundOff)} />}
      <Rule double />
      <KeyValue className="inv-net" label="CREDIT TOTAL" value={money(totals.total)} />
      <Rule double />
      {creditNoteSettlementRows(model).map((row) => (
        <KeyValue key={row.label} label={row.label} value={row.amount === null ? '' : money(row.amount)} />
      ))}

      <Rule />
      <div>{sheet.amountInWords}</div>
      <div>Reason: {model.reason ?? '—'}</div>
      {model.notes && <div>{model.notes}</div>}
      {model.preparedBy && <div>Prepared by: {model.preparedBy}</div>}
      <div style={{ marginTop: '8mm' }} className="inv-kv">
        <span>________________</span>
        <span>________________</span>
      </div>
      <div className="inv-kv">
        <span>Customer</span>
        <span>Authorised signatory</span>
      </div>
      <div className="inv-center inv-b" style={{ marginTop: '1.5mm' }}>
        E.&amp;O.E.
      </div>
    </div>
  );
}

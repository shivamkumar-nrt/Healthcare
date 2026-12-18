import type { PharmacyPickingSheet } from "@/services/pharmacy.service";
import { CODE128_QUIET_ZONE, code128Path } from "./barcode-code128";
import {
  groupPickingSheet,
  labelSheetPreset,
  padLabelsToSheet,
  type LabelSheetPresetId,
  type ShelfLabel,
} from "./pharmacy-storage.helpers";

/**
 * The two things that get printed and carried around the room.
 *
 * Built as strings rather than rendered into a hidden div because both go to a
 * fresh print window with its own page rules — a label sheet needs exact
 * millimetre dies and no app chrome, and a picking sheet needs page breaks
 * that fall between shelves rather than through one. Doing it as pure
 * functions also means the layout can be tested without a print preview.
 */

/**
 * HTML-escape, because these strings end up inside `document.write`.
 *
 * Shelf names are typed by staff, not by an attacker, but a name containing a
 * stray `<` would silently swallow the rest of the label — which on a printed
 * sticker is a bug nobody notices until the shelf is mislabelled.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** One label's barcode, as an inline SVG sized to the sticker. */
function barcodeSvg(fullCode: string, heightMm: number): string {
  const { moduleWidth, path } = code128Path(fullCode, 100);
  const totalWidth = moduleWidth + CODE128_QUIET_ZONE * 2;

  // preserveAspectRatio="none" on purpose: the bars must fill the sticker's
  // width exactly, and a barcode's readability depends on relative bar widths,
  // which stretching uniformly preserves.
  return [
    `<svg class="bars" viewBox="0 0 ${totalWidth} 100"`,
    ` width="100%" height="${heightMm}mm" preserveAspectRatio="none"`,
    ` shape-rendering="crispEdges" role="img"`,
    ` aria-label="Barcode for ${escapeHtml(fullCode)}">`,
    `<g transform="translate(${CODE128_QUIET_ZONE} 0)">`,
    `<path d="${path}" fill="#000"/>`,
    `</g></svg>`,
  ].join("");
}

/**
 * A sheet of shelf labels, ready to print onto sticker stock.
 *
 * Each label carries the composed code twice — as a barcode a scanner reads
 * and as text a person reads — because a label that only a scanner can read is
 * useless the moment the scanner is on the other counter.
 */
export function buildShelfLabelSheetHtml(
  labels: readonly ShelfLabel[],
  presetId: LabelSheetPresetId,
): string {
  const preset = labelSheetPreset(presetId);
  const padded = padLabelsToSheet(labels, preset.perSheet);
  const barcodeHeight = preset.perSheet >= 24 ? 9 : 14;

  const cells = padded
    .map((label) => {
      if (!label) return '<div class="label blank"></div>';
      return [
        '<div class="label">',
        `<div class="code">${escapeHtml(label.fullCode)}</div>`,
        barcodeSvg(label.fullCode, barcodeHeight),
        `<div class="name">${escapeHtml(label.name)}`,
        label.isRefrigerated ? ' <span class="cold">COLD</span>' : "",
        "</div>",
        "</div>",
      ].join("");
    })
    .join("");

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Shelf labels</title>
<style>
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
  .sheet {
    display: grid;
    grid-template-columns: repeat(${preset.columns}, 1fr);
    gap: 2mm;
  }
  .label {
    border: 0.2mm dashed #bbb;
    padding: 2mm;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
    break-inside: avoid;
    overflow: hidden;
  }
  /* Blanks keep the grid square on a part-used sheet without printing ink. */
  .blank { border-color: transparent; }
  .code {
    font-family: "Courier New", Courier, monospace;
    font-weight: 700;
    font-size: ${preset.perSheet >= 24 ? "9pt" : "12pt"};
    letter-spacing: 0.5pt;
  }
  .bars { display: block; width: 100%; margin: 1mm 0; }
  .name {
    font-size: ${preset.perSheet >= 24 ? "6pt" : "8pt"};
    line-height: 1.15;
    max-height: 2.4em;
    overflow: hidden;
  }
  .cold { font-weight: 700; }
</style></head>
<body><div class="sheet">${cells}</div></body></html>`;
}

/**
 * The near-expiry picking sheet, grouped by shelf in walking order.
 *
 * A tick box per line, because the sheet's job is to come back marked up: what
 * was found, what was not, and what the count actually was.
 */
export function buildPickingSheetHtml(
  sheet: PharmacyPickingSheet,
  meta: { branchName?: string | null },
): string {
  const groups = groupPickingSheet(sheet.rows);

  const sections = groups
    .map((group) => {
      const heading = group.storageFullCode
        ? `${escapeHtml(group.storageFullCode)}${
            group.storageName ? ` &middot; ${escapeHtml(group.storageName)}` : ""
          }${group.isRefrigerated ? " &middot; COLD CHAIN" : ""}`
        : "Not placed on any shelf";

      const rows = group.rows
        .map(
          (row) => `<tr>
        <td class="tick"></td>
        <td>${escapeHtml(row.medicineName)}${
          row.strength ? ` <span class="dim">${escapeHtml(row.strength)}</span>` : ""
        }</td>
        <td class="mono">${escapeHtml(row.batchNo)}</td>
        <td class="mono">${escapeHtml(row.expiryDate)}</td>
        <td class="num">${row.daysToExpiry}</td>
        <td class="num">${row.stockQty}</td>
        <td class="count"></td>
      </tr>`,
        )
        .join("");

      return `<section>
      <h2>${heading}</h2>
      <table>
        <thead><tr>
          <th class="tick">&#10003;</th><th>Item</th><th>Batch</th>
          <th>Expiry</th><th class="num">Days</th><th class="num">System</th>
          <th class="count">Counted</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
    })
    .join("");

  const unplacedNote = sheet.totals.unplaced
    ? `<p class="note">${sheet.totals.unplaced} line${
        sheet.totals.unplaced === 1 ? "" : "s"
      } sit at the end because nothing says where the item is kept. They still
      need finding — they are just not on the route.</p>`
    : "";

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Picking sheet</title>
<style>
  @page { size: A4; margin: 12mm; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; font-size: 9pt; }
  header { border-bottom: 1pt solid #000; padding-bottom: 4mm; margin-bottom: 4mm; }
  h1 { font-size: 13pt; margin: 0; }
  .meta { font-size: 8pt; margin-top: 1mm; }
  /* Break between shelves, never through one — half a shelf on each page
     means walking the same rack twice. */
  section { break-inside: avoid; margin-bottom: 5mm; }
  h2 { font-size: 9.5pt; margin: 0 0 1.5mm; padding: 1mm 2mm; background: #eee; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 0.2mm solid #999; padding: 1.2mm 2mm; text-align: left; }
  th { background: #f6f6f6; font-size: 8pt; }
  .num, .count { text-align: right; }
  .tick, .count { width: 16mm; }
  .tick { width: 8mm; }
  .mono { font-family: "Courier New", Courier, monospace; }
  .dim { color: #666; }
  .note { font-size: 8pt; margin-top: 4mm; }
  footer { margin-top: 6mm; font-size: 8pt; display: flex; gap: 12mm; }
</style></head>
<body>
  <header>
    <h1>Near-expiry picking sheet</h1>
    <div class="meta">
      ${meta.branchName ? `${escapeHtml(meta.branchName)} &middot; ` : ""}
      Expiring within ${sheet.withinDays} days &middot;
      ${sheet.totals.lineCount} lines &middot;
      ${sheet.totals.stockQty} units at risk
    </div>
  </header>
  ${sections || '<p class="note">Nothing expires in this window.</p>'}
  ${unplacedNote}
  <footer><span>Counted by ________________</span><span>Date ____________</span></footer>
</body></html>`;
}

/**
 * Hand a built document to a print window.
 *
 * Throws rather than failing quietly when the popup is blocked, so the caller
 * can say so — a print button that does nothing reads as a broken button.
 */
export function openPrintWindow(html: string, title: string): void {
  const printWindow = window.open("", "_blank", "width=900,height=1000");
  if (!printWindow) {
    throw new Error(`Popup blocked while opening ${title}`);
  }
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

'use client';

/**
 * The tax invoice as a PDF, drawn by the same component that prints it.
 *
 * The PDF used to come from the server's own layout, so the paper a customer
 * was handed and the file a clinic downloaded or forwarded were two designs
 * that drifted apart. Here the invoice is rendered off screen with
 * `InvoicePrint`, at the paper size chosen, captured at print resolution and
 * placed on pages of that size: one design, whichever way the bill leaves.
 */

import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import InvoicePrint, { type InvoiceReceiptText, type InvoiceTender } from '@/components/InvoicePrint';
import { PAPER, type InvoicePrintModel, type InvoiceTemplate, type ReceiptFormat } from './invoiceLayout';

/** CSS pixels per millimetre: CSS fixes a pixel at 1/96 inch. */
const PX_PER_MM = 96 / 25.4;
/** Capture at three times screen resolution: crisp text on paper and on zoom. */
const CAPTURE_SCALE = 3;
/**
 * JPEG at high quality on a white page: text stays sharp and a bill is a few
 * hundred KB, where a lossless PNG of the same capture ran to 10 MB - too big
 * to keep or send.
 */
const IMAGE_QUALITY = 0.9;
const asJpeg = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/jpeg', IMAGE_QUALITY);

const PAGE_HEIGHT_MM: Record<Exclude<ReceiptFormat, 'THERMAL_80'>, number> = {
  A4: 297,
  A5: 210,
};

export interface InvoicePdfInput {
  model: InvoicePrintModel;
  format: ReceiptFormat;
  template?: InvoiceTemplate;
  showHsnSummary?: boolean;
  text?: InvoiceReceiptText;
  tender?: InvoiceTender | null;
  /** The file name, without the extension. */
  fileName: string;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Renders the invoice off screen and hands back its paper element. */
async function renderOffscreen(input: InvoicePdfInput): Promise<{ paper: HTMLElement; dispose: () => void }> {
  const host = document.createElement('div');
  // Laid out at full size (a capture of a hidden or scaled node is blank or
  // blurred), just outside the viewport where nobody sees it.
  host.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff;pointer-events:none;';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => {
    root.render(
      <InvoicePrint
        model={input.model}
        format={input.format}
        template={input.template}
        showHsnSummary={input.showHsnSummary}
        text={input.text}
        tender={input.tender}
      />,
    );
  });
  // The print stylesheet is hoisted on render; let it apply and fonts settle.
  await document.fonts?.ready;
  await nextFrame();
  await nextFrame();
  const paper = host.querySelector<HTMLElement>('.inv-paper');
  if (!paper) {
    root.unmount();
    host.remove();
    throw new Error('The invoice could not be laid out for the PDF.');
  }
  return {
    paper,
    dispose: () => {
      root.unmount();
      host.remove();
    },
  };
}

/** Saves the invoice as a PDF the same size and design as the printed copy. */
export async function downloadInvoicePdf(input: InvoicePdfInput): Promise<void> {
  const pdf = await buildInvoicePdf(input);
  pdf.save(`${input.fileName}.pdf`);
}

/** The invoice as a PDF file, for sending rather than saving. */
export async function invoicePdfBlob(input: InvoicePdfInput): Promise<Blob> {
  const pdf = await buildInvoicePdf(input);
  return pdf.output('blob');
}

async function buildInvoicePdf(input: InvoicePdfInput) {
  const { paper, dispose } = await renderOffscreen(input);
  try {
    return await pdfFromPaper(paper, input.format);
  } finally {
    dispose();
  }
}

/**
 * A paper already laid out on the page (a credit note's preview, say) saved
 * as a PDF the same way the invoice is: captured at print resolution and cut
 * into pages of its paper size.
 */
export async function downloadPaperPdf(paper: HTMLElement, format: ReceiptFormat, fileName: string): Promise<void> {
  const pdf = await pdfFromPaper(paper, format);
  pdf.save(`${fileName}.pdf`);
}

async function pdfFromPaper(paper: HTMLElement, format: ReceiptFormat) {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas-pro')]);
  const canvas = await html2canvas(paper, {
    scale: CAPTURE_SCALE,
    backgroundColor: '#ffffff',
    useCORS: true,
    logging: false,
  });
  const widthMm = paper.offsetWidth / PX_PER_MM;
  const heightMm = paper.offsetHeight / PX_PER_MM;

  if (format === 'THERMAL_80') {
    // A roll is as long as its receipt: one page, cut where the bill ends.
    const pdf = new jsPDF({
      unit: 'mm',
      format: [PAPER.THERMAL_80.widthMm, heightMm],
      orientation: 'portrait',
      compress: true,
    });
    pdf.addImage(asJpeg(canvas), 'JPEG', 0, 0, widthMm, heightMm);
    return pdf;
  }

  const page = { width: PAPER[format].widthMm, height: PAGE_HEIGHT_MM[format] };
  const margin = PAPER[format].marginMm;
  const usableHeight = page.height - margin * 2;
  const pdf = new jsPDF({ unit: 'mm', format: format.toLowerCase(), orientation: 'portrait', compress: true });

  // A long bill runs on: the capture is cut into page-high slices, the same
  // way the printer feeds a second sheet.
  const pxPerMm = canvas.height / heightMm;
  const slicePx = Math.floor(usableHeight * pxPerMm);
  for (let top = 0, index = 0; top < canvas.height; top += slicePx, index += 1) {
    const height = Math.min(slicePx, canvas.height - top);
    const slice = document.createElement('canvas');
    slice.width = canvas.width;
    slice.height = height;
    slice.getContext('2d')?.drawImage(canvas, 0, top, canvas.width, height, 0, 0, canvas.width, height);
    if (index > 0) pdf.addPage();
    pdf.addImage(asJpeg(slice), 'JPEG', margin, margin, widthMm, height / pxPerMm);
  }
  return pdf;
}

/**
 * A saved bill's PDF from a list (Invoices, Sales register), where no print
 * window is open: read the invoice and the clinic's paper and wording the way
 * the print window does, then draw it.
 */
export async function downloadSaleInvoicePdf(input: {
  saleId: string;
  fileName: string;
  fallbackSellerName?: string | null;
}): Promise<void> {
  await downloadInvoicePdf(await saleInvoicePdfInput(input));
}

/**
 * A saved bill's PDF as a file, for Send: the same paper, template and wording
 * the counter prints, so the customer gets the bill the shop hands over.
 */
export async function saleInvoicePdfFile(input: {
  saleId: string;
  fileName: string;
  fallbackSellerName?: string | null;
}): Promise<{ blob: Blob; fileName: string }> {
  const blob = await invoicePdfBlob(await saleInvoicePdfInput(input));
  return { blob, fileName: `${input.fileName}.pdf` };
}

async function saleInvoicePdfInput(input: {
  saleId: string;
  fileName: string;
  fallbackSellerName?: string | null;
}): Promise<InvoicePdfInput> {
  const [{ posApi }, layout] = await Promise.all([import('./pharmacyApi'), import('./invoiceLayout')]);
  const [invoice, settings] = await Promise.all([
    posApi.getInvoice(input.saleId),
    posApi.settings().catch(() => null),
  ]);
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  return {
    model: layout.buildInvoicePrintModel(invoice, { fallbackSellerName: input.fallbackSellerName ?? null }),
    format: layout.toReceiptFormat(settings?.receiptFormat, 'A4'),
    template: layout.toInvoiceTemplate(settings?.invoiceTemplate),
    showHsnSummary: layout.toShowHsnSummary(settings?.showHsnSummary),
    text: {
      footerText: text(settings?.receiptFooterText),
      taxLabel: text(settings?.taxLabel),
    },
    fileName: input.fileName,
  };
}

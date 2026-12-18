'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Download, Loader2, Printer, RefreshCw, X } from 'lucide-react';
import type { TenderBreakdown } from '@/lib/tender';
import { posApi, type PosSale } from '@/lib/pharmacyApi';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { useLoadEffect } from '@/lib/useLoadEffect';
import {
  buildInvoicePrintModel,
  pageRule,
  RECEIPT_FORMAT_LABELS,
  toInvoiceTemplate,
  toShowHsnSummary,
  type InvoiceTemplate,
  RECEIPT_FORMATS,
  toReceiptFormat,
  type ReceiptFormat,
} from '@/lib/invoiceLayout';
import InvoicePrint, { type InvoiceReceiptText, type InvoiceTender } from './InvoicePrint';
import { downloadInvoicePdf } from '@/lib/invoicePdf';
import { buttonClass } from '@/components/ui/form';

interface ThermalPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The saved bill. Null until checkout returns one. */
  sale: PosSale | null;
  tenderBreakdown: TenderBreakdown | null;
}

/** What one open of the window fetched, keyed by the sale it was fetched for. */
interface Loaded {
  saleId: string;
  invoice: unknown;
  error: string | null;
  /** The paper Settings names; the operator may pick another for this bill. */
  defaultFormat: ReceiptFormat;
  /** The A4 / A5 layout Settings names. */
  template: InvoiceTemplate;
  showHsnSummary: boolean;
  text: InvoiceReceiptText;
}

const PAGE_STYLE_ID = 'invoice-print-page';

const stringOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

/**
 * Sets the page up for one print job: the paper size, and the flag the print
 * stylesheet in globals.css keys on to print only the invoice.
 *
 * `@page` is injected here rather than written in the stylesheet because it
 * cannot be scoped to a selector - three static `@page` rules would leave the
 * last one winning for every format, and named pages (`page:`) are not in
 * every browser a counter runs. Injecting also lets the roll's length be
 * measured from the receipt actually on screen.
 */
function preparePrint(format: ReceiptFormat, paper: HTMLElement | null) {
  // CSS pixels are 1/96 inch whatever the zoom, so this is the paper length.
  const heightMm = format === 'THERMAL_80' && paper ? (paper.offsetHeight * 25.4) / 96 : null;
  let style = document.getElementById(PAGE_STYLE_ID);
  if (!style) {
    style = document.createElement('style');
    style.id = PAGE_STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = pageRule(format, heightMm);
  document.body.dataset.printFormat = format;
}

function clearPrint() {
  document.getElementById(PAGE_STYLE_ID)?.remove();
  delete document.body.dataset.printFormat;
}

/**
 * The bill, printed.
 *
 * Drawn from the invoice endpoint - the same reading of the sale the tax
 * invoice PDF is rendered from - rather than from the cart, so what is handed
 * to the customer is what the books hold, HSN and rate-wise GST included. The
 * paper is the one Settings names (80 mm roll, A5 or A4); the operator can
 * switch it for this one bill, and the next bill starts from Settings again.
 */
export default function ThermalPrintModal({
  isOpen,
  onClose,
  sale,
  tenderBreakdown,
}: ThermalPrintModalProps) {
  const { gstProfile, tenantName } = useRBAC();
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [choice, setChoice] = useState<{ saleId: string; format: ReceiptFormat } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);
  // Which request is current: a retry or a new bill can overtake a slow one,
  // and the older answer must not land on top of the newer.
  const latestRequest = useRef<string | null>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const printButtonRef = useRef<HTMLButtonElement>(null);

  const saleId = isOpen && sale ? sale.id : null;

  const load = useCallback(async () => {
    if (!saleId) return;
    const request = `${saleId}#${attempt}`;
    latestRequest.current = request;
    const [invoice, settings] = await Promise.all([
      posApi.getInvoice(saleId).then(
        (value) => ({ value: value as unknown, error: null as string | null }),
        (error: unknown) => ({
          value: null,
          error: error instanceof Error ? error.message : 'The invoice could not be loaded.',
        }),
      ),
      // A missing settings row is not a reason to withhold the bill; it
      // prints on the roll with the default wording.
      posApi.settings().catch(() => null),
    ]);
    if (latestRequest.current !== request) return;
    setLoaded({
      saleId,
      invoice: invoice.value,
      error: invoice.value ? null : (invoice.error ?? 'The invoice came back empty.'),
      defaultFormat: toReceiptFormat(settings?.receiptFormat),
      template: toInvoiceTemplate(settings?.invoiceTemplate),
      showHsnSummary: toShowHsnSummary(settings?.showHsnSummary),
      text: {
        headerText: stringOrNull(settings?.receiptHeaderText),
        footerText: stringOrNull(settings?.receiptFooterText),
        taxLabel: stringOrNull(settings?.taxLabel),
      },
    });
  }, [saleId, attempt]);

  useLoadEffect(load, [load]);

  const current = loaded && loaded.saleId === saleId ? loaded : null;
  const invoice = current?.invoice ?? null;
  const fallbackSellerName = gstProfile.tradeName || gstProfile.legalName || tenantName || null;
  const model = useMemo(
    () => (invoice ? buildInvoicePrintModel(invoice, { fallbackSellerName }) : null),
    [invoice, fallbackSellerName],
  );
  const format: ReceiptFormat =
    choice && choice.saleId === saleId ? choice.format : (current?.defaultFormat ?? 'THERMAL_80');
  const printable = Boolean(saleId && model);

  const tender: InvoiceTender | null = tenderBreakdown
    ? {
        tendered: tenderBreakdown.totalTendered,
        change: tenderBreakdown.changeDue,
        summary: tenderBreakdown.splits.length > 1 ? tenderBreakdown.summary : null,
      }
    : null;

  const print = useCallback(() => {
    if (!printable) return;
    preparePrint(format, paperRef.current);
    window.print();
  }, [printable, format]);

  // The browser's own Print menu gets the same treatment as the button, and
  // the page is put back once the dialog closes, printed or cancelled.
  useEffect(() => {
    if (!printable) return;
    const before = () => preparePrint(format, paperRef.current);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', clearPrint);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', clearPrint);
      clearPrint();
    };
  }, [printable, format]);

  // Enter prints and Esc starts the next bill - the counter's hands stay on
  // the keyboard between customers. Ctrl+P is taken over while the window is
  // open so it prints the bill, not the billing screen behind it.
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        print();
        return;
      }
      if (event.key !== 'Enter' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
        return;
      }
      // Enter on a focused control means that control.
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('button, a, input, select, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      print();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, print]);

  // Focus lands on Print once there is something to print, so Enter prints.
  useEffect(() => {
    if (printable) printButtonRef.current?.focus();
  }, [printable]);

  if (!isOpen || !sale) return null;

  // The same component, paper and wording as the print, so the file and the
  // printed copy are one design.
  const downloadPdf = async () => {
    if (!model) return;
    setIsDownloading(true);
    try {
      await downloadInvoicePdf({
        model,
        format,
        template,
        showHsnSummary,
        text,
        tender,
        fileName: (model.reference || sale.code).replace(/[\/:*?"<>|]+/g, '-'),
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not fetch the invoice PDF.');
    } finally {
      setIsDownloading(false);
    }
  };

  const retry = () => {
    setLoaded(null);
    setAttempt((value) => value + 1);
  };

  const text = current?.text ?? {};
  const template = current?.template ?? 'classic';
  const showHsnSummary = current?.showHsnSummary ?? true;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-print-title"
    >
      <div
        // One size whatever the paper: the preview sits centred inside it, so
        // switching 80 mm / A5 / A4 changes the bill, not the window.
        className="flex h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success-emphasis ring-1 ring-success/20">
              <CheckCircle2 className="h-5 w-5" />
            </span>
            <h3
              id="invoice-print-title"
              className="truncate text-lg font-semibold leading-tight tracking-tight text-foreground"
            >
              Bill saved &bull; {model?.reference ?? sale.code}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Paper size"
              className="inline-flex rounded-lg border border-border bg-muted/50 p-1"
            >
              {RECEIPT_FORMATS.map((option) => {
                const active = option === format;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={active}
                    disabled={!current}
                    onClick={() => saleId && setChoice({ saleId, format: option })}
                    title={
                      option === current?.defaultFormat
                        ? 'The paper set in Settings'
                        : `Print this bill on ${RECEIPT_FORMAT_LABELS[option]}`
                    }
                    className={`h-7 rounded-md px-3 text-[13px] font-medium transition-all disabled:opacity-50 ${
                      active
                        ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {RECEIPT_FORMAT_LABELS[option]}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-auto bg-muted/60 p-5">
          {model ? (
            <div className="w-max mx-auto shadow-lg">
              <InvoicePrint
                model={model}
                format={format}
                template={template}
                showHsnSummary={showHsnSummary}
                text={text}
                tender={tender}
                cancelled={sale.cancelledAt ? { at: sale.cancelledAt, reason: sale.cancelReason ?? null } : null}
                paperRef={paperRef}
              />
            </div>
          ) : current?.error ? (
            <div className="max-w-sm mx-auto text-center space-y-3 py-10">
              <AlertTriangle className="w-6 h-6 mx-auto text-warning-emphasis" />
              <p className="text-sm font-semibold text-foreground">
                The bill is saved, but its invoice could not be loaded for printing.
              </p>
              <p className="text-[13px] text-muted-foreground">{current.error}</p>
              <p className="text-[13px] text-muted-foreground">
                Try again in a moment.
              </p>
              <button
                type="button"
                onClick={retry}
                className={buttonClass.secondary}
              >
                <RefreshCw className="w-3.5 h-3.5" /> Try again
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" /> Preparing the invoice…
            </div>
          )}
        </div>

        <footer className="flex items-center gap-2 border-t border-border bg-card px-6 py-3.5">
          <button
            ref={printButtonRef}
            type="button"
            onClick={print}
            disabled={!printable}
            className={`${buttonClass.primary} flex-1`}
          >
            <Printer className="w-4 h-4" /> Print {RECEIPT_FORMAT_LABELS[format]}
            <kbd className="rounded-sm bg-primary-foreground/15 px-1.5 py-px font-mono text-[11px] font-medium">Enter</kbd>
          </button>
          <button
            type="button"
            onClick={() => void downloadPdf()}
            disabled={isDownloading || !printable}
            className={`${buttonClass.secondary} flex-1`}
          >
            {isDownloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Tax invoice PDF
          </button>
          <button
            type="button"
            onClick={onClose}
            className={buttonClass.ghost}
          >
            New bill <kbd className="rounded-sm border border-border px-1.5 py-px font-mono text-[11px] text-muted-foreground">Esc</kbd>
          </button>
        </footer>
      </div>

      {/* The copy the printer gets: a direct child of <body>, so the print
          stylesheet can hide the whole app beside it with one rule instead of
          fighting this window's fixed position, scroll box and max height. */}
      {model &&
        createPortal(
          <div id="invoice-print-portal" aria-hidden="true">
            <InvoicePrint
              model={model}
              format={format}
              template={template}
              showHsnSummary={showHsnSummary}
              text={text}
              tender={tender}
              cancelled={sale.cancelledAt ? { at: sale.cancelledAt, reason: sale.cancelReason ?? null } : null}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}

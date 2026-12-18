'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, FileText, Loader2, Printer, RefreshCw, X } from 'lucide-react';
import { posApi, returnsApi } from '@/lib/pharmacyApi';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { RECEIPT_FORMAT_LABELS, RECEIPT_FORMATS, toReceiptFormat, type ReceiptFormat } from '@/lib/invoiceLayout';
import {
  buildCreditNotePrintModel,
  creditNoteDocumentHtml,
  creditNoteFileName,
} from '@/lib/creditNoteLayout';
import { printHtml } from '@/lib/printHtml';
import { downloadPaperPdf } from '@/lib/invoicePdf';
import { buttonClass } from '@/components/ui/form';
import CreditNotePrint from './CreditNotePrint';
import { INVOICE_CSS, type InvoiceReceiptText } from './InvoicePrint';

interface CreditNotePrintModalProps {
  /** The credit note to print; null keeps the window closed. */
  creditNoteId: string | null;
  onClose: () => void;
}

interface Loaded {
  creditNoteId: string;
  document: unknown;
  error: string | null;
  defaultFormat: ReceiptFormat;
  text: InvoiceReceiptText;
}

const stringOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

/**
 * The sales-return credit note, previewed and printed.
 *
 * The same window as the bill's: the paper Settings names, switchable for this
 * one note, a preview of exactly what prints, and a PDF of the same design.
 * Printing goes through `printHtml` (one hidden frame, removed afterwards), so
 * printing again and again leaves nothing behind to hang the tab.
 */
export default function CreditNotePrintModal({ creditNoteId, onClose }: CreditNotePrintModalProps) {
  const { gstProfile, tenantName } = useRBAC();
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [choice, setChoice] = useState<{ creditNoteId: string; format: ReceiptFormat } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);
  const latestRequest = useRef<string | null>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const printButtonRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    if (!creditNoteId) return;
    const request = `${creditNoteId}#${attempt}`;
    latestRequest.current = request;
    const [loadedDoc, settings] = await Promise.all([
      returnsApi.getCreditNoteDocument(creditNoteId).then(
        (value) => ({ value: value as unknown, error: null as string | null }),
        (error: unknown) => ({
          value: null,
          error: error instanceof Error ? error.message : 'The credit note could not be loaded.',
        }),
      ),
      posApi.settings().catch(() => null),
    ]);
    if (latestRequest.current !== request) return;
    setLoaded({
      creditNoteId,
      document: loadedDoc.value,
      error: loadedDoc.value ? null : (loadedDoc.error ?? 'The credit note came back empty.'),
      // No POS settings to read (a records-only role): a page, as the PDF
      // export of a bill defaults to.
      defaultFormat: toReceiptFormat(settings?.receiptFormat, 'A4'),
      text: {
        footerText: stringOrNull(settings?.receiptFooterText),
        taxLabel: stringOrNull(settings?.taxLabel),
      },
    });
  }, [creditNoteId, attempt]);

  useLoadEffect(load, [load]);

  const current = loaded && loaded.creditNoteId === creditNoteId ? loaded : null;
  const fallbackSellerName = gstProfile.tradeName || gstProfile.legalName || tenantName || null;
  const loadedDocument = current?.document ?? null;
  const model = useMemo(
    () => (loadedDocument ? buildCreditNotePrintModel(loadedDocument, { fallbackSellerName }) : null),
    [loadedDocument, fallbackSellerName],
  );
  const format: ReceiptFormat =
    choice && choice.creditNoteId === creditNoteId ? choice.format : (current?.defaultFormat ?? 'A4');
  const text = current?.text ?? {};

  const print = useCallback(() => {
    const paper = paperRef.current;
    if (!model || !paper) return;
    printHtml(
      creditNoteDocumentHtml({
        title: `Credit note ${model.noteNumber}`,
        paperHtml: paper.outerHTML,
        css: INVOICE_CSS,
        format,
        // CSS pixels are 1/96 inch whatever the zoom, so this is the roll's length.
        heightMm: (paper.offsetHeight * 25.4) / 96,
      }),
    );
  }, [model, format]);

  useEffect(() => {
    if (!creditNoteId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      // Ctrl+P prints the note, not the register behind it.
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        print();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [creditNoteId, onClose, print]);

  useEffect(() => {
    if (model) printButtonRef.current?.focus();
  }, [model]);

  if (!creditNoteId) return null;

  const downloadPdf = async () => {
    const paper = paperRef.current;
    if (!model || !paper) return;
    setIsDownloading(true);
    try {
      await downloadPaperPdf(paper, format, creditNoteFileName(model.noteNumber));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save the credit note PDF.');
    } finally {
      setIsDownloading(false);
    }
  };

  const retry = () => {
    setLoaded(null);
    setAttempt((value) => value + 1);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="credit-note-print-title"
    >
      <div className="flex h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-6 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger-emphasis ring-1 ring-danger/20">
              <FileText className="h-5 w-5" />
            </span>
            <h3
              id="credit-note-print-title"
              className="truncate text-lg font-semibold leading-tight tracking-tight text-foreground"
            >
              Credit note{model ? <> &bull; {model.noteNumber}</> : null}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <div role="group" aria-label="Paper size" className="inline-flex rounded-lg border border-border bg-muted/50 p-1">
              {RECEIPT_FORMATS.map((option) => {
                const active = option === format;
                return (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={active}
                    disabled={!current}
                    onClick={() => setChoice({ creditNoteId, format: option })}
                    title={
                      option === current?.defaultFormat
                        ? 'The paper set in Settings'
                        : `Print this credit note on ${RECEIPT_FORMAT_LABELS[option]}`
                    }
                    className={`h-7 rounded-md px-3 text-[13px] font-medium transition-all disabled:opacity-50 ${
                      active ? 'bg-card text-foreground shadow-sm ring-1 ring-border' : 'text-muted-foreground hover:text-foreground'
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
              <CreditNotePrint model={model} format={format} text={text} paperRef={paperRef} />
            </div>
          ) : current?.error ? (
            <div className="max-w-sm mx-auto text-center space-y-3 py-10">
              <AlertTriangle className="w-6 h-6 mx-auto text-warning-emphasis" />
              <p className="text-sm font-semibold text-foreground">The credit note could not be loaded for printing.</p>
              <p className="text-[13px] text-muted-foreground">{current.error}</p>
              <button type="button" onClick={retry} className={buttonClass.secondary}>
                <RefreshCw className="w-3.5 h-3.5" /> Try again
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin" /> Preparing the credit note…
            </div>
          )}
        </div>

        <footer className="flex items-center gap-2 border-t border-border bg-card px-6 py-3.5">
          <button
            ref={printButtonRef}
            type="button"
            onClick={print}
            disabled={!model}
            className={`${buttonClass.primary} flex-1`}
          >
            <Printer className="w-4 h-4" /> Print {RECEIPT_FORMAT_LABELS[format]}
          </button>
          <button
            type="button"
            onClick={() => void downloadPdf()}
            disabled={isDownloading || !model}
            className={`${buttonClass.secondary} flex-1`}
          >
            {isDownloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Credit note PDF
          </button>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Close <kbd className="rounded-sm border border-border px-1.5 py-px font-mono text-[11px] text-muted-foreground">Esc</kbd>
          </button>
        </footer>
      </div>
    </div>
  );
}

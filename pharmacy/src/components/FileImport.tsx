'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { useToast } from '@/lib/toast';
import type { ImportResult } from '@/lib/api/purchaseApi';
import { IMPORT_EXTENSIONS, describeImportResult, isImportableFile } from '@/lib/purchaseDocs';
import { count } from '@/lib/format';
import { Notice, buttonClass } from '@/components/ui/form';
import { errorText } from '@/app/(app)/purchase/orders/purchaseParts';

/**
 * The pieces every CSV/Excel importer shares: the columns a file is read by,
 * and the pick-send-report uploader. Used by Purchase import and by the
 * Import tab of Products / Medicines.
 */

const ACCEPT = IMPORT_EXTENSIONS.map((extension) => `.${extension}`).join(',');

/** One column an importer reads: name, its aliases or a note, and whether it is required. */
export type ImportColumn = readonly [string, string, boolean];

export function ImportColumns({ columns }: { columns: ReadonlyArray<ImportColumn> }) {
  return (
    <div>
      <div className="text-[11px] font-bold text-muted-foreground mb-2">Columns read</div>
      <ul className="flex flex-wrap gap-1.5 text-[12px]">
        {columns.map(([name, aliases, required]) => (
          <li
            key={name}
            title={aliases || undefined}
            className={`px-2 py-1 rounded-md border ${
              required ? 'border-primary/40 bg-primary/5 text-foreground font-semibold' : 'border-border text-muted-foreground'
            }`}
          >
            {name}
            {required && <span className="text-danger-emphasis"> *</span>}
            {aliases && <span className="font-normal text-muted-foreground"> · {aliases}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The server's refusal of a file with no header row or without a required column. */
const HEADER_REFUSAL = /missing a header row|missing required columns/i;

/**
 * Pick a file, send it, show what came back: the counts, and every row the
 * server refused with its spreadsheet line.
 */
export function ImportUploader({
  noun,
  upload,
  disabledReason = null,
}: {
  noun: string;
  upload: (file: File) => Promise<ImportResult>;
  disabledReason?: string | null;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const choose = (picked: File | null) => {
    setResult(null);
    setFailure(null);
    if (picked && !isImportableFile(picked.name)) {
      setFile(null);
      setFailure(`${picked.name} is not a CSV, XLSX or XLS file.`);
      return;
    }
    setFile(picked);
  };

  const send = async () => {
    if (!file) return;
    setIsUploading(true);
    setFailure(null);
    setResult(null);
    try {
      const answer = await upload(file);
      setResult(answer);
      const summary = describeImportResult(answer, noun);
      if (answer?.failureCount) toast.info(summary);
      else toast.success(summary);
    } catch (caught) {
      setFailure(errorText(caught, 'The file was refused.'));
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          onChange={(event) => choose(event.target.files?.[0] ?? null)}
          className="sr-only"
          aria-label={`File of ${noun}`}
        />
        <button type="button" onClick={() => input.current?.click()} className={buttonClass.secondary}>
          <FileSpreadsheet className="w-4 h-4" /> {file ? 'Change file' : 'Choose file'}
        </button>
        <span className="min-w-0 text-[13px] text-muted-foreground truncate max-w-xs" title={file?.name}>
          {file ? `${file.name} · ${count(Math.ceil(file.size / 1024))} KB` : 'CSV, XLSX or XLS'}
        </span>
        <button
          type="button"
          onClick={() => void send()}
          disabled={!file || isUploading || Boolean(disabledReason)}
          title={disabledReason ?? undefined}
          className={`${buttonClass.primary} ml-auto`}
        >
          {isUploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Import
        </button>
      </div>

      {disabledReason && file && <p className="text-[12px] text-warning-emphasis">{disabledReason}</p>}

      {failure && (
        <Notice tone="danger">
          {failure}
          {HEADER_REFUSAL.test(failure) && (
            <span className="block mt-1 text-foreground">
              The file needs a header row naming at least the columns marked * above. Nothing was written.
            </span>
          )}
        </Notice>
      )}

      {result && (
        <div className="rounded-xl border border-border bg-background p-3 space-y-3">
          <Notice tone={result.failureCount ? 'warning' : 'success'}>{describeImportResult(result, noun)}</Notice>
          {(result.receipts?.length ?? 0) > 0 && (
            <p className="text-[13px] text-muted-foreground">
              Goods receipts written:{' '}
              <span className="font-semibold text-foreground tabular-nums">{result.receipts?.join(', ')}</span>.{' '}
              <Link href="/purchase/grn" className="font-bold text-primary-emphasis hover:underline">
                Open the GRN register
              </Link>
            </p>
          )}
          {result.rowErrors.length > 0 && <RowTable rows={result.rowErrors} heading="Why it was refused" />}
          {(result.skippedRows?.length ?? 0) > 0 && (
            <RowTable rows={result.skippedRows ?? []} heading="Skipped — not imported" />
          )}
        </div>
      )}
    </div>
  );
}

function RowTable({ rows, heading }: { rows: ImportResult['rowErrors']; heading: string }) {
  return (
    <div className="max-h-64 overflow-y-auto rounded-lg border border-border">
      <table className="w-full text-[13px]">
        <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground sticky top-0">
          <tr>
            <th className="text-left px-3 py-2 font-medium w-20">Row</th>
            <th className="text-left px-3 py-2 font-medium">{heading}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((error, index) => (
            <tr key={`${error.row}-${index}`} className="border-t border-border">
              <td className="px-3 py-1.5 tabular-nums text-muted-foreground">{error.row}</td>
              <td className="px-3 py-1.5 text-foreground">{error.message}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

"use client";

import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Download, FileText, Loader2, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CLAIM_DOCUMENT_ACCEPT,
  CLAIM_DOCUMENT_TYPE_LABELS,
  CLAIM_DOCUMENT_TYPES,
  formatFileSize,
  type ClaimDocumentType,
} from "../insurance-claims.helpers";

/**
 * The claim upload box: drag files onto it, or click / press Enter to browse.
 * Keeps the original dashed-box look; validation and uploading are the
 * caller's, so the same box serves the create form (files staged until the
 * claim exists) and the claim page (files uploaded at once).
 */
export function ClaimDocumentDropzone({
  onFiles,
  disabled = false,
  hint = "Discharge Summary, Bills, Investigation Reports, etc.",
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const browse = () => {
    if (!disabled) inputRef.current?.click();
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) onFiles(files);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      browse();
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled}
      aria-label="Upload documents: drag and drop files or click to browse"
      onClick={browse}
      onKeyDown={handleKeyDown}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`mt-1.5 border-2 border-dashed rounded-lg p-6 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] ${
        disabled
          ? "cursor-not-allowed opacity-60 border-gray-200 dark:border-zinc-800"
          : dragging
            ? "cursor-copy border-[var(--brand-primary)] bg-gray-50 dark:bg-zinc-900"
            : "cursor-pointer border-gray-200 dark:border-zinc-800 hover:bg-gray-50 dark:hover:bg-zinc-900"
      }`}
    >
      <Upload className="w-5 h-5 mx-auto mb-2 text-gray-400 dark:text-zinc-500" />
      <p className="text-sm text-gray-500 dark:text-zinc-400">
        Drag & drop files or click to browse
      </p>
      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">{hint}</p>
      <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-1">
        PDF, JPG, PNG or WebP · up to 10 MB each
      </p>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={CLAIM_DOCUMENT_ACCEPT}
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          // Reset so choosing the same file again still fires a change.
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
    </div>
  );
}

export type StagedDocumentState = "pending" | "uploading" | "done" | "error";

export interface StagedDocument {
  key: string;
  file: File;
  documentType: ClaimDocumentType;
  state: StagedDocumentState;
  progress: number;
  error?: string;
}

/** One file waiting for, or going through, upload. */
export function StagedDocumentRow({
  item,
  onTypeChange,
  onRemove,
  locked,
}: {
  item: StagedDocument;
  onTypeChange: (type: ClaimDocumentType) => void;
  onRemove: () => void;
  locked: boolean;
}) {
  return (
    <div className="flex flex-col gap-2 p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center shrink-0">
          {item.state === "uploading" ? (
            <Loader2 className="w-4 h-4 animate-spin text-gray-600 dark:text-zinc-400" />
          ) : (
            <FileText className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }} title={item.file.name}>
            {item.file.name}
          </p>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
            {formatFileSize(item.file.size)}
            {item.state === "done" ? " · Uploaded" : ""}
            {item.state === "error" && item.error ? (
              <span className="text-red-500"> · {item.error}</span>
            ) : null}
          </p>
        </div>
        <Select
          value={item.documentType}
          onValueChange={(value) => onTypeChange(value as ClaimDocumentType)}
          disabled={locked || item.state === "done"}
        >
          <SelectTrigger className="h-8 w-[170px] text-xs" aria-label="Document type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CLAIM_DOCUMENT_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {CLAIM_DOCUMENT_TYPE_LABELS[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-gray-400 hover:text-red-500"
          onClick={onRemove}
          disabled={locked || item.state === "uploading" || item.state === "done"}
          aria-label={`Remove ${item.file.name}`}
        >
          <X className="w-4 h-4" />
        </Button>
      </div>
      {item.state === "uploading" || (item.state === "done" && item.progress < 100) ? (
        <Progress value={item.progress} className="h-1.5" />
      ) : null}
    </div>
  );
}

/** One stored document on the claim page. */
export function StoredDocumentRow({
  name,
  meta,
  onDownload,
  onRemove,
  downloading,
  removing,
}: {
  name: string;
  meta: string;
  onDownload: () => void;
  onRemove?: () => void;
  downloading?: boolean;
  removing?: boolean;
}) {
  return (
    <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800 hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
        </div>
        <div className="min-w-0">
          <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }} title={name}>
            {name}
          </p>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{meta}</p>
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <Button
          variant="ghost"
          size="sm"
          onClick={onDownload}
          disabled={downloading}
          aria-label={`Download ${name}`}
        >
          {downloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
        </Button>
        {onRemove ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-gray-400 hover:text-red-500"
            onClick={onRemove}
            disabled={removing}
            aria-label={`Remove ${name}`}
          >
            {removing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import * as React from "react";
import { useRef } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  X,
} from "lucide-react";
import type { StaffDocumentKind } from "@/services/staff-documents.service";
import {
  MULTIPLE_DOCUMENT_KINDS,
  acceptForKind,
  formatFileSize,
} from "../staff-documents.helpers";
import { useStaffDocuments } from "./staff-documents-context";
import { useStagedStaffDocuments } from "./staged-documents-context";
import { cn } from "@/components/ui/utils";
import { Button } from "@/components/ui/button";

/**
 * Layout primitives for the staff registration wizard.
 *
 * These reproduce the rhythm of the registration design — uppercase letterspaced
 * section rules, 11px labels with a right-aligned privacy marker, two-column
 * field rows, chip pickers — while drawing every colour from the EMR theme
 * tokens, so the wizard sits inside the app's light and dark themes rather than
 * carrying a palette of its own.
 */

export function SectionLegend({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-3 w-full border-b border-border pb-[7px] text-[10.5px] font-semibold uppercase tracking-[0.15em] text-primary",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Fieldset({
  legend,
  children,
  className,
}: {
  legend?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    // min-w-0: a fieldset is min-content wide by default, so one long word in
    // a self-sizing textarea pushed the whole step under the side panel.
    <fieldset
      className={cn("mb-5 min-w-0 border-0 p-0 last:mb-0", className)}
    >
      {legend ? <SectionLegend>{legend}</SectionLegend> : null}
      {children}
    </fieldset>
  );
}

export function FieldRow({
  columns = 2,
  children,
  className,
}: {
  columns?: 1 | 2 | 3;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-3 grid grid-cols-1 gap-x-4 gap-y-3",
        columns === 2 && "sm:grid-cols-2",
        columns === 3 && "sm:grid-cols-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Field({
  label,
  htmlFor,
  required,
  /** Right-aligned marker, e.g. "Private" or "Set by admin". */
  marker,
  hint,
  error,
  children,
  className,
}: {
  label?: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  marker?: string;
  hint?: React.ReactNode;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      {label ? (
        <label
          htmlFor={htmlFor}
          className="flex items-center gap-1.5 text-[11.5px] font-medium text-foreground/80"
        >
          {label}
          {required ? (
            <span aria-hidden className="text-destructive">
              *
            </span>
          ) : null}
          {marker ? (
            <span className="ml-auto text-[10px] font-normal tracking-[0.06em] text-muted-foreground/70">
              {marker}
            </span>
          ) : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p className="text-[11px] leading-[1.45] text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-[11px] leading-[1.45] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A short explanatory panel with a rule down its left edge. */
export function NoteBox({
  title,
  children,
  tone = "default",
  className,
}: {
  title: string;
  children: React.ReactNode;
  tone?: "default" | "muted";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-4 rounded-r-[7px] border-l-[3px] bg-muted/40 px-3.5 py-3 text-xs leading-[1.55] text-muted-foreground",
        tone === "default" ? "border-l-primary/60" : "border-l-border",
        className,
      )}
    >
      <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.13em] text-foreground/70">
        {title}
      </span>
      {children}
    </div>
  );
}

export function ChipGroup({
  options,
  selected,
  onToggle,
  multiple = true,
  name,
  className,
}: {
  options: { value: string; label: string }[];
  selected: string[];
  onToggle: (value: string) => void;
  multiple?: boolean;
  name?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("flex flex-wrap gap-[7px]", className)}
      role={multiple ? "group" : "radiogroup"}
    >
      {options.map((option) => {
        const isSelected = selected.includes(option.value);
        return (
          <button
            key={option.value}
            type="button"
            name={name}
            role={multiple ? "checkbox" : "radio"}
            aria-checked={isSelected}
            onClick={() => onToggle(option.value)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              isSelected
                ? "border-primary bg-primary/10 font-medium text-primary"
                : "border-border bg-background text-foreground/75 hover:border-primary/50",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Header strip for a repeatable table, hidden on narrow widths where each row
 * stacks and the inline placeholders carry the labels instead.
 */
export function RepeatHead({
  columns,
  className,
}: {
  columns: string[];
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-1.5 hidden gap-2.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-muted-foreground sm:grid",
        className,
      )}
    >
      {columns.map((column) => (
        <span key={column}>{column}</span>
      ))}
    </div>
  );
}

export function RepeatRow({
  children,
  onRemove,
  removeLabel = "Remove row",
  className,
}: {
  children: React.ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn("mb-2 grid items-center gap-2.5", className)}>
      {children}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          className="justify-self-start rounded-md border border-transparent px-2 py-1 text-muted-foreground transition-colors hover:border-border hover:text-destructive"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function AddRowButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onClick}
      className="h-auto border-primary/30 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/5 hover:text-primary"
    >
      <Plus className="mr-1 size-3" />
      {children}
    </Button>
  );
}

export function EmptyRowsNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-2 text-xs italic text-muted-foreground/70">{children}</p>
  );
}

/**
 * File attachment row for one kind of staff document.
 *
 * Works wherever the wizard has a staff record to attach to: the admin's edit
 * form and the member's own onboarding page both provide one (see
 * `StaffDocumentsProvider`). Registering a brand-new member has no record yet,
 * so there the chosen files are held by the form (see
 * `StagedStaffDocumentsContext`) and sent right after the member is created;
 * the row shows each one's progress. With neither, the row says why it is off.
 * Files are stored privately and opened through a checked endpoint, never by
 * public URL.
 */
export function UploadRow({
  icon,
  title,
  description,
  kind,
  disabledReason,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  kind: StaffDocumentKind;
  disabledReason?: string;
}) {
  const documents = useStaffDocuments();
  // Only on a new member's form: files are held until the member is created.
  const stagedContext = useStagedStaffDocuments();
  const staged = documents ? null : stagedContext;
  const inputRef = useRef<HTMLInputElement>(null);
  // A provider means there is a record to attach to.
  const isDisabled = !documents && !staged;
  const reason = isDisabled
    ? (disabledReason ?? "Save the staff member first.")
    : undefined;
  const files = documents?.documentsOf(kind) ?? [];
  const stagedFiles = staged?.stagedOf(kind) ?? [];
  const multiple = MULTIPLE_DOCUMENT_KINDS.includes(kind);
  const uploading =
    documents?.uploadingKind === kind ||
    stagedFiles.some((item) => item.status === "uploading");
  // Viewing without the permission to change documents: they can still be
  // opened, but Upload and Remove are not offered.
  const canChange = documents?.canChange ?? true;

  return (
    <div className="mb-3 rounded-lg border border-dashed border-border bg-muted/30 p-3">
      <div className="flex items-center gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-foreground">{title}</p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {isDisabled && reason ? reason : description}
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept={acceptForKind(kind)}
          aria-label={`Upload ${title}`}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            if (documents) void documents.upload(kind, file);
            else staged?.stage(kind, title, file);
          }}
        />
        {canChange ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isDisabled || uploading || Boolean(staged?.busy)}
            onClick={() => inputRef.current?.click()}
            className="h-auto shrink-0 px-3 py-1.5 text-xs"
          >
            {uploading ? (
              <Loader2 className="mr-1.5 size-3 animate-spin" />
            ) : null}
            {(files.length > 0 || stagedFiles.length > 0) && !multiple
              ? "Replace"
              : staged
                ? "Choose file"
                : "Upload"}
          </Button>
        ) : null}
      </div>
      {files.length > 0 ? (
        <ul className="mt-2 space-y-1 pl-11">
          {files.map((file) => (
            <li key={file.id} className="flex items-center gap-2 text-[11.5px]">
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              <button
                type="button"
                className="min-w-0 truncate text-left text-primary hover:underline"
                onClick={() => void documents?.open(file)}
                title={`Open ${file.fileName}`}
              >
                {file.fileName}
              </button>
              <span className="shrink-0 text-muted-foreground">
                {formatFileSize(file.size)}
              </span>
              {canChange ? (
                <button
                  type="button"
                  aria-label={`Remove ${file.fileName}`}
                  className="ml-auto shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                  onClick={() => void documents?.remove(file)}
                >
                  <X className="size-3.5" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {stagedFiles.length > 0 ? (
        <ul className="mt-2 space-y-1 pl-11">
          {stagedFiles.map((item) => (
            <li key={item.id} className="text-[11.5px]">
              <div className="flex items-center gap-2">
                <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate text-foreground">
                  {item.file.name}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {formatFileSize(item.file.size)}
                </span>
                <span
                  className={cn(
                    "ml-auto flex shrink-0 items-center gap-1",
                    item.status === "failed"
                      ? "text-destructive"
                      : item.status === "uploaded"
                        ? "text-primary"
                        : "text-muted-foreground",
                  )}
                >
                  {item.status === "uploading" ? (
                    <>
                      <Loader2 className="size-3 animate-spin" />
                      Uploading…
                    </>
                  ) : item.status === "uploaded" ? (
                    <>
                      <CheckCircle2 className="size-3" />
                      Uploaded
                    </>
                  ) : item.status === "failed" ? (
                    <>
                      <AlertCircle className="size-3" />
                      Failed
                    </>
                  ) : (
                    "Uploads when saved"
                  )}
                </span>
                {!staged?.busy && item.status !== "uploaded" ? (
                  <button
                    type="button"
                    aria-label={`Remove ${item.file.name}`}
                    className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                    onClick={() => staged?.unstage(item.id)}
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
              </div>
              {item.status === "failed" && item.error ? (
                <p className="mt-0.5 pl-[22px] text-[11px] text-destructive">
                  {item.error}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A labelled switch row, as used by the availability and consent lists. */
export function ToggleRow({
  title,
  hint,
  checked,
  onCheckedChange,
  disabled,
  lockedNote,
  className,
}: {
  title: string;
  hint?: string;
  checked: boolean;
  onCheckedChange?: (next: boolean) => void;
  disabled?: boolean;
  lockedNote?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-3 border-t border-border px-3.5 py-3 first:border-t-0",
        disabled && "bg-muted/30",
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "text-xs font-medium",
            disabled ? "text-muted-foreground" : "text-foreground",
          )}
        >
          {title}
        </p>
        {hint ? (
          <p className="mt-0.5 text-[11px] leading-[1.45] text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
      {lockedNote ? (
        <span className="shrink-0 self-center text-[10px] tracking-[0.04em] text-muted-foreground/70">
          {lockedNote}
        </span>
      ) : null}
      <SmallSwitch
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        label={title}
      />
    </div>
  );
}

/**
 * A compact switch sized to the registration design (38×21) rather than the
 * app's default, so long consent lists stay dense enough to scan.
 */
export function SmallSwitch({
  checked,
  onCheckedChange,
  disabled,
  label,
}: {
  checked: boolean;
  onCheckedChange?: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange?.(!checked)}
      className={cn(
        "relative mt-0.5 h-[21px] w-[38px] shrink-0 rounded-full transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        disabled
          ? "cursor-not-allowed bg-muted"
          : checked
            ? "bg-primary"
            : "bg-input",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 left-0.5 size-[17px] rounded-full bg-white shadow-sm transition-transform",
          checked && "translate-x-[17px]",
          disabled && "bg-muted-foreground/20 shadow-none",
        )}
      />
    </button>
  );
}

/** Shared input sizing, matching the 13px/8px rhythm of the design. */
export const compactInput =
  "h-auto rounded-md border-border bg-background px-2.5 py-2 text-[13px]";

export const compactSelectTrigger =
  "h-auto w-full rounded-md border-border bg-background px-2.5 py-2 text-[13px]";

/**
 * The message stored at a dotted path (e.g.
 * `onboarding.councilRegistrations.0.registrationNumber`) in a
 * react-hook-form error tree.
 */
export function fieldErrorMessage(
  errors: unknown,
  path: string,
): string | undefined {
  let current: unknown = errors;
  for (const key of path.split(".")) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  const message = (current as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : undefined;
}

/** Red outline for an input whose field has an error. */
export const invalidInputClass =
  "border-destructive focus-visible:ring-destructive/40";

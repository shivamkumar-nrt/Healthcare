"use client";

import { useRef } from "react";
import { FileText, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** What the patient documents API accepts, and its per-file limit. */
const DOCUMENT_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];
export const PATIENT_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

/** The papers a registration usually carries, offered as names for each file. */
export const PATIENT_DOCUMENT_TITLES = [
  "Patient intake form",
  "Consent form",
  "Procedure consent",
  "ID proof",
  "Previous report",
] as const;

/** Radix Select needs a non-empty value; this one means "keep the file name". */
const FILE_NAME_TITLE = "__file_name__";

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * Files to attach to the patient when the registration is saved — typically
 * the scanned paper registration form. They are uploaded after the save, into
 * the patient's Documents, because a new patient has no record before then.
 */
export function PatientDocumentsField({
  files,
  onChange,
  disabled = false,
  titleOf,
  onTitleChange,
}: {
  files: File[];
  onChange: (next: File[]) => void;
  disabled?: boolean;
  /**
   * With both of these, each file gets a name picker (intake form, consent
   * form, ...) so the record shows what the paper is rather than
   * "IMG_2041.jpg". An empty title keeps the file name.
   */
  titleOf?: (file: File) => string;
  onTitleChange?: (file: File, title: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const add = (picked: FileList | null) => {
    if (!picked?.length) return;
    const accepted: File[] = [];
    for (const file of Array.from(picked)) {
      if (!DOCUMENT_TYPES.includes(file.type)) {
        toast.error(`${file.name}: only PDF, JPG, PNG or WebP files.`);
        continue;
      }
      if (file.size > PATIENT_DOCUMENT_MAX_BYTES) {
        toast.error(`${file.name} is larger than 10 MB.`);
        continue;
      }
      accepted.push(file);
    }
    if (accepted.length > 0) {
      onChange([...files, ...accepted]);
    }
  };

  return (
    <div className="space-y-3">
      <button
        type="button"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="flex w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center transition-colors hover:border-primary/60 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900"
      >
        <Upload className="h-5 w-5 text-gray-500" aria-hidden="true" />
        <span className="text-sm font-medium text-gray-900 dark:text-white">
          Choose files to upload
        </span>
        <span className="text-xs text-gray-500 dark:text-zinc-400">
          PDF, JPG, PNG or WebP, up to 10 MB each
        </span>
      </button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={DOCUMENT_TYPES.join(",")}
        className="hidden"
        onChange={(event) => {
          add(event.target.files);
          event.target.value = "";
        }}
      />
      {files.length > 0 ? (
        <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
          {files.map((file, index) => (
            <li
              key={`${file.name}-${file.size}-${index}`}
              className="flex items-center gap-3 px-3 py-2"
            >
              <FileText
                className="h-4 w-4 shrink-0 text-gray-500"
                aria-hidden="true"
              />
              <span
                className="min-w-0 flex-1 truncate text-sm text-gray-900 dark:text-white"
                title={file.name}
              >
                {file.name}
              </span>
              <span className="shrink-0 text-xs text-gray-500">
                {formatSize(file.size)}
              </span>
              {titleOf && onTitleChange ? (
                <Select
                  value={titleOf(file) || FILE_NAME_TITLE}
                  onValueChange={(value) =>
                    onTitleChange(file, value === FILE_NAME_TITLE ? "" : value)
                  }
                  disabled={disabled}
                >
                  <SelectTrigger
                    className="h-8 w-[170px] shrink-0 text-xs"
                    aria-label={`What ${file.name} is`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={FILE_NAME_TITLE}>Use file name</SelectItem>
                    {PATIENT_DOCUMENT_TITLES.map((title) => (
                      <SelectItem key={title} value={title}>
                        {title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                aria-label={`Remove ${file.name}`}
                onClick={() =>
                  onChange(files.filter((_, position) => position !== index))
                }
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

"use client";

import { useRef } from "react";
import { Camera, Trash2, User } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** Images the API stores as a patient photo, and the size it accepts. */
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PATIENT_PHOTO_MAX_BYTES = 2 * 1024 * 1024;

export interface PatientPhotoValue {
  /** What is shown: the saved photo's URL, or the new one's data URL. */
  preview: string | null;
  /** A newly chosen photo, as a data URL, to upload when the form is saved. */
  dataUrl: string | null;
  /** The saved photo was removed and should be cleared on save. */
  removed: boolean;
}

export const EMPTY_PATIENT_PHOTO: PatientPhotoValue = {
  preview: null,
  dataUrl: null,
  removed: false,
};

/**
 * The optional profile photo on the patient registration form.
 *
 * Nothing is uploaded here: the chosen image is held until the form is saved,
 * because a new patient has no record to attach it to before then.
 */
export function PatientPhotoField({
  value,
  onChange,
  disabled = false,
}: {
  value: PatientPhotoValue;
  onChange: (next: PatientPhotoValue) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const choose = (file: File | undefined) => {
    if (!file) return;
    if (!PHOTO_TYPES.includes(file.type)) {
      toast.error("Choose a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > PATIENT_PHOTO_MAX_BYTES) {
      toast.error("The photo must be 2 MB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : null;
      if (dataUrl) {
        onChange({ preview: dataUrl, dataUrl, removed: false });
      }
    };
    reader.onerror = () => toast.error("The photo could not be read.");
    reader.readAsDataURL(file);
  };

  return (
    <div className="flex items-center gap-4">
      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-gray-200 bg-gray-50 dark:border-zinc-800 dark:bg-zinc-900">
        {value.preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- data URLs and tenant asset URLs, not optimisable
          <img
            src={value.preview}
            alt="Patient photo"
            className="h-full w-full object-cover"
          />
        ) : (
          <User className="h-7 w-7 text-gray-400" aria-hidden="true" />
        )}
      </div>
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
          >
            <Camera className="mr-1.5 h-3.5 w-3.5" />
            {value.preview ? "Change photo" : "Upload photo"}
          </Button>
          {value.preview ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() =>
                onChange({ preview: null, dataUrl: null, removed: true })
              }
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
              Remove
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          Optional. JPG, PNG or WebP, up to 2 MB.
        </p>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={PHOTO_TYPES.join(",")}
        className="hidden"
        onChange={(event) => {
          choose(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
    </div>
  );
}

"use client";

import { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  IPD_CLINICAL_NOTE_TYPES,
  SOAP_SECTION_MAX_LENGTH,
  type ClinicalNote,
  type IpdClinicalNoteType,
  type SoapInput,
} from "@/services/ipd-rounds.service";
import { ConfirmDiscard } from "./admission-stepper/ui";
import { soapHasContent } from "./visits-notes.helpers";

export interface NoteDraftValues extends Required<SoapInput> {
  noteType: IpdClinicalNoteType;
  isPrivate: boolean;
}

const SECTIONS: { key: keyof SoapInput; label: string; hint: string }[] = [
  { key: "subjective", label: "Subjective", hint: "What the patient says: complaints, how they feel, overnight events." },
  { key: "objective", label: "Objective", hint: "What you found: examination, vitals, results, drains, wounds." },
  { key: "assessment", label: "Assessment", hint: "Your reading: diagnosis, progress, any concern." },
  { key: "plan", label: "Plan", hint: "What happens next: treatment, tests, advice, discharge plans." },
];

export function emptyNoteDraft(): NoteDraftValues {
  return { noteType: "Progress", subjective: "", objective: "", assessment: "", plan: "", isPrivate: false };
}

export function draftFromNote(note: ClinicalNote): NoteDraftValues {
  return {
    noteType: note.noteType,
    subjective: note.subjective ?? "",
    objective: note.objective ?? "",
    assessment: note.assessment ?? "",
    plan: note.plan ?? "",
    isPrivate: note.isPrivate,
  };
}

const sameDraft = (a: NoteDraftValues, b: NoteDraftValues) =>
  a.noteType === b.noteType &&
  a.subjective === b.subjective &&
  a.objective === b.objective &&
  a.assessment === b.assessment &&
  a.plan === b.plan &&
  a.isPrivate === b.isPrivate;

/**
 * Writes a doctor's SOAP note. A new note starts as a draft; the author can
 * keep editing it until they sign it, after which it is part of the record.
 */
export function ClinicalNoteEditor({
  open,
  initial,
  isEditing,
  canSign,
  isSaving,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: NoteDraftValues;
  isEditing: boolean;
  canSign: boolean;
  isSaving: boolean;
  onClose: () => void;
  onSave: (values: NoteDraftValues, signAfter: boolean) => void;
}) {
  const [values, setValues] = useState<NoteDraftValues>(initial);
  const [confirmClose, setConfirmClose] = useState(false);

  const dirty = !sameDraft(values, initial);
  const canSave = soapHasContent(values) && !isSaving;

  const requestClose = () => {
    if (isSaving) return;
    if (dirty) setConfirmClose(true);
    else onClose();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && requestClose()}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{isEditing ? "Edit draft note" : "Write a note"}</DialogTitle>
            <DialogDescription>
              Fill in whichever sections apply. Save it as a draft to finish later, or sign it
              into the record. A signed note cannot be changed; corrections are added beneath it.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="max-w-xs">
              <Label className="mb-1.5 block text-xs">Note type</Label>
              <Select
                value={values.noteType}
                onValueChange={(next) => setValues((v) => ({ ...v, noteType: next as IpdClinicalNoteType }))}
                disabled={isEditing}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {IPD_CLINICAL_NOTE_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {SECTIONS.map(({ key, label, hint }) => (
              <div key={key}>
                <Label htmlFor={`note-${key}`} className="mb-1 block text-xs">
                  {label}
                </Label>
                <p className="mb-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">{hint}</p>
                <Textarea
                  id={`note-${key}`}
                  rows={key === "plan" ? 4 : 3}
                  maxLength={SOAP_SECTION_MAX_LENGTH}
                  value={values[key as keyof Required<SoapInput>]}
                  onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                />
              </div>
            ))}

            <label className="flex cursor-pointer items-start gap-2 rounded-md border border-gray-200 p-3 dark:border-zinc-800">
              <Checkbox
                checked={values.isPrivate}
                onCheckedChange={(checked) => setValues((v) => ({ ...v, isPrivate: checked === true }))}
                className="mt-0.5"
              />
              <span className="text-xs">
                <span className="flex items-center gap-1 text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  <Lock className="h-3 w-3" /> Private note
                </span>
                <span className="text-gray-500 dark:text-zinc-400">
                  Only you can see it. Nurses and other doctors will not.
                </span>
              </span>
            </label>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={requestClose} disabled={isSaving}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => onSave(values, false)} disabled={!canSave}>
              {isSaving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Save draft
            </Button>
            {canSign && (
              <Button
                onClick={() => onSave(values, true)}
                disabled={!canSave}
                className="text-white"
                style={{ backgroundColor: "var(--brand-primary)" }}
              >
                Save and sign
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDiscard
        open={confirmClose}
        title="Discard what you wrote?"
        description="This note has changes that are not saved."
        confirmLabel="Discard"
        onCancel={() => setConfirmClose(false)}
        onConfirm={() => {
          setConfirmClose(false);
          onClose();
        }}
      />
    </>
  );
}

"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CreatePatientPage } from "./CreatePatientPage";
import type { PatientIntakeScan } from "./patient-intake-scan.helpers";
import { PATIENT_MODAL_CONTENT_CLASS } from "./patient-modal-frame";

/**
 * The patient intake form, shown over the current screen.
 *
 * Renders the very same `CreatePatientPage` the routed form uses (in its
 * "modal" variant), so the two never drift — a field added to intake appears in
 * both or in neither. Nothing is routed while it is open, so closing it leaves
 * the user exactly where they were: reception adding a walk-in from the
 * patients list does not lose the page, the filters or the scroll position it
 * took to get there.
 *
 * The routed pages stay for deep links and for anything still pointing at them,
 * which is the same bargain the patient record modal struck.
 */
export function PatientFormModal({
  open,
  patientId,
  onSaved,
  onClose,
  intakeScan,
}: {
  open: boolean;
  /** Set when editing; absent when adding. */
  patientId?: string;
  onSaved?: (patientId?: string) => void;
  onClose: () => void;
  /** A read paper intake form to pre-fill a new patient from. */
  intakeScan?: PatientIntakeScan;
}) {
  const isEdit = Boolean(patientId);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {/*
       * The same frame as the patient record's dialog, from the same constant
       * rather than from a second set of matching numbers — adding a patient
       * and reading one are the same object seen two ways, so they open the
       * same size.
       */}
      <DialogContent
        className={PATIENT_MODAL_CONTENT_CLASS}
        /* A patient intake form is long, and a stray click on the list behind
           it must not throw away what has been typed. Closing is deliberate:
           the X, Cancel, or Escape. */
        onInteractOutside={(event) => event.preventDefault()}
      >
        {/* The shared band, inset from the edges like every other modal's —
            this frame has no padding of its own (`p-0`), so the band carries
            its margin. */}
        <DialogHeader className="m-5 mb-0 shrink-0">
          <DialogTitle>{isEdit ? "Edit Patient" : "Add Patient"}</DialogTitle>
          <DialogDescription className="sr-only">
            {isEdit
              ? "Edit this patient's details. Close this dialog to return to the screen you were on."
              : "Register a new patient. Close this dialog to return to the screen you were on."}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {open ? (
            <CreatePatientPage
              variant="modal"
              // Keyed on the patient so reopening the dialog for someone else —
              // or for a new patient after an edit — remounts the form rather
              // than showing the last one's answers. Without it, react-hook-form
              // keeps its defaults and the intake state keeps its object.
              key={patientId ?? "new"}
              patientId={patientId}
              intakeScan={patientId ? undefined : intakeScan}
              onSaved={onSaved}
              onCancel={onClose}
            />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

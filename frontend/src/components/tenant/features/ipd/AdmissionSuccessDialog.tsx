"use client";

import { AlertTriangle, CheckCircle2, FileText, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AdmissionResponseDto } from "@/services/ipd-admissions.service";
import { useAdmissionPrint } from "./AdmissionPrintSheets";
import { ConsentDocuments } from "./ConsentDocuments";

/**
 * Shown once an admission is created: what was booked, and the two documents
 * the desk hands over next — the admission slip for signatures and the
 * patient's wristband.
 */
export function AdmissionSuccessDialog({
  admission,
  onClose,
  closeLabel = "Go to Admissions",
}: {
  admission: AdmissionResponseDto | null;
  onClose: () => void;
  closeLabel?: string;
}) {
  const { print, sheet } = useAdmissionPrint();

  return (
    <>
      <Dialog
        open={admission !== null}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
      >
        <DialogContent className="sm:max-w-md">
          {admission ? (
            <>
              <div className="flex flex-col items-center text-center pt-2">
                <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center mb-3">
                  <CheckCircle2 className="w-6 h-6 text-green-600 dark:text-green-400" />
                </div>
                <DialogTitle className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                  Patient Admitted
                </DialogTitle>
                <DialogDescription className="text-xs text-gray-600 dark:text-zinc-400 mt-1">
                  Print the admission slip for consent signatures and the patient&apos;s wristband.
                </DialogDescription>
              </div>

              <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 divide-y divide-gray-200 dark:divide-zinc-800 text-sm">
                {[
                  ["Patient", admission.patientName],
                  ["Admission No.", admission.admissionNumber],
                  ["Ward / Bed", `${admission.ward} / ${admission.bedNumber}`],
                  ["Doctor", admission.doctorName],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="text-xs text-gray-500 dark:text-zinc-400">{label}</span>
                    <span className="text-gray-900 dark:text-white text-right" style={{ fontWeight: 500 }}>
                      {value}
                    </span>
                  </div>
                ))}
                {admission.isMlc ? (
                  <div className="flex items-center gap-2 px-3 py-2 text-xs text-red-600 dark:text-red-400" style={{ fontWeight: 600 }}>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Medico-Legal Case · {admission.mlcNumber}
                  </div>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => print(admission, "slip")}
                >
                  <FileText className="w-4 h-4 mr-2" />
                  Admission Slip
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => print(admission, "wristband")}
                >
                  <Tag className="w-4 h-4 mr-2" />
                  Wristband
                </Button>
              </div>
              <div>
                <p className="mb-1.5 text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>
                  Signed consent form
                </p>
                <ConsentDocuments
                  admissionId={admission.id}
                  defaultSigner={admission.consentGivenBy === "Attendant" ? "Attendant" : "Patient"}
                  defaultSignerName={admission.consentSignerName ?? ""}
                  canUpload
                  canRemove={false}
                />
              </div>
              <Button type="button" className="w-full" onClick={onClose}>
                {closeLabel}
              </Button>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
      {sheet}
    </>
  );
}

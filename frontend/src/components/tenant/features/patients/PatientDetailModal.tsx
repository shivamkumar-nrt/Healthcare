"use client";

import { useState } from "react";
import { UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PatientJourneyPage } from "./journey/PatientJourneyPage";
import { PatientProfileModal } from "./PatientProfileModal";
import { PATIENT_MODAL_CONTENT_CLASS } from "./patient-modal-frame";

/**
 * Patient record shown over the current screen.
 *
 * Renders the very same `PatientJourneyPage` the routed detail page uses (in
 * its "modal" variant), so the record never drifts from the full page. Nothing
 * is routed while it is open — closing it leaves the user exactly where they
 * were. Choosing an action inside it closes the modal first and then navigates.
 */
export function PatientDetailModal({
  patientId,
  patientName,
  onClose,
}: {
  patientId: string | null;
  patientName?: string;
  onClose: () => void;
}) {
  const { navigateTo } = useTenantDashboardContext();
  // Which patient's profile is open. Held as the id rather than a flag, so
  // the profile closes by itself when the record moves to another patient;
  // both of this dialog's own close paths clear it too, so reopening the
  // record shows the journey rather than a profile left open.
  const [profileFor, setProfileFor] = useState<string | null>(null);
  const isProfileOpen = profileFor !== null && profileFor === patientId;

  return (
    <Dialog
      open={Boolean(patientId)}
      onOpenChange={(open) => {
        if (!open) {
          setProfileFor(null);
          onClose();
        }
      }}
    >
      {/* A large centred dialog rather than the whole viewport. It was
          full-screen so the record's two-column layout and long register had
          room, but that made a search hit feel like a navigation rather than a
          look — the screen behind it disappeared entirely.

          Every choice in that frame — the centring it must not fight, the `dvh`
          height, the width cap and why it is the number it is — is written down
          once beside the constant, because the intake form dialog is drawn in
          the same frame and the two must not drift apart.

          This one dialog keeps its own look rather than the shared teal band
          every other modal wears: the record's own gradient identity band is
          its header (user request, 15-10-2026). There is no separate white
          title bar; View Profile and the close button sit in the band, and
          the title stays for screen readers only. */}
      <DialogContent
        showCloseButton={false}
        className={`${PATIENT_MODAL_CONTENT_CLASS} rounded-lg shadow-lg`}
      >
        <DialogTitle className="sr-only">
          {patientName ? `Patient Journey — ${patientName}` : "Patient Journey"}
        </DialogTitle>
        <DialogDescription className="sr-only">
          Full patient record. Close this dialog to return to the screen you
          were on.
        </DialogDescription>

        {/* No padding here on purpose. The record's identity bar is
            `position: sticky; top: 0`, and a sticky element pins to the
            scroller's padding edge — so any padding shows as a permanent strip
            between the dialog title and the gradient bar that a negative margin
            cannot pull away. The page supplies its own spacing. */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {patientId ? (
            <PatientJourneyPage
              patientId={patientId}
              variant="modal"
              headerActions={
                <>
                  {/* Who the patient is — name, number, email, DOB — beside
                      the record of what happened to them. */}
                  <Button
                    type="button"
                    size="sm"
                    className="shrink-0 gap-1.5 rounded-full border border-white/40 bg-white/15 text-white shadow-none hover:bg-white/25"
                    onClick={() => setProfileFor(patientId)}
                  >
                    <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                    View Profile
                  </Button>
                  <DialogClose
                    aria-label="Close"
                    className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-white/40 bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </DialogClose>
                </>
              }
              onNavigate={(url) => {
                setProfileFor(null);
                onClose();
                navigateTo(url);
              }}
            />
          ) : null}
        </div>

        {/* Nested inside the record's content so Radix stacks it as a child
            layer: a click in the profile is not an outside click that closes
            the record underneath. */}
        {patientId ? (
          <PatientProfileModal
            patientId={patientId}
            open={isProfileOpen}
            onOpenChange={(open) => setProfileFor(open ? patientId : null)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

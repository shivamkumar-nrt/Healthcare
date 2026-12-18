"use client";

import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useParams } from "next/navigation";
import { AlertCircle, Loader2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import {
  getPatientJourney,
  type JourneyAiHistory as JourneyAiHistoryData,
  type PatientJourney,
} from "@/services/patient-journey.service";
import { JourneyAdvisedPlans } from "./JourneyAdvisedPlans";
import { JourneyAiHistory } from "./JourneyAiHistory";
import { JourneyHeader } from "./JourneyHeader";
import { JourneyMessageDialog } from "./JourneyMessageDialog";
import { journeyLastContact } from "./journey.helpers";
import {
  JourneyRegister,
  type JourneyRegisterHandle,
} from "./JourneyRegister";
import { JourneySidebar } from "./JourneySidebar";
import { journeyFontClass } from "./journey-fonts";
import { PatientProfileModal } from "../PatientProfileModal";

/**
 * How wide the record's two columns may run, per surface.
 *
 * The same on both: the full page shows the record exactly as the modal does
 * (user request, 27-10-2026). It was 1280 on the page, which left the page
 * narrower than the modal with gutters at both sides.
 *
 * The dialog's own width cap is held to this number by a test, because a dialog
 * wider than the record inside it centres that record in dead gutters at both
 * edges — which is what makes a wider dialog look like a mistake rather than
 * like room.
 *
 * Written out in full rather than built from a variable: Tailwind generates
 * classes by scanning source text, and a name assembled at runtime is never
 * emitted.
 */
export const JOURNEY_LAYOUT_MAX_WIDTH: Record<"page" | "modal", string> = {
  page: "max-w-[1560px]",
  modal: "max-w-[1560px]",
};

export interface PatientJourneyPageProps {
  /** Omitted on the routed page, where the id comes from the URL. */
  patientId?: string;
  /**
   * "modal" drops the page padding so the same record can be shown over
   * whatever screen the user is already on.
   */
  variant?: "page" | "modal";
  /** Lets an embedding surface close itself before the app navigates. */
  onNavigate?: (url: string) => void;
  /** Controls for the identity band (the modal's View Profile and close). */
  headerActions?: ReactNode;
}

/**
 * The patient record, built to the approved `patient-journey-compact.html`
 * mockup: a gradient identity bar, a sticky at-a-glance sidebar, the point-wise
 * AI history, and the compact date-wise register.
 *
 * Everything loads collapsed except the history and the newest year of the
 * register, and every expand/collapse is local state — opening a row never
 * refetches. The mockup's cream canvas and three-font stack are scoped to this
 * page, so restyling the record never repaints the rest of the app.
 */
export function PatientJourneyPage({
  patientId: patientIdProp,
  variant = "page",
  onNavigate,
  headerActions,
}: PatientJourneyPageProps) {
  const params = useParams();
  const { navigateTo } = useTenantDashboardContext();
  // A relative opens in the record modal - or replaces the one open - never
  // as a full page (27-10-2026).
  const { openPatientDetail } = usePatientDetailModal();
  // Advising a plan is written in the procedure record, which reception may
  // not open, so the action is offered only to a role that may.
  const { canOpenProcedureRecord } = useClinicalRecordAccess();
  const routeId = typeof params?.id === "string" ? params.id : undefined;
  const patientId = patientIdProp ?? routeId;

  const [journey, setJourney] = useState<PatientJourney | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [messageOpen, setMessageOpen] = useState(false);
  // The routed page opens the profile itself; the modal brings its own button.
  const [profileOpen, setProfileOpen] = useState(false);
  const registerRef = useRef<JourneyRegisterHandle | null>(null);

  const go = useCallback(
    (url: string) => (onNavigate ? onNavigate(url) : navigateTo(url)),
    [onNavigate, navigateTo],
  );

  const load = useCallback(async () => {
    if (!patientId) {
      setError("No patient selected.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setJourney(await getPatientJourney(patientId));
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not load this patient record.",
      );
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const applyHistory = useCallback((history: JourneyAiHistoryData) => {
    setJourney((current) =>
      current ? { ...current, aiHistory: history } : current,
    );
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2
          className="h-6 w-6 animate-spin text-muted-foreground"
          aria-hidden
        />
      </div>
    );
  }

  if (error || !journey || !patientId) {
    return (
      <div className="flex flex-col items-center gap-3 py-24 text-center">
        <AlertCircle className="h-8 w-8 text-muted-foreground" aria-hidden />
        <p className="text-sm text-muted-foreground">
          {error ?? "Could not load this patient record."}
        </p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }

  // Logged calls and messages, and chat with the clinic (A208).
  const lastContact = journeyLastContact(journey);

  return (
    <div
      className={`journey-scope bg-[var(--journey-canvas)] text-[var(--journey-ink)] ${journeyFontClass} ${
        variant === "page"
          ? "-mx-4 -mt-4 min-h-dvh sm:-mx-6 sm:-mt-6"
          : // The modal scroller has no padding, so there is nothing to cancel.
            ""
      }`}
    >
      <JourneyHeader
        header={journey.header}
        hasActivePackage={Boolean(journey.sidebar.activePackage)}
        actions={
          headerActions ?? (
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-white/40 bg-white/15 px-3 text-[0.8125rem] font-medium text-white transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden"
            >
              <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
              View Profile
            </button>
          )
        }
        maxWidthClassName={JOURNEY_LAYOUT_MAX_WIDTH[variant]}
      />

      {/* Extra room at the top: the identity bar is a solid dark band, and at
          the old 20px the first card on each side read as tucked under it. */}
      <div
        className={`mx-auto grid ${JOURNEY_LAYOUT_MAX_WIDTH[variant]} items-start gap-5 px-4 pt-8 pb-5 sm:px-7 lg:grid-cols-[320px_minmax(0,1fr)]`}
      >
        <JourneySidebar
          patientId={patientId}
          sidebar={journey.sidebar}
          preferredChannel={journey.header.preferredChannel}
          preferredLanguage={journey.header.preferredLanguage}
          totalRecords={journey.counts.all}
          lastContact={lastContact}
          onOpenRelation={(relationId) => openPatientDetail(relationId)}
        />

        <main className="min-w-0">
          <JourneyAiHistory
            patientId={patientId}
            history={journey.aiHistory}
            onHistoryChange={applyHistory}
            onPointSelect={(recordId) =>
              registerRef.current?.focusRecord(recordId)
            }
          />

          {/* Sits between the history and the register, as the mockup has it:
              what has been advised but not yet paid for belongs above the
              record of what already happened. */}
          <JourneyAdvisedPlans
            patientId={patientId}
            onAdvise={
              canOpenProcedureRecord
                ? () =>
                    go(
                      `/procedures/record?patientId=${encodeURIComponent(
                        patientId,
                      )}&step=plan`,
                    )
                : undefined
            }
          />

          <JourneyRegister
            records={journey.records}
            counts={journey.counts}
            handleRef={registerRef}
          />
        </main>
      </div>

      {/* The floating "Message <patient>" button was removed with the header's
          communication chrome — this screen is for reading a clinical record.
          The dialog itself is kept mounted because the register still opens it
          from a communication row. */}
      <JourneyMessageDialog
        patientId={patientId}
        header={journey.header}
        open={messageOpen}
        onOpenChange={setMessageOpen}
        onSent={() => void load()}
      />

      {headerActions ? null : (
        <PatientProfileModal
          patientId={patientId}
          open={profileOpen}
          onOpenChange={setProfileOpen}
        />
      )}
    </div>
  );
}

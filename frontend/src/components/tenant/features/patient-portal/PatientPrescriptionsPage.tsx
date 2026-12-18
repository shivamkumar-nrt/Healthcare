"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Pill,
  Download,
  CalendarDays,
  Info,
  Loader2,
  RefreshCw,
  Store,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  NoteBanner,
  PortalBody,
  PortalCard,
  PortalEmpty,
  PortalPageHead,
  SegmentTabs,
} from "@/components/tenant/features/patient-portal/mobile/portal-mobile-ui";
import {
  PortalCategoryTag,
  PortalDesktopShell,
  PortalRegister,
  PortalRegisterEmpty,
  PortalRegisterRow,
  PortalSearch,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { downloadPdf } from "@/lib/document-pdf";
import { compactMobile, isIndianMobile } from "@/lib/india-mobile";
import {
  getPatientPrescriptionPdfUrl,
  requestPatientPrescriptionReorder,
  type PatientPortalDispenseStatus,
  type PatientPortalLatestRefill,
  type PatientPortalRefillFulfilment,
} from "@/services/patient-portal.service";
import { toast } from "sonner";
import { buildPrescriptionFollowUpBookingUrl } from "@/components/tenant/features/patient-portal/patient-book.helpers";
import {
  describeLatestRefill,
  searchPrescriptions,
} from "@/components/tenant/features/patient-portal/patient-prescriptions.helpers";

const REFILL_TONE_CLASS = {
  info: "border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 text-gray-800 dark:text-zinc-200",
  success: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
  warning: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200",
  danger: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200",
} as const;

/** One line under a prescription saying where its refill has got to. */
function RefillStatus({ refill }: { refill: PatientPortalLatestRefill | null }) {
  const line = describeLatestRefill(refill);
  if (!line) return null;
  const Icon = refill?.fulfilmentMode === "delivery" ? Truck : Store;
  return (
    <div
      className={`mt-2 flex items-start gap-2 rounded-[10px] border px-3 py-2 text-[0.75rem] ${REFILL_TONE_CLASS[line.tone]}`}
      role="status"
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{line.text}</span>
    </div>
  );
}

function toDisplayDate(value: string): string {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function toDisplayTime(value: string | null | undefined): string {
  if (!value) {
    return "";
  }

  if (/[AP]M$/i.test(value)) {
    return value;
  }

  const [hourRaw, minuteRaw] = value.split(":");
  const hour = Number.parseInt(hourRaw ?? "0", 10);
  const minute = Number.parseInt(minuteRaw ?? "0", 10);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return value;
  }

  const period = hour >= 12 ? "PM" : "AM";
  const normalized = ((hour + 11) % 12) + 1;
  return `${String(normalized).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${period}`;
}

function buildMedicineMeta(input: {
  type: string | null;
  dosage: string;
  frequency: string | null;
  route: string | null;
  duration: string;
}): string {
  return [
    input.type?.trim() ?? "",
    input.dosage.trim(),
    input.frequency?.trim() ?? "",
    input.route?.trim() ?? "",
    input.duration.trim(),
  ]
    .filter(Boolean)
    .join(" • ");
}

/** The pharmacy's progress in the patient's words; "Pending" is not yet dispensed. */
const DISPENSE_STATUS_LABELS: Record<PatientPortalDispenseStatus, string> = {
  Pending: "Not yet dispensed",
  "Partially Dispensed": "Partly dispensed",
  Dispensed: "Dispensed",
};

/** Newest prescription first. */
function byNewest(a: { date: string }, b: { date: string }): number {
  return new Date(b.date).getTime() - new Date(a.date).getTime();
}

function hasLockedFollowUpContext(input: {
  id: string;
  tenantId: string;
  tenantSlug: string;
  doctorId: string;
  branchId: string;
  departmentId: string;
}): boolean {
  return [
    input.id,
    input.tenantId,
    input.tenantSlug,
    input.doctorId,
    input.branchId,
    input.departmentId,
  ].every((value) => value.trim().length > 0);
}

export function PatientPrescriptionsPage() {
  const router = useRouter();
  const { portalData } = usePatientPortalData();
  const { prescriptions } = portalData;
  // The patient's address on file, offered as the delivery address.
  const profileAddress = [
    portalData.patient?.address,
    portalData.patient?.city,
    portalData.patient?.state,
    portalData.patient?.pincode,
  ]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ");
  /**
   * Pickup or home delivery, asked only where the clinic delivers. The clinic
   * arranges the delivery itself; the request just tells it where.
   */
  const [askingHow, setAskingHow] = useState<string | null>(null);
  const [howMode, setHowMode] = useState<PatientPortalRefillFulfilment>("pickup");
  const [howAddress, setHowAddress] = useState("");
  const [howPhone, setHowPhone] = useState("");
  // Said on the field rather than only in a toast after the server refuses.
  const howPhoneError =
    howMode === "delivery" && howPhone.trim() && !isIndianMobile(howPhone)
      ? "Enter a 10-digit mobile number, or leave it blank to use the one on your profile."
      : null;
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string | null>(
    prescriptions[0]?.id || null,
  );
  const [mobileTab, setMobileTab] = useState<"primary" | "other">("primary");
  /**
   * Which prescriptions the patient has asked for again. An open request comes
   * back on the record as `refillRequestedAt`, so it survives a reload; the
   * session list only covers the moment between sending one and the next
   * dashboard load. Either way the button settles into "Reorder requested" so
   * nobody sends the same ask twice.
   */
  const [reordering, setReordering] = useState<string | null>(null);
  const [reordered, setReordered] = useState<string[]>([]);
  const isReorderRequested = (rx: { id: string; refillRequestedAt: string | null }) =>
    Boolean(rx.refillRequestedAt) || reordered.includes(rx.id);
  // Fully dispensed with no authorised repeat left: the pharmacy could not
  // fill a reorder, so the button says what to do instead of sending one.
  const isReorderClosed = (rx: { id: string; refillRequestedAt: string | null; canReorder: boolean }) =>
    !rx.canReorder && !isReorderRequested(rx);
  const NO_REPEATS_HINT = "No repeats left on this prescription. Book a review with your doctor for a new one.";

  const handleReorder = (rx: { id: string; homeDeliveryAvailable: boolean }) => {
    if (!rx.homeDeliveryAvailable) {
      void sendReorder(rx.id);
      return;
    }
    setHowMode("pickup");
    setHowAddress(profileAddress);
    setHowPhone(portalData.patient?.phone ?? "");
    setAskingHow(rx.id);
  };

  const confirmHow = async () => {
    if (!askingHow) return;
    if (howMode === "delivery" && howAddress.trim().length < 8) {
      toast.error("Enter the full delivery address.");
      return;
    }
    if (howPhoneError) {
      toast.error(howPhoneError);
      return;
    }
    const prescriptionId = askingHow;
    const sent = await sendReorder(prescriptionId, {
      mode: howMode,
      address: howAddress,
      phone: compactMobile(howPhone),
    });
    if (sent) setAskingHow(null);
  };

  const sendReorder = async (
    prescriptionId: string,
    fulfilment?: { mode: PatientPortalRefillFulfilment; address?: string; phone?: string },
  ): Promise<boolean> => {
    setReordering(prescriptionId);
    try {
      await requestPatientPrescriptionReorder(prescriptionId, undefined, fulfilment);
      setReordered((current) =>
        current.includes(prescriptionId)
          ? current
          : [...current, prescriptionId],
      );
      toast.success(
        fulfilment?.mode === "delivery"
          ? "Reorder request sent for home delivery — the clinic will confirm."
          : "Reorder request sent — the clinic will confirm.",
      );
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not send the reorder request",
      );
      return false;
    } finally {
      setReordering(null);
    }
  };

  /*
   * Search by medicine, doctor or diagnosis (A203). A medicine search also
   * narrows the medicines shown on the card, so the match is on screen rather
   * than somewhere in a long list - with a single prescription on file the old
   * filter changed nothing visible, and "Dr Mohan" found nothing at all.
   */
  const searchResults = searchPrescriptions(prescriptions, search);
  const visibleMedicines = new Map(
    searchResults.map((result) => [result.prescription.id, result.medicines]),
  );
  const filtered = searchResults
    .map((result) => result.prescription)
    .sort(byNewest);

  const handleSearch = (value: string) => {
    setSearch(value);
    // Open the newest match so the result is visible straight away.
    const [firstMatch] = searchPrescriptions(prescriptions, value)
      .map((result) => result.prescription)
      .sort(byNewest);
    if (value.trim() && firstMatch) {
      setExpanded(firstMatch.id);
    }
  };

  /**
   * The mockup splits prescriptions into the clinic's own speciality and
   * everything else. There is no external-prescription store yet, so the split
   * is derived from the departments the patient actually has records in: the
   * busiest one leads, the rest fall under "Other specialities". With a single
   * department there is nothing to choose between, so the tabs are hidden.
   */
  const departmentCounts = new Map<string, number>();
  for (const rx of prescriptions) {
    const key = rx.department?.trim();
    if (key) {
      departmentCounts.set(key, (departmentCounts.get(key) ?? 0) + 1);
    }
  }
  const primaryDepartment =
    [...departmentCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const hasOtherDepartments = departmentCounts.size > 1;
  const primaryList = filtered.filter(
    (rx) => !primaryDepartment || rx.department?.trim() === primaryDepartment,
  );
  const otherList = filtered.filter(
    (rx) => primaryDepartment && rx.department?.trim() !== primaryDepartment,
  );
  const mobileList = mobileTab === "primary" ? primaryList : otherList;

  return (
    <>
      {/* ══ Mobile prescriptions (mockup screen 7) ══ */}
      <div className="min-h-full bg-[var(--journey-canvas)] lg:hidden">
        <PortalPageHead
          title="Prescriptions"
          backHref={patientPortalRoutes.home}
        />
        <PortalBody>
          {hasOtherDepartments && primaryDepartment && (
            <SegmentTabs
              value={mobileTab}
              onChange={setMobileTab}
              tabs={[
                { id: "primary" as const, label: primaryDepartment },
                { id: "other" as const, label: "Other specialities" },
              ]}
            />
          )}

          <NoteBanner icon={<Info className="h-4 w-4" />}>
            {mobileTab === "primary"
              ? "Issued by your clinic's doctors, newest first."
              : "Issued by other specialities you have seen at this clinic."}
          </NoteBanner>

          {mobileList.length === 0 && (
            <PortalEmpty>No prescriptions recorded here yet.</PortalEmpty>
          )}

          {mobileList.map((rx) => (
            <PortalCard key={rx.id}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <span
                  className="min-w-0 truncate text-[0.875rem] text-[var(--journey-ink)]"
                  style={{ fontWeight: 600 }}
                >
                  {rx.doctorName}
                </span>
                <span className="shrink-0 text-[0.71875rem] tabular-nums text-[var(--journey-ink-soft)]">
                  {toDisplayDate(rx.date)}
                </span>
              </div>

              {rx.diagnosis ? (
                <p className="mb-1 text-[0.78125rem] text-[var(--journey-ink-soft)]">
                  {rx.diagnosis}
                </p>
              ) : null}

              {rx.dispenseStatus ? (
                <p className="mb-1 text-[0.78125rem] text-[var(--journey-ink-soft)]">
                  Pharmacy: {DISPENSE_STATUS_LABELS[rx.dispenseStatus]}
                </p>
              ) : null}

              {rx.medicines.map((med, index) => (
                <div
                  key={`${rx.id}-${med.name}-${index}`}
                  className="flex justify-between gap-3 border-t border-dashed border-[var(--journey-line)] py-2 text-[0.8125rem]"
                >
                  <span className="min-w-0 text-[var(--journey-ink)]">
                    {med.name}
                  </span>
                  <span className="shrink-0 text-right text-[0.71875rem] text-[var(--journey-ink-soft)]">
                    {buildMedicineMeta(med)}
                  </span>
                </div>
              ))}

              <RefillStatus refill={rx.latestRefill} />
              <div className="mt-3 flex gap-2.5">
                <button
                  type="button"
                  className="flex-1 rounded-[12px] border-[1.5px] border-[var(--brand-primary)] py-2.5 text-[0.8125rem] text-[var(--brand-primary)]"
                  style={{ fontWeight: 600 }}
                  onClick={() =>
                    downloadPdf(getPatientPrescriptionPdfUrl(rx.id))
                  }
                >
                  Download
                </button>
                <button
                  type="button"
                  className="flex-1 rounded-[12px] bg-[var(--brand-primary)] py-2.5 text-[0.8125rem] text-white disabled:opacity-60"
                  style={{ fontWeight: 600 }}
                  disabled={reordering === rx.id || isReorderRequested(rx) || isReorderClosed(rx)}
                  title={isReorderClosed(rx) ? NO_REPEATS_HINT : undefined}
                  onClick={() => handleReorder(rx)}
                >
                  {isReorderRequested(rx)
                    ? "Reorder requested"
                    : isReorderClosed(rx)
                      ? "No repeats left"
                      : reordering === rx.id
                        ? "Sending…"
                        : "Reorder"}
                </button>
              </div>
            </PortalCard>
          ))}
        </PortalBody>
      </div>

      {/* ══ Desktop — the portal's shared shell, register and chips ══ */}
      <PortalDesktopShell eyebrow="Prescriptions">
        <div className="mb-3 flex flex-wrap items-center justify-end gap-3">
          <PortalSearch
            value={search}
            onChange={handleSearch}
            placeholder="Search medicine, doctor…"
          />
        </div>

        <PortalRegister>
          {filtered.length === 0 && (
            <PortalRegisterEmpty>
              {prescriptions.length === 0
                ? "Prescriptions written at your visits will appear here."
                : "No prescriptions match that search."}
            </PortalRegisterEmpty>
          )}

          {filtered.map((rx) => {
            const isOpen = expanded === rx.id;
            const medicines = visibleMedicines.get(rx.id) ?? rx.medicines;
            const isNarrowed = medicines.length !== rx.medicines.length;
            return (
              <PortalRegisterRow
                key={rx.id}
                date={toDisplayDate(rx.date).replace(/,? \d{4}$/, "")}
                category={
                  <PortalCategoryTag tone="prescription" icon={Pill}>
                    Rx
                  </PortalCategoryTag>
                }
                title={`${rx.diagnosis || "Prescription"} · ${rx.doctorName}`}
                marker={
                  <span
                    className="text-gray-500 dark:text-zinc-400"
                    style={{ fontWeight: 600 }}
                  >
                    {isNarrowed ? `${medicines.length} of ` : ""}
                    {rx.medicines.length} medicine
                    {rx.medicines.length === 1 ? "" : "s"}
                  </span>
                }
                open={isOpen}
                expandable
                onClick={() => setExpanded(isOpen ? null : rx.id)}
              >
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[0.71875rem] text-gray-500 dark:text-zinc-400">
                          {[
                            toDisplayDate(rx.date),
                            toDisplayTime(rx.time),
                            rx.department,
                            rx.clinicName,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        {rx.dispenseStatus && (
                          <span className="px-2 py-0.5 bg-white dark:bg-zinc-800 rounded-md border border-gray-200 dark:border-zinc-700 text-xs text-gray-500 dark:text-zinc-400">
                            {DISPENSE_STATUS_LABELS[rx.dispenseStatus]}
                          </span>
                        )}
                      </div>

                      {/* Diagnosis */}
                      <div className="bg-violet-50/50 dark:bg-violet-900/10 rounded-xl p-4 border border-violet-100 dark:border-violet-800/30">
                        <p
                          className="text-[0.625rem] uppercase tracking-wider text-violet-500 mb-1"
                          style={{ fontWeight: 600 }}
                        >
                          Diagnosis
                        </p>
                        <p
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {rx.diagnosis}
                        </p>
                      </div>

                      {/* Medicines */}
                      <div>
                        <p
                          className="text-[0.625rem] uppercase tracking-wider text-gray-400 mb-3"
                          style={{ fontWeight: 600 }}
                        >
                          Medicines
                        </p>
                        <div className="space-y-2">
                          {medicines.map((med, mi) => (
                            <div
                              key={mi}
                              className="bg-gray-50 dark:bg-zinc-800/50 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4"
                            >
                              <div className="flex items-center gap-2.5 flex-1">
                                <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center shrink-0">
                                  <Pill className="w-4 h-4 text-[var(--brand-primary)]" />
                                </div>
                                <div className="min-w-0">
                                  <p
                                    className="text-sm text-gray-900 dark:text-white"
                                    style={{ fontWeight: 500 }}
                                  >
                                    {med.name}
                                  </p>
                                  <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                                    {buildMedicineMeta(med)}
                                  </p>
                                  {med.instructions && (
                                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-0.5">
                                      Instructions: {med.instructions}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-zinc-400 sm:shrink-0 pl-10 sm:pl-0">
                                {med.quantity && (
                                  <span className="px-2 py-0.5 bg-white dark:bg-zinc-800 rounded-md border border-gray-200 dark:border-zinc-700">
                                    Qty {med.quantity}
                                  </span>
                                )}
                                {med.refills && (
                                  <span className="px-2 py-0.5 bg-white dark:bg-zinc-800 rounded-md border border-gray-200 dark:border-zinc-700">
                                    Refills {med.refills}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Notes - each the doctor wrote, under its own label
                          (A215). The doctor's private Doctor Note is never
                          sent to the portal, so it cannot appear here. */}
                      {[
                        { label: "Clinical Notes", text: rx.clinicalNotes },
                        { label: "Examination Note", text: rx.examination },
                        { label: "Advice", text: rx.advice },
                        {
                          label: "General Instructions",
                          text: rx.generalInstructions,
                        },
                      ]
                        .filter((note) => note.text.trim())
                        .map((note) => (
                          <div
                            key={note.label}
                            className="bg-amber-50/50 dark:bg-amber-900/10 rounded-xl p-4 border border-amber-100 dark:border-amber-800/30"
                          >
                            <p
                              className="text-[0.625rem] uppercase tracking-wider text-amber-600 mb-1"
                              style={{ fontWeight: 600 }}
                            >
                              {note.label}
                            </p>
                            <p className="whitespace-pre-line text-sm text-gray-700 dark:text-zinc-300">
                              {note.text}
                            </p>
                          </div>
                        ))}

                      {rx.symptoms.length > 0 && (
                        <div className="bg-sky-50/60 dark:bg-sky-900/10 rounded-xl p-4 border border-sky-100 dark:border-sky-800/30">
                          <p
                            className="text-[0.625rem] uppercase tracking-wider text-sky-600 mb-2"
                            style={{ fontWeight: 600 }}
                          >
                            Symptoms
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {rx.symptoms.map((symptom) => (
                              <span
                                key={symptom}
                                className="text-xs px-2 py-1 rounded-md bg-white/80 dark:bg-zinc-900/50 border border-sky-100 dark:border-sky-800/40 text-gray-700 dark:text-zinc-300"
                              >
                                {symptom}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {rx.allergies.length > 0 && (
                        <div className="bg-rose-50/60 dark:bg-rose-900/10 rounded-xl p-4 border border-rose-100 dark:border-rose-800/30">
                          <p
                            className="text-[0.625rem] uppercase tracking-wider text-rose-600 mb-2"
                            style={{ fontWeight: 600 }}
                          >
                            Allergies
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {rx.allergies.map((allergy) => (
                              <span
                                key={allergy}
                                className="text-xs px-2 py-1 rounded-md bg-white/80 dark:bg-zinc-900/50 border border-rose-100 dark:border-rose-800/40 text-gray-700 dark:text-zinc-300"
                              >
                                {allergy}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {rx.followUpNotes && (
                        <div className="bg-emerald-50/60 dark:bg-emerald-900/10 rounded-xl p-4 border border-emerald-100 dark:border-emerald-800/30">
                          <p
                            className="text-[0.625rem] uppercase tracking-wider text-emerald-600 mb-1"
                            style={{ fontWeight: 600 }}
                          >
                            Follow-up Notes
                          </p>
                          <p className="text-sm text-gray-700 dark:text-zinc-300">
                            {rx.followUpNotes}
                          </p>
                        </div>
                      )}

                      {/* Follow-up */}
                      {rx.followUp && (
                        <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
                          <CalendarDays className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                          <span>Follow-up: </span>
                          <span
                            className="text-gray-900 dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            {toDisplayDate(rx.followUp)}
                          </span>
                        </div>
                      )}

                      <RefillStatus refill={rx.latestRefill} />

                      {/* Actions */}
                      <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                          size="sm"
                          className="rounded-lg bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
                          disabled={
                            reordering === rx.id ||
                            isReorderRequested(rx) ||
                            isReorderClosed(rx)
                          }
                          title={isReorderClosed(rx) ? NO_REPEATS_HINT : undefined}
                          onClick={() => handleReorder(rx)}
                        >
                          {reordering === rx.id ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          {isReorderRequested(rx)
                            ? "Reorder requested"
                            : isReorderClosed(rx)
                              ? "No repeats left"
                              : "Reorder medicines"}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="rounded-lg"
                          onClick={() =>
                            downloadPdf(getPatientPrescriptionPdfUrl(rx.id))
                          }
                        >
                          <Download className="w-3.5 h-3.5 mr-1.5" /> Download
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="rounded-lg"
                          disabled={!hasLockedFollowUpContext(rx)}
                          onClick={() =>
                            router.push(
                              buildPrescriptionFollowUpBookingUrl({
                                prescriptionId: rx.id,
                                tenantId: rx.tenantId,
                                tenantSlug: rx.tenantSlug,
                                doctorId: rx.doctorId,
                                branchId: rx.branchId,
                                departmentId: rx.departmentId,
                                followUpDate: rx.followUp,
                              }),
                            )
                          }
                        >
                          <CalendarDays className="w-3.5 h-3.5 mr-1.5" /> Book
                          Follow-up
                        </Button>
                      </div>
                    </div>
              </PortalRegisterRow>
            );
          })}
        </PortalRegister>
      </PortalDesktopShell>

      <Dialog open={askingHow !== null} onOpenChange={(next) => (!next ? setAskingHow(null) : undefined)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>How would you like your refill?</DialogTitle>
            <DialogDescription>
              Collect it from the pharmacy, or have the pharmacy send it home. The pharmacy arranges the delivery and will tell you about any charge.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Pickup or delivery">
              {([
                { value: "pickup", label: "Pick up at pharmacy", Icon: Store },
                { value: "delivery", label: "Send it home", Icon: Truck },
              ] as const).map(({ value, label, Icon }) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={howMode === value}
                  onClick={() => setHowMode(value)}
                  className={`flex items-center justify-center gap-2 rounded-[12px] border-[1.5px] px-3 py-3 text-[0.8125rem] ${
                    howMode === value
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                      : "border-gray-200 text-gray-700 dark:border-zinc-700 dark:text-zinc-300"
                  }`}
                  style={{ fontWeight: 600 }}
                >
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>
            {howMode === "delivery" && (
              <div className="space-y-2">
                <label className="block text-xs text-gray-600 dark:text-zinc-400">
                  Delivery address
                  <textarea
                    rows={3}
                    value={howAddress}
                    onChange={(event) => setHowAddress(event.target.value)}
                    maxLength={500}
                    className="mt-1 w-full rounded-[10px] border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                    placeholder="House / flat, street, area, city, pincode"
                  />
                </label>
                <label className="block text-xs text-gray-600 dark:text-zinc-400">
                  Phone for the delivery
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={14}
                    value={howPhone}
                    aria-invalid={Boolean(howPhoneError)}
                    onChange={(event) => setHowPhone(event.target.value.replace(/[^0-9+\s-]/g, ""))}
                    className="mt-1 w-full rounded-[10px] border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
                    placeholder="10-digit mobile"
                  />
                  {howPhoneError && (
                    <span className="mt-1 block text-red-600 dark:text-red-400" role="alert">
                      {howPhoneError}
                    </span>
                  )}
                </label>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAskingHow(null)}>
              Cancel
            </Button>
            <Button
              className="bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
              disabled={reordering !== null}
              onClick={() => void confirmHow()}
            >
              {reordering !== null && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Send request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

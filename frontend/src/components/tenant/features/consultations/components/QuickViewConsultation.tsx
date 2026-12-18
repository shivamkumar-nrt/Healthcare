import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CalendarClock,
  FileText,
  FlaskConical,
  Phone,
  Pill,
  Stethoscope,
  Video,
  X,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  appointmentsService,
  type AppointmentBillingSummary,
  type AppointmentPatientSidebarHistory,
} from "@/services/appointments.service";
import type { ConsultationRecord } from "@/components/tenant/features/consultations/consultation-records.helpers";
import {
  getAppointmentStatusMeta,
  mapApiStatusToUiStatus,
} from "@/components/tenant/features/schedule/appointment-status.helpers";

interface QuickViewConsultationProps {
  consultation: ConsultationRecord | null;
  open: boolean;
  onClose: () => void;
  onViewFull?: (id: string) => void;
  onStartConsultation?: (id: string) => void;
}

/*
 * Everything here is read from the record: the list row for the booking, then
 * the visit's own clinical record and invoice, fetched when the drawer opens.
 * A section with nothing recorded is left out rather than filled with a zero
 * or a dash that reads like a fact.
 */

type VisitDetail = {
  history: AppointmentPatientSidebarHistory | null;
  billing: AppointmentBillingSummary | null;
};

const STARTABLE = new Set(["scheduled", "confirmed", "checked_in"]);
const NOT_STARTED = new Set(["scheduled", "confirmed", "checked_in"]);

function useVisitDetail(appointmentId: string | null, open: boolean) {
  // Keyed by the visit it belongs to, so a drawer reopened on another row
  // never shows the previous patient's record while the new one loads.
  const [loaded, setLoaded] = useState<{ id: string; detail: VisitDetail } | null>(
    null,
  );

  useEffect(() => {
    if (!open || !appointmentId) return;
    let isActive = true;
    void Promise.allSettled([
      appointmentsService.getConsultationPatientSidebarHistory(appointmentId),
      appointmentsService.getAppointmentBillingSummary(appointmentId),
    ]).then(([history, billing]) => {
      if (!isActive) return;
      setLoaded({
        id: appointmentId,
        detail: {
          history: history.status === "fulfilled" ? history.value : null,
          billing: billing.status === "fulfilled" ? billing.value : null,
        },
      });
    });
    return () => {
      isActive = false;
    };
  }, [appointmentId, open]);

  const isCurrent = Boolean(appointmentId) && loaded?.id === appointmentId;
  return {
    detail: isCurrent ? loaded!.detail : null,
    isLoading: open && Boolean(appointmentId) && !isCurrent,
  };
}

function formatDate(value: string | null | undefined, withYear = true) {
  if (!value) return null;
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  });
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function invoiceStatusLabel(status: string | null) {
  if (!status) return "Invoice raised";
  const words = status.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function rupees(value: number) {
  return `₹${value.toLocaleString("en-IN")}`;
}

function initialsOf(name: string) {
  return name
    .replace(/^Dr\.?\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function QuickViewConsultation({
  consultation,
  open,
  onClose,
  onViewFull,
  onStartConsultation,
}: QuickViewConsultationProps) {
  const { detail, isLoading } = useVisitDetail(consultation?.id ?? null, open);

  if (!consultation) return null;

  const c = consultation;
  const statusLabel = mapApiStatusToUiStatus(c.apiStatus);
  const statusMeta = getAppointmentStatusMeta(statusLabel);
  const visit = detail?.history?.currentAppointment ?? null;
  const patient = detail?.history?.patient ?? null;
  const billing = detail?.billing ?? null;

  const ageGender = [
    c.patientAge > 0 ? `${c.patientAge}y` : null,
    c.patientGender !== "Unknown" ? c.patientGender : null,
  ]
    .filter(Boolean)
    .join(" / ");
  const subline = [c.patientPhone, c.patientCode, ageGender]
    .filter(Boolean)
    .join(" · ");

  const vitals = visit?.vitals ?? c.vitals;
  const bmi =
    vitals && vitals.weight > 0 && vitals.height > 0
      ? (vitals.weight / (vitals.height / 100) ** 2).toFixed(1)
      : null;
  const reason = visit?.chiefComplaint || c.chiefComplaint;
  const diagnosis = visit?.diagnosis ?? [];
  const medicines = visit?.prescriptionMedications ?? [];
  const labOrders = visit?.labOrders ?? [];
  const followUp = formatDate(visit?.followUpDate);
  const hasClinical =
    diagnosis.length > 0 ||
    medicines.length > 0 ||
    labOrders.length > 0 ||
    Boolean(followUp);
  const allergies = (patient?.allergies ?? []).filter(Boolean);
  const slot = [c.startTime, c.endTime].filter(Boolean).join(" – ");

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-full overflow-hidden [&>button:last-child]:hidden">
        {/* Who, and where the visit stands */}
        <SheetHeader variant="brand" className="pr-5">
          <div className="flex items-start gap-3">
            <Avatar className="h-10 w-10 shrink-0">
              <AvatarFallback
                className={`text-xs ${SHEET_BRAND_HEADER_TILE_CLASS}`}
                style={{ fontWeight: 600 }}
              >
                {initialsOf(c.patientName)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <SheetTitle className="truncate">
                  {c.patientName}
                </SheetTitle>
                <Badge
                  variant="outline"
                  className={`shrink-0 rounded-full px-2 py-0 text-[0.625rem] ${statusMeta.badge} ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                >
                  {statusLabel}
                </Badge>
              </div>
              <SheetDescription className="mt-0.5 flex items-center gap-1 truncate">
                {c.patientPhone && <Phone className="h-3 w-3 shrink-0" />}
                <span className="truncate">{subline}</span>
              </SheetDescription>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={`w-7 h-7 shrink-0 rounded-md flex items-center justify-center transition-colors ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* The booking at a glance */}
          <div className="mt-3 grid grid-cols-4 divide-x divide-gray-100 dark:divide-zinc-800 rounded-lg bg-white dark:bg-zinc-900">
            <Fact label="Token" value={c.tokenNo} />
            <Fact label="Date" value={formatDate(c.date, false) ?? "—"} />
            <Fact label="Slot" value={slot || "—"} />
            <Fact
              label="Mode"
              value={c.mode}
              icon={c.mode === "Video" ? Video : undefined}
            />
          </div>
        </SheetHeader>

        <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="p-4 space-y-4">
            {/* Doctor and what was booked */}
            <div className="flex items-center gap-2.5 rounded-lg border border-gray-100 dark:border-zinc-800 p-2.5">
              <Avatar className="h-8 w-8 shrink-0">
                <AvatarFallback
                  className="text-[0.625rem] text-white"
                  style={{ backgroundColor: "var(--brand-secondary, #059669)", fontWeight: 600 }}
                >
                  {initialsOf(c.doctorName)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {c.doctorName}
                </p>
                <p className="truncate text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  {[c.doctorSpecialization, c.department, c.branch]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <Badge
                variant="outline"
                className="shrink-0 rounded-full px-2 py-0 text-[0.625rem] text-gray-600 dark:text-zinc-300"
              >
                {c.visitNature}
              </Badge>
            </div>

            {(reason || c.services.length > 0) && (
              <Section title="Visit">
                <div className="space-y-1.5 text-xs text-gray-700 dark:text-zinc-300">
                  {reason && (
                    <Row label="Reason" value={reason} />
                  )}
                  {c.services.length > 0 && (
                    <Row label="Booked for" value={c.services.join(", ")} />
                  )}
                </div>
              </Section>
            )}

            {c.apiStatus === "cancelled" && c.cancellationReason && (
              <div className="rounded-lg border border-[var(--cal-status-cancelled-line)] bg-[var(--cal-status-cancelled)]/10 p-2.5 text-xs text-[var(--cal-status-cancelled-fg)]">
                <span style={{ fontWeight: 600 }}>Cancelled: </span>
                {c.cancellationReason}
              </div>
            )}

            {(allergies.length > 0 || patient?.bloodGroup) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {patient?.bloodGroup && (
                  <Badge variant="outline" className="rounded-full px-2 py-0 text-[0.625rem]">
                    Blood {patient.bloodGroup}
                  </Badge>
                )}
                {allergies.map((allergy) => (
                  <Badge
                    key={allergy}
                    variant="outline"
                    className="rounded-full border-red-200 bg-red-50 px-2 py-0 text-[0.625rem] text-red-600 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400"
                  >
                    <AlertTriangle className="mr-1 h-3 w-3" />
                    {allergy}
                  </Badge>
                ))}
              </div>
            )}

            {vitals && (
              <Section
                title="Vitals"
                aside={formatDateTime(vitals.recordedAt) ?? undefined}
              >
                <div className="grid grid-cols-3 gap-2">
                  {vitals.bp && <VitalCard label="BP" value={vitals.bp} unit="mmHg" />}
                  {vitals.pulse > 0 && <VitalCard label="Pulse" value={String(vitals.pulse)} unit="bpm" />}
                  {vitals.temp > 0 && <VitalCard label="Temp" value={String(vitals.temp)} unit="°F" />}
                  {vitals.spo2 > 0 && (
                    <VitalCard label="SpO2" value={`${vitals.spo2}%`} unit="" warn={vitals.spo2 < 95} />
                  )}
                  {vitals.weight > 0 && <VitalCard label="Weight" value={String(vitals.weight)} unit="kg" />}
                  {bmi && <VitalCard label="BMI" value={bmi} unit="" />}
                </div>
              </Section>
            )}

            {/* What the consultation produced */}
            {isLoading ? (
              <div className="space-y-2">
                <div className="h-3 w-24 animate-pulse rounded bg-gray-100 dark:bg-zinc-800" />
                <div className="h-14 animate-pulse rounded-lg bg-gray-100 dark:bg-zinc-900" />
              </div>
            ) : hasClinical ? (
              <Section title="Consultation">
                <div className="space-y-2.5">
                  {diagnosis.length > 0 && (
                    <ListBlock icon={Stethoscope} label="Diagnosis" items={diagnosis} />
                  )}
                  {medicines.length > 0 && (
                    <ListBlock icon={Pill} label={`Medicines (${medicines.length})`} items={medicines} />
                  )}
                  {labOrders.length > 0 && (
                    <ListBlock icon={FlaskConical} label={`Lab orders (${labOrders.length})`} items={labOrders} />
                  )}
                  {followUp && (
                    <div className="flex items-center gap-2 text-xs text-gray-700 dark:text-zinc-300">
                      <CalendarClock className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                      <span className="text-gray-500 dark:text-zinc-400">Follow-up</span>
                      <span style={{ fontWeight: 600 }}>{followUp}</span>
                    </div>
                  )}
                </div>
              </Section>
            ) : (
              NOT_STARTED.has(c.apiStatus) && (
                <p className="rounded-lg border border-dashed border-gray-200 dark:border-zinc-800 p-2.5 text-center text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  Consultation not started yet
                </p>
              )
            )}

            {/* The invoice, as billing holds it */}
            {!isLoading && (
              <Section title="Billing">
                {billing?.invoiceId ? (
                  <div className="grid grid-cols-3 divide-x divide-gray-100 dark:divide-zinc-800 rounded-lg border border-gray-100 dark:border-zinc-800">
                    <Fact label="Total" value={rupees(billing.total)} />
                    <Fact label="Paid" value={rupees(billing.amountPaid)} />
                    <Fact
                      label="Due"
                      value={rupees(billing.amountDue)}
                      valueClassName={billing.amountDue > 0 ? "text-amber-600 dark:text-amber-400" : undefined}
                    />
                  </div>
                ) : (
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    No invoice raised for this visit yet.
                  </p>
                )}
                {billing?.invoiceId && (
                  <p className="mt-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {invoiceStatusLabel(billing.invoiceStatus)}
                    {billing.paymentMethod ? ` · ${billing.paymentMethod}` : ""}
                  </p>
                )}
              </Section>
            )}

            {c.notes && (
              <Section title="Notes">
                <p className="rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 p-2.5 text-xs leading-relaxed text-gray-600 dark:text-zinc-400">
                  {c.notes}
                </p>
              </Section>
            )}

            {patient && patient.totalVisits > 0 && (
              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                {patient.totalVisits} {patient.totalVisits === 1 ? "visit" : "visits"} with the clinic
                {formatDate(patient.lastVisit) ? ` · last on ${formatDate(patient.lastVisit)}` : ""}
              </p>
            )}
          </div>
        </div>

        <div className="p-4 border-t border-gray-200 dark:border-zinc-800 flex items-center gap-2 shrink-0">
          {STARTABLE.has(c.apiStatus) && onStartConsultation && (
            <Button
              className="flex-1 rounded-full text-xs"
              style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
              onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = "var(--brand-primary-hover)"; }}
              onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = "var(--brand-primary)"; }}
              onClick={() => onStartConsultation(c.id)}
            >
              <Stethoscope className="w-3.5 h-3.5 mr-1.5" />
              Start Consultation
            </Button>
          )}
          {onViewFull && (
            <Button
              variant="outline"
              className="flex-1 rounded-full text-xs border-gray-200 dark:border-zinc-700"
              onClick={() => onViewFull(c.id)}
            >
              <FileText className="w-3.5 h-3.5 mr-1.5" />
              View Full Record
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h4
          className="text-[0.6875rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
          style={{ fontWeight: 600 }}
        >
          {title}
        </h4>
        {aside && (
          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{aside}</span>
        )}
      </div>
      {children}
    </div>
  );
}

function Fact({
  label,
  value,
  icon: Icon,
  valueClassName,
}: {
  label: string;
  value: string;
  icon?: typeof Video;
  valueClassName?: string;
}) {
  return (
    <div className="min-w-0 px-2.5 py-1.5">
      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{label}</p>
      <p
        className={`flex items-center gap-1 truncate text-xs ${valueClassName ?? "text-gray-800 dark:text-zinc-200"}`}
        style={{ fontWeight: 600 }}
      >
        {Icon && <Icon className="h-3 w-3 shrink-0" />}
        <span className="truncate">{value}</span>
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <span className="w-20 shrink-0 text-gray-400 dark:text-zinc-500">{label}</span>
      <span className="min-w-0 flex-1">{value}</span>
    </div>
  );
}

function ListBlock({
  icon: Icon,
  label,
  items,
}: {
  icon: typeof Pill;
  label: string;
  items: string[];
}) {
  return (
    <div>
      <p className="mb-1 flex items-center gap-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
        <Icon className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
        {label}
      </p>
      <div className="flex flex-wrap gap-1.5 pl-5">
        {items.map((item, index) => (
          <span
            key={`${item}-${index}`}
            className="rounded-full border border-gray-200 dark:border-zinc-700 px-2 py-0.5 text-[0.6875rem] text-gray-700 dark:text-zinc-300"
          >
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

function VitalCard({ label, value, unit, warn }: { label: string; value: string; unit: string; warn?: boolean }) {
  return (
    <div className={`rounded-lg border p-2 text-center ${warn ? "border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/10" : "border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900"}`}>
      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-0.5">{label}</p>
      <p className={`text-xs ${warn ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-white"}`} style={{ fontWeight: 600 }}>
        {value}
        {unit && <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 ml-0.5" style={{ fontWeight: 400 }}>{unit}</span>}
      </p>
    </div>
  );
}

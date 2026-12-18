"use client";

/* eslint-disable react/no-unescaped-entities */
// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import {
  Printer,
  Download,
  Share2,
  ArrowLeft,
  Stethoscope,
  Pill,
  FlaskConical,
  CalendarClock,
  CheckCircle,
  Clock,
  Phone,
  Mail,
  MapPin,
  Hash,
  Activity,
  Droplets,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { formatCurrencyAmount } from "@/lib/currency-format";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useOpdConsultationRecord } from "@/components/tenant/features/consultations/consultation-records";
import {
  appointmentsService,
  type AppointmentLinkedProcedure,
} from "@/services/appointments.service";
import { labService } from "@/services/lab.service";
import {
  settingsService,
  type GeneralSettings,
} from "@/services/settings.service";
import { downloadPdf, openInlinePdf } from "@/lib/document-pdf";
import {
  mapLabOrdersToSummaryRows,
  mapPrescriptionDetailToSummaryRows,
  type SummaryLabOrderRow,
  type SummaryPrescriptionRow,
} from "@/components/tenant/features/consultations/opd-live-data.helpers";
import { displayRef } from "@/lib/display-ref";

// ── Types ──
interface Vitals {
  bp: string;
  pulse: number;
  temp: number;
  spo2: number;
  weight: number;
  height: number;
}

interface Consultation {
  id: string;
  tokenNo: string;
  patientId: string;
  patientName: string;
  patientAge: number;
  patientGender: string;
  doctorId: string;
  doctorName: string;
  department: string;
  branch: string;
  type: string;
  mode: string;
  status: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  duration: string | null;
  chiefComplaint: string;
  vitals: Vitals | null;
  diagnosis: string[];
  prescriptions: number;
  labOrders: number;
  followUp: string | null;
  notes: string;
  fee: number;
  paymentStatus: string;
  appointmentId: string | null;
}

export function ConsultationSummaryPage() {
  const { id } = useParams();
  const consultationId = Array.isArray(id) ? (id[0] ?? "") : (id ?? "");
  const printRef = useRef<HTMLDivElement>(null);
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  /*
   * The clinic's own currency, rather than a rupee sign typed into the markup.
   *
   * Two things were wrong with the literal. A clinic billing in dollars was
   * shown its fee under a rupee sign; and the symbol only survives if every
   * step between this file and the browser preserves UTF-8, which on the
   * deployed build it did not: it arrived as the usual run of Latin-1 gibberish
   * that UTF-8 bytes turn into when read back as Windows-1252.
   * `Intl.NumberFormat` builds the symbol in the browser from its own locale
   * data, so there is no longer a byte here that can be mangled on the way.
   */
  const currency = useTenantPhoneCurrency();

  const { consultation, isLoading } = useOpdConsultationRecord(consultationId);
  const [linkedProcedures, setLinkedProcedures] = useState<
    AppointmentLinkedProcedure[]
  >([]);
  const [prescriptions, setPrescriptions] = useState<SummaryPrescriptionRow[]>(
    [],
  );
  const [labOrders, setLabOrders] = useState<SummaryLabOrderRow[]>([]);
  const [generalSettings, setGeneralSettings] =
    useState<GeneralSettings | null>(null);

  useEffect(() => {
    let active = true;

    const loadLinkedProcedures = async () => {
      try {
        const data = await appointmentsService.getAppointmentProcedures(
          consultationId,
        );
        if (active) {
          setLinkedProcedures(data);
        }
      } catch {
        if (active) {
          setLinkedProcedures([]);
        }
      }
    };

    void loadLinkedProcedures();

    return () => {
      active = false;
    };
  }, [consultationId]);

  useEffect(() => {
    let active = true;

    const loadLiveSummaryData = async () => {
      if (!consultationId) {
        setPrescriptions([]);
        setLabOrders([]);
        setGeneralSettings(null);
        return;
      }

      const [prescriptionResult, labOrdersResult, settingsResult] =
        await Promise.allSettled([
          appointmentsService.getAppointmentPrescription(consultationId),
          labService.listOrders({ consultationId }),
          settingsService.getGeneralSettings(),
        ]);

      if (!active) {
        return;
      }

      setPrescriptions(
        prescriptionResult.status === "fulfilled"
          ? mapPrescriptionDetailToSummaryRows(prescriptionResult.value)
          : [],
      );
      setLabOrders(
        labOrdersResult.status === "fulfilled"
          ? mapLabOrdersToSummaryRows(labOrdersResult.value.data ?? [])
          : [],
      );
      setGeneralSettings(
        settingsResult.status === "fulfilled" ? settingsResult.value : null,
      );
    };

    void loadLiveSummaryData();

    return () => {
      active = false;
    };
  }, [consultationId]);

  if (isLoading) {
    return null;
  }

  if (!consultation) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <Stethoscope className="w-12 h-12 text-gray-200 dark:text-zinc-700 mx-auto mb-3" />
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>
            Consultation Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The consultation record you're looking for doesn't exist.
          </p>
          <Button onClick={() => navigateTo("/opd/consultations")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" />Back to All Consultations
          </Button>
        </div>
      </div>
    );
  }

  const clinicInfo = {
    name: generalSettings?.clinicName || consultation.branch,
    address: consultation.branch,
    phone: generalSettings?.phoneNumber || "",
    email: generalSettings?.emailAddress || "",
  };
  const dateFormatted = new Date(consultation.date).toLocaleDateString("en-IN", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });

  const handlePrint = () => {
    openInlinePdf(
      appointmentsService.getAppointmentSummaryPdfUrl(consultationId),
    );
  };

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.href);
    toast.success("Summary link copied to clipboard");
  };

  return (
    <>
      <PageHeader
        title="Consultation Summary"
        breadcrumbs={[
          { label: "OPD", onClick: () => navigateTo("/opd/dashboard") },
          { label: "Consultations", onClick: () => navigateTo("/opd/consultations") },
          { label: consultation.displayId, onClick: () => navigateTo(`/opd/consultations/${consultationId}/view`) },
          { label: "Summary" },
        ]}
        actions={[
          {
            label: "Print",
            icon: Printer,
            onClick: handlePrint,
            variant: "primary",
          },
          {
            label: "Share",
            icon: Share2,
            onClick: handleShare,
            variant: "outline",
          },
          {
            label: "Download PDF",
            icon: Download,
            onClick: () =>
              downloadPdf(
                appointmentsService.getAppointmentSummaryPdfUrl(
                  consultationId,
                ),
              ),
            variant: "outline",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {/* ═══════════ Printable Summary ═══════════ */}
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div
          ref={printRef}
          data-print-area="true"
          className="max-w-[800px] mx-auto border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden print:border-0 print:rounded-none print:shadow-none print:max-w-none"
        >
          {/* ── Clinic Header ── */}
          <div className="px-6 py-5 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
            <div className="flex items-start justify-between">
              <div>
                <h1 className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 700, color: "var(--brand-primary)" }}>
                  {clinicInfo.name}
                </h1>
                <div className="mt-1 space-y-0.5">
                  <p className="text-xs text-gray-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <MapPin className="w-3 h-3 shrink-0" />{clinicInfo.address}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Phone className="w-3 h-3 shrink-0" />{clinicInfo.phone}
                    <span className="text-gray-300 dark:text-zinc-600 mx-1">|</span>
                    <Mail className="w-3 h-3 shrink-0" />{clinicInfo.email}
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Consultation Summary</p>
                <p className="text-sm text-gray-900 dark:text-white mt-0.5" style={{ fontWeight: 600 }}>{displayRef(consultation.displayId)}</p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">{dateFormatted}</p>
              </div>
            </div>
          </div>

          {/* ── Patient & Doctor Info ── */}
          <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
            <div className="grid grid-cols-2 gap-6">
              {/* Patient */}
              <div>
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2" style={{ fontWeight: 600 }}>Patient Information</p>
                <div className="space-y-1.5">
                  <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{consultation.patientName}</p>
                  <p className="text-xs text-gray-600 dark:text-zinc-400">
                    {consultation.patientGender}, {consultation.patientAge} years
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-500">
                    Patient ID: {displayRef(consultation.patientCode, consultation.patientId) ?? "\u2014"}
                  </p>
                </div>
              </div>
              {/* Doctor */}
              <div>
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2" style={{ fontWeight: 600 }}>Consulting Doctor</p>
                <div className="space-y-1.5">
                  <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{consultation.doctorName}</p>
                  <p className="text-xs text-gray-600 dark:text-zinc-400">{consultation.department}</p>
                  <p className="text-xs text-gray-500 dark:text-zinc-500">{consultation.branch}</p>
                </div>
              </div>
            </div>
          </div>

          {/* ── Consultation Details Strip ── */}
          <div className="px-6 py-3 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50 print:bg-gray-50 print:border-b print:border-gray-300">
            <div className="flex items-center gap-6 flex-wrap text-xs text-gray-600 dark:text-zinc-400">
              <span className="flex items-center gap-1"><Hash className="w-3 h-3" />Token: <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{consultation.tokenNo}</span></span>
              <span className="flex items-center gap-1"><Clock className="w-3 h-3" />Time: <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{consultation.startTime || "\u2014"} {"\u2014"} {consultation.endTime || "\u2014"}</span></span>
              {consultation.duration && <span>Duration: <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{consultation.duration}</span></span>}
              <span>Type: <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{consultation.type}</span></span>
              <span>Mode: <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{consultation.mode}</span></span>
            </div>
          </div>

          {/* ── Chief Complaint ── */}
          <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5" style={{ fontWeight: 600 }}>Chief Complaint</p>
            <p className="text-sm text-gray-900 dark:text-white">{consultation.chiefComplaint}</p>
          </div>

          {/* ── Vitals ── */}
          {consultation.vitals && (
            <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2.5" style={{ fontWeight: 600 }}>Vitals</p>
              <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
                <VitalItem label="BP" value={consultation.vitals.bp} unit="mmHg" />
                <VitalItem label="Pulse" value={String(consultation.vitals.pulse)} unit="bpm" />
                <VitalItem label="Temp" value={String(consultation.vitals.temp)} unit={"\u00b0F"} />
                <VitalItem label={"SpO\u2082"} value={String(consultation.vitals.spo2)} unit="%" />
                <VitalItem label="Weight" value={String(consultation.vitals.weight)} unit="kg" />
                <VitalItem label="Height" value={String(consultation.vitals.height)} unit="cm" />
              </div>
            </div>
          )}

          {/* ── Diagnosis ── */}
          {consultation.diagnosis.length > 0 && (
            <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2" style={{ fontWeight: 600 }}>Diagnosis</p>
              <div className="space-y-1">
                {consultation.diagnosis.map((d, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-purple-100 dark:bg-purple-900/20 flex items-center justify-center text-[0.625rem] text-purple-700 dark:text-purple-400 shrink-0" style={{ fontWeight: 600 }}>{i + 1}</span>
                    <span className="text-sm text-gray-900 dark:text-white">{d}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Clinical Notes ── */}
          {consultation.notes && (
            <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5" style={{ fontWeight: 600 }}>Clinical Notes</p>
              <p className="text-sm text-gray-700 dark:text-zinc-300 leading-relaxed">{consultation.notes}</p>
            </div>
          )}

          {/* ── Prescriptions ── */}
          {prescriptions.length > 0 && (
            <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
              <div className="flex items-center gap-2 mb-3">
                <Pill className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                  Prescriptions ({prescriptions.length})
                </p>
              </div>
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-zinc-800">
                    <th className="text-left py-1.5 pr-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>#</th>
                    <th className="text-left py-1.5 pr-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Medication</th>
                    <th className="text-left py-1.5 pr-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Dosage</th>
                    <th className="text-left py-1.5 pr-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Frequency</th>
                    <th className="text-left py-1.5 pr-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Duration</th>
                    <th className="text-left py-1.5 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Instructions</th>
                  </tr>
                </thead>
                <tbody>
                  {prescriptions.map((rx, idx) => (
                    <tr key={rx.id} className="border-b border-gray-100 dark:border-zinc-800/50 last:border-0">
                      <td className="py-2 pr-3 text-xs text-gray-400 dark:text-zinc-500">{idx + 1}</td>
                      <td className="py-2 pr-3 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{rx.medication}</td>
                      <td className="py-2 pr-3 text-xs text-gray-700 dark:text-zinc-300">{rx.dosage}</td>
                      <td className="py-2 pr-3 text-xs text-gray-700 dark:text-zinc-300">{rx.frequency}</td>
                      <td className="py-2 pr-3 text-xs text-gray-700 dark:text-zinc-300">{rx.duration}</td>
                      <td className="py-2 text-xs text-gray-500 dark:text-zinc-400">{rx.instructions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* ── Lab Orders ── */}
          {labOrders.length > 0 && (
            <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
              <div className="flex items-center gap-2 mb-3">
                <FlaskConical className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                  Lab Orders ({labOrders.length})
                </p>
              </div>
              <div className="space-y-2">
                {labOrders.map((lab, idx) => (
                  <div key={lab.id} className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900/20 flex items-center justify-center text-[0.625rem] text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" style={{ fontWeight: 600 }}>{idx + 1}</span>
                    <div>
                      <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{lab.testName}</p>
                      <p className="text-xs text-gray-500 dark:text-zinc-500">
                        {lab.priority} {"\u00b7"} {lab.specimen} {"\u00b7"} {lab.lab}
                        {lab.status === "Completed" && lab.result && (
                          <span className="ml-1 text-green-600 dark:text-green-400"> {"\u2014"} {lab.result}</span>
                        )}
                        {lab.status === "Pending" && (
                          <span className="ml-1 text-amber-600 dark:text-amber-400"> {"\u2014"} Pending</span>
                        )}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Follow-up ── */}
          {consultation.followUp && (
            <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
              <div className="flex items-center gap-2 mb-2">
                <CalendarClock className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Follow-up</p>
              </div>
              <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                {new Date(consultation.followUp).toLocaleDateString("en-IN", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}
              </p>
            </div>
          )}

          {/* ── Payment Summary ── */}
          {linkedProcedures.length > 0 && (
            <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 print:border-b print:border-gray-300">
              <div className="flex items-center gap-2 mb-3">
                <CalendarClock className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                  Procedures ({linkedProcedures.length})
                </p>
              </div>
              <div className="space-y-2">
                {linkedProcedures.map((procedure, idx) => (
                  <div key={procedure.scheduledCaseId} className="flex items-start gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-900/20 flex items-center justify-center text-[0.625rem] text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" style={{ fontWeight: 600 }}>{idx + 1}</span>
                    <div>
                      <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{procedure.procedureName}</p>
                      <p className="text-xs text-gray-500 dark:text-zinc-500">
                        {new Date(`${procedure.scheduledDate}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })} {"\u2022"} {procedure.scheduledTime} {"\u2022"} {procedure.status} {"\u2022"} {procedure.doctorName}
                        {procedure.roomLabel ? <span> {"\u2022"} {procedure.roomLabel}</span> : null}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="px-6 py-4 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50 print:bg-gray-50 print:border-b print:border-gray-300">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Payment</p>
                <div className="flex items-center gap-3 mt-1">
                  <span className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{formatCurrencyAmount(consultation.fee, currency)}</span>
                  <Badge className={consultation.paymentStatus === "Paid" ? "bg-green-100 dark:bg-green-900/20 text-green-700 dark:text-green-400" : "bg-amber-100 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400"}>
                    {consultation.paymentStatus === "Paid" ? <CheckCircle className="w-3 h-3 mr-1" /> : <Clock className="w-3 h-3 mr-1" />}
                    {consultation.paymentStatus}
                  </Badge>
                </div>
              </div>
              {displayRef(consultation.appointmentId) ? (
                <p className="text-xs text-gray-500 dark:text-zinc-500">Appointment: {displayRef(consultation.appointmentId)}</p>
              ) : null}
            </div>
          </div>

          {/* ── Doctor Signature ── */}
          <div className="px-6 py-6 print:py-8">
            <div className="flex items-end justify-between">
              <div className="text-xs text-gray-400 dark:text-zinc-500">
                <p>Generated on {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })} at {new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })}</p>
                <p className="mt-0.5">This is a computer-generated document.</p>
              </div>
              <div className="text-right">
                <div className="w-40 border-b border-gray-300 dark:border-zinc-700 mb-2" />
                <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{consultation.doctorName}</p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">{consultation.department}</p>
                <p className="text-xs text-gray-400 dark:text-zinc-500">{consultation.branch}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Print Styles */}
      <style>{`
        @media print {
          /* Reset the app shell constraints */
          body { background: white !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; margin: 0; padding: 0; }
          
          /* Kill the h-screen overflow-hidden on root layout */
          .h-screen, [class*="h-screen"] { 
            height: auto !important; 
            overflow: visible !important; 
          }
          
          /* Hide sidebar, header bar, page header */
          aside { display: none !important; }
          header { display: none !important; }
          [data-page-header] { display: none !important; }
          [data-slot="sheet-overlay"], [data-slot="sheet-content"] { display: none !important; }
          
          /* Make main content full width, remove scroll constraints */
          main { 
            overflow: visible !important; 
            padding: 0 !important; 
            position: static !important; 
            width: 100% !important;
            height: auto !important;
          }
          
          /* Remove padding from wrapper divs */
          main > * { padding: 0 !important; }
          
          /* Reset all flex containers in the hierarchy to allow flow */
          .flex-col, .flex { 
            height: auto !important; 
            overflow: visible !important; 
          }
          
          /* Style the print area */
          [data-print-area="true"] { 
            border: none !important; 
            border-radius: 0 !important; 
            box-shadow: none !important;
            margin: 0 auto !important;
            max-width: 100% !important;
            width: 100% !important;
          }
          
          /* Ensure dark mode colors don't bleed into print */
          [data-print-area="true"], [data-print-area="true"] * {
            color: black !important;
            background-color: white !important;
            border-color: #e5e7eb !important;
          }
          [data-print-area="true"] [class*="bg-gray-50"] { background-color: #f9fafb !important; }
          [data-print-area="true"] [class*="text-gray-400"],
          [data-print-area="true"] [class*="text-gray-500"] { color: #6b7280 !important; }
          [data-print-area="true"] [class*="text-gray-600"],
          [data-print-area="true"] [class*="text-gray-700"] { color: #374151 !important; }
          [data-print-area="true"] [class*="text-gray-900"] { color: #111827 !important; }
          [data-print-area="true"] [style*="color: rgb(145, 82, 135)"],
          [data-print-area="true"] [style*="color: var(--brand-primary)"] { color: var(--brand-primary) !important; }
          
          /* Colored badges should retain their text color for readability */
          [data-print-area="true"] [class*="text-green"] { color: #15803d !important; }
          [data-print-area="true"] [class*="text-amber"] { color: #b45309 !important; }
          [data-print-area="true"] [class*="text-purple"] { color: #7e22ce !important; }
          [data-print-area="true"] [class*="text-blue"] { color: #1d4ed8 !important; }
          [data-print-area="true"] [class*="bg-purple-100"] { background-color: #f3e8ff !important; }
          [data-print-area="true"] [class*="bg-green-100"] { background-color: #dcfce7 !important; }
          [data-print-area="true"] [class*="bg-amber-100"] { background-color: #fef3c7 !important; }
          [data-print-area="true"] [class*="bg-blue-100"] { background-color: #dbeafe !important; }
        }
      `}</style>
    </>
  );
}

// ── Vital item for summary ──
function VitalItem({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="text-center py-2 px-2 rounded-md bg-white dark:bg-zinc-800 border border-gray-100 dark:border-zinc-700 print:border print:border-gray-200">
      <p className="text-xs text-gray-400 dark:text-zinc-500" style={{ fontWeight: 500 }}>{label}</p>
      <p className="text-sm text-gray-900 dark:text-white mt-0.5" style={{ fontWeight: 600 }}>
        {value} <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500" style={{ fontWeight: 400 }}>{unit}</span>
      </p>
    </div>
  );
}








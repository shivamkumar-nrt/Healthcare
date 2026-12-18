"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
// @ts-nocheck
import { useCallback, useState, useEffect } from "react";
import {
  ArrowRightLeft,
  LogOut,
  Droplets,
  Calendar,
  AlertTriangle,
  Stethoscope,
  BedDouble,
  Clock,
  Activity,
  Heart,
  Thermometer,
  Wind,
  IndianRupee,
  CheckCircle,
  Phone,
  User,
  ClipboardList,
  Plus,
  Syringe,
  Ban,
  FileText,
  Tag,
  ShieldCheck,
  Edit,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AdmissionSurgeryPanel } from "./AdmissionSurgeryPanel";
import { DischargePanel } from "./DischargePanel";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import {
  ipdAdmissionsService,
  calculateAdmissionStayDays,
  type AdmissionResponseDto,
  type IpdBedStays,
} from "@/services/ipd-admissions.service";
import {
  ipdClinicalService,
  type MedicationAdministrationResponseDto,
  type NursingNoteResponseDto,
  type VitalRecordResponseDto,
} from "@/services/ipd-clinical.service";
import { useAdmissionPrint } from "./AdmissionPrintSheets";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { EditAdmissionDialog } from "./EditAdmissionDialog";
import { BedStaysTable } from "./beds/BedStaysTable";
import { VisitsNotesPanel } from "./VisitsNotesPanel";
import { NursingCarePanel } from "./NursingCarePanel";
import { BillingPanel } from "./BillingPanel";
import { AdmissionInsurancePanel } from "./AdmissionInsurancePanel";
import { ConsultsPanel } from "./ConsultsPanel";
import { AdmissionDietPanel } from "./DietPanel";
import { AdmissionInfectionPanel } from "./InfectionPanel";
import { NEWS_STYLE } from "./nursing-care.helpers";
import {
  DueDosesSummary,
  LatestNotesSummary,
  MarPanel,
} from "./AdmissionChartPanels";
import { OrdersPanel } from "./OrdersPanel";
import { ConsentDocuments } from "./ConsentDocuments";
import {
  TransferBedDialog,
  transferTargetFromAdmission,
  type TransferTarget,
} from "./beds/TransferBedDialog";
import {
  DischargeAdmissionDialog,
  dischargeTargetFromAdmission,
  type DischargeTarget,
} from "./beds/DischargeAdmissionDialog";
import { formatPrintDateTime } from "./admission-print";
import { bpLevel } from "./nursing-vitals.helpers";

// ── Folder-style tab classes ──
const tabFirst =
  "flex-1 rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 px-4 py-2.5 shadow-none data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]";
const tabMid =
  "flex-1 rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 px-4 py-2.5 shadow-none -ml-[1px] data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]";

const formatINR = (val: number) => "₹" + val.toLocaleString("en-IN");

export function ViewAdmissionPage({ id }: { id: string }) {
  const [activeTab, setActiveTab] = useState("overview");
  // `?tab=` opens a tab directly - the consult queue on the dashboard links to
  // `?tab=consults` (BR-05.4). Read once, on arrival.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab) setActiveTab(tab);
  }, []);
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();

  const [admission, setAdmission] = useState<AdmissionResponseDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [vitalRecords, setVitalRecords] = useState<VitalRecordResponseDto[]>([]);
  const [isLoadingVitals, setIsLoadingVitals] = useState(true);
  const { print, sheet: printSheet } = useAdmissionPrint();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canEditAdmission =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:update");
  const canUploadConsent =
    !permissionsLoading &&
    (hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:create") ||
      hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:update"));
  const canTransfer =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:transfer");
  const canDischarge =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:discharge");
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<TransferTarget | null>(null);
  const [dischargeTarget, setDischargeTarget] = useState<DischargeTarget | null>(null);
  const [bedStays, setBedStays] = useState<IpdBedStays | null>(null);

  const [nursingNotes, setNursingNotes] = useState<NursingNoteResponseDto[] | null>(null);
  const [doses, setDoses] = useState<MedicationAdministrationResponseDto[] | null>(null);
  const reloadDoses = useCallback(() => {
    ipdClinicalService
      .listMedications({ admissionId: id })
      .then(setDoses)
      .catch((error) => console.error("Failed to load medication chart", error));
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    ipdClinicalService
      .listNursingNotes({ admissionId: id })
      .then((rows) => !cancelled && setNursingNotes(rows))
      .catch((error) => {
        console.error("Failed to load nursing notes", error);
        if (!cancelled) setNursingNotes([]);
      });
    ipdClinicalService
      .listMedications({ admissionId: id })
      .then((rows) => !cancelled && setDoses(rows))
      .catch((error) => {
        console.error("Failed to load medication chart", error);
        if (!cancelled) setDoses([]);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const loadBedStays = useCallback(() => {
    ipdAdmissionsService
      .getBedStays(id)
      .then(setBedStays)
      .catch((error) => console.error("Failed to load bed history", error));
  }, [id]);

  useEffect(() => {
    loadBedStays();
  }, [loadBedStays]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setIsLoading(true);
        setLoadError(false);
        const data = await ipdAdmissionsService.getAdmission(id);
        if (!cancelled) setAdmission(data);
      } catch (error) {
        console.error("Failed to load admission", error);
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setIsLoadingVitals(true);
        const data = await ipdClinicalService.listVitals({ admissionId: id });
        if (!cancelled) setVitalRecords(data);
      } catch (error) {
        console.error("Failed to load vitals", error);
      } finally {
        if (!cancelled) setIsLoadingVitals(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p className="text-sm text-gray-600 dark:text-zinc-400">Loading admission...</p>
      </div>
    );
  }

  if (!admission || loadError) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>
            Admission Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The admission record you're looking for doesn't exist.
          </p>
          <Button onClick={() => navigateTo("/ipd/admissions")}>
            Back to Admissions
          </Button>
        </div>
      </div>
    );
  }

  const durationDays = calculateAdmissionStayDays(admission.admittedOn, admission.dischargedOn);
  const age = admission.patientAge ?? 0;
  const gender = admission.patientGender ?? "—";
  const bloodGroup = admission.patientBloodGroup ?? "—";
  const allergies = admission.patientAllergies ?? [];
  const uhid = admission.patientUhid ?? "—";
  const admittingDoctor = admission.doctorName;
  const department = admission.departmentName ?? "—";
  const chiefComplaints = admission.chiefComplaints ?? [];
  const initials = admission.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
  // Only bed charges are connected to this admission so far. Doctor visits,
  // medicines, lab and the rest join the bill with the IPD billing milestone,
  // so nothing else is shown rather than made-up amounts.
  const bedCharges = bedStays?.totalAmount ?? 0;
  const balance = bedCharges - admission.advanceDeposit;

  // Vitals status helpers — driven by the most recently recorded real vitals, if any
  const latestVital = vitalRecords[0] ?? null;

  const statusStyles = {
    normal: { bg: "bg-emerald-50 dark:bg-emerald-950/30", border: "border-emerald-200 dark:border-emerald-800/50", iconBg: "bg-emerald-100 dark:bg-emerald-900/50", badge: "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400" },
    warning: { bg: "bg-amber-50 dark:bg-amber-950/30", border: "border-amber-200 dark:border-amber-800/50", iconBg: "bg-amber-100 dark:bg-amber-900/50", badge: "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400" },
    critical: { bg: "bg-red-50 dark:bg-red-950/30", border: "border-red-200 dark:border-red-800/50", iconBg: "bg-red-100 dark:bg-red-900/50", badge: "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400" },
  };

  let vitalsCards: {
    label: string;
    value: string;
    unit: string;
    icon: typeof Activity;
    color: string;
    status: "normal" | "warning" | "critical";
    statusLabel: string;
  }[] = [];

  if (latestVital) {
    // No vital is mandatory: a card for something not measured shows a dash.
    const level = bpLevel(latestVital.bp);
    const bpStatus = level === "high" ? "critical" : level === "elevated" ? "warning" : "normal";
    const pulse = latestVital.pulse;
    const pulseStatus = pulse === null ? "normal" : pulse > 100 || pulse < 60 ? "critical" : pulse > 90 ? "warning" : "normal";
    const temp = latestVital.temperature;
    const tempStatus = temp === null ? "normal" : temp > 100.4 ? "critical" : temp > 99.5 ? "warning" : "normal";
    const spo2 = latestVital.spo2;
    const spo2Status = spo2 === null ? "normal" : spo2 < 90 ? "critical" : spo2 < 95 ? "warning" : "normal";
    const rr = latestVital.respiratoryRate;
    const rrStatus = rr === null ? "normal" : rr > 20 || rr < 12 ? "critical" : rr > 18 ? "warning" : "normal";

    vitalsCards = [
      { label: "BLOOD PRESSURE", value: latestVital.bp ?? "—", unit: "mmHg", icon: Activity, color: "text-red-500 dark:text-red-400", status: bpStatus, statusLabel: bpStatus === "critical" ? "High" : bpStatus === "warning" ? "Elevated" : "Normal" },
      { label: "PULSE RATE", value: pulse !== null ? String(pulse) : "—", unit: "bpm", icon: Heart, color: "text-pink-500 dark:text-pink-400", status: pulseStatus, statusLabel: pulseStatus === "critical" ? "Abnormal" : "Normal" },
      { label: "TEMPERATURE", value: temp !== null ? String(temp) : "—", unit: "°F", icon: Thermometer, color: "text-orange-500 dark:text-orange-400", status: tempStatus, statusLabel: tempStatus === "critical" ? "Fever" : tempStatus === "warning" ? "Low-grade" : "Normal" },
      { label: "OXYGEN SAT.", value: spo2 !== null ? `${spo2}` : "—", unit: "%", icon: Droplets, color: "text-sky-500 dark:text-sky-400", status: spo2Status, statusLabel: spo2Status === "critical" ? "Low" : spo2Status === "warning" ? "Borderline" : "Normal" },
      { label: "RESP. RATE", value: rr !== null ? String(rr) : "—", unit: "/min", icon: Wind, color: "text-teal-500 dark:text-teal-400", status: rrStatus, statusLabel: rrStatus === "critical" ? "Abnormal" : "Normal" },
    ];
  }

  return (
    <>
      <PageHeader
        title="Admission Details"
        breadcrumbs={[
          { label: "IPD", onClick: () => navigateTo("/ipd/dashboard") },
          { label: "Admissions", onClick: () => navigateTo("/ipd/admissions") },
          { label: admission.patientName },
        ]}
        actions={[
          {
            label: "Admission Slip",
            icon: FileText,
            onClick: () => print(admission, "slip"),
            variant: "outline" as const,
          },
          {
            label: "Wristband",
            icon: Tag,
            onClick: () => print(admission, "wristband"),
            variant: "outline" as const,
          },
          ...(admission.status === "Active" && canEditAdmission
            ? [
                {
                  label: "Edit Admission",
                  icon: Edit,
                  onClick: () => setIsEditOpen(true),
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(admission.status === "Active" && canTransfer
            ? [
                {
                  label: "Transfer Bed",
                  icon: ArrowRightLeft,
                  onClick: () => setTransferTarget(transferTargetFromAdmission(admission)),
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(admission.status === "Active" && canDischarge
            ? [
                {
                  label: "Discharge",
                  icon: LogOut,
                  onClick: () => setDischargeTarget(dischargeTargetFromAdmission(admission)),
                  variant: "outline" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* ── Profile Header Section ── */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback
                  className="text-white text-2xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2
                    className="text-xl text-gray-900 dark:text-white hover:text-[var(--brand-primary)] hover:underline cursor-pointer"
                    style={{ fontWeight: 600 }}
                    onClick={() => openPatientDetail(admission.patientId, admission.patientName)}
                  >
                    {admission.patientName}
                  </h2>
                  <div className="flex items-center gap-2">
                    <Badge
                      className={
                        admission.status === "Active"
                          ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400 w-fit"
                          : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400 w-fit"
                      }
                    >
                      {admission.status === "Active" ? (
                        <CheckCircle className="w-3 h-3 mr-1" />
                      ) : (
                        <Ban className="w-3 h-3 mr-1" />
                      )}
                      {admission.status}
                    </Badge>
                    <Badge
                      className={
                        admission.admissionType === "Emergency"
                          ? "bg-red-100 dark:bg-red-900/20 text-red-800 dark:text-red-400 w-fit"
                          : admission.admissionType === "Planned"
                          ? "bg-blue-100 dark:bg-blue-900/20 text-blue-800 dark:text-blue-400 w-fit"
                          : "bg-purple-100 dark:bg-purple-900/20 text-purple-800 dark:text-purple-400 w-fit"
                      }
                    >
                      {admission.admissionType}
                    </Badge>
                    {admission.isMlc && (
                      <Badge className="bg-red-100 dark:bg-red-900/20 text-red-800 dark:text-red-400 w-fit">
                        <AlertTriangle className="w-3 h-3 mr-1" />
                        MLC
                      </Badge>
                    )}
                    {allergies.length > 0 && (
                      <Badge className="bg-red-100 dark:bg-red-900/20 text-red-800 dark:text-red-400 w-fit">
                        <AlertTriangle className="w-3 h-3 mr-1" />
                        {allergies.join(", ")}
                      </Badge>
                    )}
                  </div>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {gender}, {age} years &middot; {bloodGroup}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                  {uhid} &middot; Admitted {new Date(admission.admittedOn).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                </p>
              </div>
              {/* Stats */}
              <div className="flex gap-3 shrink-0 flex-wrap">
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Day {durationDays}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Stay</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{admission.bedNumber}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{admission.ward}</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{formatINR(bedCharges)}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Bed Charges</div>
                </div>
              </div>
            </div>
          </div>

          {/* ── Tabs ── */}
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full gap-0">
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto border-b border-gray-200 dark:border-zinc-800">
              <TabsTrigger value="overview" className={tabFirst}>Overview</TabsTrigger>
              <TabsTrigger value="notes" className={tabMid}>Visits &amp; Notes</TabsTrigger>
              <TabsTrigger value="consults" className={tabMid}>Consults</TabsTrigger>
              <TabsTrigger value="orders" className={tabMid}>Orders</TabsTrigger>
              <TabsTrigger value="medications" className={tabMid}>Medications</TabsTrigger>
              <TabsTrigger value="vitals" className={tabMid}>Vitals</TabsTrigger>
              <TabsTrigger value="nursing" className={tabMid}>Nursing</TabsTrigger>
              <TabsTrigger value="diet" className={tabMid}>Diet</TabsTrigger>
              <TabsTrigger value="infection" className={tabMid}>Infection</TabsTrigger>
              <TabsTrigger value="billing" className={tabMid}>Billing</TabsTrigger>
              <TabsTrigger value="insurance" className={tabMid}>Insurance</TabsTrigger>
              <TabsTrigger value="surgery" className={tabMid}>Surgery</TabsTrigger>
              <TabsTrigger value="discharge" className={tabMid}>Discharge</TabsTrigger>
            </TabsList>

            {/* ═══════════ Overview Tab ═══════════ */}
            <TabsContent value="overview" className="mt-0 p-0">
              {/* Admission Information */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Admission Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Admission details, doctor, and ward assignment.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Admitting Doctor</p>
                      <div className="flex items-center gap-1.5">
                        <Stethoscope className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admittingDoctor}</p>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Department</p>
                      <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{department}</p>
                    </div>
                  </div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Ward / Bed</p>
                      <div className="flex items-center gap-1.5">
                        <BedDouble className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admission.ward} / {admission.bedNumber}</p>
                        <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400 ml-1">
                          {admission.bedType}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
                        {[admission.roomName, admission.floorName, admission.buildingName].filter(Boolean).join(" · ")}
                        {admission.ratePerDay ? ` · ${formatINR(admission.ratePerDay)}/day` : ""}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Referral Source</p>
                      <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admission.referralSource}</p>
                      {/* The OPD or Emergency visit this stay came from (BR-02.2). */}
                      {admission.appointmentId && (
                        <button
                          type="button"
                          onClick={() => navigateTo(`/opd/consultations/${admission.appointmentId}/view`)}
                          className="mt-1 inline-flex items-center gap-1 text-xs text-sky-700 hover:underline dark:text-sky-400"
                        >
                          <Stethoscope className="h-3.5 w-3.5" />
                          Admitted from an OPD consultation
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Admitted On</p>
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>
                          {new Date(admission.admittedOn).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                        </p>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Expected Discharge</p>
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>
                          {admission.expectedDischarge
                            ? new Date(admission.expectedDischarge).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
                            : "—"}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Diagnosis & Clinical */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Diagnosis & Clinical
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Provisional diagnosis, complaints, and allergies.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Provisional Diagnosis</p>
                      <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admission.provisionalDiagnosis}</p>
                      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">ICD: {admission.icdCode ?? "—"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Blood Group</p>
                      <div className="flex items-center gap-1.5">
                        <Droplets className="w-3.5 h-3.5 text-red-500" />
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{bloodGroup}</p>
                      </div>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Chief Complaints</p>
                    <div className="flex flex-wrap gap-1">
                      {chiefComplaints.map((c, i) => (
                        <Badge key={i} variant="outline" className="text-xs px-2 py-0.5 border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300">
                          {c}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Allergies</p>
                    {allergies.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {allergies.map((a) => (
                          <Badge key={a} variant="outline" className="text-xs px-2 py-0.5 bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800">
                            <AlertTriangle className="w-3 h-3 mr-1" />
                            {a}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-400 dark:text-zinc-500">No allergies recorded.</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Consent & Medico-Legal */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Consent & Medico-Legal
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    General admission consent and MLC details.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">General Consent</p>
                      {admission.consentObtained ? (
                        <div className="flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-green-600 dark:text-green-400" />
                          <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>
                            Given by {admission.consentGivenBy ?? "—"}
                            {admission.consentSignerName ? ` — ${admission.consentSignerName}` : ""}
                          </p>
                        </div>
                      ) : (
                        <p className="text-sm text-amber-600 dark:text-amber-400" style={{ fontWeight: 500 }}>Not recorded</p>
                      )}
                      {admission.consentRecordedAt && (
                        <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                          Recorded {formatPrintDateTime(admission.consentRecordedAt)}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Medico-Legal Case</p>
                      {admission.isMlc ? (
                        <div className="flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-500" />
                          <p className="text-sm text-red-600 dark:text-red-400" style={{ fontWeight: 500 }}>
                            MLC {admission.mlcNumber}
                          </p>
                        </div>
                      ) : (
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>No</p>
                      )}
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-2">Signed Consent Form</p>
                    <ConsentDocuments
                      admissionId={admission.id}
                      defaultSigner={admission.consentGivenBy === "Attendant" ? "Attendant" : "Patient"}
                      defaultSignerName={admission.consentSignerName ?? ""}
                      canUpload={canUploadConsent}
                      canRemove={canEditAdmission}
                    />
                  </div>
                  {admission.isMlc && (
                    <div className="grid md:grid-cols-3 gap-4">
                      <div>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Police Station</p>
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admission.mlcPoliceStation ?? "—"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Police Informed On</p>
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{formatPrintDateTime(admission.mlcInformedOn)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Officer / Brought By</p>
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admission.mlcOfficerName ?? "—"}</p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Current Vitals — Full Width */}
              <div className="px-4 md:px-6 py-4 md:py-6">
                <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                      Current Vitals
                    </h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                      {isLoadingVitals
                        ? "Loading vitals…"
                        : latestVital
                        ? <>Latest vitals recorded at {new Date(latestVital.recordedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} by {latestVital.recordedByName}.</>
                        : "No vitals recorded yet for this admission."}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-8 border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800"
                    onClick={() => setActiveTab("vitals")}
                  >
                    <Activity className="w-3 h-3 mr-1" />
                    View Full Vitals Log ({vitalRecords.length})
                  </Button>
                </div>
                {isLoadingVitals ? (
                  <div className="text-sm text-gray-400 dark:text-zinc-500 py-4">Loading vitals…</div>
                ) : !latestVital ? (
                  <div className="text-sm text-gray-400 dark:text-zinc-500 py-4">No vitals recorded yet.</div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    {vitalsCards.map((v) => {
                      const s = statusStyles[v.status];
                      return (
                        <div key={v.label} className={`relative rounded-xl border ${s.border} ${s.bg} p-3.5 transition-all hover:shadow-md`}>
                          <div className="flex items-center justify-between mb-3">
                            <div className={`w-8 h-8 rounded-lg ${s.iconBg} flex items-center justify-center`}>
                              <v.icon className={`w-4 h-4 ${v.color}`} />
                            </div>
                            <span className={`text-[0.625rem] px-2 py-0.5 rounded-full ${s.badge}`} style={{ fontWeight: 600 }}>
                              {v.statusLabel}
                            </span>
                          </div>
                          <div className="flex items-baseline gap-1">
                            <span className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{v.value}</span>
                            <span className="text-xs text-gray-400 dark:text-zinc-500" style={{ fontWeight: 500 }}>{v.unit}</span>
                          </div>
                          <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-widest mt-1" style={{ fontWeight: 600 }}>{v.label}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Quick Summary — Pending Orders & Active Meds */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Active Summary
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Doses due and the latest nursing notes at a glance.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs text-gray-500 dark:text-zinc-500" style={{ fontWeight: 500 }}>Doses Due</p>
                      <span className="text-xs text-[var(--brand-primary)] cursor-pointer" onClick={() => setActiveTab("medications")}>View all</span>
                    </div>
                    <DueDosesSummary doses={doses} />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs text-gray-500 dark:text-zinc-500" style={{ fontWeight: 500 }}>Latest Nursing Notes</p>
                      <span className="text-xs text-[var(--brand-primary)] cursor-pointer" onClick={() => setActiveTab("notes")}>View all</span>
                    </div>
                    <LatestNotesSummary notes={nursingNotes} />
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Emergency Contact & Payment */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Contact & Payment
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Emergency contact and payment information.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  {/* Emergency Contact */}
                  <div className="space-y-3">
                    <p className="text-xs text-gray-500 dark:text-zinc-500" style={{ fontWeight: 500 }}>Emergency Contact</p>
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center gap-2">
                        <User className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                        <span className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admission.emergencyContact} ({admission.relationship})</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                        <span className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admission.emergencyPhone}</span>
                      </div>
                    </div>
                  </div>
                  {/* Payment */}
                  <div className="space-y-3">
                    <p className="text-xs text-gray-500 dark:text-zinc-500" style={{ fontWeight: 500 }}>Payment Information</p>
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mb-0.5">Payment Mode</p>
                          <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admission.paymentMode}</p>
                        </div>
                        {admission.insuranceProvider && (
                          <div>
                            <p className="text-xs text-gray-500 dark:text-zinc-500 mb-0.5">Insurance</p>
                            <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{admission.insuranceProvider}</p>
                            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{admission.policyNumber}</p>
                          </div>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-gray-200 dark:border-zinc-800">
                        <div>
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mb-0.5">Bed Charges</p>
                          <p className="text-sm text-black dark:text-white" style={{ fontWeight: 600 }}>{formatINR(bedCharges)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mb-0.5">Advance</p>
                          <p className="text-sm text-emerald-600 dark:text-emerald-400" style={{ fontWeight: 500 }}>{formatINR(admission.advanceDeposit)}</p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mb-0.5">Balance</p>
                          <p className="text-sm text-red-600 dark:text-red-400" style={{ fontWeight: 600 }}>{formatINR(balance)}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Quick Links */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                    Quick Actions
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Navigate to related modules.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-8 border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800"
                    onClick={() => openPatientDetail(admission.patientId, admission.patientName)}
                  >
                    <User className="w-3 h-3 mr-1" />
                    View Patient Profile
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-8 border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800"
                    onClick={() => navigateTo("/opd/consultations")}
                  >
                    <Stethoscope className="w-3 h-3 mr-1" />
                    OPD Consultations
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-8 border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800"
                    onClick={() => navigateTo("/billing/invoices")}
                  >
                    <IndianRupee className="w-3 h-3 mr-1" />
                    Billing
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-8 border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800"
                    onClick={() => navigateTo("/ipd/nursing-station")}
                  >
                    <ClipboardList className="w-3 h-3 mr-1" />
                    Nursing
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-8 border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800"
                    onClick={() => navigateTo("/ipd/ot-schedule")}
                  >
                    <Syringe className="w-3 h-3 mr-1" />
                    OT Schedule
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* ═══════════ Visits & Notes Tab ═══════════ */}
            <TabsContent value="notes" className="mt-0 p-0">
              <VisitsNotesPanel admissionId={id} isActive={admission.status === "Active"} nursingNotes={nursingNotes} />
            </TabsContent>

            {/* ═══════════ Consults Tab (BR-05.4) ═══════════ */}
            <TabsContent value="consults" className="mt-0 p-0">
              <ConsultsPanel admissionId={id} isActive={admission.status === "Active"} />
            </TabsContent>

            {/* ═══════════ Orders Tab ═══════════ */}
            <TabsContent value="orders" className="mt-0 p-0">
              <OrdersPanel admissionId={id} isActive={admission.status === "Active"} onChanged={reloadDoses} />
            </TabsContent>

            {/* ═══════════ Medications Tab ═══════════ */}
            <TabsContent value="medications" className="mt-0 p-0">
              <MarPanel
                doses={doses}
                isLoading={doses === null}
                onOpenNursingStation={() => navigateTo("/ipd/nursing-station")}
              />
            </TabsContent>

            {/* ═══════════ Vitals Tab ═══════════ */}
            <TabsContent value="vitals" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Vitals History</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400">All vitals recorded during this admission.</p>
                  </div>
                  <Button
                    size="sm"
                    className="text-xs text-white"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                    onClick={() => navigateTo("/ipd/nursing-station")}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Record Vitals
                  </Button>
                </div>
                <div className="overflow-x-auto -mx-4 md:-mx-6">
                  <table className="w-full">
                    <thead className="bg-gray-50 dark:bg-zinc-900">
                      <tr className="border-y border-gray-200 dark:border-zinc-800">
                        <th className="text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Time</th>
                        <th className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Warning score</th>
                        <th className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>BP</th>
                        <th className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Pulse</th>
                        <th className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>Temp</th>
                        <th className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>SpO2</th>
                        <th className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>RR</th>
                        <th className="text-left py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider hidden md:table-cell" style={{ fontWeight: 500 }}>Recorded By</th>
                      </tr>
                    </thead>
                    <tbody>
                      {isLoadingVitals ? (
                        <tr>
                          <td colSpan={7} className="py-6 px-3 text-center text-sm text-gray-500 dark:text-zinc-400">
                            Loading vitals…
                          </td>
                        </tr>
                      ) : vitalRecords.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-6 px-3 text-center text-sm text-gray-500 dark:text-zinc-400">
                            No vitals recorded yet
                          </td>
                        </tr>
                      ) : vitalRecords.map((v) => {
                        const level = bpLevel(v.bp);
                        const bpHigh = level === "high";
                        const bpElevated = level === "elevated";
                        return (
                          <tr key={v.id} className="border-b border-gray-100 dark:border-zinc-800/60 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/40">
                            <td className="py-2 px-3">
                              <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                                {new Date(v.recordedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-center">
                              {v.newsBand ? (
                                <span title={v.newsAdvice ?? undefined} className={`inline-block rounded-full border px-1.5 py-px text-[0.625rem] ${NEWS_STYLE[v.newsBand] ?? ""}`}>
                                  {v.newsScore} · {v.newsBand}
                                </span>
                              ) : (
                                <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <span className={`text-xs ${bpHigh ? "text-red-500" : bpElevated ? "text-amber-500" : "text-gray-700 dark:text-zinc-300"}`} style={{ fontWeight: 600 }}>
                                {v.bp ?? "—"}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-center">
                              <span className={`text-xs ${v.pulse != null && (v.pulse > 100 || v.pulse < 60) ? "text-red-500" : "text-gray-700 dark:text-zinc-300"}`} style={{ fontWeight: 500 }}>
                                {v.pulse ?? "—"}
                              </span>
                            </td>
                            <td className="py-2 px-2 text-center">
                              {v.temperature === null ? (
                                <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>
                              ) : (
                                <span className={`text-xs ${v.temperature > 100.4 ? "text-red-500" : v.temperature > 99 ? "text-amber-500" : "text-gray-700 dark:text-zinc-300"}`} style={{ fontWeight: 500 }}>
                                  {v.temperature}°F
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-center">
                              {v.spo2 === null ? (
                                <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>
                              ) : (
                                <span className={`text-xs ${v.spo2 < 90 ? "text-red-500" : v.spo2 < 95 ? "text-amber-500" : "text-gray-700 dark:text-zinc-300"}`} style={{ fontWeight: 500 }}>
                                  {v.spo2}%
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-center">
                              <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{v.respiratoryRate ?? "—"}</span>
                            </td>
                            <td className="py-2 px-2 hidden md:table-cell">
                              <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{v.recordedByName}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </TabsContent>

            {/* ═══════════ Nursing Tab ═══════════ */}
            <TabsContent value="nursing" className="mt-0 p-0">
              <NursingCarePanel admissionId={id} isActive={admission.status === "Active"} />
            </TabsContent>

            {/* ═══════════ Diet Tab (BR-07) ═══════════ */}
            <TabsContent value="diet" className="mt-0 p-0">
              <AdmissionDietPanel admissionId={id} />
            </TabsContent>

            {/* ═══════════ Infection control (BRD 6.18) ═══════════ */}
            <TabsContent value="infection" className="mt-0 p-0">
              <AdmissionInfectionPanel admissionId={id} />
            </TabsContent>

            {/* ═══════════ Billing Tab ═══════════ */}
            <TabsContent value="billing" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                <div className="mb-6">
                  <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Bed History &amp; Charges</h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 mb-3">
                    Every bed this admission has used, at the ward rate when the patient moved in. Each calendar day is charged once; on a transfer day the new bed&apos;s rate applies.
                  </p>
                  {bedStays ? (
                    <BedStaysTable stays={bedStays} />
                  ) : (
                    <p className="text-xs text-gray-500 dark:text-zinc-400">Loading bed history...</p>
                  )}
                </div>
                {!permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:ipd.billing:read") ? (
                  <>
                    <div className="mb-3">
                      <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Bill &amp; Payments</h3>
                      <p className="text-xs text-gray-600 dark:text-zinc-400">
                        Bed, doctor-visit and nursing days are charged automatically. Add anything else by hand. Nothing is ever edited: a wrong charge is reversed and a wrong bill is cancelled.
                      </p>
                    </div>
                    <BillingPanel admissionId={id} isDischarged={admission.status !== "Active"} />
                  </>
                ) : (
                  <p className="text-xs text-gray-500 dark:text-zinc-400">You do not have access to the bill for this admission.</p>
                )}
              </div>
            </TabsContent>

            {/* ═══════════ Insurance Tab ═══════════ */}
            <TabsContent value="insurance" className="mt-0 p-0">
              {!permissionsLoading &&
              (hasPermissionSlug(permissionSlugs, "tenant:ipd.billing:read") ||
                hasPermissionSlug(permissionSlugs, "tenant:insurance.pre-authorization:read")) ? (
                <AdmissionInsurancePanel
                  admissionId={id}
                  patientId={admission.patientId}
                  patientName={admission.patientName ?? ""}
                />
              ) : (
                <p className="px-4 md:px-6 py-6 text-xs text-gray-500 dark:text-zinc-400">
                  You do not have access to the insurance position for this admission.
                </p>
              )}
            </TabsContent>

            {/* ═══════════ Surgery Tab ═══════════ */}
            <TabsContent value="surgery" className="mt-0 p-0">
              <AdmissionSurgeryPanel admissionId={id} isActive={admission.status === "Active"} />
            </TabsContent>

            {/* ═══════════ Discharge Tab ═══════════ */}
            <TabsContent value="discharge" className="mt-0 p-0">
              <DischargePanel
                admission={admission}
                onDischarge={() => setDischargeTarget(dischargeTargetFromAdmission(admission))}
              />
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {printSheet}
      <EditAdmissionDialog
        admission={isEditOpen ? admission : null}
        onClose={() => setIsEditOpen(false)}
        onSaved={(updated) => {
          setAdmission(updated);
          setIsEditOpen(false);
        }}
      />
      <TransferBedDialog
        target={transferTarget}
        onClose={() => setTransferTarget(null)}
        onTransferred={(updated) => {
          setAdmission(updated);
          setTransferTarget(null);
          loadBedStays();
        }}
      />
      <DischargeAdmissionDialog
        target={dischargeTarget}
        onClose={() => setDischargeTarget(null)}
        onDischarged={(updated) => {
          setAdmission(updated);
          setDischargeTarget(null);
          loadBedStays();
        }}
      />
    </>
  );
}

export default ViewAdmissionPage;






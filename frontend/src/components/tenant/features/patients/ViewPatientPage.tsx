"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Edit,
  CheckCircle,
  Ban,
  Droplets,
  Calendar,
  AlertTriangle,
  Pill,
  Stethoscope,
  CalendarClock,
  Building2,
  FileText,
  FlaskConical,
  Receipt,
  Eye,
  Download,
  Activity,
  Heart,
  Thermometer,
  Wind,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useParams, useSearchParams } from "next/navigation";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  useCanManagePatients,
  usePatientFormModal,
} from "@/components/tenant/features/patients/patient-form-modal-context";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import { displayOptionalText } from "@/lib/display-value";
import { formatPatientAgeLong } from "@/components/tenant/features/patients/patient-age";
import { formatPhoneForDisplay } from "@/lib/phone-format";
import {
  getPatientById,
  type PatientDetail,
} from "@/services/patients.service";
import {
  listPatientDocuments,
  type PatientDocument,
} from "@/services/patient-documents.service";
import {
  documentRepositoryService,
  type DocumentRepositoryPatientCopy,
} from "@/services/document-repository.service";
import { formatOptionalPatientDate } from "./view-patient.formatters";
import { displayRef } from "@/lib/display-ref";

// ── Folder-style tab classes ──
const tabFirst =
  "flex-1 rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 px-4 py-2.5 shadow-none data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]";
const tabMid =
  "flex-1 rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 px-4 py-2.5 shadow-none -ml-[1px] data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]";

const patientDetailTabs = new Set([
  "overview",
  "visits",
  "prescriptions",
  "lab-reports",
  "documents",
  "invoices",
]);

function countByStatus(
  items: Array<{ status: string }>,
  expectedStatus: string,
): number {
  return items.filter(
    (item) => item.status.toLowerCase() === expectedStatus.toLowerCase(),
  ).length;
}

function sumInvoiceAmounts(
  items: Array<{ amount: number; status: string }>,
  status?: string,
): number {
  return items
    .filter((item) =>
      status ? item.status.toLowerCase() === status.toLowerCase() : true,
    )
    .reduce((sum, item) => sum + item.amount, 0);
}

function countVisitType(
  items: Array<{ type: string }>,
  visitType: string,
): number {
  return items.filter(
    (item) => item.type.toLowerCase() === visitType.toLowerCase(),
  ).length;
}

/** A read-only label/value pair, in the same shape the sections above use. */
function ViewField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{label}</p>
      <p
        className="text-sm text-black dark:text-white"
        style={{ fontWeight: 500 }}
      >
        {value}
      </p>
    </div>
  );
}

function getLabStatusBadgeClass(status: string): string {
  const normalized = status.toLowerCase();
  if (
    normalized === "normal" ||
    normalized === "completed" ||
    normalized === "delivered"
  ) {
    return "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800";
  }
  if (
    normalized === "pending" ||
    normalized === "sample collected" ||
    normalized === "processing"
  ) {
    return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800";
  }
  if (normalized === "cancelled") {
    return "border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400";
  }
  return "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800";
}

export interface ViewPatientPageProps {
  /**
   * Patient to render. Omitted on the routed page (the id comes from the URL);
   * supplied when the record is embedded, e.g. in the patient quick-view modal.
   */
  patientId?: string;
  /**
   * "modal" drops the page chrome (page header + page padding) and keeps the
   * record inside its container, so the same record can be shown over whatever
   * screen the user is already on.
   */
  variant?: "page" | "modal";
  /**
   * Called instead of routing directly, so an embedding surface can close
   * itself first. Defaults to the dashboard's own navigation.
   */
  onNavigate?: (url: string) => void;
}

export function ViewPatientPage({
  patientId,
  variant = "page",
  onNavigate,
}: ViewPatientPageProps = {}) {
  const phoneCurrency = useTenantPhoneCurrency();
  const params = useParams<{ id?: string }>();
  const searchParams = useSearchParams();
  const isModal = variant === "modal";
  const routeId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const id = patientId ?? routeId;
  const [activeTab, setActiveTab] = useState("overview");
  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [documents, setDocuments] = useState<PatientDocument[]>([]);
  const [repositoryDocuments, setRepositoryDocuments] = useState<
    DocumentRepositoryPatientCopy[]
  >([]);
  const [repositoryDocumentsPage, setRepositoryDocumentsPage] = useState(1);
  const [repositoryDocumentsTotalPages, setRepositoryDocumentsTotalPages] =
    useState(1);
  const [repositoryDocumentsLoading, setRepositoryDocumentsLoading] =
    useState(false);
  const [selectedRepositoryDocument, setSelectedRepositoryDocument] =
    useState<DocumentRepositoryPatientCopy | null>(null);
  const [loading, setLoading] = useState(true);
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { openPatientForm } = usePatientFormModal();
  // Doctors read the record but cannot edit the registration.
  const { canManage: canEditPatient } = useCanManagePatients();
  /**
   * Bumped after an edit lands, to re-run the record's load.
   *
   * The fetch lives inside its effect rather than in a callback of its own, and
   * pulling it out to be called from two places is a larger change than this
   * screen needs — the edit dialog closes over a record that must not still be
   * showing the old name, and this is the smallest thing that guarantees it.
   */
  const [reloadToken, setReloadToken] = useState(0);

  const editPatient = useCallback(() => {
    if (!id) return;
    // Over the record rather than away from it. Saving refreshes what is
    // underneath before the dialog uncovers it.
    openPatientForm({
      patientId: id,
      onSaved: () => setReloadToken((token) => token + 1),
    });
  }, [id, openPatientForm]);

  // Only the routed page takes its tab from the URL — embedded in a modal the
  // query string belongs to whatever screen is underneath.
  useEffect(() => {
    if (isModal) return;
    const requestedTab = searchParams.get("tab");
    if (requestedTab && patientDetailTabs.has(requestedTab)) {
      setActiveTab(requestedTab);
    }
  }, [isModal, searchParams]);

  const goTo = useCallback(
    (url: string) => {
      if (onNavigate) {
        onNavigate(url);
        return;
      }
      navigateTo(url);
    },
    [navigateTo, onNavigate],
  );

  const loadRepositoryPatientCopies = useCallback(
    async (targetPage: number, append: boolean) => {
      if (!id) {
        return;
      }

      try {
        setRepositoryDocumentsLoading(true);
        const response = await documentRepositoryService.listPatientCopies({
          patientId: id,
          page: targetPage,
          limit: 5,
        });
        setRepositoryDocuments((current) =>
          append ? [...current, ...response.data] : response.data,
        );
        setRepositoryDocumentsPage(targetPage);
        setRepositoryDocumentsTotalPages(response.meta.totalPages ?? 1);
      } catch (error) {
        if (append) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Failed to load repository documents",
          );
        } else {
          setRepositoryDocuments([]);
          setRepositoryDocumentsTotalPages(1);
        }
      } finally {
        setRepositoryDocumentsLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }

    const loadPatient = async () => {
      try {
        setLoading(true);
        const [patientResult, documentsResult] = await Promise.allSettled([
          getPatientById(id),
          listPatientDocuments(id),
        ]);

        if (patientResult.status === "rejected") {
          throw patientResult.reason;
        }

        setPatient(patientResult.value);
        // Documents feed one tab and are gated behind their own permission, so a
        // failure here must not take down the whole record.
        setDocuments(
          documentsResult.status === "fulfilled" ? documentsResult.value : [],
        );
        void loadRepositoryPatientCopies(1, false);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load patient",
        );
        setPatient(null);
        setDocuments([]);
        setRepositoryDocuments([]);
      } finally {
        setLoading(false);
      }
    };

    void loadPatient();
  }, [id, loadRepositoryPatientCopies, reloadToken]);

  const statusHeightClass = isModal ? "h-64" : "h-screen";

  if (loading) {
    return (
      <div className={`flex items-center justify-center ${statusHeightClass}`}>
        <div className="text-sm text-gray-600 dark:text-zinc-400">
          Loading patient details...
        </div>
      </div>
    );
  }

  if (!patient) {
    return (
      <div className={`flex items-center justify-center ${statusHeightClass}`}>
        <div className="text-center">
          <h2
            className="text-xl text-gray-900 dark:text-white mb-2"
            style={{ fontWeight: 600 }}
          >
            Patient Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The patient you&apos;re looking for doesn&apos;t exist.
          </p>
          <Button onClick={() => goTo("/patients/all-patients")}>
            Back to Patients
          </Button>
        </div>
      </div>
    );
  }

  const visitHistoryItems = patient.visitHistory;
  const prescriptionItems = patient.prescriptions;
  const labReportItems = patient.labReports;
  const invoiceItems = patient.invoices;
  const vitalsHistoryItems = patient.vitalsHistory;
  const initials = patient.name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);
  const formattedPhone =
    formatPhoneForDisplay(patient.phone, phoneCurrency) || "N/A";
  const formattedEmergencyPhone =
    formatPhoneForDisplay(patient.emergencyPhone, phoneCurrency) || "N/A";
  const addressMeta = [patient.city, patient.state]
    .map((item) => item.trim())
    .filter(Boolean)
    .concat(patient.pincode?.trim() ? [patient.pincode.trim()] : [])
    .join(", ");
  const ageLabel = patient.dateOfBirth
    ? formatPatientAgeLong(patient.age, "N/A", {
        dateOfBirth: patient.dateOfBirth,
      })
    : "N/A";

  return (
    <>
      {isModal ? (
        <div className="flex flex-wrap items-center justify-end gap-2 pb-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() => goTo(`/patients/all-patients/${id}`)}
          >
            Open full page
          </Button>
          {canEditPatient ? (
            <Button size="sm" onClick={editPatient}>
              <Edit className="mr-2 h-3.5 w-3.5" />
              Edit Patient
            </Button>
          ) : null}
        </div>
      ) : (
        <PageHeader
          title="Patient Details"
          breadcrumbs={[
            { label: "Patients", onClick: () => console.log("Navigate") },
            {
              label: "All Patients",
              onClick: () => goTo("/patients/all-patients"),
            },
            { label: patient.name },
          ]}
          actions={
            canEditPatient
              ? [
                  {
                    label: "Edit Patient",
                    icon: Edit,
                    onClick: editPatient,
                    variant: "primary",
                  },
                ]
              : []
          }
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
      )}

      <div
        className={
          isModal ? "" : `px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`
        }
      >
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* Profile Header Section */}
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
                    className="text-xl text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {patient.name}
                  </h2>
                  <div className="flex items-center gap-2">
                    <Badge
                      className={
                        patient.status === "Active"
                          ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400 w-fit"
                          : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400 w-fit"
                      }
                    >
                      {patient.status === "Active" ? (
                        <CheckCircle className="w-3 h-3 mr-1" />
                      ) : (
                        <Ban className="w-3 h-3 mr-1" />
                      )}
                      {patient.status}
                    </Badge>
                  </div>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {displayOptionalText(patient.gender)}, {ageLabel} &middot;{" "}
                  {displayOptionalText(patient.bloodGroup)}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                  Patient #{displayOptionalText(patient.patientNumber)} &middot;
                  Registered{" "}
                  {formatOptionalPatientDate(patient.registeredDate, {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                  })}
                </p>
              </div>
              {/* Stats */}
              <div className="flex gap-3 shrink-0">
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {patient.totalVisits}
                  </div>
                  <div
                    className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                    style={{ fontWeight: 500 }}
                  >
                    Visits
                  </div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {patient.lastVisit
                      ? formatOptionalPatientDate(
                          patient.lastVisit,
                          { day: "2-digit", month: "short" },
                          "N/A",
                        )
                      : "N/A"}
                  </div>
                  <div
                    className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                    style={{ fontWeight: 500 }}
                  >
                    Last Visit
                  </div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {patient.nextAppointment
                      ? formatOptionalPatientDate(
                          patient.nextAppointment,
                          { day: "2-digit", month: "short" },
                          "N/A",
                        )
                      : "N/A"}
                  </div>
                  <div
                    className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                    style={{ fontWeight: 500 }}
                  >
                    Next Appt
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Tabs Section */}
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full gap-0"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto border-b border-gray-200 dark:border-zinc-800">
              <TabsTrigger value="overview" className={tabFirst}>
                Overview
              </TabsTrigger>
              <TabsTrigger value="visits" className={tabMid}>
                Visits
              </TabsTrigger>
              <TabsTrigger value="prescriptions" className={tabMid}>
                Prescriptions
              </TabsTrigger>
              <TabsTrigger value="lab-reports" className={tabMid}>
                Lab Reports
              </TabsTrigger>
              <TabsTrigger value="documents" className={tabMid}>
                Documents
              </TabsTrigger>
              <TabsTrigger value="invoices" className={tabMid}>
                Invoices
              </TabsTrigger>
            </TabsList>

            {/* ═══════════ Overview Tab ═══════════ */}
            <TabsContent value="overview" className="mt-0 p-0">
              {/* Basic Information Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3
                    className="text-sm text-gray-900 dark:text-white mb-1"
                    style={{ fontWeight: 600 }}
                  >
                    Basic Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Personal details and contact information.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Full Name
                      </p>
                      <p
                        className="text-sm text-black dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.name}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Email Address
                      </p>
                      <p
                        className="text-sm text-black dark:text-white break-all"
                        style={{ fontWeight: 500 }}
                      >
                        {displayOptionalText(patient.email)}
                      </p>
                    </div>
                  </div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Phone Number
                      </p>
                      <p
                        className="text-sm text-black dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {formattedPhone}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Date of Birth
                      </p>
                      <p
                        className="text-sm text-black dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {formatOptionalPatientDate(patient.dateOfBirth, {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                  </div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Gender
                      </p>
                      <p
                        className="text-sm text-black dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {displayOptionalText(patient.gender)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Blood Group
                      </p>
                      <div className="flex items-center gap-1.5">
                        <Droplets className="w-3.5 h-3.5 text-red-500" />
                        <p
                          className="text-sm text-black dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {displayOptionalText(patient.bloodGroup)}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Address
                    </p>
                    <p
                      className="text-sm text-black dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {displayOptionalText(patient.address)}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      {addressMeta || "N/A"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Medical Information Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3
                    className="text-sm text-gray-900 dark:text-white mb-1"
                    style={{ fontWeight: 600 }}
                  >
                    Medical Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Doctor, allergies, conditions and medications.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Primary Doctor
                      </p>
                      <div className="flex items-center gap-1.5">
                        <Stethoscope className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                        <p
                          className="text-sm text-black dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {displayOptionalText(patient.primaryDoctor)}
                        </p>
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Branch
                      </p>
                      <div className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                        <p
                          className="text-sm text-black dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {displayOptionalText(patient.branch)}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">
                      Allergies
                    </p>
                    {patient.allergies.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {patient.allergies.map((a) => (
                          <Badge
                            key={a}
                            variant="outline"
                            className="text-xs px-2 py-0.5 bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800"
                          >
                            <AlertTriangle className="w-3 h-3 mr-1" />
                            {a}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-400 dark:text-zinc-500">
                        N/A
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">
                      Medical History
                    </p>
                    {patient.medicalHistory.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {patient.medicalHistory.map((h) => (
                          <Badge
                            key={h}
                            variant="outline"
                            className="text-xs px-2 py-0.5 border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300"
                          >
                            {h}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-400 dark:text-zinc-500">
                        N/A
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">
                      Current Medications
                    </p>
                    {patient.currentMedications.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {patient.currentMedications.map((m) => (
                          <Badge
                            key={m}
                            variant="outline"
                            className="text-xs px-2 py-0.5 bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800"
                          >
                            <Pill className="w-3 h-3 mr-1" />
                            {m}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-400 dark:text-zinc-500">
                        N/A
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Vitals History Section — Full Width */}
              <div className="px-4 md:px-6 py-4 md:py-6">
                <div className="mb-4">
                  <h3
                    className="text-sm text-gray-900 dark:text-white mb-1"
                    style={{ fontWeight: 600 }}
                  >
                    Vitals History
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Pre-consultation vitals recorded by nursing staff across
                    visits.
                  </p>
                </div>
                <div className="space-y-3">
                  {/* Latest Vitals Summary Cards — Redesigned */}
                  {vitalsHistoryItems.length > 0 &&
                    (() => {
                      const latest = vitalsHistoryItems[0];
                      const [sys, dia] = latest.bp.split("/").map(Number);
                      const bpStatus =
                        sys >= 140 || dia >= 90
                          ? "critical"
                          : sys >= 130 || dia >= 85
                            ? "warning"
                            : "normal";
                      const pulseStatus =
                        latest.pulse > 100 || latest.pulse < 60
                          ? "critical"
                          : latest.pulse > 90
                            ? "warning"
                            : "normal";
                      const tempStatus =
                        latest.temp > 100.4
                          ? "critical"
                          : latest.temp > 99.5
                            ? "warning"
                            : "normal";
                      const spo2Status =
                        latest.spo2 < 90
                          ? "critical"
                          : latest.spo2 < 95
                            ? "warning"
                            : "normal";
                      const rrStatus =
                        latest.respiratoryRate > 20 ||
                        latest.respiratoryRate < 12
                          ? "critical"
                          : latest.respiratoryRate > 18
                            ? "warning"
                            : "normal";

                      const statusStyles = {
                        normal: {
                          bg: "bg-emerald-50 dark:bg-emerald-950/30",
                          border:
                            "border-emerald-200 dark:border-emerald-800/50",
                          iconBg: "bg-emerald-100 dark:bg-emerald-900/50",
                          badge:
                            "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-400",
                        },
                        warning: {
                          bg: "bg-amber-50 dark:bg-amber-950/30",
                          border: "border-amber-200 dark:border-amber-800/50",
                          iconBg: "bg-amber-100 dark:bg-amber-900/50",
                          badge:
                            "bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400",
                        },
                        critical: {
                          bg: "bg-red-50 dark:bg-red-950/30",
                          border: "border-red-200 dark:border-red-800/50",
                          iconBg: "bg-red-100 dark:bg-red-900/50",
                          badge:
                            "bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-400",
                        },
                      };

                      const vitalsCards = [
                        {
                          label: "BLOOD PRESSURE",
                          value: latest.bp,
                          unit: "mmHg",
                          icon: Activity,
                          color: "text-red-500 dark:text-red-400",
                          status: bpStatus as "normal" | "warning" | "critical",
                          statusLabel:
                            bpStatus === "critical"
                              ? "High"
                              : bpStatus === "warning"
                                ? "Elevated"
                                : "Normal",
                        },
                        {
                          label: "PULSE RATE",
                          value: String(latest.pulse),
                          unit: "bpm",
                          icon: Heart,
                          color: "text-pink-500 dark:text-pink-400",
                          status: pulseStatus as
                            | "normal"
                            | "warning"
                            | "critical",
                          statusLabel:
                            pulseStatus === "critical" ? "Abnormal" : "Normal",
                        },
                        {
                          label: "TEMPERATURE",
                          value: String(latest.temp),
                          unit: "°F",
                          icon: Thermometer,
                          color: "text-orange-500 dark:text-orange-400",
                          status: tempStatus as
                            | "normal"
                            | "warning"
                            | "critical",
                          statusLabel:
                            tempStatus === "critical"
                              ? "Fever"
                              : tempStatus === "warning"
                                ? "Low-grade"
                                : "Normal",
                        },
                        {
                          label: "OXYGEN SAT.",
                          value: `${latest.spo2}`,
                          unit: "%",
                          icon: Droplets,
                          color: "text-sky-500 dark:text-sky-400",
                          status: spo2Status as
                            | "normal"
                            | "warning"
                            | "critical",
                          statusLabel:
                            spo2Status === "critical"
                              ? "Low"
                              : spo2Status === "warning"
                                ? "Borderline"
                                : "Normal",
                        },
                        {
                          label: "RESP. RATE",
                          value: String(latest.respiratoryRate),
                          unit: "/min",
                          icon: Wind,
                          color: "text-teal-500 dark:text-teal-400",
                          status: rrStatus as "normal" | "warning" | "critical",
                          statusLabel:
                            rrStatus === "critical" ? "Abnormal" : "Normal",
                        },
                        {
                          label: "WEIGHT",
                          value: String(latest.weight),
                          unit: "kg",
                          icon: Activity,
                          color: "text-violet-500 dark:text-violet-400",
                          status: "normal" as const,
                          statusLabel: "Recorded",
                        },
                      ];

                      return (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
                          {vitalsCards.map((v) => {
                            const s = statusStyles[v.status];
                            return (
                              <div
                                key={v.label}
                                className={`relative rounded-xl border ${s.border} ${s.bg} p-3.5 transition-all hover:shadow-md`}
                              >
                                <div className="flex items-center justify-between mb-3">
                                  <div
                                    className={`w-8 h-8 rounded-lg ${s.iconBg} flex items-center justify-center`}
                                  >
                                    <v.icon className={`w-4 h-4 ${v.color}`} />
                                  </div>
                                  <span
                                    className={`text-[0.625rem] px-2 py-0.5 rounded-full ${s.badge}`}
                                    style={{ fontWeight: 600 }}
                                  >
                                    {v.statusLabel}
                                  </span>
                                </div>
                                <div className="flex items-baseline gap-1">
                                  <span
                                    className="text-xl text-gray-900 dark:text-white"
                                    style={{ fontWeight: 700 }}
                                  >
                                    {v.value}
                                  </span>
                                  <span
                                    className="text-xs text-gray-400 dark:text-zinc-500"
                                    style={{ fontWeight: 500 }}
                                  >
                                    {v.unit}
                                  </span>
                                </div>
                                <div
                                  className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-widest mt-1"
                                  style={{ fontWeight: 600 }}
                                >
                                  {v.label}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  {vitalsHistoryItems.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50 px-4 py-8 text-center text-sm text-gray-400 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-500">
                      N/A
                    </div>
                  ) : null}

                  {/* Vitals Timeline Table */}
                  <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                    <table className="w-full">
                      <thead className="bg-gray-50 dark:bg-zinc-900">
                        <tr className="border-b border-gray-200 dark:border-zinc-800">
                          <th
                            className="text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                            style={{ fontWeight: 500 }}
                          >
                            Date
                          </th>
                          <th
                            className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                            style={{ fontWeight: 500 }}
                          >
                            BP
                          </th>
                          <th
                            className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                            style={{ fontWeight: 500 }}
                          >
                            Pulse
                          </th>
                          <th
                            className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                            style={{ fontWeight: 500 }}
                          >
                            Temp
                          </th>
                          <th
                            className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                            style={{ fontWeight: 500 }}
                          >
                            SpO2
                          </th>
                          <th
                            className="text-center py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                            style={{ fontWeight: 500 }}
                          >
                            Wt
                          </th>
                          <th
                            className="text-left py-2 px-2 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider hidden md:table-cell"
                            style={{ fontWeight: 500 }}
                          >
                            Recorded By
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {vitalsHistoryItems.length > 0 ? (
                          vitalsHistoryItems.map((v, idx) => {
                            const [sys, dia] = v.bp.split("/").map(Number);
                            const bpHigh = sys >= 140 || dia >= 90;
                            const bpElevated = sys >= 120 || dia >= 80;
                            return (
                              <tr
                                key={idx}
                                className="border-b border-gray-100 dark:border-zinc-800/60 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/40"
                              >
                                <td className="py-2 px-3">
                                  <div
                                    className="text-xs text-gray-900 dark:text-white"
                                    style={{ fontWeight: 500 }}
                                  >
                                    {formatOptionalPatientDate(
                                      v.date,
                                      { day: "2-digit", month: "short" },
                                      "N/A",
                                    )}
                                  </div>
                                  <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                    {v.time}
                                  </div>
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <span
                                    className={`text-xs ${bpHigh ? "text-red-500" : bpElevated ? "text-amber-500" : "text-gray-700 dark:text-zinc-300"}`}
                                    style={{ fontWeight: 600 }}
                                  >
                                    {v.bp}
                                  </span>
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <span
                                    className={`text-xs ${v.pulse > 100 || v.pulse < 60 ? "text-red-500" : "text-gray-700 dark:text-zinc-300"}`}
                                    style={{ fontWeight: 500 }}
                                  >
                                    {v.pulse}
                                  </span>
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <span
                                    className={`text-xs ${v.temp > 100.4 ? "text-red-500" : v.temp > 99 ? "text-amber-500" : "text-gray-700 dark:text-zinc-300"}`}
                                    style={{ fontWeight: 500 }}
                                  >
                                    {v.temp}
                                  </span>
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <span
                                    className={`text-xs ${v.spo2 < 90 ? "text-red-500" : v.spo2 < 95 ? "text-amber-500" : "text-gray-700 dark:text-zinc-300"}`}
                                    style={{ fontWeight: 500 }}
                                  >
                                    {v.spo2}%
                                  </span>
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <span
                                    className="text-xs text-gray-700 dark:text-zinc-300"
                                    style={{ fontWeight: 500 }}
                                  >
                                    {v.weight}
                                  </span>
                                </td>
                                <td className="py-2 px-2 hidden md:table-cell">
                                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                    {v.recordedBy}
                                  </span>
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td
                              colSpan={7}
                              className="py-10 text-center text-sm text-gray-400 dark:text-zinc-500"
                            >
                              N/A
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Insurance Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3
                    className="text-sm text-gray-900 dark:text-white mb-1"
                    style={{ fontWeight: 600 }}
                  >
                    Insurance Details
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Insurance provider and policy information.
                  </p>
                </div>
                <div className="space-y-4">
                  {patient.insuranceProvider ? (
                    <>
                      <div className="grid md:grid-cols-2 gap-4">
                        <div>
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                            Insurance Provider
                          </p>
                          <p
                            className="text-sm text-black dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            {displayOptionalText(patient.insuranceProvider)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                            Policy Number
                          </p>
                          <p
                            className="text-sm text-black dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            {displayOptionalText(patient.policyNumber)}
                          </p>
                        </div>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                          Insurance Expiry
                        </p>
                        <p
                          className="text-sm text-black dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {formatOptionalPatientDate(patient.insuranceExpiry, {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </p>
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-gray-400 dark:text-zinc-500">
                      N/A
                    </p>
                  )}
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Emergency Contact Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3
                    className="text-sm text-gray-900 dark:text-white mb-1"
                    style={{ fontWeight: 600 }}
                  >
                    Emergency Contact
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Emergency contact person details.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Contact Name
                      </p>
                      <p
                        className="text-sm text-black dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {displayOptionalText(patient.emergencyContact)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Relationship
                      </p>
                      <p
                        className="text-sm text-black dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {displayOptionalText(patient.relationship)}
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Emergency Phone
                    </p>
                    <p
                      className="text-sm text-black dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {formattedEmergencyPhone}
                    </p>
                  </div>
                </div>
              </div>

              {/* Intake Form Section — what reception captured on the clinic's
                  intake form. Rendered whole rather than per-answer, so a blank
                  answer reads as "not asked" instead of silently disappearing. */}
              <div className="border-t border-gray-200 dark:border-zinc-800" />

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3
                    className="text-sm text-gray-900 dark:text-white mb-1"
                    style={{ fontWeight: 600 }}
                  >
                    Intake Form
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Reason for visit, history and the consents taken at
                    registration.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-3 gap-4">
                    <ViewField
                      label="Alternate No."
                      value={displayOptionalText(patient.alternatePhone)}
                    />
                    <ViewField
                      label="Occupation"
                      value={displayOptionalText(patient.occupation)}
                    />
                    <ViewField
                      label="Heard about us"
                      value={displayOptionalText(patient.referralSource)}
                    />
                  </div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <ViewField
                      label="Main area of concern"
                      value={
                        patient.concernAreas.length > 0
                          ? patient.concernAreas.join(", ")
                          : "N/A"
                      }
                    />
                    <ViewField
                      label="Since / area affected"
                      value={
                        [patient.concernDuration, patient.concernAreaAffected]
                          .filter(Boolean)
                          .join(" · ") || "N/A"
                      }
                    />
                  </div>
                  {patient.concernDetail ? (
                    <ViewField
                      label="Concern described"
                      value={patient.concernDetail}
                    />
                  ) : null}
                  <div className="grid md:grid-cols-2 gap-4">
                    <ViewField
                      label="Past skin / hair treatments"
                      value={displayOptionalText(patient.pastTreatments)}
                    />
                    <ViewField
                      label="For women"
                      value={displayOptionalText(patient.pregnancyStatus)}
                    />
                  </div>
                  {patient.guardianName ? (
                    <ViewField
                      label="Guardian"
                      value={[patient.guardianName, patient.guardianRelationship]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                  ) : null}
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">
                      Consents
                      {patient.intakeCapturedAt
                        ? ` · captured ${formatOptionalPatientDate(
                            patient.intakeCapturedAt,
                            { day: "2-digit", month: "short", year: "numeric" },
                          )}`
                        : " · not captured yet"}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: "Photos in record", on: patient.photoConsentRecord },
                        { label: "Teaching use", on: patient.photoConsentEducation },
                        { label: "Website / social", on: patient.photoConsentMarketing },
                        { label: "AI assistant", on: patient.aiAssistConsent },
                        { label: "Audio recording", on: patient.aiRecordingConsent },
                      ].map((consent) => (
                        <span
                          key={consent.label}
                          className={`rounded-full border px-2.5 py-0.5 text-[0.6875rem] ${
                            consent.on
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/40 dark:bg-emerald-900/20 dark:text-emerald-300"
                              : "border-gray-200 bg-gray-50 text-gray-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
                          }`}
                          style={{ fontWeight: 500 }}
                        >
                          {consent.on ? "✓" : "✕"} {consent.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Notes Section */}
              {patient.notes && (
                <>
                  <div className="border-t border-gray-200 dark:border-zinc-800" />
                  <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                    <div>
                      <h3
                        className="text-sm text-gray-900 dark:text-white mb-1"
                        style={{ fontWeight: 600 }}
                      >
                        Clinical Notes
                      </h3>
                      <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                        Additional notes and observations.
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                        {patient.notes}
                      </p>
                    </div>
                  </div>
                </>
              )}

              <div className="border-t border-gray-200 dark:border-zinc-800" />

              {/* Account Information Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3
                    className="text-sm text-gray-900 dark:text-white mb-1"
                    style={{ fontWeight: 600 }}
                  >
                    Account Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Registration and account status details.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Account Status
                      </p>
                      <p
                        className="text-sm text-black dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.status}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Registered Date
                      </p>
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                        <p
                          className="text-sm text-black dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {formatOptionalPatientDate(patient.registeredDate, {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Last Visit
                      </p>
                      <p
                        className="text-sm text-black dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.lastVisit
                          ? formatOptionalPatientDate(
                              patient.lastVisit,
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                              "N/A",
                            )
                          : "N/A"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Next Appointment
                      </p>
                      <p
                        className="text-sm text-black dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {patient.nextAppointment
                          ? formatOptionalPatientDate(
                              patient.nextAppointment,
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                              "N/A",
                            )
                          : "N/A"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* ═══════════ Visits Tab ═══════════ */}
            <TabsContent value="visits" className="mt-0 p-0">
              {/* Stats Cards */}
              <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Total Visits
                    </div>
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {visitHistoryItems.length}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Follow-ups
                    </div>
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {countVisitType(visitHistoryItems, "Follow-up")}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Consultations
                    </div>
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {countVisitType(visitHistoryItems, "Consultation")}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Referrals
                    </div>
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {countVisitType(visitHistoryItems, "Referral")}
                    </div>
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-900">
                    <tr className="border-b border-gray-200 dark:border-zinc-800">
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Date
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Doctor
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Type
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Notes
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visitHistoryItems.length > 0 ? (
                      visitHistoryItems.map((visit, idx) => (
                        <tr
                          key={idx}
                          className="border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                        >
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-900 dark:text-white">
                            {formatOptionalPatientDate(
                              visit.date,
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                              "N/A",
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {displayOptionalText(visit.doctor)}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
                            >
                              {visit.type}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 text-sm text-gray-600 dark:text-zinc-400 max-w-xs truncate">
                            {displayOptionalText(visit.notes)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={4}
                          className="text-center py-12 text-gray-600 dark:text-zinc-400"
                        >
                          <CalendarClock className="w-10 h-10 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
                          <p className="text-sm">N/A</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </TabsContent>

            {/* ═══════════ Prescriptions Tab ═══════════ */}
            <TabsContent value="prescriptions" className="mt-0 p-0">
              {/* Stats Cards */}
              <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Total
                    </div>
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {prescriptionItems.length}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Active
                    </div>
                    <div
                      className="text-lg text-green-600 dark:text-green-400"
                      style={{ fontWeight: 600 }}
                    >
                      {countByStatus(prescriptionItems, "Active")}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Expired
                    </div>
                    <div
                      className="text-lg text-gray-500 dark:text-zinc-400"
                      style={{ fontWeight: 600 }}
                    >
                      {countByStatus(prescriptionItems, "Expired")}
                    </div>
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-900">
                    <tr className="border-b border-gray-200 dark:border-zinc-800">
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Rx ID
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Date
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Doctor
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Medications
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Status
                      </th>
                      <th
                        className="text-right py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {prescriptionItems.length > 0 ? (
                      prescriptionItems.map((rx) => (
                        <tr
                          key={rx.id}
                          className="border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                        >
                          <td
                            className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-900 dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            {displayRef(rx.id)}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {formatOptionalPatientDate(
                              rx.date,
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                              "N/A",
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {displayOptionalText(rx.doctor)}
                          </td>
                          <td className="py-2.5 px-3 text-sm text-gray-600 dark:text-zinc-400 max-w-xs truncate">
                            {displayOptionalText(rx.medications)}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className={`text-[0.625rem] px-1.5 py-0 ${
                                rx.status === "Active"
                                  ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                                  : "border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400"
                              }`}
                            >
                              {rx.status}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                            >
                              <Eye className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                            >
                              <Download className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                            </Button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={6}
                          className="text-center py-12 text-gray-600 dark:text-zinc-400"
                        >
                          <FileText className="w-10 h-10 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
                          <p className="text-sm">N/A</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </TabsContent>

            {/* ═══════════ Lab Reports Tab ═══════════ */}
            <TabsContent value="lab-reports" className="mt-0 p-0">
              {/* Stats Cards */}
              <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Total Reports
                    </div>
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {labReportItems.length}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Normal
                    </div>
                    <div
                      className="text-lg text-green-600 dark:text-green-400"
                      style={{ fontWeight: 600 }}
                    >
                      {countByStatus(labReportItems, "Normal")}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Abnormal
                    </div>
                    <div
                      className="text-lg text-red-600 dark:text-red-400"
                      style={{ fontWeight: 600 }}
                    >
                      {labReportItems.length -
                        countByStatus(labReportItems, "Normal")}
                    </div>
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-900">
                    <tr className="border-b border-gray-200 dark:border-zinc-800">
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Report ID
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Date
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Test
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Result
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Lab
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Status
                      </th>
                      <th
                        className="text-right py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {labReportItems.length > 0 ? (
                      labReportItems.map((lab) => (
                        <tr
                          key={lab.id}
                          className="border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                        >
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-500 dark:text-zinc-500">
                            {displayRef(lab.id)}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {formatOptionalPatientDate(
                              lab.date,
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                              "N/A",
                            )}
                          </td>
                          <td
                            className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-900 dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            {displayOptionalText(lab.test)}
                          </td>
                          <td className="py-2.5 px-3 text-sm text-gray-600 dark:text-zinc-400 whitespace-nowrap">
                            {displayOptionalText(lab.result)}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {displayOptionalText(lab.lab)}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className={`text-[0.625rem] px-1.5 py-0 ${getLabStatusBadgeClass(lab.status)}`}
                            >
                              {lab.status}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                            >
                              <Eye className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                            >
                              <Download className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                            </Button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={7}
                          className="text-center py-12 text-gray-600 dark:text-zinc-400"
                        >
                          <FlaskConical className="w-10 h-10 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
                          <p className="text-sm">N/A</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </TabsContent>

            {/* ═══════════ Invoices Tab ═══════════ */}
            <TabsContent value="documents" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  Uploaded Documents
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  Files uploaded directly against this patient.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-900">
                    <tr className="border-b border-gray-200 dark:border-zinc-800">
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Document
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Type
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Date
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Size
                      </th>
                      <th
                        className="text-right py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents.length > 0 ? (
                      documents.map((document) => (
                        <tr
                          key={document.id}
                          className="border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                        >
                          <td
                            className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-900 dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            {document.title}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {document.documentType === "EDUCATION_CANVAS"
                              ? "Education Canvas"
                              : "Document"}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {formatOptionalPatientDate(
                              document.createdAt,
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                              "N/A",
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {(document.fileSize / 1024).toFixed(1)} KB
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                              onClick={() =>
                                window.open(document.fileUrl, "_blank")
                              }
                            >
                              <Eye className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                              onClick={() =>
                                window.open(document.fileUrl, "_blank")
                              }
                            >
                              <Download className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                            </Button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={5}
                          className="text-center py-12 text-gray-600 dark:text-zinc-400"
                        >
                          <FileText className="w-10 h-10 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
                          <p className="text-sm">N/A</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800" />
              <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  EMR Repository Documents
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  Personalized repository documents attached to this patient.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-900">
                    <tr className="border-b border-gray-200 dark:border-zinc-800">
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Document
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Context
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Status
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Created
                      </th>
                      <th
                        className="text-right py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {repositoryDocuments.length > 0 ? (
                      repositoryDocuments.map((document) => (
                        <tr
                          key={document.id}
                          className="border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                        >
                          <td
                            className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-900 dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            {document.title}
                            <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                              Template v{document.templateVersion}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {document.attachmentContext.replace(/_/g, " ")}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap">
                            <Badge variant="outline" className="rounded-md">
                              {document.status}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {formatOptionalPatientDate(
                              document.createdAt,
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                              "N/A",
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                              onClick={() =>
                                setSelectedRepositoryDocument(document)
                              }
                            >
                              <Eye className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                            </Button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={5}
                          className="text-center py-12 text-gray-600 dark:text-zinc-400"
                        >
                          <FileText className="w-10 h-10 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
                          <p className="text-sm">N/A</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {repositoryDocumentsPage < repositoryDocumentsTotalPages && (
                <div className="border-t border-gray-200 dark:border-zinc-800 p-3 text-center">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={repositoryDocumentsLoading}
                    onClick={() =>
                      void loadRepositoryPatientCopies(
                        repositoryDocumentsPage + 1,
                        true,
                      )
                    }
                  >
                    {repositoryDocumentsLoading && (
                      <Activity className="w-3.5 h-3.5 animate-spin" />
                    )}
                    Load more
                  </Button>
                </div>
              )}
            </TabsContent>

            <TabsContent value="invoices" className="mt-0 p-0">
              {/* Stats Cards */}
              <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Total Amount
                    </div>
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      ₹{sumInvoiceAmounts(invoiceItems).toLocaleString()}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Paid
                    </div>
                    <div
                      className="text-lg text-green-600 dark:text-green-400"
                      style={{ fontWeight: 600 }}
                    >
                      ₹
                      {sumInvoiceAmounts(invoiceItems, "Paid").toLocaleString()}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Pending
                    </div>
                    <div
                      className="text-lg text-amber-600 dark:text-amber-400"
                      style={{ fontWeight: 600 }}
                    >
                      ₹
                      {sumInvoiceAmounts(
                        invoiceItems,
                        "Pending",
                      ).toLocaleString()}
                    </div>
                  </div>
                  <div className="px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-xs text-gray-500 dark:text-zinc-400 mb-1">
                      Invoices
                    </div>
                    <div
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {invoiceItems.length}
                    </div>
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-900">
                    <tr className="border-b border-gray-200 dark:border-zinc-800">
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Invoice ID
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Date
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Description
                      </th>
                      <th
                        className="text-right py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Amount
                      </th>
                      <th
                        className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Status
                      </th>
                      <th
                        className="text-right py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider whitespace-nowrap"
                        style={{ fontWeight: 500 }}
                      >
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceItems.length > 0 ? (
                      invoiceItems.map((inv) => (
                        <tr
                          key={inv.id}
                          className="border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                        >
                          <td
                            className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-900 dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            {displayRef(inv.id)}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {formatOptionalPatientDate(
                              inv.date,
                              {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              },
                              "N/A",
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-gray-600 dark:text-zinc-400">
                            {displayOptionalText(inv.description)}
                          </td>
                          <td
                            className="py-2.5 px-3 text-sm whitespace-nowrap text-right text-gray-900 dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            &#8377;{inv.amount.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap">
                            <Badge
                              variant="outline"
                              className={`text-[0.625rem] px-1.5 py-0 ${
                                inv.status === "Paid"
                                  ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                                  : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
                              }`}
                            >
                              {inv.status}
                            </Badge>
                          </td>
                          <td className="py-2.5 px-3 text-sm whitespace-nowrap text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                            >
                              <Eye className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 w-7 p-0"
                            >
                              <Download className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-400" />
                            </Button>
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={6}
                          className="text-center py-12 text-gray-600 dark:text-zinc-400"
                        >
                          <Receipt className="w-10 h-10 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
                          <p className="text-sm">N/A</p>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {/* Summary Footer */}
              <div className="px-4 md:px-6 py-3 border-t border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50 flex items-center justify-between">
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  {invoiceItems.length} invoices
                </span>
                <div className="flex items-center gap-4">
                  <span className="text-xs text-gray-500 dark:text-zinc-400">
                    Pending:{" "}
                    <span
                      className="text-amber-600 dark:text-amber-400"
                      style={{ fontWeight: 600 }}
                    >
                      &#8377;
                      {sumInvoiceAmounts(
                        invoiceItems,
                        "Pending",
                      ).toLocaleString()}
                    </span>
                  </span>
                  <span className="text-xs text-gray-500 dark:text-zinc-400">
                    Total:{" "}
                    <span
                      className="text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      &#8377;{sumInvoiceAmounts(invoiceItems).toLocaleString()}
                    </span>
                  </span>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
      <Dialog
        open={Boolean(selectedRepositoryDocument)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedRepositoryDocument(null);
          }
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {selectedRepositoryDocument?.title ?? "Repository Document"}
            </DialogTitle>
            <DialogDescription>
              Patient repository copy preview.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 p-4 text-sm leading-relaxed text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">
            {selectedRepositoryDocument?.renderedContent ?? "N/A"}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

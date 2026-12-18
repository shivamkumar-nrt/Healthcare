"use client";

/* eslint-disable react/no-unescaped-entities */
// @ts-nocheck
import { useState } from "react";
import {
  Activity,
  Heart,
  Thermometer,
  Wind,
  Droplets,
  Brain,
  Clock,
  Pill,
  Syringe,
  FlaskConical,
  FileText,
  AlertTriangle,
  Phone,
  User as UserIcon,
  Ambulance,
  Printer,
  BedDouble,
} from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { erPatientsData, triageLevelConfig } from "@/components/tenant/features/emergency/data/emergency";
import { toast } from "sonner";

export function ViewERPatientPage({ id }: { id: string }) {
  const [activeTab, setActiveTab] = useState("overview");
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canAdmitToIpd = can("ipd.admission", "create");

  const patient = erPatientsData.find((p) => p.id === id);

  if (!patient) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Patient Not Found</h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">The ER patient record doesn't exist.</p>
          <Button onClick={() => navigateTo("/emergency/patients")}>Back to ER Patients</Button>
        </div>
      </div>
    );
  }

  const tConfig = triageLevelConfig[patient.triageLevel];
  const initials = patient.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
  const v = patient.vitals;

  return (
    <>
      <PageHeader
        title="ER Patient Details"
        breadcrumbs={[
          { label: "Emergency", onClick: () => navigateTo("/emergency/dashboard") },
          { label: "ER Patients", onClick: () => navigateTo("/emergency/patients") },
          { label: patient.patientName },
        ]}
        actions={[
          { label: "Print", icon: Printer, onClick: () => toast.success("Printing..."), variant: "outline" },
          ...(canAdmitToIpd && ["Waiting", "Under Treatment", "Stabilized"].includes(patient.status) ? [
            { label: "Admit to IPD", icon: BedDouble, onClick: () => toast.success("Redirecting to IPD admission..."), variant: "primary" as const },
          ] : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* Header */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback className="text-white text-2xl" style={{ backgroundColor: tConfig.color }}>
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{patient.patientName}</h2>
                  <Badge variant="outline" className={`text-xs px-2 py-0.5 ${tConfig.bgClass} ${tConfig.textClass} ${tConfig.borderClass} w-fit`}>
                    {tConfig.label} ({patient.triageLevel})
                  </Badge>
                  {patient.mlcCase && (
                    <Badge variant="outline" className="text-xs px-2 py-0.5 bg-red-500/10 text-red-500 border-red-200 dark:border-red-800 w-fit">
                      <AlertTriangle className="w-3 h-3 mr-1" /> MLC Case
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {patient.age}y / {patient.gender} &middot; {patient.registrationNumber} &middot; {patient.modeOfArrival}
                </p>
              </div>
              {/* Vitals Summary */}
              <div className="flex gap-2 flex-wrap">
                {[
                  { label: "BP", value: v.bp, icon: Heart, alert: false },
                  { label: "Pulse", value: `${v.pulse}`, icon: Activity, alert: v.pulse > 100 },
                  { label: "SpO2", value: `${v.spo2}%`, icon: Wind, alert: v.spo2 < 92 },
                  { label: "GCS", value: `${v.gcs}/15`, icon: Brain, alert: v.gcs < 9 },
                ].map((vital) => (
                  <div key={vital.label} className={`p-2 rounded-lg border text-center min-w-[70px] ${vital.alert ? "bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-800" : "bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"}`}>
                    <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-500">{vital.label}</p>
                    <p className={`text-sm ${vital.alert ? "text-red-500" : "text-gray-900 dark:text-white"}`} style={{ fontWeight: 600 }}>{vital.value}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="px-4 md:px-6 py-6">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="bg-gray-100 dark:bg-zinc-900 mb-6">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="treatment">Treatment</TabsTrigger>
                <TabsTrigger value="notes">Notes</TabsTrigger>
              </TabsList>

              <TabsContent value="overview" className="mt-0 space-y-0">
                {/* Chief Complaint */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Chief Complaint</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Presenting symptoms</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-700 dark:text-zinc-300">{patient.chiefComplaint}</p>
                  </div>
                </div>
                <div className="border-t border-gray-200 dark:border-zinc-800" />

                {/* Patient Info */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Patient Information</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Demographics & contact</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { label: "Phone", value: patient.phone },
                      { label: "Brought By", value: patient.broughtBy },
                      { label: "Mode of Arrival", value: patient.modeOfArrival },
                      { label: "Assigned Doctor", value: patient.assignedDoctor },
                      { label: "Assigned Nurse", value: patient.assignedNurse },
                      { label: "Branch", value: patient.branch },
                    ].map((item) => (
                      <div key={item.label}>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{item.label}</p>
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="border-t border-gray-200 dark:border-zinc-800" />

                {/* Vitals Detail */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Vitals</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Recorded at triage</p>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {[
                      { label: "Blood Pressure", value: v.bp, alert: false },
                      { label: "Pulse Rate", value: `${v.pulse} bpm`, alert: v.pulse > 100 },
                      { label: "Temperature", value: `${v.temp}\u00B0F`, alert: v.temp > 100 },
                      { label: "SpO2", value: `${v.spo2}%`, alert: v.spo2 < 92 },
                      { label: "Respiratory Rate", value: `${v.respiratoryRate}/min`, alert: v.respiratoryRate > 24 },
                      { label: "GCS", value: `${v.gcs}/15`, alert: v.gcs < 9 },
                    ].map((item) => (
                      <div key={item.label}>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{item.label}</p>
                        <p className={`text-sm ${item.alert ? "text-red-500 bg-red-50 dark:bg-red-900/10 px-2 py-0.5 rounded" : "text-gray-900 dark:text-white"}`} style={{ fontWeight: 500 }}>{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="border-t border-gray-200 dark:border-zinc-800" />

                {/* Timeline */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Timeline</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Key timestamps</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { label: "Arrival", value: patient.arrivalTime },
                      { label: "Triage", value: patient.triageTime },
                      { label: "Treatment Started", value: patient.treatmentStartTime },
                      { label: "Disposition", value: patient.dispositionTime },
                    ].map((item) => (
                      <div key={item.label}>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{item.label}</p>
                        <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                          {item.value ? new Date(item.value).toLocaleString("en-IN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" }) : "\u2014"}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="treatment" className="mt-0 space-y-0">
                {/* Investigations */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Investigations</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Ordered tests & imaging</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {patient.investigations.map((inv) => (
                      <Badge key={inv} variant="outline" className="text-xs px-2 py-0.5 border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300">
                        <FlaskConical className="w-3 h-3 mr-1" />{inv}
                      </Badge>
                    ))}
                    {patient.investigations.length === 0 && <p className="text-sm text-gray-500">None ordered</p>}
                  </div>
                </div>
                <div className="border-t border-gray-200 dark:border-zinc-800" />

                {/* Procedures */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Procedures Done</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">ER interventions</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {patient.procedures.map((proc) => (
                      <Badge key={proc} variant="outline" className="text-xs px-2 py-0.5 border-blue-200 dark:border-blue-800 bg-blue-500/10 text-blue-700 dark:text-blue-300">
                        <Syringe className="w-3 h-3 mr-1" />{proc}
                      </Badge>
                    ))}
                    {patient.procedures.length === 0 && <p className="text-sm text-gray-500">None</p>}
                  </div>
                </div>
                <div className="border-t border-gray-200 dark:border-zinc-800" />

                {/* Medications */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Medications</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Administered in ER</p>
                  </div>
                  <div className="space-y-2">
                    {patient.medications.map((med) => (
                      <div key={med} className="flex items-center gap-2 p-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                        <Pill className="w-4 h-4 text-gray-500 dark:text-zinc-400" />
                        <span className="text-sm text-gray-900 dark:text-white">{med}</span>
                      </div>
                    ))}
                    {patient.medications.length === 0 && <p className="text-sm text-gray-500">None administered</p>}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="notes" className="mt-0">
                <div className="py-4 md:py-6">
                  <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 items-start">
                    <div>
                      <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Clinical Notes</h3>
                      <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Doctor's observations</p>
                    </div>
                    <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                      <p className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">{patient.notes}</p>
                    </div>
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </div>
    </>
  );
}






